import random
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from campaign.loader import load_game_data
from campaign.runner import (
    character_to_combat_entity,
    enemy_data_to_combat_entity,
    apply_card_upgrade,
)
from engine.actions import play_card, targets, start
from engine.battle import Battle
from engine.turn_order import change_hp, maximum_hp, replace_modifiers, get_current_stat
from models.enums import Stat, Target, Operation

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
