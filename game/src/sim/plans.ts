import { expire, playCard, start, targets, type StepEvent } from "./actions";
import { costRaw, drawCards, tickUntilNextTurn } from "./turnOrder";
import { stream } from "./tempo";
import { propose } from "./policy";
import type { Play, CombatStepperState } from "./combatStepper";
import { COMBAT_TURN_CAP, HAND_SIZE, Operation, Target, Stat, type Card, type CombatEntity as Entity } from "./types";

type State = Omit<CombatStepperState, "rng">;
type Cards = Record<string, Card>;
export type Plan = { at: number; refill: string[] | null; play: Play | null; shown: boolean; broken: string | null };
function future(s: State, id: string) {
  const actors = structuredClone(s.entities);
  const order: string[] = [];
  if (s.actor) expire(actors.find(e => e.id === s.actor)!, s.cutoff, []);
  while (order.length < COMBAT_TURN_CAP - s.turn && actors.some(e => e.is_alive && e.id === id)) {
    const e = tickUntilNextTurn(actors);
    const cutoff = start(e, [], s.profile);
    order.push(e.id);
    if (e.id === id) return { actors, e, order };
    expire(e, cutoff, []);
  }
  return { actors, e: null, order };
}

export function deal(e: Entity, p: Plan) {
  if (p.refill) {
    e.draw_pile.push(...p.refill);
    e.discard_pile = [];
  }
  drawCards(e, HAND_SIZE, { shuffle() { throw new Error("Missing reserved refill"); } });
  e.hand_slots = e.hand.map((_, i) => i);
}

export function reserve(s: State, actor: Entity, cards: Cards): Plan {
  const { actors, e, order } = future(s, actor.id);
  const p: Plan = { at: s.turn, refill: null, play: null, shown: false, broken: null };
  if (actor.draw_pile.length < HAND_SIZE && actor.discard_pile.length) {
    p.refill = [...actor.discard_pile];
    stream(s.key!, actor.id, s.turn, "refill").shuffle(p.refill);
  }
  if (!e?.is_alive) return p;
  deal(e, p);
  const card = (copy: string) => cards[copy.split("#")[0]];
  const legal = e.hand.flatMap((copy, slot) => targets(card(copy), e, actors).map(t => ({
    kind: "play" as const, copy, slot, target: t?.id ?? null
  })));
  if (!legal.length) return p;
  const hand = e.hand.filter(c => legal.some(x => x.copy === c)).map(card);
  const allies = actors.filter(a => a.is_alive && !a.is_player);
  const foes = actors.filter(a => a.is_alive && a.is_player);
  const pick = propose(e, hand, allies, foes, s.turn + order.length);
  if (pick) {
    const choices = legal.filter(c => card(c.copy) === pick[0]);
    p.play = [...pick[1], e].map(a => choices.find(x => x.target === a.id)).find(Boolean) ?? choices[0];
  }
  return p;
}

export function reason(e: Entity | null, cmd: Play | null, actors: Entity[], cards: Cards) {
  if (!e?.is_alive) return "caster";
  if (!cmd) return null;
  if (e.hand[cmd.slot] !== cmd.copy) return "copy";
  const card = cards[cmd.copy.split("#")[0]];
  if (e.current_energy < costRaw(card)) return "energy";
  if (!targets(card, e, actors).some(t => (t?.id ?? null) === cmd.target)) return "target";
  return null;
}

function output(ev: StepEvent) {
  if (ev.type === "grant") {
    const { stat, operation, value, duration } = ev.term;
    return { id: ev.id, stat, operation, value, duration };
  }
  if (ev.type === "hp") return { id: ev.id, delta: ev.healingRaw - ev.damageRaw, hp: ev.hpRaw };
  throw new Error("Invalid forecast effect");
}
export interface Forecast {
  actor: string; order: string[]; category: string; sides: string[]; reason?: string;
  card?: string; target?: string | null; effects?: ReturnType<typeof output>[];
}
export function project(s: State, id: string, cards: Cards): Forecast {
  const p = s.plans![id], cmd = p.play;
  const { actors, e, order } = future(s, id);
  if (e?.is_alive) deal(e, p);
  const problem = p.broken ?? reason(e, cmd, actors, cards);
  const result: Forecast = { actor: id, order, category: problem ? "reactive" : "pass", sides: [] };
  if (problem) return { ...result, reason: problem };
  if (!cmd) return result;
  const card = cards[cmd.copy.split("#")[0]];
  result.category = card.effects.some(m => m.stat === Stat.HP && m.operation === Operation.FLAT_SUB) ? "attack" : "support";
  result.sides = [...new Set(card.effects.flatMap(m => m.target === Target.GLOBAL ? ["heroes", "foes"] :
    [Target.ENEMY_SINGLE, Target.ENEMY_ALL].includes(m.target) ? ["heroes"] : ["foes"]))].sort();
  if (p.shown) {
    const events = playCard(card, e!, actors.filter(a => a.id === cmd.target), actors);
    return { ...result, card: card.id, target: cmd.target, effects: events.filter(ev => ev.type === "hp" || ev.type === "grant").map(output) };
  }
  return result;
}
