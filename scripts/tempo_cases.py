"""Independent adversarial battle inputs for TypeScript and Python."""

import sys, random, hashlib
from pathlib import Path
from replay import compact, load_game_data
from engine.turn_order import CombatEntity
from engine.battle import Battle, actor_record, Environment
from engine.hazard import forecast


def subject(id, player, speed, pool, hp=100):
    return dict(
        id=id,
        name=id,
        base_stats=dict(
            HP=hp * 1000, Power=0, Speed=speed * 1000, Defense=5000, Energy=3000
        ),
        is_player=player,
        card_pool=pool,
    )


def cases():
    for speed in [65, 105]:
        yield (
            f"slow-{speed}",
            [subject("h", True, 110, ["frost_bolt_01"])],
            [subject("f", False, speed, ["arcane_strike_01"])],
        )
    yield (
        "cancel",
        [subject("h", True, 100, [], 1), subject("j", True, 100, [])],
        [subject(i, False, 110, ["arcane_strike_01"]) for i in "xy"],
    )
    yield "pass", [subject("h", True, 100, [])], [subject("f", False, 105, [])]
    yield (
        "refill",
        [subject("h", True, 100, ["phalanx_01"])],
        [
            subject("f", False, 120, ["arcane_strike_01", "deep_focus_01"]),
            subject("g", False, 105, ["phalanx_01"]),
        ],
    )
    yield "brace", [subject(i, True, 110, ["arcane_strike_01"], 12) for i in "ab"], []
    yield (
        "phalanx",
        [subject("a", True, 110, ["phalanx_01"], 12), subject("b", True, 100, [], 12)],
        [],
    )


def frame(b, events):
    return dict(
        actors=[actor_record(e) for e in b.entities],
        legal=b.legal(),
        public=b.forecasts(),
        turn=b.turn,
        revision=b.revision,
        events=events,
        plans=b.plans,
        forced=b.forced,
        outcome=b.outcome,
        wounds=forecast(b) if b.hazard else [],
    )


def record(name, party, foes):
    b = Battle(
        [CombatEntity(**x) for x in party],
        [CombatEntity(**x) for x in foes],
        load_game_data().cards_by_id,
        random.Random(31),
        profile="tempo",
        environment=None if foes else Environment([], 2),
        difficulty=3,
    )
    steps = []

    def add(cmd, ok, events):
        digest = hashlib.sha256(compact(frame(b, events)).encode()).hexdigest()
        steps.append([cmd, ok, digest])

    while not b.outcome and b.turn < 10:
        if b.active and b.active.is_player:
            bad = dict(kind="play", slot=99, copy="foreign", target=None)
            try:
                b.commit(bad)
            except ValueError:
                add(bad, False, [])
            else:
                raise AssertionError("illegal play succeeded")
        if b.revision == 0 and foes:
            b.reveal(foes[0]["id"], 0)
            add(dict(kind="reveal", id=foes[0]["id"]), True, [])
        cmd = b.recommend()
        add(cmd, True, b.commit(cmd))
    return dict(name=name, party=party, foes=foes, steps=steps)


if __name__ == "__main__":
    print("[\n" + ",\n".join(compact(record(*case)) for case in cases()) + "\n]")
