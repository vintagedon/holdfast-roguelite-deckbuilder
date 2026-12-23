"""Read-only analysis of a completed cohort. Never loads the resolver or runs a seed."""

import csv
import gzip
import json
import sys
from collections import Counter
from itertools import groupby, zip_longest
from pathlib import Path

import pandas as pd
from tempo_report import report

BASE = Path(__file__).resolve().parents[1]
ATTACK = {
    c["id"]
    for c in json.loads((BASE / "data/cards/base-cards.json").read_text())
    if any(e["operation"] == "FLAT_SUB" and e["stat"] == "HP" for e in c["effects"])
}
KEY = ["profile", "policy", "seed"]
FIGHTS = ("settlement", "stronghold")


def encoded(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":"))


def details(b):
    """Separate activations with no payment from immediate deaths and end commands."""
    enemies = [a for a in b["actors"] if a["id"].startswith("enemy-")]
    paid = Counter()
    endings = Counter()
    harm = Counter()
    turns = {}
    deaths = []
    decision = False
    first = None
    before = 0
    pulses = shown = short = 0
    for s in b["steps"]:
        if "ticks" in s:
            actor = s["events"][0]["id"]
            if actor == "environment":
                pulses += 1
            elif "energy" in s:
                turns[s["turn"]] = actor
                if not actor.startswith("enemy-"):
                    decision = True
                short += int(s.get("shortfall", 0) > 0)
        if s["cmd"]["kind"] == "end" and not paid[s["turn"]]:
            endings["enemy" if s["actor"].startswith("enemy-") else "hero"] += 1
        for e in s["events"]:
            id = e.get("id", "")
            side = "enemy" if id.startswith("enemy-") else "hero"
            if e["type"] == "payment":
                paid[s["turn"]] += 1
                harm[side + "_spend"] += e["paidRaw"]
                if side == "enemy" and not first:
                    first = id
            if e.get("damageRaw"):
                harm[side + "_" + e["type"]] += e["damageRaw"]
                if not enemies:
                    shown += e["damageDisplay"]
                if e["hpRaw"] == 0:
                    deaths.append([id, s["turn"], e["type"], e["source"]])
                    before += int(not decision and side == "hero")
    out = dict(
        enemy_pools=len(enemies),
        attack_free=sum(not ATTACK.intersection(a["pool"]) for a in enemies),
        enemy_pass=endings["enemy"],
        hero_pass=endings["hero"],
        pulses=pulses,
        haz_damage=shown,
        death_log=encoded(deaths),
        before_input=before,
        first_enemy=first,
        protected_refresh=short,
        empty_enemy=max(
            (
                sum(1 for _ in g)
                for yes, g in groupby(
                    not paid[n] for n, id in turns.items() if id.startswith("enemy-")
                )
                if yes
            ),
            default=0,
        ),
    )
    for side in ["hero", "enemy"]:
        for k in ("hp", "tick", "pulse", "spend"):
            out[side + "_" + k] = harm[side + "_" + k]
    if "pattern" in b:
        choices = [s for s in b["steps"] if "options" in s]
        out.update(
            natural=int(all(r["loss"] == 0 for r in b["steps"][0]["forecast"])),
            brace_best=sum(
                any(
                    o["cmd"]["kind"] == "brace"
                    and o["score"] == max(x["score"] for x in s["options"])
                    for o in s["options"]
                )
                for s in choices
            ),
            no_rescue=sum(
                any(r["after"] == 0 and r["hp"] for r in s["forecast"])
                and all(
                    o["score"][0] <= s["options"][0]["score"][0] for o in s["options"]
                )
                for s in choices
            ),
        )
        assert (
            sum(min(r["loss"], r["hp"]) for r in b["steps"][-1]["forecast"])
            == harm["hero_pulse"]
        )
    return out


def totals(rows, t):
    kinds = Counter(r["kind"] for r in rows)
    cmd = Counter(c["kind"] for c in t["commands"])
    hazards = [r for r in rows if r["kind"] == "hazard"]
    result = dict(
        won=int(rows[-1]["outcome"] == "victory"),
        regions=int(rows[-1]["ordinal"]),
        encounters=len(rows),
        fights=kinds["settlement"] + kinds["stronghold"],
        events=kinds["event"],
        hazards=len(hazards),
        upgrades=cmd["upgrade"],
        drafts=cmd["draft"],
        world=cmd["world"],
    )
    for field, k in [
        ("haz_activations", "hero"),
        ("haz_plays", "hero_cards"),
        ("pulses", "pulses"),
        ("haz_damage", "haz_damage"),
    ]:
        result[field] = sum(int(r[k]) for r in hazards)
    for part in ("normal", "stronghold", "last"):
        group = [
            r
            for r in rows
            if r["kind"] in FIGHTS
            and (
                "normal"
                if r["kind"] == "settlement"
                else "last"
                if int(r["ordinal"]) == 6
                else "stronghold"
            )
            == part
        ]
        result[part + "_count"] = len(group)
        for side in ("hero", "enemy"):
            for suffix, field in [("turns", side), ("plays", side + "_cards")]:
                result[f"{part}_{side}_{suffix}"] = sum(int(r[field]) for r in group)
    return result


def gather(path, profiles):
    campaigns, encounters, commands, speeds = [], [], {}, []
    for p in profiles:
        with (path / f"{p}-encounters.csv").open() as f:
            per = {}
            for r in csv.DictReader(f):
                per.setdefault((r["policy"], int(r["seed"])), []).append(r)
        with (
            gzip.open(path / f"{p}.jsonl.gz") as lines,
            (path / f"{p}.csv").open() as f,
        ):
            for c, line in zip(csv.DictReader(f), lines, strict=True):
                t = json.loads(line)
                key = tuple(t[k] for k in KEY)
                assert all(str(t[k]) == c[k] for k in KEY)
                commands[key] = [encoded(x) for x in t["commands"]]
                rows = per.pop(key[1:])
                for r, b in zip(
                    (r for r in rows if r["kind"] != "event"), t["battles"], strict=True
                ):
                    r.update(details(b))
                    if r["kind"] in FIGHTS:
                        for a in b["actors"]:
                            speeds.append(
                                (
                                    p,
                                    t["policy"],
                                    int(r["ordinal"]),
                                    a["role"] or "hero",
                                    a["base"]["Speed"] / 1000,
                                    a["effective"]["Speed"] / 1000,
                                )
                            )
                values = totals(rows, t)
                assert values["won"] == int(c["win"]) and values["fights"] == int(
                    c["fights"]
                )
                c.update(values)
                c["combat_turns"] = sum(
                    int(r["hero"]) for r in rows if r["kind"] in FIGHTS
                )
                c["combat_plays"] = sum(
                    int(r["hero_cards"]) for r in rows if r["kind"] in FIGHTS
                )
                c["enemy_turns"] = sum(
                    int(r["enemy"]) for r in rows if r["kind"] in FIGHTS
                )
                for k in [
                    "changed",
                    "plans",
                    "damaging",
                    "damaging_windows",
                    "damaging_answers",
                    "impact",
                    "braces",
                    "opportunities",
                ]:
                    if any(r.get(k) for r in rows):
                        c[k] = sum(int(r.get(k) or 0) for r in rows)
                overhead = 30 * c["events"] + 150 * c["regions"]
                c["budget_seconds"] = (
                    overhead
                    + 60 * c["hazards"]
                    + 120 * c["normal_count"]
                    + 240 * c["stronghold_count"]
                    + 360 * c["last_count"]
                )
                if p not in ("tempo", "tough"):
                    c["model_seconds"] = (
                        overhead
                        + 20 * c["combat_turns"]
                        + 3 * c["enemy_turns"]
                        + 10 * c["haz_activations"]
                    )
                campaigns.append(c)
                encounters.extend(rows)
            assert not per

    def frame(rows, name):
        file = path / (name + ".csv")
        with file.open("w") as f:
            writer = csv.DictWriter(f, dict.fromkeys(k for r in rows for k in r))
            writer.writeheader()
            writer.writerows(rows)
        return pd.read_csv(file, low_memory=False)

    speed = pd.DataFrame(
        speeds, columns=["profile", "policy", "ordinal", "role", "base", "effective"]
    )
    for k in ("base", "effective"):
        for name, start, end in [
            ("defensive", 65, 85),
            ("balanced", 85, 105),
            ("aggressive", 105, 125),
            ("reserved", 125, 145),
        ]:
            speed[k + "_" + name] = speed[k].between(start, end)
    speed.groupby(["profile", "policy", "ordinal", "role"]).agg(
        {
            k: ["count", "min", "mean", "median", "max"]
            if k in ("base", "effective")
            else "sum"
            for k in speed.columns[4:]
        }
    ).to_csv(path / "speeds.csv")
    return frame(campaigns, "campaigns"), frame(encounters, "encounters"), commands


def compare(path, campaigns, profiles, commands):
    groups = campaigns.set_index(KEY).to_dict("index")
    pairs = []
    for i, p in enumerate(profiles[1:]):
        for prev in dict.fromkeys([profiles[i], "control"]):
            if prev not in profiles or prev == p:
                continue
            for key, c in groups.items():
                if key[0] != p:
                    continue
                old = (prev, *key[1:])
                d = groups[old]
                diff = [
                    (n, a, b)
                    for n, (a, b) in enumerate(
                        zip_longest(commands[old], commands[key])
                    )
                    if a != b
                ]
                at, a, b = diff[0] if diff else (None, None, None)
                pairs.append(
                    dict(
                        profile=p,
                        baseline=prev,
                        policy=key[1],
                        seed=key[2],
                        route=c["route"],
                        prior_route=d["route"],
                        same_opening=c["route"].split("/")[0]
                        == d["route"].split("/")[0],
                        prior_win=d["win"],
                        win=c["win"],
                        first_diff=at,
                        prior=a,
                        current=b,
                        unequal_positions=len(diff),
                        **{
                            "delta_" + k: c[k] - d[k]
                            for k in [
                                "win",
                                "regions",
                                "fights",
                                "no_foe_turn",
                                "enemy_turns",
                                "stronghold_hero_foe_hero",
                                "combat_turns",
                                "haz_activations",
                                "budget_seconds",
                            ]
                        },
                    )
                )
    pd.DataFrame(pairs).to_csv(path / "paired.csv", index=False)


def tables(path, profiles):
    c, f, commands = gather(path, profiles)
    compare(path, c, profiles, commands)
    if (
        (path.parent / "input/counts.csv").exists()
        and c.seed.min() == 1
        and "combined" in profiles
    ):
        ref = (
            pd.read_csv(path.parent / "input/counts.csv")
            .rename(columns={"strategy": "policy"})
            .set_index(KEY[1:])
            .sort_index()
        )
        now = (
            c[c.profile == "combined"]
            .set_index(KEY[1:])
            .sort_index()[ref.columns]
            .astype(int)
        )
        diff = now.compare(ref)
        diff.to_csv(path / "duration-differences.csv")
        assert diff.empty, diff
        print("Duration replay", len(ref), "differences", len(diff), diff.head())
    fights = f[f.kind.isin(FIGHTS)].copy()
    fights["adds"] = f.enemy - f.elite
    fights["twice"] = f.elite_actions >= 2
    fights["silent"] = f.enemy == 0
    fights["no_hero"] = f.hero == 0
    fights["no_hero_card"] = f.hero_cards == 0
    fights["no_enemy_card"] = f.enemy_cards == 0
    fights["no_choice"] = f.legal_hands == 0
    fights["both"] = (f.hero_cards > 0) & (f.enemy_cards > 0)
    fights["early_death"] = f.before_input > 0
    fights["won"] = f.outcome == "victory"
    fights["cap"] = f.outcome == "timeout"
    fights["reached"] = 1
    fights["enemy_first"] = f.foe_first == 1
    other = [
        "ordinal",
        "region",
        "slot",
        "kind",
        "outcome",
        "entry",
        "exit",
        "first_enemy",
        "first_decision",
        "first_card_activation",
        "first_card_ticks",
        "plays",
        "harm",
        "activations",
        "death_log",
        "initiative",
        "commands",
        "max_empty",
        "empty_enemy",
    ]

    def pooled(df):
        return pd.concat([df, df.assign(policy="all")], ignore_index=True)

    starts = pooled(c).groupby(KEY[:2]).size().rename("starts")
    fight = pooled(fights)

    def summary(cols, name):
        g = fight.groupby(KEY[:2] + cols)
        t = g[
            fights.drop(columns=KEY + other)
            .select_dtypes(include=["number", "bool"])
            .columns.tolist()
        ].sum(min_count=1)
        t["hero_cards_per_turn"] = t.hero_cards / t.hero.where(t.hero > 0)
        t["enemy_cards_per_turn"] = t.enemy_cards / t.enemy.where(t.enemy > 0)
        for k in [
            "enemy",
            "elite",
            "adds",
            "max_empty",
            "empty_enemy",
            "first_card_activation",
            "first_card_ticks",
        ]:
            t[k + "_max"] = g[k].max()
            for q in [10, 50, 90]:
                t[k + str(q)] = g[k].quantile(q / 100)
        t.join(starts).to_csv(path / name)

    summary(["ordinal", "kind"], "strata.csv")
    summary([], "responses.csv")
    haz = pooled(f[f.pattern.notna()]).copy() if "pattern" in f else pd.DataFrame()
    if not haz.empty:
        haz["zero"] = haz.impact == 0
        haz["reached"] = 1
        haz.groupby(["profile", "policy", "pattern"])[
            [
                "reached",
                "natural",
                "zero",
                "opportunities",
                "decisions",
                "hero_cards",
                "braces",
                "brace_best",
                "hero_pass",
                "passes",
                "identical",
                "no_save",
                "no_rescue",
                "unprotected",
                "impact",
                "prevented_raw",
                "best_residual",
                "net",
                "deaths",
            ]
        ].sum().to_csv(path / "hazards.csv")
    exceptions = []
    for r in c.itertuples():
        if r.loss_no_hero_play or (r.win and not r.enemy_turns):
            z = fights[
                (fights.profile == r.profile)
                & (fights.seed == r.seed)
                & (fights.policy == r.policy)
            ]
            a = z.iloc[-1]
            reason = (
                "enemy never ready"
                if r.win
                else "before hero input"
                if pd.isna(a.first_decision)
                else "no legal hand"
                if not a.legal_hands
                else "voluntary pass"
            )
            exceptions.append(
                dict(
                    profile=r.profile,
                    policy=r.policy,
                    seed=r.seed,
                    reason=reason,
                    route=r.route,
                    fights=len(z),
                    last=a.kind,
                    cap=r.cap,
                    hero=a.hero,
                    enemy=a.enemy,
                    empty=a["empty"],
                    deaths=a.death_log,
                )
            )
    pd.DataFrame(exceptions).to_csv(path / "exceptions.csv", index=False)
    timing = []
    for (p, policy, win), group in pooled(c).groupby(["profile", "policy", "win"]):
        for k in [
            "automated_seconds",
            "model_seconds",
            "budget_seconds",
            "combat_turns",
            "combat_plays",
            "enemy_turns",
            "haz_activations",
            "haz_plays",
            "encounters",
            "fights",
            "regions",
        ]:
            if k not in group or group[k].isna().all():
                continue
            x = group.sort_values(k)
            timing.append(
                dict(
                    profile=p,
                    policy=policy,
                    win=win,
                    metric=k,
                    n=len(x),
                    minimum=x[k].min(),
                    p10=x[k].quantile(0.1),
                    median=x[k].median(),
                    p90=x[k].quantile(0.9),
                    maximum=x[k].max(),
                    low_seed=x.seed.iloc[0],
                    low_policy=x.policy.iloc[0],
                    high_seed=x.seed.iloc[-1],
                    high_policy=x.policy.iloc[-1],
                )
            )
    pd.DataFrame(timing).to_csv(path / "times.csv", index=False)
    pooled(c).groupby(["profile", "policy", "outcome", "cap"]).size().to_csv(
        path / "losses.csv"
    )
    report(path, profiles)


if __name__ == "__main__":
    tables(Path(sys.argv[1]), sys.argv[2:])
