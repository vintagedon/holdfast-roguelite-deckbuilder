import {
  applyCardUpgrade,
  completion,
  conquer,
  createCampaignState,
  deploy,
  initialize,
  initialRecord,
  opponents,
  partySize,
  pending,
  recruit,
  upgrades,
} from "./campaign";
import { SeededRng, type RngState } from "./rng";
import {
  CombatStepper,
  type CombatStepperState,
  type Decision,
  type Receipt,
  type Token,
  reject,
} from "./combatStepper";
import { carry, eventOptions, resolveEvent, type EventPick } from "./encounters";
import { actorRecord, battleRecord, frame } from "./replay";
import { AggressiveAI } from "./strategies";
import {
  type CampaignState,
  type Card,
  type Character,
  type CombatEntity,
  type Enemy,
  type GameData,
} from "./types";
import { publicEvents, publicFrame } from "./public";
import { enabled, offset, refresh, config, type Profile } from "./tempo";
import { fingerprint, validate } from "./snapshot";

export enum CampaignStepperPhase {
  REGION_SELECT = "REGION_SELECT",
  PARTY_SELECT = "PARTY_SELECT",
  ENCOUNTER_ACTIVE = "ENCOUNTER_ACTIVE",
  ENCOUNTER_TRANSITION = "ENCOUNTER_TRANSITION",
  POST_CONQUEST_UPGRADES = "POST_CONQUEST_UPGRADES",
  POST_CONQUEST_DRAFT = "POST_CONQUEST_DRAFT",
  WORLD_PHASE = "WORLD_PHASE",
  RESEARCH_PHASE = "RESEARCH_PHASE",
  VICTORY = "VICTORY",
  DEFEAT = "DEFEAT",
}
const P = CampaignStepperPhase;
const restoring = Symbol();
export type Command =
  | { kind: "reveal"; id: string }
  | Decision
  | { kind: "region" | "research"; region: string }
  | { kind: "party"; ids: string[] }
  | ({ kind: "event" } & EventPick)
  | { kind: "complete" }
  | { kind: "upgrade"; card: string; branch: string }
  | { kind: "draft"; id: string }
  | { kind: "world"; id: string; accept: boolean }
  | { kind: "route" };
export type Ticket = Readonly<{ revision: number; origin: string; battle: Token | null }>;
interface Progress {
  experiment?: { profile: Profile; version: number; energy: Record<string, number>; inputs: Command[] };
  phase: CampaignStepperPhase;
  state: CampaignState;
  revision: number;
  selectedRegionIndex: number | null;
  selectedPartyIds: string[];
  party: CombatEntity[];
  encounterIndex: number;
  eventDone: boolean;
  upgradesLeft: number;
  history: [string, string][];
  participants: string[][];
  draftCandidates: Character[];
  worldCandidates: string[];
  remaining: string[];
  offers: { id: string; accept: boolean; pending: boolean }[];
}
export interface CampaignStepperState extends Progress {
  version: 2 | 3;
  content: string;
  checksum: string;
  rng: RngState;
  enemyRegistry: Enemy[];
  combat: CombatStepperState | null;
}

export class CampaignStepper {
  private rng: SeededRng;
  private registry = new Map<string, Enemy>();
  private cards: Record<string, Card>;
  private combat: CombatStepper | null = null;
  private issued = new WeakSet<Ticket>();
  private s: Progress;
  private last: unknown;
  private content: string;

  constructor(
    readonly seed: number,
    readonly gameData: GameData,
    profile: Profile = "control", mode?: typeof restoring,
  ) {
    if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("Invalid seed");
    this.content = fingerprint(gameData);
    this.rng = new SeededRng(seed);
    this.cards = { ...gameData.cards_by_id };
    const state = createCampaignState(seed);
    this.s = {
      phase: P.REGION_SELECT,
      state,
      revision: 0,
      selectedRegionIndex: null,
      selectedPartyIds: [],
      party: [],
      encounterIndex: 0,
      eventDone: false,
      upgradesLeft: 0,
      history: [],
      participants: [],
      draftCandidates: [],
      worldCandidates: [],
      remaining: gameData.world_deck.map((w) => w.id),
      offers: [],
    };
    if (mode !== restoring) {
      initialize(state, gameData, this.rng, this.registry, profile);
      if (profile !== "control") {
        this.s.experiment = { profile, version: config.version, energy: {}, inputs: [] };
        if (enabled(profile, "energy")) for (const hero of state.roster)
          this.s.experiment.energy[hero.id] = offset(hero.base_stats.Energy);
      }
      this.last = frame(state, this.rng, { kind: "begin", seed }, initialRecord(state, gameData, profile, this.registry));
    }
  }
  get profile() { return this.s.experiment?.profile ?? "control"; }
  deploymentEnergy(id: string) {
    const [hero] = deploy(this.s.state, this.region, [id], this.gameData, this.s.experiment?.energy);
    return refresh(hero, this.profile);
  }
  get state() {
    return structuredClone(this.s.state);
  }
  get phase() {
    return this.s.phase;
  }
  get revision() {
    return this.s.revision;
  }
  get selectedRegionIndex() {
    return this.s.selectedRegionIndex;
  }
  get selectedPartyIds() {
    return [...this.s.selectedPartyIds];
  }
  get party() {
    const actors = this.combat?.snapshot().entities ?? structuredClone(this.s.party);
    for (const a of actors) {
      a.draw_pile = []; a.discard_pile = [];
      if (!a.is_player) { a.hand = []; a.hand_slots = []; a.card_pool = []; }
    }
    return actors;
  }
  get receipt() { return publicFrame(this.last); }
  /** Privileged, for parity checks only. */
  get diagnosticFrame() {
    return structuredClone(this.last);
  }
  get candidates() {
    return structuredClone(this.s.draftCandidates);
  }
  get offer() {
    const w = this.gameData.world_deck.find((w) => w.id === this.s.worldCandidates[0]);
    return w ? { ...structuredClone(w), pending: pending(w.id) } : null;
  }
  private get region() {
    return this.s.state.region_states[this.s.selectedRegionIndex ?? -1];
  }
  private get origin() {
    return (this.region?.region.id ?? "map") + "/" + this.s.encounterIndex;
  }
  get encounter() {
    return structuredClone(this.region?.region.encounters[this.s.encounterIndex]);
  }
  getCombatStepper() {
    return this.combat;
  }
  effectiveCard(id: string) {
    return structuredClone(this.cards[id]);
  }

  capture(slot?: number): Ticket {
    const battle = this.combat;
    const token =
      battle?.selection && battle.selection.slot === slot
        ? battle.selection
        : (battle?.capture(slot) ?? null);
    const ticket = Object.freeze({ revision: this.revision, origin: this.origin, battle: token });
    this.issued.add(ticket);
    return ticket;
  }
  private get playerTurn() {
    return !!this.combat?.currentActor && this.s.selectedPartyIds.includes(this.combat.currentActor);
  }
  legal(): Command[] {
    const { state, phase } = this.s;
    switch (phase) {
      case P.REGION_SELECT:
        return state.region_states.flatMap((rs) => {
          if (rs.conquered) return [];
          const region = rs.region.id;
          const result: Command[] = [{ kind: "region", region }];
          if (rs.region.research_layers[rs.research_level]?.cost <= state.resources)
            result.push({ kind: "research", region });
          return result;
        });
      case P.PARTY_SELECT: {
        const choices: Command[] = [];
        const append = (ids: string[]) => {
          if (ids.length) choices.push({ kind: "party", ids });
          if (ids.length < partySize(state))
            for (const c of state.roster) if (!ids.includes(c.id)) append([...ids, c.id]);
        };
        append([]);
        return choices;
      }
      case P.ENCOUNTER_ACTIVE: {
        if (this.combat?.outcome || this.s.eventDone) return [{ kind: "complete" }];
        if (this.combat) {
          const commands: Command[] = this.playerTurn || !this.combat.currentActor ? this.combat.legal() : [{ kind: "advance" }];
          if (!this.combat.selection) for (const id of this.combat.revealable()) commands.push({ kind: "reveal", id });
          return commands;
        }
        const enc = this.encounter;
        if (enc?.type !== "event") throw new Error("missing encounter");
        return eventOptions(this.s.party, enc.choices).map((p) => ({ kind: "event", ...p }));
      }
      case P.POST_CONQUEST_UPGRADES:
        return upgrades(state, this.gameData);
      case P.POST_CONQUEST_DRAFT:
        return this.s.draftCandidates.map((c) => ({ kind: "draft", id: c.id }));
      case P.WORLD_PHASE:
        return (state.skip_tokens ? [true, false] : [true]).map((accept) => ({
          kind: "world",
          accept,
          id: this.offer!.id,
        }));
      case P.RESEARCH_PHASE:
        return [{ kind: "route" }];
      default:
        return [];
    }
  }
  /** A visible, single-step suggestion. No policy RNG is consumed. */
  recommend(): Command | undefined {
    const ai = new AggressiveAI(),
      state = { ...this.s.state, rng: this.rng };
    const legal = this.legal();
    if (this.phase === P.PARTY_SELECT)
      return { kind: "party", ids: ai.selectParty(state, this.gameData, this.region).map((c) => c.id) };
    if (this.phase === P.POST_CONQUEST_DRAFT)
      return { kind: "draft", id: ai.selectDraftedCharacter(this.s.draftCandidates, state).id };
    if (this.phase === P.WORLD_PHASE) return legal[this.offer?.pending && state.skip_tokens ? 1 : 0];
    if (this.phase === P.ENCOUNTER_ACTIVE) {
      if (this.playerTurn) return this.combat!.recommend(ai);
      const enc = this.encounter;
      if (enc?.type === "event") {
        const preferred = ai.selectEventChoice(enc.choices);
        return legal.find((p) => p.kind === "event" && p.choice === preferred) ?? legal[0];
      }
    }
    return legal[0];
  }

  completeEncounter(ticket?: Ticket): Receipt {
    return this.submit({ kind: "complete" }, ticket);
  }

  submit(cmd: Command, ticket?: Ticket): Receipt {
    if (!ticket || !cmd || typeof cmd !== "object") return reject("missing");
    if (!this.issued.has(ticket)) return reject("foreign");
    const b = this.combat,
      s = this.s,
      state = s.state;
    if (
      ticket.revision !== s.revision ||
      ticket.origin !== this.origin ||
      ticket.battle?.revision !== b?.revision
    )
      return reject("stale");
    const legal = this.legal();
    if (!legal.some((option) => matches(option, cmd)))
      return reject(legal.some((o) => o.kind === cmd.kind) ? "range" : "phase");
    const record = (extra: object = {}, actual: Command = cmd) => {
      this.last = frame(state, this.rng, actual, extra);
      s.experiment?.inputs.push(structuredClone(cmd));
    };
    const events: import("./combatStepper").StepEvent[] = [];
    switch (cmd.kind) {
      case "research": {
        const rs = state.region_states.find((r) => r.region.id === cmd.region)!;
        state.resources -= rs.region.research_layers[rs.research_level++].cost;
        record();
        break;
      }
      case "region":
        s.selectedRegionIndex = state.region_states.findIndex((r) => r.region.id === cmd.region);
        s.encounterIndex = 0;
        s.phase = P.PARTY_SELECT;
        record();
        break;
      case "party":
        s.selectedPartyIds = [...cmd.ids];
        s.party = deploy(state, this.region, cmd.ids, this.gameData, s.experiment?.energy);
        record({ actors: s.party.map(actorRecord) });
        this.prepare();
        break;
      case "reveal": {
        const receipt = b!.reveal(cmd.id, ticket.battle!);
        if (!receipt.ok) return receipt;
        record(battleRecord(b!, []));
        s.revision++;
        return receipt;
      }
      case "impact":
      case "brace":
      case "advance":
      case "play":
      case "end": {
        if (cmd.kind === "play" && (ticket.battle?.copy !== cmd.copy || ticket.battle.slot !== cmd.slot))
          return reject("selection");
        const actual = cmd.kind === "advance" ? b!.recommend()! : cmd;
        const receipt =
          cmd.kind === "advance" || cmd.kind === "impact"
            ? b!.resolveAdvance()
            : cmd.kind === "brace" ? b!.brace(ticket.battle!, cmd.target)
              : cmd.kind === "end"
                ? b!.endTurn(ticket.battle!)
                : b!.playCard(ticket.battle!, cmd.target);
        if (!receipt.ok) return receipt;
        record(battleRecord(b!, receipt.events), actual);
        s.revision++;
        return { ...receipt, events: publicEvents(receipt.events) };
      }
      case "event": {
        const enc = this.encounter!;
        if (enc.type !== "event") return reject("phase");
        const result = resolveEvent(s.party, enc.choices, cmd.choice, cmd.payer, this.origin);
        s.party = result.final_state;
        s.eventDone = true;
        events.push(...result.events);
        record({ actors: s.party.map(actorRecord), events });
        break;
      }
      case "complete": {
        const outcome = b?.outcome ?? (s.eventDone ? "victory" : null);
        if (!outcome) return reject("phase");
        const origin = this.origin;
        if (b) s.party = carry(b.snapshot().entities);
        this.combat = null;
        s.eventDone = false;
        if (outcome !== "victory") {
          state.game_over = true;
          s.phase = P.DEFEAT;
        } else if (s.encounterIndex === 2) {
          s.participants.push([...s.selectedPartyIds]);
          conquer(state, this.region, s.selectedPartyIds);
          s.phase = state.victory ? P.VICTORY : P.POST_CONQUEST_UPGRADES;
          if (!state.victory) s.upgradesLeft = s.selectedPartyIds.length;
        }
        record(completion(state, s.party, origin, outcome));
        if (s.phase === P.ENCOUNTER_ACTIVE) {
          s.encounterIndex++;
          this.prepare();
        } else if (!state.game_over) {
          s.party = [];
          s.selectedPartyIds = [];
          s.selectedRegionIndex = null;
          s.encounterIndex = 0;
        }
        events.push({ type: "outcome", value: outcome });
        break;
      }
      case "upgrade": {
        const { card, branch } = cmd;
        this.cards[card] = applyCardUpgrade(this.cards[card], branch, this.gameData.upgrade_trees);
        s.history.push([card, branch]);
        (state.card_upgrades_applied[card] ??= []).push(branch);
        record({ tier: this.cards[card].upgrade_tier });
        if (--s.upgradesLeft === 0) {
          s.phase = P.POST_CONQUEST_DRAFT;
          s.draftCandidates = recruit(this.gameData, this.rng, state.turn_number);
        }
        break;
      }
      case "draft":
        state.roster.push(s.draftCandidates.find((c) => c.id === cmd.id)!);
        if (s.experiment && enabled(this.profile, "energy"))
          s.experiment.energy[cmd.id] = offset(state.roster.at(-1)!.base_stats.Energy);
        state.drafted_characters.push(cmd.id);
        s.draftCandidates = [];
        this.rng.shuffle(s.remaining);
        s.worldCandidates = s.remaining.splice(0, 3);
        s.phase = s.worldCandidates.length ? P.WORLD_PHASE : P.RESEARCH_PHASE;
        record({ offers: s.worldCandidates, remaining: s.remaining });
        break;
      case "world": {
        const w = this.offer!;
        if (!cmd.accept) state.skip_tokens--;
        else if (!w.pending) state.active_world_modifiers.push(...w.upside, ...w.downside);
        s.offers.push({ id: w.id, accept: cmd.accept, pending: w.pending });
        s.worldCandidates.shift();
        const message =
          w.id + (w.pending ? " pending, no effects" : "") + (cmd.accept ? " accepted" : " skipped");
        state.campaign_log.push(message);
        events.push({ type: "world", value: message });
        if (!s.worldCandidates.length) s.phase = P.RESEARCH_PHASE;
        record({ pending: w.pending });
        break;
      }
      case "route":
        s.phase = P.REGION_SELECT;
        record();
        break;
    }
    s.revision++;
    events.push({ type: "phase", value: s.phase });
    return { ok: true, events: publicEvents(events) };
  }
  private prepare() {
    this.s.phase = P.ENCOUNTER_ACTIVE;
    const enc = this.encounter!;
    if (enc.type === "event") return;
    const enemies = enc.type === "combat" ? opponents(this.region, enc.enemies, this.registry) : [];
    this.combat = new CombatStepper(this.s.party, enemies, this.cards, {
      profile: this.profile, key: this.seed + "/" + this.origin, difficulty: this.region.assigned_difficulty,
      encounter: this.origin,
      rng: this.rng,
      enemyCards: this.gameData.cards_by_id,
      environment:
        enc.type === "hazard"
          ? { id: "environment", ct: 0, remaining: enc.hazard_duration, terms: enc.hazard_modifiers }
          : undefined,
    });
  }

  toJSON(): CampaignStepperState {
    const snapshot = structuredClone({
      ...this.s,
      version: this.s.experiment ? 3 as const : 2 as const,
      content: this.content,
      rng: this.rng.getState(),
      enemyRegistry: [...this.registry.values()],
      combat: this.combat?.toJSON() ?? null,
    });
    return { ...snapshot, checksum: fingerprint(snapshot) };
  }
  static fromJSON(input: CampaignStepperState, data: GameData) {
    if (input?.version === 3) {
      // Reconstruct only from validated inputs. Comparing the complete canonical state
      // checks pile order, grants, CT, pending commitments, RNG and every reward.
      const exp = input.experiment;
      if (!exp || exp.profile === "control" || exp.version !== config.version || !Array.isArray(exp.inputs)
        || exp.inputs.length !== input.revision || exp.inputs.length > 50000)
        throw new Error("Unsupported experiment version or inputs");
      const run = new CampaignStepper(input.state.seed, data, exp.profile);
      for (const cmd of exp.inputs) {
        const result = run.submit(cmd, run.capture(cmd.kind === "play" ? cmd.slot : undefined));
        if (!result.ok) throw new Error("Invalid experimental input");
      }
      const selected = input.combat?.selected;
      if (selected && !run.combat?.selectCard(run.combat.capture(selected.slot)).ok)
        throw new Error("Invalid pending selection");
      if (JSON.stringify(run.toJSON()) !== JSON.stringify(input))
        throw new Error("Inconsistent experimental save");
      return run;
    }
    if (input?.experiment || input?.combat?.profile || input?.combat?.plans || input?.combat?.hazard || input?.combat?.forced)
      throw new Error("Incompatible profile");
    validate(input, data);
    const { version, content, checksum, rng, enemyRegistry, combat, ...s } = structuredClone(input);
    const step = new CampaignStepper(s.state.seed, data, s.experiment?.profile, restoring);
    step.s = s;
    step.rng.setState(rng);
    step.registry = new Map(enemyRegistry.map((e) => [e.id, e]));
    for (const [card, branch] of s.history)
      step.cards[card] = applyCardUpgrade(step.cards[card], branch, data.upgrade_trees);
    if (combat) step.combat = CombatStepper.fromJSON(combat, step.cards, data.cards_by_id, step.rng);
    return step;
  }
}

function matches(option: Command, cmd: Command) {
  return (
    Object.keys(cmd).length === Object.keys(option).length &&
    Object.entries(option).every(([k, v]) => {
      const actual = Reflect.get(cmd, k);
      return Array.isArray(v)
        ? Array.isArray(actual) && v.length === actual.length && v.every((id, i) => id === actual[i])
        : actual === v;
    })
  );
}
