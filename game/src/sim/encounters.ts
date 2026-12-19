import { applyStacking } from "./stats";
import { getCurrentStat } from "./turnOrder";
import { Operation, STAT_SCALE, Stat, type Card, type CombatEntity, type EventChoice, type Modifier } from "./types";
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
  speed_action_ratios: Record<string, number>;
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
  region_modifiers?: Modifier[];
  world_modifiers?: Modifier[];
  player_strategy?: PlayerStrategy;
  strategy_state?: StrategyCampaignState;
  rng?: SeededRng;
  enemyCards?: Record<string,Card>;
  observe?: (battle:CombatStepper, cmd:Decision, events:StepEvent[])=>void;
}

export function resolveCombat(party:CombatEntity[], enemies:CombatEntity[], cards:Record<string,Card>={}, options:BattleOptions={}):CombatResult {
  return runBattle(new CombatStepper(party,enemies,cards,options),options);
}

export function runBattle(battle:CombatStepper,options:BattleOptions={}):CombatResult {
  const initial=battle.snapshot().entities;
  const counters=():Record<string,number>=>Object.fromEntries(initial.map(e=>[e.id,0]));
  const turns=counters(),dealt=counters(),taken=counters(),healed=counters();
  const plays:CardPlayRecord[]=[],logs:string[]=[];
  const heroes=new Set(initial.filter(e=>e.is_player).map(e=>e.id));
  while (!battle.outcome) {
    const cmd=battle.recommend(options.player_strategy)!;
    const result=heroes.has(battle.currentActor??"") ?
      cmd.kind==="play"?battle.playCard(battle.capture(cmd.slot),cmd.target):battle.endTurn(battle.capture()) : battle.advance();
    if (!result.ok) throw new Error(result.reason);
    options.observe?.(battle,cmd,result.events);
    let payment,damage=0,healing=0;
    for (const ev of result.events) {
      if (ev.type==="turn") turns[ev.id]++;
      if (ev.type==="payment") payment=ev;
      if ("damageDisplay" in ev) {
        taken[ev.id]+=ev.damageDisplay;
        damage+=ev.damageDisplay;
        healing+=ev.healingDisplay;
      }
      if (["death","outcome","payment"].includes(ev.type)) logs.push(JSON.stringify(ev));
    }
    if (payment) {
      dealt[payment.id]+=damage;
      healed[payment.id]+=healing;
      plays.push({turn_number:battle.turn,caster_id:payment.id,card_id:payment.card,energy_cost:payment.costDisplay,
        targets:payment.target?[payment.target]:[],damage_total:damage,healing_total:healing});
    }
  }
  const actors=battle.snapshot().entities;
  const foes=actors.filter(e=>!e.is_player),total=foes.reduce((n,e)=>n+turns[e.id],0);
  return {player_won:battle.outcome==="victory",turns_taken:battle.turn,combat_log:logs,final_state:actors,
    survivors:actors.filter(e=>e.is_player&&e.is_alive).map(e=>e.id),card_plays:plays,entity_turns:turns,
    damage_dealt:dealt,damage_taken:taken,healing_done:healed,hit_turn_cap:battle.outcome==="timeout",
    final_hp:Object.fromEntries(actors.map(e=>[e.id,Math.floor(getCurrentStat(e,Stat.HP)/STAT_SCALE)])),
    speed_action_ratios:Object.fromEntries([...heroes].map(id=>[id,total?turns[id]*foes.length/total:0]))};
}

export function resolveHazard(
  party: CombatEntity[],
  hazardModifiers: Modifier[],
  hazardDuration: number,
  regionModifiers: Modifier[] = [],
  worldModifiers: Modifier[] = []
): HazardResult {
  const logs: string[] = [];
  const damageTaken = Object.fromEntries(party.map((entity) => [entity.id, 0]));
  for (const mod of [...regionModifiers, ...worldModifiers]) {
    for (const entity of party) entity.active_modifiers = applyStacking([...entity.active_modifiers, mod]);
  }
  for (let turn = 0; turn < hazardDuration; turn += 1) {
    for (const entity of party) {
      if (!entity.is_alive) continue;
      for (const mod of hazardModifiers) {
        if (mod.stat === Stat.HP && mod.operation === Operation.FLAT_SUB) {
          const damage = Math.max(0, mod.value - getCurrentStat(entity, Stat.Defense));
          entity.base_stats[Stat.HP] -= damage;
          damageTaken[entity.id] += damage;
          if (entity.base_stats[Stat.HP] <= 0) {
            entity.is_alive = false;
            logs.push(`${entity.name} died to hazard`);
          }
        }
      }
    }
  }
  return { survived: party.some((entity) => entity.is_alive), damage_taken: damageTaken, combat_log: logs, final_state: party };
}

export function resolveEvent(party: CombatEntity[], choices: EventChoice[], choiceIndex: number): EventResult {
  if (choiceIndex < 0 || choiceIndex >= choices.length) {
    throw new Error(`Invalid choice index ${choiceIndex} for event with ${choices.length} choices`);
  }
  const choice = choices[choiceIndex];
  for (const mod of choice.effects) {
    for (const entity of party) entity.active_modifiers = applyStacking([...entity.active_modifiers, mod]);
  }
  for (const mod of choice.cost) {
    for (const entity of party) {
      if (mod.stat === Stat.HP && mod.operation === Operation.FLAT_SUB) entity.base_stats[Stat.HP] -= mod.value;
      else entity.active_modifiers = applyStacking([...entity.active_modifiers, mod]);
    }
  }
  return { choice_index: choiceIndex, effects_applied: choice.effects, costs_applied: choice.cost, combat_log: [`Event choice ${choiceIndex} applied: ${choice.description}`], final_state: party };
}
