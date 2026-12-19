"""Find a real three-way fork without manufacturing hands or CT."""

from replay import run_campaign, Review, load_game_data, compact
from engine.battle import Battle, actor_record
from engine.plans import project
from unittest.mock import patch
from copy import deepcopy
import sys

original = Battle.commit


class Found(Exception):
    pass


def branch(b, id, cmd):
    battle = deepcopy(b)
    projected = project(battle, id, True)
    steps = []

    def step(c):
        events = original(battle, c)
        steps.append(dict(cmd=c, events=events))
        return events

    if cmd:
        step(cmd)
    after = project(battle, id, True) if id in battle.plans else None
    if battle.active:
        step(dict(kind="end"))
    heroes = []
    events = []
    while not battle.outcome:
        actor = battle.active
        if actor and actor.is_player:
            heroes.append(actor.id)
            step(dict(kind="end"))
            continue
        events = step(battle.recommend())
        if actor and actor.id == id:
            break
    return dict(
        before=projected,
        after=after,
        steps=steps,
        heroes=heroes,
        loss=sum(
            e.get("damageRaw", 0)
            for e in events
            if e.get("id") == projected.get("target")
        )
        if steps
        else 0,
    )


def probe(b, cmd):
    if b.key.endswith("/2") and b.active and b.active.is_player and b.plans:
        legal = b.legal()
        for id in b.plans:
            guard = next(
                (
                    p
                    for p in legal
                    if p.get("copy", "").startswith("phalanx")
                    and p["target"] == project(b, id, True).get("target")
                ),
                None,
            )
            slow = next(
                (
                    p
                    for p in legal
                    if p.get("copy", "").startswith("frost_bolt") and p["target"] == id
                ),
                None,
            )
            if not guard or not slow:
                continue
            a = branch(b, id, None)
            if not a["loss"]:
                continue
            blind = next((p for p in legal if p.get("copy") == guard["copy"]), None)
            if not blind:
                continue
            g = branch(b, id, guard)
            unshown = branch(b, id, blind)
            d = branch(b, id, slow)
            if g["loss"] >= a["loss"] or not d["after"] or d["after"].get("reason"):
                continue
            extra = len(d["heroes"]) > len(a["heroes"])
            item = dict(
                seed=seed,
                key=b.key,
                decision=len(trace),
                commands=[x["cmd"] for x in trace],
                actors=[actor_record(x) for x in b.entities],
                plans=b.plans,
                enemy=id,
                hidden=b.forecasts(),
                passed=a,
                blind=unshown,
                guard=g,
                slow=d,
                extra=extra,
            )
            if extra:
                raise Found(item)
            if not examples:
                examples.append(item)
    return original(b, cmd)


if __name__ == "__main__":
    examples = []
    profile = sys.argv[1]
    with patch.object(Battle, "commit", probe):
        for seed in range(1, 101):
            trace = []
            try:
                run_campaign(
                    seed, load_game_data(), Review(), profile=profile, trace=trace
                )
            except Found as found:
                print(compact(found.args[0]))
                break
        else:
            print(compact(examples[0]))
