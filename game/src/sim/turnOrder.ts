import { calculateStat } from "./stats";
import {
  CT_THRESHOLD,
  HAND_SIZE,
  STAT_SCALE,
  type Modifier,
  Stat,
  type Card,
  type CombatEntity,
} from "./types";
import type { SeededRng } from "./rng";

export function createCombatEntity(
  partial: Partial<CombatEntity> & Pick<CombatEntity, "id" | "name" | "base_stats">,
): CombatEntity {
  return {
    active_modifiers: [],
    ct: 0,
    is_player: true,
    card_pool: [],
    ai_heuristic: null,
    is_alive: true,
    current_energy: 0,
    draw_pile: [],
    hand: [],
    discard_pile: [],
    ...partial,
  };
}

export const costRaw = (card: Card): number => card.energy_cost * STAT_SCALE;

export function maximumHp(e: CombatEntity): number {
  return Math.max(STAT_SCALE, calculateStat(e.base_stats.HP, e.active_modifiers, Stat.HP));
}

export function changeHp(e: CombatEntity, amount: number): number {
  const before = getCurrentStat(e, Stat.HP);
  e.current_hp = e.is_alive ? Math.min(maximumHp(e), Math.max(0, before + amount)) : 0;
  e.is_alive = e.current_hp > 0;
  return e.current_hp - before;
}

export function replaceModifiers(e: CombatEntity, mods: Modifier[]) {
  const old = maximumHp(e);
  const hp = getCurrentStat(e, Stat.HP);
  e.active_modifiers = mods;
  const next = maximumHp(e);
  e.current_hp = hp ? Math.min(next, Math.max(1, Math.floor((hp * next) / old))) : 0;
}

export function getCurrentStat(entity: CombatEntity, stat: Stat): number {
  if (stat === Stat.HP) return entity.is_alive ? (entity.current_hp ?? maximumHp(entity)) : 0;
  return calculateStat(entity.base_stats[stat], entity.active_modifiers, stat);
}

export interface Environment {
  id: "environment";
  ct: number;
  remaining: number;
  terms: Modifier[];
}

export function tickUntilNextTurn(entities: CombatEntity[]): CombatEntity;
export function tickUntilNextTurn(
  entities: CombatEntity[],
  environment: Environment | null,
): CombatEntity | Environment;
export function tickUntilNextTurn(entities: CombatEntity[], environment: Environment | null = null) {
  const queue: { actor: CombatEntity | Environment; speed: number }[] = entities
    .filter((e) => e.is_alive)
    .map((actor) => ({ actor, speed: getCurrentStat(actor, Stat.Speed) }));
  if (environment) queue.push({ actor: environment, speed: CT_THRESHOLD });
  if (!queue.length) throw new Error("No living entities to tick");
  const ticks = Math.max(
    0,
    Math.min(...queue.map(({ actor, speed }) => Math.ceil((CT_THRESHOLD - actor.ct) / speed))),
  );
  for (const { actor, speed } of queue) actor.ct += ticks * speed;
  const { actor } = queue.reduce((a, b) =>
    b.actor.ct > a.actor.ct || (b.actor.ct === a.actor.ct && b.actor !== environment && b.speed > a.speed)
      ? b
      : a,
  );
  actor.ct -= CT_THRESHOLD;
  return actor;
}

export function initializeDeck(
  entity: CombatEntity,
  cardsById: Record<string, Card>,
  rng: Pick<SeededRng, "shuffle">,
  copiesBySlot = false,
): void {
  const deck: string[] = [];
  for (const cardId of entity.card_pool) {
    const card = cardsById[cardId];
    if (card) {
      for (let i = 0; i < (card.deck_copies ?? 1); i += 1)
        deck.push(copiesBySlot ? `${cardId}#${deck.length}` : cardId);
    }
  }
  rng.shuffle(deck);
  entity.draw_pile = deck;
  entity.hand = [];
  entity.discard_pile = [];
}

export function drawCards(entity: CombatEntity, count: number, rng: Pick<SeededRng, "shuffle">): string[] {
  const drawn: string[] = [];
  for (let i = 0; i < count; i += 1) {
    if (entity.draw_pile.length === 0) {
      if (entity.discard_pile.length === 0) break;
      entity.draw_pile = [...entity.discard_pile];
      entity.discard_pile = [];
      rng.shuffle(entity.draw_pile);
    }
    const cardId = entity.draw_pile.shift();
    if (cardId === undefined) break;
    entity.hand.push(cardId);
    drawn.push(cardId);
  }
  return drawn;
}

export function discardHand(entity: CombatEntity): void {
  entity.discard_pile.push(...entity.hand);
  entity.hand = [];
}

export function discardCard(entity: CombatEntity, cardId: string): void {
  const index = entity.hand.indexOf(cardId);
  if (index >= 0) {
    entity.hand.splice(index, 1);
    entity.discard_pile.push(cardId);
  }
}

export { HAND_SIZE };
