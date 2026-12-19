from __future__ import annotations

import random as _random_module
from dataclasses import dataclass, field

from models.modifier import Modifier, STAT_SCALE
from models.enums import Stat, Operation, Target
from models.card import Card
from models.campaign import EventChoice
from engine.turn_order import CombatEntity, get_current_stat
from engine.actions import play_card, scoped
from engine.battle import Battle, COMBAT_TURN_CAP
from engine.stats import apply_stacking


@dataclass
class CardPlayRecord:
    turn_number: int
    caster_id: str
    card_id: str
    energy_cost: int
    targets: list[str]  # target entity IDs
    damage_total: (
        int  # total damage dealt by this play (sum across targets, display scale)
    )
    healing_total: int  # total healing from this play (display scale)


@dataclass
class CombatResult:
    player_won: bool
    turns_taken: int
    survivors: list[str]
    combat_log: list[str]
    final_state: list[CombatEntity]
    # New telemetry fields
    card_plays: list[CardPlayRecord] = field(default_factory=list)
    entity_turns: dict[str, int] = field(default_factory=dict)  # entity_id → turn count
    damage_dealt: dict[str, int] = field(
        default_factory=dict
    )  # entity_id → total damage dealt
    damage_taken: dict[str, int] = field(
        default_factory=dict
    )  # entity_id → total damage taken
    healing_done: dict[str, int] = field(
        default_factory=dict
    )  # entity_id → total healing done
    final_hp: dict[str, int] = field(
        default_factory=dict
    )  # entity_id → HP at combat end
    hit_turn_cap: bool = False  # did this combat reach 200 turns?
    speed_action_ratios: dict[str, float] = field(
        default_factory=dict
    )  # entity_id → turns_taken / avg_enemy_turns


@dataclass
class HazardResult:
    survived: bool
    damage_taken: dict[str, int]
    combat_log: list[str]
    final_state: list[CombatEntity]


@dataclass
class EventResult:
    choice_index: int
    effects_applied: list[Modifier]
    costs_applied: list[Modifier]
    combat_log: list[str]
    final_state: list[CombatEntity]


def resolve_combat(
    party,
    enemies,
    cards_by_id=None,
    region_modifiers=None,
    world_modifiers=None,
    player_strategy=None,
    rng=None,
    enemy_cards=None,
    observe=None,
) -> CombatResult:
    entities = party + enemies
    if region_modifiers:
        scoped(entities, region_modifiers, "region", "terrain")
    if world_modifiers:
        scoped(entities, world_modifiers, "world", "deck")
    battle = Battle(
        party, enemies, cards_by_id or {}, rng or _random_module.Random(0), enemy_cards
    )
    return run_battle(battle, player_strategy, observe)


def run_battle(battle, strategy=None, observe=None):
    entities = battle.entities
    turns, dealt, taken, healed = ({e.id: 0 for e in entities} for _ in range(4))
    plays, logs = [], []
    while not battle.outcome:
        cmd = battle.recommend(strategy)
        events = battle.commit(cmd)
        if observe:
            observe(battle, cmd, events)
        payment = None
        damage = healing = 0
        for ev in events:
            kind = ev["type"]
            if kind == "turn":
                turns[ev["id"]] += 1
            if kind == "payment":
                payment = ev
            if kind in ("hp", "tick", "pulse"):
                taken[ev["id"]] += ev["damageDisplay"]
                damage += ev["damageDisplay"]
                healing += ev["healingDisplay"]
            if kind in ("payment", "death", "outcome"):
                logs.append(str(ev))
        if payment:
            p = payment
            dealt[p["id"]] += damage
            healed[p["id"]] += healing
            plays.append(
                CardPlayRecord(
                    battle.turn,
                    p["id"],
                    p["card"],
                    p["costDisplay"],
                    [p["target"]] if p["target"] else [],
                    damage,
                    healing,
                )
            )
    foes = [turns[e.id] for e in entities if not e.is_player]
    ratios = {
        e.id: turns[e.id] * len(foes) / sum(foes) if sum(foes) else 0
        for e in entities
        if e.is_player
    }
    return CombatResult(
        battle.outcome == "victory",
        battle.turn,
        [e.id for e in entities if e.is_player and e.is_alive],
        logs,
        entities,
        plays,
        turns,
        dealt,
        taken,
        healed,
        {e.id: get_current_stat(e, Stat.HP) // STAT_SCALE for e in entities},
        battle.outcome == "timeout",
        ratios,
    )


def resolve_hazard(
    party: list[CombatEntity],
    hazard_modifiers: list[Modifier],
    hazard_duration: int,
    region_modifiers: list[Modifier] | None = None,
    world_modifiers: list[Modifier] | None = None,
) -> HazardResult:
    """Execute a hazard encounter."""
    logs = []
    damage_taken: dict[str, int] = {e.id: 0 for e in party}

    # Apply region/world modifiers
    for mod in (region_modifiers or []) + (world_modifiers or []):
        for e in party:
            e.active_modifiers = apply_stacking(e.active_modifiers + [mod])

    # Apply hazard for duration turns
    for turn in range(hazard_duration):
        for e in party:
            if not e.is_alive:
                continue
            for mod in hazard_modifiers:
                if mod.stat == Stat.HP and mod.operation == Operation.FLAT_SUB:
                    defense = get_current_stat(e, Stat.Defense)
                    damage = max(0, mod.value - defense)
                    e.base_stats[Stat.HP] -= damage
                    damage_taken[e.id] += damage
                    if e.base_stats[Stat.HP] <= 0:
                        e.is_alive = False
                        logs.append(f"{e.name} died to hazard")

    survived = any(e.is_alive for e in party)
    return HazardResult(
        survived=survived,
        damage_taken=damage_taken,
        combat_log=logs,
        final_state=party,
    )


def resolve_event(
    party: list[CombatEntity],
    choices: list[EventChoice],
    choice_index: int,
    region_modifiers: list[Modifier] | None = None,
    world_modifiers: list[Modifier] | None = None,
) -> EventResult:
    """Execute an event encounter."""
    logs = []
    choice = choices[choice_index]

    effects_applied = []
    costs_applied = []

    # Apply choice effects to party
    for mod in choice.effects:
        for e in party:
            e.active_modifiers = apply_stacking(e.active_modifiers + [mod])
        effects_applied.append(mod)

    # Apply costs to party
    for mod in choice.cost:
        if mod.stat == Stat.HP and mod.operation == Operation.FLAT_SUB:
            # Event costs bypass Defense intentionally — narrative events are not combat
            for e in party:
                e.base_stats[Stat.HP] -= mod.value
        else:
            for e in party:
                e.active_modifiers = apply_stacking(e.active_modifiers + [mod])
        costs_applied.append(mod)

    logs.append(f"Event choice {choice_index} applied: {choice.description}")

    return EventResult(
        choice_index=choice_index,
        effects_applied=effects_applied,
        costs_applied=costs_applied,
        combat_log=logs,
        final_state=party,
    )
