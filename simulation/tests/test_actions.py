import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from campaign.loader import load_game_data
from campaign.runner import (
    apply_card_upgrade,
    character_to_combat_entity,
    enemy_data_to_combat_entity,
)
from engine.actions import play_card, start, targets
from engine.battle import Battle
from engine.turn_order import change_hp, get_current_stat, maximum_hp, replace_modifiers
from models.enums import Operation, Stat, Target

data = load_game_data()
cards = data.cards_by_id


def pair():
    a = character_to_combat_entity(data.characters[0], [], [])
    a.current_energy = 3000
    a.card_pool = list(cards)[:15]
    return a, enemy_data_to_combat_entity(data.enemies_by_id["scavenger_patrol"], 1)


def test_cost_scale_and_current_pools():
    a, b = pair()
    strike = cards["arcane_strike_01"]
    focus = cards["deep_focus_01"]
    for raw in (0, 1999, 2000, 3000):
        a.current_energy = raw
        assert bool(targets(strike, a, [a, b])) == (raw >= 2000)
        assert bool(targets(focus, a, [a, b])) == (raw >= 1000)
    play_card(focus, a, [], [a, b])
    assert a.current_energy == 3000
    play_card(strike, a, [b], [a, b])
    assert a.current_energy == 1000 and not targets(strike, a, [a, b])
    play_card(focus, a, [], [a, b])
    assert a.current_energy == 1000
    start(a, [])
    assert a.current_energy == a.base_stats[Stat.Energy] == 3000
    change_hp(a, -18000)
    assert (a.current_hp, maximum_hp(a)) == (122000, 140000)
    change_hp(a, 28000)
    assert a.current_hp == 140000
    a.base_stats[Stat.HP] = 100000
    a.current_hp = 60000
    shrink = [
        strike.effects[0].model_copy(update=dict(operation=Operation.PCT_SUB, value=20))
    ]
    replace_modifiers(a, shrink)
    assert {get_current_stat(a, Stat.HP) for _ in range(500)} == {48000}
    replace_modifiers(a, [])
    assert a.current_hp == 60000
    replace_modifiers(a, shrink)
    change_hp(a, -8000)
    replace_modifiers(a, [])
    assert a.current_hp == 50000


def test_catalogue_and_mirrors():
    a, b = pair()
    count = 0
    for card in cards.values():
        tree = data.upgrade_trees.get(card.id, {})
        for branch in [None, *tree]:
            variant = card
            path = []
            while branch:
                path.append(branch)
                branch = tree[branch].prerequisite
            for key in reversed(path):
                variant = apply_card_upgrade(variant, key, data.upgrade_trees)
            for caster in (a, b):
                caster.current_energy = 100000
                picks = targets(variant, caster, [a, b])
                assert picks
                for effect in variant.effects:
                    if effect.target == Target.ALLY_SINGLE:
                        assert picks == [caster]
                    if effect.target == Target.ENEMY_SINGLE:
                        assert picks == [b if caster is a else a]
            count += 1
    assert count == 111
    drain = cards["drain_life_01"]
    change_hp(a, -30000)
    play_card(drain, a, [b], [a, b])
    assert a.current_hp > 110000 and b.current_hp < 60000
    conflict = drain.model_copy(
        update=dict(effects=drain.effects + cards["cleanse_01"].effects)
    )
    assert not targets(conflict, a, [a, b])


def test_seed_42_live_deal_and_reshuffle():
    a, b = pair()
    battle = Battle([a], [b], cards, random.Random(42))
    assert not a.hand and a.draw_pile[0] == "frost_bolt_01#18"
    first = battle.rng.getstate()
    for i in range(30):
        cmd = battle.legal()[-1]
        battle.commit(cmd)
        if i == 0:
            assert a.hand == [
                "frost_bolt_01#18",
                "acid_flask_01#16",
                "phalanx_01#10",
                "stone_wall_01#21",
                "drain_life_01#27",
            ]
    assert (
        battle.rng.getstate() != first
        and len(set(a.hand + a.draw_pile + a.discard_pile)) == 28
    )


def test_no_raw_energy_comparison():
    import re

    root = Path(__file__).resolve().parents[2]
    for folder in (
        "simulation/engine",
        "simulation/agents",
        "simulation/campaign",
        "game/src/sim",
    ):
        for p in (root / folder).iterdir():
            if p.suffix in (".py", ".ts"):
                for line in p.read_text().splitlines():
                    if "current_energy" in line:
                        assert not re.search(
                            r"energy_cost\s*[<>]|[<>\-]=?\s*\w+\.energy_cost", line
                        ), line


def test_generated_instances_are_unique_even_with_repeated_names():
    from campaign.runner import run_campaign

    for seed in [2244, 3126, *range(1, 501)]:
        result = run_campaign(seed, data, limit=0)
        assert len(set(result.starting_roster_ids)) == 2
        assert result.region_difficulties == {f"region-{i}": i for i in range(1, 7)}


def test_single_and_automatic_effects_are_mirrored_and_stay_distinct():
    import copy

    for card_id in ["phalanx_01", "stone_wall_01"]:
        card = apply_card_upgrade(cards[card_id], "1A", data.upgrade_trees)
        card = apply_card_upgrade(card, "2A_from_1A", data.upgrade_trees)
        for player in [True, False]:
            a, b = pair()
            a.is_player = player
            b.is_player = not player
            a.current_energy = 10000
            ally = copy.deepcopy(a)
            ally.id = "second"
            entities = [a, ally, b]
            assert targets(card, a, entities) == [a, ally]
            play_card(card, a, [ally], entities)
            for actor in entities:
                grants = [m for m in actor.active_modifiers if m.scope == "combat"]
                if actor is b:
                    assert len(grants) == int(card_id == "stone_wall_01")
                else:
                    assert len(grants) == 1 + int(actor is ally) + int(
                        card_id == "phalanx_01"
                    )
                assert len({m.family for m in grants}) == len(grants)


def test_empty_turns_timeout_without_creating_another_activation():
    import pytest

    a, b = pair()
    a.card_pool = b.card_pool = []
    battle = Battle([a], [b], cards, random.Random(0))
    while not battle.outcome:
        battle.commit(battle.legal()[0])
    assert battle.turn == 200 and battle.outcome == "timeout"
    before = battle.rng.getstate(), battle.revision
    with pytest.raises(ValueError):
        battle.commit({"kind": "advance"})
    assert (battle.rng.getstate(), battle.revision) == before


def test_direct_plus_area_uses_earlier_shred_and_never_hits_dead_twice():
    from copy import deepcopy

    a, b = pair()
    c = deepcopy(b)
    c.id = "another"
    for e in (b, c):
        e.base_stats[Stat.Defense] = 12000
    card = cards["arcane_strike_01"]
    for key in ("1A", "2A_from_1A", "3A_from_2A"):
        card = apply_card_upgrade(card, key, data.upgrade_trees)
    events = play_card(card, a, [b], [a, b, c])
    assert [(e["id"], e["damageRaw"]) for e in events if e["type"] == "hp"] == [
        (b.id, 15000),
        (b.id, 11000),
        (c.id, 8000),
    ]


def test_support_targets_injured_ally_not_healthy_caster_or_enemy():
    from agents.heuristics import AggressiveAI, BalancedAI, DefensiveAI
    a, b = pair()
    wounded, _ = pair()
    wounded.id = "ally"
    change_hp(wounded, -50000)
    for policy in (AggressiveAI(), BalancedAI(), DefensiveAI()):
        assert policy.select_card(a, [cards["phalanx_01"]], [a, wounded], [b])[1] == [wounded]


def test_burn_credit_and_zero_opportunity():
    from engine.encounters import resolve_combat
    a,b=pair()
    a.card_pool=["immolate_01"]
    b.card_pool=[]
    b.current_hp=4000
    result=resolve_combat([a],[b],cards)
    assert any(key.startswith("tick/combat/immolate_01/") and v==4000 for key,v in result.harm_raw.items())
    assert not result.damage_dealt[a.id]  # direct only
    a,b=pair()
    b.current_hp=310
    a.card_pool=["arcane_strike_01"]
    a.base_stats[Stat.Speed]=200000
    result=resolve_combat([a],[b],cards)
    assert result.harm_raw["hp/arcane_strike_01"]==310
    assert not result.enemy_activations and result.speed_action_ratios[a.id] is None
