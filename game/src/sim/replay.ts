/** Compare JSON records in decision order. Object field order is immaterial. */
export function compareTrace(expected: unknown[], observed: unknown[]): void {
  function visit(a: unknown, b: unknown, decision: number, path: string): void {
    if (a === b) return;
    if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        visit(Reflect.get(a, key), Reflect.get(b, key), decision, path + "." + key);
      }
      return;
    }
    throw new Error(
      `decision ${decision} ${path}: expected ${JSON.stringify(a)}, observed ${JSON.stringify(b)}`,
    );
  }
  for (let i = 0; i < Math.max(expected.length, observed.length); i++)
    visit(expected[i], observed[i], i, "$");
}

import { Stat, type CampaignState, type CombatEntity } from "./types";
import { maximumHp, getCurrentStat } from "./turnOrder";
import type { SeededRng } from "./rng";
import type { CombatStepper, StepEvent } from "./combatStepper";

export const actorRecord = (e: CombatEntity) => [
  e.id,
  getCurrentStat(e, Stat.HP),
  maximumHp(e),
  e.current_energy,
  e.ct,
  e.hand_slots ?? [],
  e.hand,
  e.draw_pile,
  e.discard_pile,
  e.active_modifiers,
  e.application ?? 0,
];

export function battleRecord(b: CombatStepper, events: StepEvent[]) {
  const s = b.snapshot(),
    env = s.environment;
  return {
    events,
    actors: s.entities.map(actorRecord),
    clock: env ? [env.remaining, env.ct] : null,
    legal: b.legal(),
    turn: b.turn,
    revision: b.revision,
    invalid: b.invalidProposals,
    ...(s.hazard && {hazard:s.hazard,wounds:b.wounds()}),
    ...(s.plans && {plans:s.plans,forced:s.forced,public:b.forecasts()}),
  };
}

export function frame(state: CampaignState, rng: SeededRng, cmd: object, payload: object = {}) {
  const { index, mt } = rng.getState();
  return structuredClone({
    cmd,
    rng: [index, mt[0], mt[623]],
    resources: state.resources,
    skips: state.skip_tokens,
    conquered: state.turn_number,
    ...payload,
  });
}
