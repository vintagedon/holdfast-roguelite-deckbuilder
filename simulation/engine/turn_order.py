from __future__ import annotations

import random as _random_module
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from models.modifier import Modifier, STAT_SCALE
from models.enums import Stat, AiHeuristic
from engine.stats import calculate_stat

if TYPE_CHECKING:
    from models.card import Card

CT_THRESHOLD = 100 * STAT_SCALE  # 100000
HAND_SIZE = 5


@dataclass
class CombatEntity:
    id: str
    name: str
    base_stats: dict[Stat, int]
    active_modifiers: list[Modifier] = field(default_factory=list)
    current_hp: int | None = None
    application: int = 0
    hand_slots: list[int] = field(default_factory=list)
    ct: int = 0
    is_player: bool = True
    card_pool: list[str] = field(default_factory=list)
    ai_heuristic: AiHeuristic | None = None
    is_alive: bool = True
    current_energy: int = 0  # refreshed each turn start
    # Deck state (populated by initialize_deck at combat start)
    draw_pile: list[str] = field(default_factory=list)
    hand: list[str] = field(default_factory=list)
    discard_pile: list[str] = field(default_factory=list)


def cost_raw(card: Card) -> int:
    return card.energy_cost * STAT_SCALE


def maximum_hp(entity: CombatEntity) -> int:
    return max(
        STAT_SCALE,
        calculate_stat(entity.base_stats[Stat.HP], entity.active_modifiers, Stat.HP),
    )


def change_hp(entity: CombatEntity, amount: int) -> int:
    before = get_current_stat(entity, Stat.HP)
    entity.current_hp = (
        min(maximum_hp(entity), max(0, before + amount)) if entity.is_alive else 0
    )
    entity.is_alive = entity.current_hp > 0
    return entity.current_hp - before


def replace_modifiers(entity: CombatEntity, modifiers: list[Modifier]):
    old = maximum_hp(entity)
    hp = get_current_stat(entity, Stat.HP)
    entity.active_modifiers = modifiers
    new = maximum_hp(entity)
    entity.current_hp = min(new, max(1, hp * new // old)) if hp else 0


def get_current_stat(entity: CombatEntity, stat: Stat) -> int:
    if stat == Stat.HP:
        if not entity.is_alive:
            return 0
        return maximum_hp(entity) if entity.current_hp is None else entity.current_hp
    return calculate_stat(entity.base_stats[stat], entity.active_modifiers, stat)


def tick_until_next_turn(entities: list[CombatEntity]) -> CombatEntity:
    """
    Advance CT for all living entities until one reaches CT_THRESHOLD.
    Tie-break: highest CT overflow, then highest Speed, then list position.
    """
    living = [e for e in entities if e.is_alive]
    if not living:
        raise ValueError("No living entities to tick")

    # Calculate ticks needed for each entity to reach threshold
    min_ticks = None
    for e in living:
        speed = get_current_stat(e, Stat.Speed)
        if speed <= 0:
            continue
        needed = max(0, CT_THRESHOLD - e.ct)
        ticks = -(-needed // speed) if needed > 0 else 0
        if min_ticks is None or ticks < min_ticks:
            min_ticks = ticks

    if min_ticks is None:
        # All living entities have Speed <= 0 (e.g. everyone stunned simultaneously).
        # Fall back to list-order: pick the first living entity so combat can continue.
        living.sort(key=lambda e: entities.index(e))
        actor = living[0]
        actor.ct = 0
        return actor

    # Advance all living entities
    for e in living:
        speed = get_current_stat(e, Stat.Speed)
        e.ct += min_ticks * speed

    # Find ready entities (CT >= threshold)
    ready = [e for e in living if e.ct >= CT_THRESHOLD]
    if not ready:
        # Should not happen, but guard against zero-speed edge case where no entity reaches threshold.
        ready = living

    # Sort: highest overflow first, then highest speed, then list order
    ready.sort(
        key=lambda e: (-e.ct, -get_current_stat(e, Stat.Speed), entities.index(e))
    )

    actor = ready[0]
    actor.ct -= CT_THRESHOLD
    return actor


def initialize_deck(
    entity: CombatEntity,
    cards_by_id: dict,
    rng: _random_module.Random,
    copies_by_slot=False,
) -> None:
    """Build draw pile from card_pool respecting deck_copies. Shuffle with seeded RNG."""
    if not cards_by_id:
        entity.draw_pile = []
        entity.hand = []
        entity.discard_pile = []
        return
    deck = []
    for card_id in entity.card_pool:
        card = cards_by_id.get(card_id)
        if card:
            copies = getattr(card, "deck_copies", 1)
            for _ in range(copies):
                deck.append(f"{card_id}#{len(deck)}" if copies_by_slot else card_id)
    rng.shuffle(deck)
    entity.draw_pile = deck
    entity.hand = []
    entity.discard_pile = []


def draw_cards(
    entity: CombatEntity, count: int, rng: _random_module.Random
) -> list[str]:
    """Draw `count` cards into hand. Reshuffles discard into draw pile when exhausted."""
    drawn = []
    for _ in range(count):
        if not entity.draw_pile:
            if not entity.discard_pile:
                break  # No cards left anywhere
            entity.draw_pile = list(entity.discard_pile)
            entity.discard_pile = []
            rng.shuffle(entity.draw_pile)
        if entity.draw_pile:
            card_id = entity.draw_pile.pop(0)
            entity.hand.append(card_id)
            drawn.append(card_id)
    return drawn


def discard_hand(entity: CombatEntity) -> None:
    """Move all cards from hand to discard pile."""
    entity.discard_pile.extend(entity.hand)
    entity.hand = []


def discard_card(entity: CombatEntity, card_id: str) -> None:
    """Move a specific card from hand to discard pile after playing it."""
    if card_id in entity.hand:
        entity.hand.remove(card_id)
        entity.discard_pile.append(card_id)
