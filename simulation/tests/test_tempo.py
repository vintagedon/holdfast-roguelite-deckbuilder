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
