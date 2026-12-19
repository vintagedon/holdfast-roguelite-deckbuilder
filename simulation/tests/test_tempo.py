import random
import sys
from pathlib import Path
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from campaign.runner import run_campaign
from campaign.loader import load_game_data
from engine.turn_order import CombatEntity, tick_until_next_turn
from engine.actions import grant, start, expire, play_card
from engine.tempo import CONFIG, offset, refresh, stream
from models.enums import Stat, Operation, Target
from models.modifier import Modifier

data = load_game_data()
cards = data.cards_by_id


def actor(name, player=True, speed=100, hp=12, defense=5, pool=None):
    return CombatEntity(
        name,
        name,
        {
            Stat.HP: hp * 1000,
            Stat.Power: 0,
            Stat.Speed: speed * 1000,
            Stat.Defense: defense * 1000,
            Stat.Energy: 3000,
        },
        is_player=player,
        card_pool=pool or [],
    )


@pytest.mark.parametrize("player", [True, False])
def test_refresh_once(player):
    a = actor("a", player)
    for i, (op, n, scope, duration) in enumerate(
        [
            (Operation.FLAT_SUB, 1000, "region", -1),
            (Operation.PCT_SUB, 50, "world", -1),
            (Operation.FLAT_SUB, 2000, "event", 1),
        ]
    ):
        grant(
            a,
            a.active_modifiers,
            Modifier(
                stat=Stat.Energy,
                operation=op,
                value=n,
                duration=duration,
                target=Target.SELF,
            ),
            scope,
            "test",
            i,
            "env",
        )
    assert refresh(a, "floor") == (1000, 1000)
    expire(a, start(a, [], "floor"), [])
    start(a, [], "floor")
    assert a.current_energy == 2000
    play_card(cards["phalanx_01"], a, [a], [a])
    assert not a.current_energy


def test_all_bands_and_ct():
    assert [i + offset(i * 1000) // 1000 for i in range(2, 8)] == [3, 3, 4, 4, 5, 5]
    for lo, hi in CONFIG["bands"].values():
        assert {stream(i, "speed").randint(lo, hi) for i in range(500)} == set(
            range(lo, hi + 1)
        )
    a, b = actor("a"), actor("b")
    a.ct = b.ct = 180000
    assert tick_until_next_turn([a, b]) is a and a.ct == 80000
    b.base_stats[Stat.Speed] = 10000
    assert tick_until_next_turn([a, b]) is b and b.ct == 80000


def test_opening_and_terrain():
    for seed in (1, 557):
        traces = []
        for profile in ("control", "speed", "floor", "energy"):
            trace = []
            run_campaign(seed, data, trace=trace, limit=1, profile=profile)
            traces.append(trace)
        assert all(t[0] == traces[0][0] for t in traces)

        def hands(trace):
            return [
                r
                for r in trace
                if any(
                    e["type"] == "draw" and e["id"].startswith("starter")
                    for e in r.get("events", [])
                )
            ]

        if seed == 557:
            assert not any(len(r["legal"]) > 1 for r in hands(traces[0]))
            assert any(len(r["legal"]) > 1 for r in hands(traces[-1]))


from engine.battle import Battle


def duel(speed=90, enemy="arcane_strike_01", hero="frost_bolt_01"):
    return Battle(
        [actor("a", hp=100, speed=110, pool=[hero])],
        [actor("b", False, speed, 100, pool=[enemy] if enemy else [])],
        cards,
        random.Random(2),
        profile="plans",
    )


def step(b):
    return b.commit(b.recommend())


@pytest.mark.parametrize("speed,ready", [(65, False), (105, True)])
def test_slow_retains_charge(speed, ready):
    b = duel(speed)
    step(b)
    assert b.active.id == "a"
    before = b.entities[1].ct
    cmd = b.plans["b"]["play"]
    step(b)
    assert b.entities[1].ct == before and b.plans["b"]["play"] == cmd
    step(b)
    step(b)
    assert (b.active.id == "b") == ready


def test_reveal_expiry_and_reshuffle():
    b = duel(120)
    plan = b.plans["b"]
    assert (
        "card" not in b.forecasts()[0]
        and b.reveal("b", 0)[0]["card"] == "arcane_strike_01"
    )
    with pytest.raises(ValueError):
        b.reveal("b", 0)
    step(b)
    assert b.forced == plan["play"] and not b.forecasts()
    step(b)
    step(b)
    assert b.plans["b"]["refill"] and not b.plans["b"]["shown"]
    reserved = b.plans["b"]["refill"][:]
    while b.active is None or b.active.id != "b":
        if b.active:
            b.commit({"kind": "end"})
        else:
            step(b)
    assert b.active.hand == reserved


def test_support_pass_cancellation_and_reactive():
    assert duel(enemy=None).forecasts()[0]["category"] == "pass"
    assert duel(enemy="phalanx_01").forecasts()[0]["category"] == "support"
    b = duel(120)
    e = b.entities[1]
    grant(
        e,
        e.active_modifiers,
        Modifier(
            stat=Stat.Energy,
            operation=Operation.FLAT_SUB,
            value=2000,
            duration=1,
            target=Target.SELF,
        ),
        "combat",
        "loss",
        1,
        "a",
    )
    assert b.forecasts()[0]["reason"] == "energy"
    assert any(ev.get("value") == "energy" for ev in step(b))
    assert not b.forced
    b = duel()
    b.entities[1].current_hp = 1
    step(b)
    assert any(e.get("value") == "caster" for e in step(b))
    assert not b.plans
    heroes = [actor("a"), actor("c", hp=40)]
    foes = [actor(n, False, 125, 60, pool=["arcane_strike_01"]) for n in ["x", "y"]]
    b = Battle(heroes, foes, cards, random.Random(3), profile="plans")
    heroes[0].current_hp = 1
    step(b)
    ev = step(b)
    assert b.plans["y"]["broken"] == "target"
    assert any(x.get("value") == "target" for x in ev)
    step(b)
    step(b)
    assert not b.forced and b.recommend()["target"] == "c"


from engine.hazard import forecast
from engine.battle import Environment
from engine.encounters import carry


def puzzle(party, duration=2):
    return Battle(
        party,
        [],
        cards,
        random.Random(4),
        environment=Environment([], duration),
        profile="tempo",
        key="4/region-3/0",
        difficulty=3,
    )


@pytest.mark.parametrize(
    "line,expected",
    [
        ("pass", [0, 0]),
        ("split", [1000, 1000]),
        ("stack", [5000, 0]),
        ("card", [12000, 1000]),
    ],
)
def test_worked_puzzle(line, expected):
    b = puzzle(
        [
            actor("a", pool=["phalanx_01"] if line == "card" else ["arcane_strike_01"]),
            actor("b"),
        ]
    )
    assert [r["loss"] for r in forecast(b)] == [15000, 15000]
    step(b)
    if line == "card":
        b.commit(b.legal()[0])
        assert not any(p["kind"] == "brace" for p in b.legal())
        b.commit(dict(kind="end"))
    elif line == "pass":
        b.commit(dict(kind="end"))
    else:
        b.commit(dict(kind="brace", target="a"))
    step(b)
    if line == "pass":
        b.commit(dict(kind="end"))
    else:
        b.commit(dict(kind="brace", target="a" if line == "stack" else "b"))
    assert [r["after"] for r in forecast(b)] == expected
    assert b.legal() == [dict(kind="impact")]
    step(b)
    assert b.outcome == ("defeat" if not any(expected) else "victory")
    with pytest.raises(ValueError):
        b.commit(dict(kind="impact"))
    if b.outcome == "victory":
        fight = Battle(
            carry(b.entities), [actor("foe", False)], cards, random.Random(3)
        )
        assert [e.current_hp for e in fight.entities[:-1]] == expected
        assert not any(e.active_modifiers for e in fight.entities)


def test_no_retarget_on_tick_and_complete_mitigation():
    a = actor("only", defense=40, pool=["arcane_strike_01"])
    b = puzzle([a], 3)
    step(b)
    assert b.recommend() == dict(kind="end")
    assert forecast(b)[0]["loss"] == 0
    step(b)
    step(b)
    assert b.outcome == "victory"
    for n in (1, 2):
        b = puzzle([actor(str(i)) for i in range(n)], 3)
        e = next(a for a in b.entities if a.id == b.hazard["target"])
        grant(
            e,
            e.active_modifiers,
            Modifier(
                stat=Stat.HP,
                operation=Operation.FLAT_SUB,
                value=12000,
                duration=-1,
                target=Target.SELF,
            ),
            "region",
            "lava",
            0,
            "environment",
        )
        while not b.outcome:
            step(b)
        assert b.outcome == ("defeat" if n == 1 else "victory")
        assert not e.is_alive and not e.hand
        assert all(a.current_hp == 12000 for a in b.entities if a.is_alive)
