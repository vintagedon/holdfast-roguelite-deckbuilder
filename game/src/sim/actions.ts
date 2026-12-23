import { refresh, type Profile } from "./tempo";
import { applyStacking, calculateStat } from "./stats";
import { changeHp, costRaw, getCurrentStat, replaceModifiers } from "./turnOrder";
import {
  Operation as Op,
  STAT_SCALE,
  Stat,
  Target,
  type Card,
  type CombatEntity as Entity,
  type Modifier,
} from "./types";

export type StepEvent =
  | {type:"intent"; id:string; value:string}
  | {
      type: "payment";
      id: string;
      card: string;
      tier: number;
      target: string | null;
      costDisplay: number;
      paidRaw: number;
      paidDisplay: number;
    }
  | {
      type: "hp" | "tick" | "pulse";
      id: string;
      source: string;
      damageRaw: number;
      damageDisplay: number;
      healingRaw: number;
      healingDisplay: number;
      hpRaw: number;
      hpDisplay: number;
    }
  | { type: "death" | "turn"; id: string }
  | { type: "grant"; id: string; term: Modifier }
  | { type: "energy"; id: string; raw: number }
  | { type: "expire" | "cleanse"; id: string; sequence: number }
  | { type: "draw" | "discard"; id: string; copies: string[] }
  | { type: "phase" | "outcome" | "world"; value: string };

export function grant(
  e: Entity,
  mods: Modifier[],
  term: Modifier,
  scope: NonNullable<Modifier["scope"]>,
  origin: string,
  slot: number,
  source: string,
) {
  const family = [scope, origin, slot, source, e.id].join("/");
  const periodic =
    ["combat", "region", "event"].includes(scope) &&
    term.stat === Stat.HP &&
    [Op.FLAT_ADD, Op.FLAT_SUB].includes(term.operation);
  const sequence = (e.application = (e.application ?? 0) + 1);
  const m = { ...term, family, scope, sequence, periodic };
  if (term.stacking === "replace" || scope === "hazard") {
    for (let i = mods.length - 1; i >= 0; i--) if (mods[i].family === family) mods.splice(i, 1);
  }
  mods.push(m);
  return m;
}

export function scoped(
  entities: Entity[],
  terms: Modifier[],
  scope: NonNullable<Modifier["scope"]>,
  origin: string,
  source = "environment",
) {
  for (const e of entities) {
    const mods = [...e.active_modifiers];
    terms.forEach((term, i) => {
      if (
        term.target === Target.GLOBAL ||
        ![Target.ENEMY_ALL, Target.ENEMY_SINGLE].includes(term.target) === e.is_player
      )
        grant(e, mods, term, scope, origin, i, source);
    });
    replaceModifiers(e, mods);
  }
}

/** Null means automatic. Empty means no legal play. */
export function targets(card: Card, caster: Entity, entities: Entity[]): (Entity | null)[] {
  if (
    !caster.is_alive ||
    costRaw(card) > caster.current_energy ||
    !card.effects.length ||
    !entities.includes(caster)
  )
    return [];
  const kinds = new Set(card.effects.map((m) => m.target));
  const ally = kinds.has(Target.ALLY_SINGLE),
    enemy = kinds.has(Target.ENEMY_SINGLE);
  if (ally && enemy) return [];
  if (
    card.effects.some(
      (m) =>
        !m.duration &&
        !(
          (m.stat === Stat.HP && [Op.FLAT_ADD, Op.FLAT_SUB].includes(m.operation)) ||
          (m.stat === Stat.Energy && m.operation === Op.FLAT_ADD)
        ),
    )
  )
    return [];
  if (kinds.has(Target.ENEMY_ALL) && !entities.some((e) => e.is_alive && e.is_player !== caster.is_player))
    return [];
  return ally || enemy
    ? entities.filter((e) => e.is_alive && (e.is_player === caster.is_player) === ally)
    : [null];
}

export function hpEvent(
  e: Entity,
  amount: number,
  events: StepEvent[],
  type: "hp" | "tick" | "pulse",
  source: string,
) {
  const delta = changeHp(e, amount);
  const damageRaw = Math.max(0, -delta),
    healingRaw = Math.max(0, delta);
  events.push({
    type,
    id: e.id,
    source,
    damageRaw,
    healingRaw,
    damageDisplay: Math.floor(damageRaw / STAT_SCALE),
    healingDisplay: Math.floor(healingRaw / STAT_SCALE),
    hpRaw: e.current_hp!,
    hpDisplay: Math.floor(e.current_hp! / STAT_SCALE),
  });
  if (!e.is_alive) events.push({ type: "death", id: e.id });
}

export function playCard(card: Card, caster: Entity, picks: Entity[], entities: Entity[]): StepEvent[] {
  const pick = picks[0] ?? null;
  if (picks.length !== Number(!!pick) || !targets(card, caster, entities).includes(pick))
    throw new Error("illegal play");
  caster.current_energy -= costRaw(card);
  const events: StepEvent[] = [
    {
      type: "payment",
      id: caster.id,
      card: card.id,
      tier: card.upgrade_tier,
      target: pick?.id ?? null,
      costDisplay: card.energy_cost,
      paidRaw: costRaw(card),
      paidDisplay: card.energy_cost,
    },
  ];
  const power = getCurrentStat(caster, Stat.Power);
  const pending = new Map<Entity, Modifier[]>();
  card.effects.forEach((m, i) => {
    const recipients =
      m.target === Target.SELF
        ? [caster]
        : [Target.ALLY_SINGLE, Target.ENEMY_SINGLE].includes(m.target)
          ? [pick!]
          : entities.filter(
              (e) =>
                m.target === Target.GLOBAL ||
                (e.is_player === caster.is_player) === (m.target === Target.ALLY_ALL),
            );
    for (const e of recipients) {
      if (!e.is_alive) continue;
      const mods = pending.get(e) ?? [...e.active_modifiers];
      pending.set(e, mods);
      if (m.duration) {
        const term = grant(e, mods, m, "combat", card.id, i, caster.id);
        events.push({ type: "grant", id: e.id, term });
      } else if (m.stat === Stat.Energy) {
        e.current_energy += m.value;
        events.push({ type: "energy", id: e.id, raw: m.value });
      } else {
        const amount =
          m.operation === Op.FLAT_ADD
            ? m.value
            : -Math.max(0, m.value + power - calculateStat(e.base_stats.Defense, mods, Stat.Defense));
        hpEvent(e, amount, events, "hp", card.id);
        if (m.tags.includes("cleanse"))
          for (const x of [...mods]) {
            if (x.scope === "combat" && x.duration > 0 && [Op.FLAT_SUB, Op.PCT_SUB].includes(x.operation)) {
              events.push({ type: "cleanse", id: e.id, sequence: x.sequence! });
              mods.splice(mods.indexOf(x), 1);
            }
          }
      }
    }
  });
  pending.forEach((mods, e) => replaceModifiers(e, mods));
  return structuredClone(events);
}

export function start(e: Entity, events: StepEvent[], profile:Profile="control") {
  const eligible = applyStacking(e.active_modifiers);
  for (const m of e.active_modifiers) {
    if (e.is_alive && m.periodic && eligible.includes(m))
      hpEvent(e, m.operation === Op.FLAT_ADD ? m.value : -m.value, events, "tick", m.family!);
  }
  if (e.is_alive) e.current_energy = refresh(e,profile);
  return e.application ?? 0;
}

export function expire(e: Entity, cutoff: number, events: StepEvent[]) {
  replaceModifiers(
    e,
    e.active_modifiers.flatMap((m) => {
      if (m.duration <= 0 || (m.sequence ?? 0) > cutoff) return [m];
      if (m.duration > 1) return [{ ...m, duration: m.duration - 1 }];
      events.push({ type: "expire", id: e.id, sequence: m.sequence ?? 0 });
      return [];
    }),
  );
}
