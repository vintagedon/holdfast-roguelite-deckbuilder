from __future__ import annotations

import random as _random_module
from copy import deepcopy
from dataclasses import dataclass, field

from engine.actions import grant, hp_event, scoped
from engine.actions import play_card as play_card
from engine.battle import COMBAT_TURN_CAP as COMBAT_TURN_CAP
from engine.battle import Battle, Environment
from engine.turn_order import CombatEntity, get_current_stat, replace_modifiers
from models.enums import Operation, Stat
from models.modifier import STAT_SCALE, Modifier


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
    speed_action_ratios: dict[str, float | None] = field(
        default_factory=dict
    )  # entity_id → turns_taken / avg_enemy_turns

    harm_raw: dict[str, int] = field(default_factory=dict)
    enemy_activations: int = 0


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
    profile="control",
    key="",
    difficulty=1,
) -> CombatResult:
    entities = party + enemies
    if region_modifiers:
        scoped(entities, region_modifiers, "region", "terrain")
    if world_modifiers:
        scoped(entities, world_modifiers, "world", "deck")
    battle = Battle(
        party,
        enemies,
        cards_by_id or {},
        rng or _random_module.Random(0),
        enemy_cards,
        profile=profile,
        key=key,
    )
    return run_battle(battle, player_strategy, observe)


def run_battle(battle, strategy=None, observe=None):
    entities = battle.entities
    turns, dealt, taken, healed = ({e.id: 0 for e in entities} for _ in range(4))
    plays, logs, harm = [], [], {}
    while not battle.outcome:
        cmd = battle.recommend(strategy)
        events = battle.commit(cmd)
        if observe:
            observe(battle, cmd, events)
        payment = None
        damage = healing = 0
        for ev in events:
            kind = ev["type"]
            if kind == "turn" and ev["id"] in turns:
                turns[ev["id"]] += 1
            if kind == "payment":
                payment = ev
            if kind in ("hp", "tick", "pulse"):
                key = f"{kind}/{ev['source']}"
                harm[key] = harm.get(key, 0) + ev["damageRaw"]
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
        e.id: turns[e.id] * len(foes) / sum(foes) if sum(foes) else None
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
        harm,
        sum(foes),
    )


def carry(entities):
    """Remove fight-local grants together before measuring carried wounds."""
    party = []
    for e in deepcopy(entities):
        if e.is_player:
            replace_modifiers(
                e,
                [
                    m
                    for m in e.active_modifiers
                    if getattr(m, "scope", None) not in ("combat", "hazard")
                ],
            )
            e.current_energy = e.ct = 0
            e.hand, e.hand_slots, e.draw_pile, e.discard_pile = [], [], [], []
            party.append(e)
    return party


def resolve_hazard(
    party,
    hazard_modifiers,
    hazard_duration,
    region_modifiers=None,
    world_modifiers=None,
    cards_by_id=None,
    rng=None,
    strategy=None,
    observe=None,
    profile="control",
    key="",
    difficulty=1,
):
    if region_modifiers:
        scoped(party, region_modifiers, "region", "terrain")
    if world_modifiers:
        scoped(party, world_modifiers, "world", "deck")
    battle = Battle(
        party,
        [],
        cards_by_id or {},
        rng or _random_module.Random(0),
        profile=profile,
        key=key,
        difficulty=difficulty,
        environment=Environment(hazard_modifiers, hazard_duration),
    )
    damage = {e.id: 0 for e in party}

    def record(battle, cmd, events):
        for ev in events:
            if ev["type"] in ("tick", "pulse", "hp"):
                damage[ev["id"]] += ev["damageRaw"]
        if observe:
            observe(battle, cmd, events)

    result = run_battle(battle, strategy, record)
    return HazardResult(result.player_won, damage, result.combat_log, carry(party))


def preview_event(payer, choice, origin="event"):
    if not payer.is_alive:
        return None
    e = deepcopy(payer)
    events = []
    for side, terms in [("cost", choice.cost), ("reward", choice.effects)]:
        mods = list(e.active_modifiers)
        price = 0
        for i, m in enumerate(terms):
            if (
                side == "cost"
                and m.stat == Stat.HP
                and m.operation == Operation.FLAT_SUB
            ):
                price += m.value
            else:
                term = grant(e, mods, m, "event", origin + "-" + side, i, e.id)
                events.append(dict(type="grant", id=e.id, term=term.model_dump()))
        replace_modifiers(e, mods)
        if price:
            hp_event(e, -price, events, "hp", origin)
            if not e.is_alive:
                return None
    return e, events


def event_options(party, choices):
    return [
        (i, e.id) for i, c in enumerate(choices) for e in party if preview_event(e, c)
    ] or [(-1, None)]


def resolve_event(party, choices, choice_index, payer_id=None, origin="event"):
    if payer_id is None and len(party) == 1 and choice_index != -1:
        payer_id = party[0].id
    if (choice_index, payer_id) not in event_options(party, choices):
        raise ValueError("invalid event decision")
    if choice_index == -1:
        return EventResult(-1, [], [], ["Left event"], party)
    payer = next(e for e in party if e.id == payer_id)
    choice = choices[choice_index]
    after, events = preview_event(payer, choice, origin)
    payer.__dict__.update(vars(after))
    return EventResult(
        choice_index,
        choice.effects,
        choice.cost,
        [f"Event choice {choice_index} paid by {payer.id}"],
        party,
    )
