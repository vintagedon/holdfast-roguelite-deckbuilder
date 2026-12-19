import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pytest
from campaign.loader import load_game_data
from campaign.runner import character_to_combat_entity, enemy_data_to_combat_entity
from engine.actions import expire, grant, play_card, scoped, start, targets
from engine.battle import Battle, Environment
from engine.encounters import carry, event_options, resolve_event
from engine.turn_order import get_current_stat, maximum_hp, replace_modifiers
from models.campaign import EventChoice
from models.enums import Operation, Stacking, Stat, Target

data = load_game_data()
cards = data.cards_by_id


def pair():
    a = character_to_combat_entity(data.characters[0], [], [])
    b = enemy_data_to_combat_entity(data.enemies_by_id["scavenger_patrol"], 1)
    a.current_energy = b.current_energy = 20000
    return a, b


def term(**changes):
    return cards["immolate_01"].effects[0].model_copy(update=changes)


def tick(e):
    events = []
    cutoff = start(e, events)
    expire(e, cutoff, events)
    return events


def test_last_tick_precedes_expiry_and_death_precedes_draw():
    a, b = pair()
    play_card(cards["immolate_01"], a, [b], [a, b])
    assert get_current_stat(b, Stat.HP) == 60000
    for hp in (56000, 52000, 48000, 48000):
        tick(b)
        assert b.current_hp == hp
    b.current_hp = 4000
    play_card(cards["immolate_01"], a, [b], [a, b])
    b.base_stats[Stat.Speed] = 200000
    fight = Battle([a], [b], cards, random.Random(1))
    events = fight.commit(fight.legal()[0])
    assert [e["type"] for e in events] == ["turn", "tick", "death", "outcome", "phase"]
    assert not b.hand and b.current_energy == 0 and not fight.legal()


def test_cleanse_and_family_lifetimes():
    a, b = pair()
    burn = term(target=Target.ALLY_ALL)
    for scope in ("region", "event"):
        scoped([a], [burn.model_copy(update=dict(stat=Stat.Power))], scope, "rule")
    play_card(cards["immolate_01"], b, [a], [a, b])
    for _ in range(2):
        play_card(cards["adrenaline_01"], a, [a], [a, b])
    play_card(cards["cleanse_01"], a, [a], [a, b])
    assert [m.scope for m in a.active_modifiers] == [
        "trait",
        "region",
        "event",
        "combat",
    ]
    assert a.active_modifiers[-1].stat == Stat.Speed
    mods = []
    for amount, duration in [(2000, 2), (8000, 1)]:
        grant(
            a,
            mods,
            term(
                stat=Stat.Power,
                operation=Operation.FLAT_ADD,
                value=amount,
                duration=duration,
                stacking=Stacking.max,
            ),
            "combat",
            "max",
            1,
            a.id,
        )
    replace_modifiers(a, mods)
    assert get_current_stat(a, Stat.Power) == 20000
    tick(a)
    assert get_current_stat(a, Stat.Power) == 14000
    tick(a)
    assert get_current_stat(a, Stat.Power) == 12000


def test_own_cast_does_not_expire_and_miasma_stops_at_exit():
    a, b = pair()
    cutoff = start(a, [])
    play_card(cards["phalanx_01"], a, [a], [a, b])
    expire(a, cutoff, [])
    assert a.active_modifiers[-1].duration == 2
    tick(a)
    assert a.active_modifiers[-1].duration == 1
    tick(a)
    assert not any(m.scope == "combat" for m in a.active_modifiers)
    play_card(next(c for c in cards.values() if "miasma" in c.id), a, [], [a, b])
    tick(a)
    tick(a)
    assert a.current_hp == maximum_hp(a) - 4000
    survivor = carry([a])[0]
    tick(survivor)
    assert survivor.current_hp == a.current_hp


def test_costs_are_combined_before_rewards_and_leave_is_explicit():
    a, b = pair()
    b.is_player = True
    price = term(value=4000, target=Target.SELF)
    choice = EventChoice(
        description="trade",
        cost=[price, price],
        effects=[term(operation=Operation.FLAT_ADD, value=10000, target=Target.SELF)],
    )
    a.current_hp = 8000
    b.is_alive = False
    assert event_options([a, b], [choice]) == [(-1, None)]
    for index, payer in [(0, a.id), (0, b.id), (5, a.id)]:
        with pytest.raises(ValueError):
            resolve_event([a, b], [choice], index, payer)
    assert a.current_hp == 8000 and not b.is_alive
    resolve_event([a, b], [choice], -1)
    a.current_hp = 8001
    with pytest.raises(ValueError):
        resolve_event([a, b], [choice], -1)
    resolve_event([a, b], [choice], 0, a.id)
    assert a.current_hp == 1
    tick(a)
    assert a.current_hp == 10001


def test_hazard_defense_changes_last_pulse_and_cannot_hit_clock():
    for defend in [False, True]:
        a, _ = pair()
        a.base_stats[Stat.Speed] = 100000
        a.current_hp = 20000
        a.card_pool = ["phalanx_01", "arcane_strike_01"]
        clock = Environment([term(value=33000)], 2)
        battle = Battle([a], [], cards, random.Random(42), environment=clock)
        while not battle.outcome:
            actions = battle.legal()
            assert not any("arcane" in x.get("copy", "") for x in actions)
            battle.commit(actions[0 if defend else -1])
        assert clock.remaining == 0
        assert a.is_alive == defend


@pytest.mark.parametrize("stat", list(Stat))
@pytest.mark.parametrize("op", [Operation.FLAT_SUB, Operation.PCT_SUB])
def test_hazard_stats_refresh_without_stacking(stat, op):
    a, _ = pair()
    m = term(
        stat=stat,
        operation=op,
        value=1000 if op == Operation.FLAT_SUB else 20,
        duration=-1,
    )
    battle = Battle([a], [], cards, random.Random(1), environment=Environment([m], 3))
    while not battle.outcome:
        battle.commit(battle.legal()[-1])
    direct = stat == Stat.HP and op == Operation.FLAT_SUB
    assert sum(x.scope == "hazard" for x in a.active_modifiers) == int(not direct)
    assert maximum_hp(carry([a])[0]) == 140000
    assert carry([a])[0].current_hp == 140000


def test_equal_terrain_terms_carry_without_multiplication_or_resurrection():
    a, b = pair()
    b.is_player = True
    b.is_alive = False
    a.current_hp = 1000
    bonus = term(
        stat=Stat.Power,
        operation=Operation.FLAT_ADD,
        value=1000,
        target=Target.ALLY_ALL,
        duration=-1,
    )
    scoped(
        [a, b],
        [bonus, bonus, bonus.model_copy(update=dict(target=Target.ENEMY_ALL))],
        "region",
        "region-1",
    )
    for _ in range(3):
        battle = Battle(
            [a, b], [], cards, random.Random(0), environment=Environment([], 2)
        )
        while not battle.outcome:
            battle.commit(battle.legal()[-1])
        a, b = carry(battle.entities)
        assert a.current_hp == 1000 and not b.is_alive and b.current_hp == 0
        assert get_current_stat(a, Stat.Power) == 14000
        assert not a.ct and not a.current_energy and not a.draw_pile


def test_last_action_and_mixed_kill():
    a, b = pair()
    b.current_hp = 1000
    a.card_pool = ["arcane_strike_01"]
    hit = cards[a.card_pool[0]]
    mixed = hit.model_copy(
        update=dict(
            effects=hit.effects
            + [
                term(operation=Operation.FLAT_ADD, duration=0),
                term(target=Target.ENEMY_ALL),
            ]
        )
    )
    assert targets(mixed, a, [a, b]) == [b]
    battle = Battle([a], [b], {mixed.id: mixed}, random.Random(42))
    battle.turn = 199
    battle.commit(battle.legal()[0])
    battle.commit(battle.legal()[0])
    assert battle.outcome == "victory" and b.current_hp == 0 and not b.active_modifiers
