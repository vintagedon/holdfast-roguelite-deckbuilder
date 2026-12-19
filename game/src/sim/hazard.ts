import { config, stream } from "./tempo";
import { grant, expire, hpEvent, start, playCard, type StepEvent } from "./actions";
import { getCurrentStat, type Environment } from "./turnOrder";
import { Stat, Target, Stacking, Operation, type CombatEntity as Entity, type Card } from "./types";
import type { CombatStepperState, Decision } from "./combatStepper";
type State = Omit<CombatStepperState, "rng">;
const rules = config.hazard;

export function setup(key: string, level: number, env: Environment, actors: Entity[]) {
  const pattern = env.remaining % 2 ? "focused" : "spread";
  const queue = actors.filter(a => a.is_alive).map(a => a.id);
  env.terms = [];
  env.remaining = 1;
  return {
    pattern, queue, played: false, hit: (rules[pattern] + rules.perLevel * level) * 1000,
    target: pattern === "focused" && queue.length ? stream(key, "hazard").choice(queue) : null
  };
}

export function brace(caster: Entity, target: Entity, events: StepEvent[]) {
  const term = grant(target, target.active_modifiers, {
    stat: Stat.Defense, operation: Operation.FLAT_ADD, value: rules.brace * 1000, duration: -1,
    target: Target.ALLY_SINGLE, tags: [], stacking: Stacking.replace
  }, "hazard", "brace", 0, caster.id);
  events.push({ type: "grant", id: target.id, term });
}

export function forecast(s: State, cards: Record<string, Card>, cmd?: Decision) {
  const h = s.hazard!;
  const actors = structuredClone(s.entities);
  const find = (id: string) => actors.find(a => a.id === id)!;
  if (s.actor) {
    const e = find(s.actor);
    if (cmd?.kind === "brace") brace(e, find(cmd.target), []);
    if (cmd?.kind === "play") playCard(cards[cmd.copy.split("#")[0]], e, actors.filter(a => a.id === cmd.target), actors);
    expire(e, s.cutoff, []);
  }
  for (const id of h.queue) {
    const a = find(id);
    if (a.is_alive) expire(a, start(a, [], s.profile), []);
  }
  return actors.map(a => {
    const hp = getCurrentStat(a, Stat.HP), defense = getCurrentStat(a, Stat.Defense);
    const hit = a.is_alive && s.environment!.remaining && (!h.target || h.target === a.id) ? h.hit : 0;
    const loss = Math.max(0, hit - defense);
    return { id: a.id, hp, hit, defense, loss, after: Math.max(0, hp - loss) };
  });
}

export function impact(s: State, cards: Record<string, Card>, events: StepEvent[]) {
  forecast(s, cards).forEach((r, i) => {
    if (r.hit) hpEvent(s.entities[i], -r.loss, events, "pulse", "environment");
  });
  s.environment!.remaining = 0;
}

export function best(s: State, cards: Record<string, Card>, legal: Decision[]) {
  return [legal.at(-1)!, ...legal.slice(0, -1)].map(cmd => {
    const rows = forecast(s, cards, cmd);
    return {
      cmd, living: rows.filter(r => r.after > 0).length, hp: rows.reduce((n, r) => n + r.after, 0),
      cost: cmd.kind === "play" ? cards[cmd.copy.split("#")[0]].energy_cost : 0
    };
  }).sort((a, b) => b.living - a.living || b.hp - a.hp || a.cost - b.cost)[0].cmd;
}
