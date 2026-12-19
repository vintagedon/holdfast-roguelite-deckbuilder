import { grant, hpEvent } from "./actions";
import { getCurrentStat, replaceModifiers } from "./turnOrder";
import {
  Operation,
  STAT_SCALE,
  Stat,
  type Card,
  type CombatEntity,
  type EventChoice,
  type Modifier,
} from "./types";
import type { SeededRng } from "./rng";
import type { PlayerStrategy, StrategyCampaignState } from "./strategies";
import { CombatStepper, type Decision, type StepEvent } from "./combatStepper";
export { playCard } from "./actions";

export interface CardPlayRecord {
  turn_number: number;
  caster_id: string;
  card_id: string;
  energy_cost: number;
  targets: string[];
  damage_total: number;
  healing_total: number;
}

export interface CombatResult {
  player_won: boolean;
  turns_taken: number;
  survivors: string[];
  combat_log: string[];
  final_state: CombatEntity[];
  card_plays: CardPlayRecord[];
  entity_turns: Record<string, number>;
  damage_dealt: Record<string, number>;
  damage_taken: Record<string, number>;
  healing_done: Record<string, number>;
  final_hp: Record<string, number>;
  hit_turn_cap: boolean;
  speed_action_ratios: Record<string, number|null>;
  harm_raw: Record<string, number>;
  enemy_activations: number;
}

export interface HazardResult {
  survived: boolean;
  damage_taken: Record<string, number>;
  combat_log: string[];
  final_state: CombatEntity[];
}

export interface EventResult {
  choice_index: number;
  effects_applied: Modifier[];
  costs_applied: Modifier[];
  combat_log: string[];
  final_state: CombatEntity[];
}

export interface BattleOptions {
  profile?: import("./tempo").Profile; key?:string; difficulty?:number;
  region_modifiers?: Modifier[];
  world_modifiers?: Modifier[];
  player_strategy?: PlayerStrategy;
  strategy_state?: StrategyCampaignState;
  rng?: SeededRng;
  enemyCards?: Record<string, Card>;
  choosePlay?: (legal: Decision[]) => Decision | undefined;
  observe?: (battle: CombatStepper, cmd: Decision, events: StepEvent[]) => void;
}

export function resolveCombat(
  party: CombatEntity[],
  enemies: CombatEntity[],
  cards: Record<string, Card> = {},
  options: BattleOptions = {},
): CombatResult {
  return runBattle(new CombatStepper(party, enemies, cards, options), options);
}

export function runBattle(battle: CombatStepper, options: BattleOptions = {}): CombatResult {
  const initial = battle.snapshot().entities;
  const counters = (): Record<string, number> => Object.fromEntries(initial.map((e) => [e.id, 0]));
  const harm_raw: Record<string, number> = {};
  const turns = counters(),
    dealt = counters(),
    taken = counters(),
    healed = counters();
  const plays: CardPlayRecord[] = [],
    logs: string[] = [];
  const heroes = new Set(initial.filter((e) => e.is_player).map((e) => e.id));
  while (!battle.outcome) {
    const scripted = heroes.has(battle.currentActor ?? "") ? options.choosePlay?.(battle.legal()) : undefined;
    if (
      scripted &&
      !battle
        .legal()
        .some(
          (c) =>
            c.kind === scripted.kind &&
            (c.kind!=="brace" || scripted.kind==="brace" && c.target===scripted.target) &&
            (c.kind !== "play" ||
              (scripted.kind === "play" &&
                c.copy === scripted.copy &&
                c.slot === scripted.slot &&
                c.target === scripted.target)),
        )
    )
      throw new Error("illegal replay input");
    const cmd = scripted ?? battle.recommend(options.player_strategy)!;
    const result = heroes.has(battle.currentActor ?? "")
      ? cmd.kind === "play"
        ? battle.playCard(battle.capture(cmd.slot), cmd.target)
        : cmd.kind==="brace"?battle.brace(battle.capture(),cmd.target):battle.endTurn(battle.capture())
      : battle.resolveAdvance();
    if (!result.ok) throw new Error(result.reason);
    options.observe?.(battle, cmd, result.events);
    let payment,
      damage = 0,
      healing = 0;
    for (const ev of result.events) {
      if (ev.type === "turn" && ev.id in turns) turns[ev.id]++;
      if (ev.type === "payment") payment = ev;
      if ("damageDisplay" in ev) {
        const source = ev.type + "/" + ev.source;
        harm_raw[source] = (harm_raw[source] ?? 0) + ev.damageRaw;
        taken[ev.id] += ev.damageDisplay;
        damage += ev.damageDisplay;
        healing += ev.healingDisplay;
      }
      if (["death", "outcome", "payment"].includes(ev.type)) logs.push(JSON.stringify(ev));
    }
    if (payment) {
      dealt[payment.id] += damage;
      healed[payment.id] += healing;
      plays.push({
        turn_number: battle.turn,
        caster_id: payment.id,
        card_id: payment.card,
        energy_cost: payment.costDisplay,
        targets: payment.target ? [payment.target] : [],
        damage_total: damage,
        healing_total: healing,
      });
    }
  }
  const actors = battle.snapshot().entities;
  const foes = actors.filter((e) => !e.is_player),
    total = foes.reduce((n, e) => n + turns[e.id], 0);
  return {
    player_won: battle.outcome === "victory",
    turns_taken: battle.turn,
    combat_log: logs,
    final_state: actors,
    survivors: actors.filter((e) => e.is_player && e.is_alive).map((e) => e.id),
    card_plays: plays,
    entity_turns: turns,
    damage_dealt: dealt,
    damage_taken: taken,
    healing_done: healed,
    hit_turn_cap: battle.outcome === "timeout",
    final_hp: Object.fromEntries(
      actors.map((e) => [e.id, Math.floor(getCurrentStat(e, Stat.HP) / STAT_SCALE)]),
    ),
    harm_raw, enemy_activations:total,
    speed_action_ratios: Object.fromEntries(
      [...heroes].map((id) => [id, total ? (turns[id] * foes.length) / total : null]),
    ),
  };
}

export function carry(entities: CombatEntity[]) {
  const party = structuredClone(entities.filter((e) => e.is_player));
  for (const e of party) {
    replaceModifiers(
      e,
      e.active_modifiers.filter((m) => m.scope !== "combat" && m.scope !== "hazard"),
    );
    e.current_energy = e.ct = 0;
    e.hand = [];
    e.hand_slots = [];
    e.draw_pile = [];
    e.discard_pile = [];
  }
  return party;
}

export function resolveHazard(
  party: CombatEntity[],
  terms: Modifier[],
  remaining: number,
  region_modifiers: Modifier[] = [],
  cards: Record<string, Card> = {},
  options: BattleOptions = {},
): HazardResult {
  const battle = new CombatStepper(party, [], cards, {
    ...options,
    region_modifiers,
    environment: { id: "environment", terms, remaining, ct: 0 },
  });
  const damage: Record<string, number> = Object.fromEntries(party.map((e) => [e.id, 0]));
  const result = runBattle(battle, {
    ...options,
    observe: (b, c, events) => {
      for (const ev of events) if ("damageRaw" in ev) damage[ev.id] += ev.damageRaw;
      options.observe?.(b, c, events);
    },
  });
  return {
    survived: result.player_won,
    damage_taken: damage,
    combat_log: result.combat_log,
    final_state: carry(result.final_state),
  };
}

export function previewEvent(payer: CombatEntity, choice: EventChoice, origin = "event") {
  if (!payer.is_alive) return null;
  const e = structuredClone(payer);
  const events: StepEvent[] = [];
  for (const [side, terms] of [
    ["cost", choice.cost],
    ["reward", choice.effects],
  ] as const) {
    const mods = [...e.active_modifiers];
    let price = 0;
    terms.forEach((m, i) => {
      if (side === "cost" && m.stat === Stat.HP && m.operation === Operation.FLAT_SUB) price += m.value;
      else
        events.push({
          type: "grant",
          id: e.id,
          term: grant(e, mods, m, "event", origin + "-" + side, i, e.id),
        });
    });
    replaceModifiers(e, mods);
    if (price) {
      hpEvent(e, -price, events, "hp", origin);
      if (!e.is_alive) return null;
    }
  }
  return { payer: e, events, terms: structuredClone(choice) };
}
export interface EventPick {
  choice: number;
  payer: string | null;
}
export function eventOptions(party: CombatEntity[], choices: EventChoice[]): EventPick[] {
  const options = choices.flatMap((c, choice) =>
    party.flatMap((e) => (previewEvent(e, c) ? [{ choice, payer: e.id }] : [])),
  );
  return options.length ? options : [{ choice: -1, payer: null }];
}

export function resolveEvent(
  party: CombatEntity[],
  choices: EventChoice[],
  choice: number,
  payer: string | null,
  origin = "event",
): EventResult & { events: StepEvent[] } {
  if (!eventOptions(party, choices).some((p) => p.choice === choice && p.payer === payer))
    throw new Error("invalid event decision");
  const after = structuredClone(party);
  const index = party.findIndex((e) => e.id === payer);
  const result = choice === -1 ? null : previewEvent(party[index], choices[choice], origin);
  if (result) after[index] = result.payer;
  return {
    choice_index: choice,
    effects_applied: choices[choice]?.effects ?? [],
    costs_applied: choices[choice]?.cost ?? [],
    combat_log: [`Event choice ${choice} paid by ${payer}`],
    final_state: after,
    events: result?.events ?? [],
  };
}
