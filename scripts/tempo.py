"""Paired diagnostic. Run from root. Original profiles import an extracted 07a tree."""

import sys, os, csv, json, gzip, argparse, time
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
from unittest.mock import patch
from collections import Counter
from contextlib import ExitStack

ROOT = Path(os.environ.get("TEMPO_ROOT", Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(ROOT / "simulation"))
from agents.heuristics import AggressiveAI, DefensiveAI, BalancedAI
from campaign import runner
from campaign.loader import load_game_data
from engine.battle import Battle
from engine.turn_order import get_current_stat as stat, CT_THRESHOLD
from engine.actions import targets
from models.enums import Stat, Operation


def compact(x):
    return json.dumps(x, separators=(",", ":"), ensure_ascii=False, sort_keys=True)


def study(stack):
    region, enemy, setup = (
        runner.generate_region,
        runner.enemy_data_to_combat_entity,
        Battle.__init__,
    )

    def limit(*args, **kw):
        r = region(*args, **kw)
        for m in r.modifier_stack:
            if m.stat == Stat.Energy and m.operation == Operation.FLAT_SUB:
                m.value = min(1000, m.value)
        return r

    def tough(e, d):
        a = enemy(e, d)
        if e.is_elite:
            a.base_stats[Stat.HP] = a.base_stats[Stat.HP] * 3 // 2
        return a

    def speed(b, *args, **kw):
        setup(b, *args, **kw)
        for a in b.entities:
            if not a.is_player:
                a.base_stats[Stat.Speed] = min(120000, a.base_stats[Stat.Speed] + 60000)

    for obj, k, f in [
        (runner, "generate_region", limit),
        (runner, "enemy_data_to_combat_entity", tough),
        (Battle, "__init__", speed),
    ]:
        stack.enter_context(patch.object(obj, k, f))


def measure(args):
    seed, policy, profile = args
    ai = policy()
    battles = []
    commands = []
    entries = []
    event_frames = []
    errors = []
    commit = Battle.commit
    select = ai.select_card

    def checked(c, cards, allies, foes):
        proposal = select(c, cards, allies, foes)
        if proposal:
            card, prefs = proposal
            picks = targets(card, c, allies + foes)
            if picks and None not in picks and not any(p in picks for p in prefs):
                errors.append([len(commands), c.id, card.id, [p.id for p in prefs]])
        return proposal

    ai.select_card = checked

    def watch(b, cmd):
        if b.revision == 0:
            battles.append(
                dict(
                    actors=[
                        dict(
                            id=e.id,
                            base=e.base_stats.copy(),
                            effective={k: stat(e, k) for k in Stat},
                            role=e.ai_heuristic,
                            pool=e.card_pool,
                        )
                        for e in b.entities
                    ],
                    steps=[],
                )
            )
        current = battles[-1]
        step = dict(actor=b.active.id if b.active else None, cmd=cmd)
        if not b.active and not getattr(b, "hazard", None):
            queue = [(e.ct, stat(e, Stat.Speed)) for e in b.entities if e.is_alive]
            if b.environment:
                queue.append((b.environment.ct, CT_THRESHOLD))
            step["ticks"] = min(
                max(0, (CT_THRESHOLD - ct + s - 1) // s) for ct, s in queue
            )
        if (
            getattr(b, "profile", None) in ("plans", "tempo", "tough")
            and not b.environment
        ):
            from tempo_threats import observe

            events = observe(b, cmd, current, commit, step)
        else:
            if getattr(b, "hazard", None):
                from engine.hazard import options, forecast

                if not b.active and cmd["kind"] == "advance":
                    step["ticks"] = 0
                if b.active:
                    step["options"] = list(options(b, b.legal()))
                step["forecast"] = forecast(b)
                current["pattern"] = b.hazard["pattern"]
                current["target"] = b.hazard["target"]
            events = commit(b, cmd)
        if b.active and cmd["kind"] == "advance" and hasattr(b, "profile"):
            from engine.tempo import refresh

            step["shortfall"] = refresh(b.active, b.profile)[1]
        step.update(turn=b.turn, events=events)
        if b.active:
            step.update(
                energy=b.active.current_energy,
                legal=len([p for p in b.legal() if p["kind"] == "play"]),
            )
        current["steps"].append(step)
        return events

    class Trace:
        def append(self, row):
            commands.append(row["cmd"])
            kind = row["cmd"]["kind"]
            if kind in ("party", "complete"):
                entries.append({a[0]: a[1] for a in row["actors"]})
            if kind == "event":
                event_frames.append(
                    dict(
                        at=len(commands) - 1, events=row["events"], actors=row["actors"]
                    )
                )

    start = time.monotonic()
    with ExitStack() as stack:
        if profile == "combined":
            study(stack)
        stack.enter_context(patch.object(Battle, "commit", watch))
        options = (
            {} if profile in ("stock", "combined", "control") else dict(profile=profile)
        )
        result = runner.run_campaign(
            seed,
            load_game_data(ROOT / "data", ROOT / "mods/default/flavor"),
            ai,
            trace=Trace(),
            **options,
        )
    elapsed = round(time.monotonic() - start, 5)
    key = dict(seed=seed, policy=policy.__name__, profile=profile)
    encounters = []
    it = iter(battles)
    for i, res in enumerate(result.encounter_results):
        slot = i % 3
        region = i // 3 + 1
        event = isinstance(res, runner.EventResult)
        hazard = isinstance(res, runner.HazardResult)
        row = dict(
            **key,
            ordinal=region,
            region=result.region_order[region - 1],
            slot=slot,
            kind="event"
            if event
            else "hazard"
            if hazard
            else "settlement"
            if slot == 1
            else "stronghold",
            outcome="timeout"
            if getattr(res, "hit_turn_cap", False)
            else "defeat"
            if not result.victory and i == len(result.encounter_results) - 1
            else "victory",
            exit=compact({a.id: stat(a, Stat.HP) for a in res.final_state}),
        )
        row["entry"] = compact(entries[i + region - 1])
        if not event:
            summarize(row, next(it))
        encounters.append(row)
    fights = [r for r in encounters if r["kind"] in ("settlement", "stronghold")]
    opening = [r for r in fights if r["ordinal"] == 1]
    strong = next((r for r in opening if r["slot"] == 2), Counter())
    final = encounters[-1]
    c = dict(
        **key,
        win=int(result.victory),
        cleared_first=int(result.regions_cleared > 0),
        first_fights=len(opening),
        first_no_foe_turn=sum(not r["enemy"] for r in opening),
        first_hero_turns=sum(r["hero"] for r in opening),
        first_hero_plays=sum(r["hero_cards"] for r in opening),
        first_stronghold_both_play=int(
            bool(strong["hero_cards"] and strong["enemy_cards"])
        ),
        first_elite_turn=int(strong["elite"] > 0),
        first_elite_2turns=int(strong["elite"] >= 2),
        fights=len(fights),
        no_foe_turn=sum(not r["enemy"] for r in fights),
        loss_no_hero_play=int(
            not result.victory and final in fights and not final["hero_cards"]
        ),
        cap=int(final["outcome"] == "timeout"),
        stronghold_hero_foe_hero=strong["exchange"],
        stronghold_foe_first=strong["foe_first"],
        stronghold_elite_plays=int(strong["elite_actions"] > 0),
        stronghold_elite_plays_twice=int(strong["elite_actions"] >= 2),
        stronghold_hero_elite_hero=strong["elite_exchange"],
        outcome="win" if result.victory else final["kind"],
        route="/".join(result.region_order),
        corrections=len(errors),
        automated_seconds=elapsed,
    )
    return (
        c,
        encounters,
        compact(
            dict(
                **key,
                commands=commands,
                wrong=errors,
                battles=battles,
                events=event_frames,
            )
        ),
    )


def summarize(row, b):
    if "plans" in b:
        from tempo_threats import count_plans

        count_plans(row, b)
    if "pattern" in b:
        steps = b["steps"]
        entry = steps[0]["forecast"]
        decisions = [s for s in steps if s.get("options")]
        wounds = sum(
            e.get("damageRaw", 0)
            for s in steps
            for e in s["events"]
            if e["type"] == "pulse"
        )
        unprotected = sum(min(r["hp"], r["loss"]) for r in entry)
        row.update(
            pattern=b["pattern"],
            target=b["target"],
            unprotected=unprotected,
            impact=wounds,
            prevented_raw=unprotected - wounds,
            opportunities=sum("ticks" in s and "energy" in s for s in steps),
            braces=sum(s["cmd"]["kind"] == "brace" for s in steps),
            passes=sum(s["cmd"]["kind"] == "end" for s in steps),
            decisions=len(decisions),
            identical=sum(
                len({tuple(r["after"] for r in o["rows"]) for o in s["options"]}) == 1
                for s in decisions
            ),
            no_save=sum(
                not any(o["score"][0] for o in s["options"]) for s in decisions
            ),
            best_residual=sum(
                min(
                    sum(min(r["hp"], r["loss"]) for r in o["rows"])
                    for o in s["options"]
                )
                for s in decisions[-1:]
            ),
            deaths=sum(e["type"] == "death" for s in steps for e in s["events"]),
            net=sum(a["effective"]["HP"] for a in b["actors"])
            - sum(json.loads(row["exit"]).values()),
        )
    actors = b["actors"]
    steps = b["steps"]
    ids = [a["id"] for a in actors]
    enemies = [i for i in ids if i.startswith("enemy-")]
    elite = enemies[0] if row["slot"] == 2 else None
    turns = Counter()
    plays = Counter()
    sequence = ""
    ticks = 0
    actions = set()
    harm = Counter()
    first = None
    decision = None
    legal = voluntary = starts = empty = chain = streak = 0
    for s in steps:
        ticks += s.get("ticks", 0)
        if "ticks" in s:
            actor = s["events"][0]["id"]
            turns[actor] += 1
            if actor in ids and actor not in enemies and "legal" in s:
                if decision is None:
                    decision = s["turn"]
                legal += int(s["legal"] > 0)
                empty += int(not s["legal"])
                streak = 0 if s["legal"] else streak + 1
                chain = max(chain, streak)
            opening = True
        if (
            s["cmd"]["kind"] == "end"
            and opening
            and prev.get("legal")
            and s["actor"] not in enemies
        ):
            voluntary += 1
        for ev in s["events"]:
            if ev["type"] == "payment":
                a = ev["id"]
                plays[a] += 1
                opening = False
                if a == elite:
                    actions.add(s["turn"])
                sequence += "H" if a not in enemies else "E" if a == elite else "A"
                if a in enemies and first is None:
                    first = (ticks, s["turn"])
            if ev["type"] == "death" and "ticks" in s and actor in ids:
                starts += 1
            if "damageRaw" in ev:
                harm[ev["type"] + "/" + ev["source"]] += ev["damageRaw"]
        prev = s
    import re

    enemy = sum(turns[i] for i in enemies)
    hero = sum(turns[i] for i in ids if i not in enemies)
    row.update(
        hero=hero,
        enemy=enemy,
        elite=turns[elite],
        hero_cards=sequence.count("H"),
        enemy_cards=len(sequence.replace("H", "")),
        elite_actions=len(actions),
        exchange=int(bool(re.search("H.*[EA].*H", sequence))),
        elite_exchange=int(bool(re.search("H.*E.*H", sequence))),
        foe_first=int(bool(sequence and sequence[0] != "H")),
        first_card_ticks=first and first[0],
        first_card_activation=first and first[1],
        first_decision=decision,
        legal_hands=legal,
        voluntary=voluntary,
        empty=empty,
        max_empty=chain,
        start_deaths=starts,
        initiative=hero * len(enemies) / enemy if enemy else None,
        harm=compact(harm),
        ticks=sum(e["type"] == "tick" for s in steps for e in s["events"]),
        entry=compact({a["id"]: a["effective"]["HP"] for a in actors}),
        plays=compact(plays),
        activations=compact(turns),
        commands=len(steps),
    )


def write(path, rows):
    with path.open("w") as f:
        out = csv.DictWriter(f, dict.fromkeys(k for r in rows for k in r))
        out.writeheader()
        out.writerows(rows)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("profiles", nargs="+")
    ap.add_argument("--start", type=int, default=1)
    ap.add_argument("--count", type=int, default=100)
    ap.add_argument("--compare", type=Path)
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(
        8, mp_context=__import__("multiprocessing").get_context("fork")
    ) as workers:
        for profile in a.profiles:
            runs = []
            rows = []
            with gzip.open(a.out / (profile + ".jsonl.gz"), "wt", compresslevel=2) as f:
                for c, r, t in workers.map(
                    measure,
                    (
                        (s, p, profile)
                        for p in (AggressiveAI, DefensiveAI, BalancedAI)
                        for s in range(a.start, a.start + a.count)
                    ),
                ):
                    runs.append(c)
                    rows.extend(r)
                    print(t, file=f)
            write(a.out / (profile + ".csv"), runs)
            write(a.out / (profile + "-encounters.csv"), rows)
            print(
                profile,
                {k: sum(c[k] for c in runs) for k in list(runs[0])[3:21]},
                flush=True,
            )
            if a.compare:
                expected = {
                    (int(r["seed"]), r["policy"]): r
                    for r in csv.DictReader(a.compare.open())
                    if r["version"]
                    == ("new" if profile == "stock" else "pacebandtoughterrain")
                }
                diff = [
                    (c["seed"], c["policy"], k, v, c[k])
                    for c in runs
                    for k, v in expected[c["seed"], c["policy"]].items()
                    if k in c and str(c[k]) != v
                ]
                print("differences", Counter(d[2] for d in diff), diff[:8], flush=True)
                assert not diff
