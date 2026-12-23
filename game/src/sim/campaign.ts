import {
  carry,
  eventOptions,
  resolveCombat,
  resolveEvent,
  resolveHazard,
  type CombatResult,
  type EventResult,
  type HazardResult,
} from "./encounters";
import {configure, enabled, offset, type Profile} from "./tempo";
import { generateCharacter, generateRegion } from "./generation";
import { SeededRng } from "./rng";
import { createStrategy, type PlayerStrategy, type StrategyCampaignState } from "./strategies";
import { scoped } from "./actions";
import { actorRecord, battleRecord, frame } from "./replay";
import { createCombatEntity } from "./turnOrder";
import {
  AiHeuristic,
  Operation,
  Stat,
  type CampaignState,
  type Card,
  type Character,
  type CombatEntity,
  type Enemy,
  type GameData,
  type Modifier,
  type RegionState,
  type UpgradeEntry,
} from "./types";

export interface CampaignResult {
  seed: number;
  victory: boolean;
  regions_cleared: number;
  total_turns: number;
  final_roster: Character[];
  world_cards_drawn: number;
  world_cards_skipped: number;
  resources_spent_on_research: number;
  campaign_log: string[];
  encounter_results: Array<CombatResult | HazardResult | EventResult>;
  world_cards_accepted_ids: string[];
  world_cards_skipped_ids: string[];
  upgrade_branches_chosen: Record<string, string>;
  upgrade_history: [string, string][];
  region_order: string[];
  region_difficulties: Record<string, number>;
  starting_roster_ids: string[];
  drafted_character_ids: string[];
  card_pool_ids: string[];
}

export function createCampaignState(seed: number): CampaignState {
  return {
    seed,
    turn_number: 0,
    resources: 0,
    roster: [],
    region_states: [],
    skip_tokens: 0,
    active_world_modifiers: [],
    active_outpost_upgrades: [],
    card_upgrades_applied: {},
    drafted_characters: [],
    game_over: false,
    victory: false,
    campaign_log: [],
  };
}

export function createStrategyState(seed: number, rng: SeededRng): StrategyCampaignState {
  return { ...createCampaignState(seed), rng };
}

export function partySize(state: CampaignState): number {
  const bonus = state.active_outpost_upgrades.some((upgrade) => upgrade.special_effect === "party_size+1")
    ? 1
    : 0;
  return Math.min(3 + bonus, state.roster.length);
}

export function conqueredCount(state: CampaignState): number {
  return state.region_states.filter((region) => region.conquered).length;
}

export function unconqueredRegions(state: CampaignState): RegionState[] {
  return state.region_states.filter((region) => !region.conquered);
}

export function characterToCombatEntity(
  character: Character,
  activeWorldMods: Modifier[],
  activeOutpostMods: Modifier[],
): CombatEntity {
  const e = createCombatEntity({
    id: character.id,
    name: character.name,
    base_stats: { ...character.base_stats },

    is_player: true,
    card_pool: [],
  });
  scoped([e], [character.innate_passive], "trait", character.id, character.id);
  scoped([e], activeOutpostMods, "outpost", "base");
  scoped([e], activeWorldMods, "world", "deck");
  return e;
}

export function enemyDataToCombatEntity(enemy: Enemy): CombatEntity {
  return createCombatEntity({
    id: enemy.id,
    name: enemy.name,
    base_stats: { ...enemy.base_stats },
    is_player: false,
    card_pool: [...enemy.card_pool],
    ai_heuristic: enemy.ai_heuristic_tag,
  });
}

export function applyCardUpgrade(
  card: Card,
  branchKey: string,
  upgradeTrees: Record<string, Record<string, UpgradeEntry>>,
): Card {
  const entry = upgradeTrees[card.id]?.[branchKey];
  if (!entry) return card;
  return {
    ...card,
    effects: [...card.effects, ...entry.added_effects],
    upgrade_tier: card.upgrade_tier + 1,
  };
}

export function pending(id: string) {
  return !["forced_march", "rations_cut", "reckless_assault", "heavy_armor"].includes(id);
}
export function pool(data: GameData) {
  return Object.keys(data.cards_by_id).filter((id) => !data.cards_by_id[id].tags.includes("hazard"));
}
export function initialize(
  state: CampaignState,
  data: GameData,
  rng: SeededRng,
  enemyRegistry: Map<string, Enemy>,
  profile:Profile="control",
) {
  for (let difficulty = 1; difficulty <= 6; difficulty++) {
    const region = generateRegion(rng, difficulty, pool(data), data.flavor, {
      enemyRegistry,
      cardsById: data.cards_by_id,
    });
    region.id = `region-${difficulty}`;
    configure(region,enemyRegistry,profile,state.seed);
    state.region_states.push({
      region,
      conquered: false,
      research_level: 0,
      assigned_difficulty: difficulty,
    });
  }
  const sum = (c: Character) => Object.values(c.base_stats).reduce((n, v) => n + v, 0);
  state.roster = Array.from({ length: 5 }, (_, i) => ({
    ...generateCharacter(rng, data.generation_bounds, data.flavor),
    id: `starter-${i}`,
  }))
    .sort((a, b) => sum(b) - sum(a))
    .slice(0, 2);
  rng.choice(state.region_states).research_level = 1;
}
export function initialRecord(state: CampaignState, data: GameData,profile:Profile="control",registry?:Map<string,Enemy>) {
  return {
    regions: state.region_states.map((r) => [r.region.id, r.region.name]),
    starters: state.roster.map((c) => c.id),
    cards: pool(data),
    world: data.world_deck.map((w) => w.id),
    ...(enabled(profile,"plans")&&{board:{profile,
      roster:state.roster.map(c=>[c.id,c.base_stats,c.innate_passive]),
      enemies:[...registry!.values()].map(e=>[e.id,e.base_stats,e.card_pool,e.ai_heuristic_tag,e.is_elite]),
      regions:state.region_states.map(r=>[r.research_level,r.region.modifier_stack,r.region.meta_reward,
        r.region.encounters.map(e=>[e.type,e.type==="hazard"?e.hazard_duration:null,e.type==="combat"?e.enemies:null])])
    }}),
  };
}
export function deploy(state: CampaignState, region: RegionState, ids: string[], data: GameData, energy:Record<string,number>={}) {
  if (!ids.length || ids.length > partySize(state) || new Set(ids).size !== ids.length)
    throw new Error("invalid party");
  const party = ids.map((id) => {
    const c = state.roster.find((c) => c.id === id);
    if (!c) throw new Error("unknown actor");
    const e = characterToCombatEntity(
      c,
      state.active_world_modifiers,
      state.active_outpost_upgrades.flatMap((o) => o.effects),
    );
    e.card_pool = pool(data);
    e.base_stats.Energy += energy[id]??0;
    return e;
  });
  scoped(party, region.region.modifier_stack, "region", region.region.id);
  return party;
}
export function opponents(rs: RegionState, ids: string[], registry: Map<string, Enemy>) {
  const foes = ids.map((k) => enemyDataToCombatEntity(registry.get(k)!));
  scoped(foes, rs.region.modifier_stack, "region", rs.region.id);
  return foes;
}
export function conquer(state: CampaignState, rs: RegionState, ids: string[]) {
  rs.conquered = true;
  state.turn_number++;
  state.victory = state.turn_number === 6;
  if (state.victory) return;
  const m = rs.region.meta_reward;
  for (const c of state.roster.filter((c) => ids.includes(c.id))) {
    const base = c.base_stats[m.stat];
    c.base_stats[m.stat] =
      m.operation === Operation.FLAT_ADD ? base + m.value : Math.floor((base * (100 + m.value)) / 100);
  }
  state.resources += 50;
  state.skip_tokens++;
}
export function completion(state: CampaignState, party: CombatEntity[], origin: string, outcome: string) {
  return {
    origin,
    outcome,
    actors: party.map(actorRecord),
    roster: state.roster.map((c) => [c.id, Object.values(Stat).map((k) => c.base_stats[k])]),
  };
}
export function upgrades(state: CampaignState, data: GameData) {
  return pool(data).flatMap((card) => {
    const prior = state.card_upgrades_applied[card] ?? [];
    return Object.entries(data.upgrade_trees[card] ?? {}).flatMap(([branch, m]) =>
      m.tier === prior.length + 1 &&
      !prior.includes(branch) &&
      (!m.prerequisite || prior.includes(m.prerequisite)) &&
      !m.exclusions.some((key) => prior.includes(key))
        ? [{ kind: "upgrade" as const, card, branch }]
        : [],
    );
  });
}
export function recruit(data: GameData, rng: SeededRng, turn: number) {
  return Array.from({ length: 3 }, (_, i) => ({
    ...generateCharacter(rng, data.generation_bounds, data.flavor),
    id: `draft-${turn}-${i}`,
  }));
}

export interface BatchOptions {
  profile?:Profile;
  trace?: unknown[];
  auditPolicy?: boolean;
  choosePlay?: import("./encounters").BattleOptions["choosePlay"];
  limit?: number;
}
export function runCampaign(
  seed: number,
  data: GameData,
  strategyInput:
    AiHeuristic | "aggressive" | "defensive" | "balanced" | PlayerStrategy = AiHeuristic.aggressive,
  options: BatchOptions = {},
): CampaignResult {
  const rng = new SeededRng(seed),
    state = createStrategyState(seed, new SeededRng(seed));
  const strategy =
    typeof strategyInput === "string" ? createStrategy(strategyInput as AiHeuristic) : strategyInput;
  const registry = new Map<string, Enemy>();
  const local = { ...data.cards_by_id };
  const results: CampaignResult["encounter_results"] = [];
  const remaining = data.world_deck.map((w) => w.id),
    accepted: string[] = [],
    skipped: string[] = [],
    order: string[] = [];
  const history: [string, string][] = [];
  const record = (cmd: object, payload?: object) => {
    if (!options.trace) return;
    if (options.auditPolicy) {
      const { index, mt } = state.rng.getState();
      payload = { ...payload, policyRng: [index, mt[0], mt[623]] };
    }
    options.trace.push(frame(state, rng, cmd, payload));
  };
  let total = 0,
    spent = 0;
  const profile=options.profile??"control";
  initialize(state, data, rng, registry,profile);
  const energy:Record<string,number>={};
  if(enabled(profile,"energy")) for(const c of state.roster) energy[c.id]=offset(c.base_stats.Energy);
  const initial = initialRecord(state, data,profile,registry);
  record({ kind: "begin", seed }, initial);
  while (!state.game_over && state.turn_number < (options.limit ?? 6) && !state.victory) {
    for (let rs = strategy.selectResearch(state, data); rs; rs = strategy.selectResearch(state, data)) {
      const layer = rs.region.research_layers[rs.research_level];
      if (!layer || rs.conquered || layer.cost > state.resources) break;
      spent += layer.cost;
      state.resources -= layer.cost;
      rs.research_level++;
      record({ kind: "research", region: rs.region.id });
    }
    const rs = strategy.selectRegion(state, data);
    if (rs.conquered || !state.region_states.includes(rs)) throw new Error("invalid region");
    const region = rs.region.id;
    order.push(region);
    record({ kind: "region", region });
    const ids = strategy.selectParty(state, data, rs).map((c) => c.id);
    let party = deploy(state, rs, ids, data,energy);
    record({ kind: "party", ids }, { actors: party.map(actorRecord) });
    for (const [i, enc] of rs.region.encounters.entries()) {
      const origin = region + "/" + i;
      const opts: import("./encounters").BattleOptions = {
        rng,
        profile,key:seed+"/"+origin,difficulty:rs.assigned_difficulty,
        choosePlay: options.choosePlay,
        enemyCards: data.cards_by_id,
        player_strategy: strategy,
        observe: options.trace ? (b, c, events) => record(c, battleRecord(b, events)) : undefined,
      };
      let outcome = "victory";
      if (enc.type === "event") {
        const picks = eventOptions(party, enc.choices);
        const preferred = strategy.selectEventChoice(enc.choices, state);
        const pick = picks.find((p) => p.choice === preferred) ?? picks[0];
        const result = resolveEvent(party, enc.choices, pick.choice, pick.payer, origin);
        results.push(result);
        party = result.final_state;
        record({ kind: "event", ...pick }, { events: result.events, actors: party.map(actorRecord) });
      } else if (enc.type === "hazard") {
        const result = resolveHazard(party, enc.hazard_modifiers, enc.hazard_duration, [], local, opts);
        results.push(result);
        party = result.final_state;
        if (!result.survived) outcome = "defeat";
      } else {
        const result = resolveCombat(party, opponents(rs, enc.enemies, registry), local, opts);
        results.push(result);
        total += result.turns_taken;
        party = carry(result.final_state);
        if (!result.player_won) outcome = result.hit_turn_cap ? "timeout" : "defeat";
      }
      state.game_over = outcome !== "victory";
      if (!state.game_over && i === 2) conquer(state, rs, ids);
      record({ kind: "complete" }, completion(state, party, origin, outcome));
      state.campaign_log.push(origin + " " + outcome);
      if (state.game_over) break;
    }
    if (state.victory || state.game_over) break;
    for (let i = 0; i < ids.length; i++) {
      const [card, branch] = strategy.selectCardUpgrade(
        initial.cards,
        data.upgrade_trees,
        state.card_upgrades_applied,
        state,
      )!;
      if (!upgrades(state, data).some((u) => u.card === card && u.branch === branch))
        throw new Error("illegal upgrade");
      (state.card_upgrades_applied[card] ??= []).push(branch);
      local[card] = applyCardUpgrade(local[card], branch, data.upgrade_trees);
      history.push([card, branch]);
      record({ kind: "upgrade", card, branch }, { tier: local[card].upgrade_tier });
    }
    const candidates = recruit(data, rng, state.turn_number);
    const chosen = strategy.selectDraftedCharacter(candidates, state);
    if (!candidates.includes(chosen)) throw new Error("invalid draft");
    if(enabled(profile,"energy")) energy[chosen.id]=offset(chosen.base_stats.Energy);
    state.roster.push(chosen);
    state.drafted_characters.push(chosen.id);
    rng.shuffle(remaining);
    const offers = remaining.splice(0, 3);
    record({ kind: "draft", id: chosen.id }, { offers, remaining });
    for (const id of offers) {
      const w = data.world_deck.find((w) => w.id === id)!;
      const accept =
        !state.skip_tokens ||
        (pending(id) ? (strategy.acceptPending ?? true) : strategy.evaluateWorldCard(w, state, data));
      if (accept) {
        accepted.push(id);
        if (!pending(id)) state.active_world_modifiers.push(...w.upside, ...w.downside);
      } else {
        skipped.push(id);
        state.skip_tokens--;
      }
      state.campaign_log.push(id + (pending(id) ? " pending, no effects" : ""));
      record({ kind: "world", id, accept }, { pending: pending(id) });
    }
    record({ kind: "route" });
  }
  return {
    seed,
    victory: state.victory,
    regions_cleared: state.turn_number,
    total_turns: total,
    final_roster: state.roster,
    world_cards_drawn: accepted.length + skipped.length,
    world_cards_skipped: skipped.length,
    resources_spent_on_research: spent,
    campaign_log: state.campaign_log,
    encounter_results: results,
    world_cards_accepted_ids: accepted,
    world_cards_skipped_ids: skipped,
    upgrade_history: history,
    upgrade_branches_chosen: Object.fromEntries(history),
    region_order: order,
    region_difficulties: Object.fromEntries(
      state.region_states.map((rs) => [rs.region.id, rs.assigned_difficulty]),
    ),
    starting_roster_ids: initial.starters,
    drafted_character_ids: state.drafted_characters,
    card_pool_ids: initial.cards,
  };
}
