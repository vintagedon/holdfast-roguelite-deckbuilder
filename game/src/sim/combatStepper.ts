import { hpEvent, grant, expire, playCard, scoped, start, targets, type StepEvent } from "./actions";
import { deal, reserve, project as forecast, reason, type Plan } from "./plans";
import { enabled, type Profile } from "./tempo";
import * as puzzle from "./hazard";
import { publicEvents } from "./public";
import { propose } from "./policy";
import { SeededRng, type RngState } from "./rng";
import type { PlayerStrategy } from "./strategies";
import {
  type Environment,
  getCurrentStat,
  replaceModifiers,
  costRaw,
  discardHand,
  drawCards,
  initializeDeck,
  tickUntilNextTurn,
} from "./turnOrder";
import {
  Stat,
  Operation,
  COMBAT_TURN_CAP,
  HAND_SIZE,
  type Card,
  type CombatEntity as Entity,
  type Modifier,
} from "./types";

export type { StepEvent };
export type Play = { kind: "play"; slot: number; copy: string; target: string | null };
export type Decision = { kind: "brace"; target: string } | { kind: "impact" } | Play | { kind: "advance" } | { kind: "end" };
export type Token = Readonly<{
  encounter: string;
  revision: number;
  actor: string | null;
  slot?: number;
  copy?: string;
}>;
export type Rejection =
  | "missing"
  | "foreign"
  | "stale"
  | "phase"
  | "range"
  | "unaffordable"
  | "target"
  | "dead"
  | "selection"
  | "terminal";
export type Receipt = { ok: false; reason: Rejection; events: [] } | { ok: true; events: StepEvent[] };
export const reject = (reason: Rejection): Receipt => ({ ok: false, reason, events: [] });
export type Outcome = "victory" | "defeat" | "timeout";
type Cards = Record<string, Card>;
export interface CombatStepperState {
  encounter: string;
  revision: number;
  turn: number;
  entities: Entity[];
  actor: string | null;
  outcome: Outcome | null;
  cutoff: number;
  selected: Token | null;
  rng: RngState;
  invalid: number;
  hazard?: ReturnType<typeof puzzle.setup>;
  plans?: Record<string, Plan>; forced?: Play | null;
  profile?: Profile; key?: string;
  environment: Environment | null;
}

interface Options {
  profile?: Profile; key?: string; difficulty?: number;
  environment?: Environment;
  seed?: number;
  encounter?: string;
  rng?: SeededRng;
  enemyCards?: Cards;
  region_modifiers?: Modifier[];
  world_modifiers?: Modifier[];
}

export class CombatStepper {
  private s: Omit<CombatStepperState, "rng">;
  private rng: SeededRng;
  private enemyCards: Cards;
  private issued = new WeakSet<Token>();

  constructor(
    party: Entity[],
    enemies: Entity[],
    private cards: Cards,
    opts: Options = {},
  ) {
    this.rng = opts.rng ?? new SeededRng(opts.seed ?? 0);
    this.enemyCards = opts.enemyCards ?? cards;
    const entities = structuredClone([...party, ...enemies]);
    if (new Set(entities.map((e) => e.id)).size !== entities.length) throw new Error("duplicate actor");
    this.s = {
      encounter: opts.encounter ?? "battle",
      revision: 0,
      turn: 0,
      entities,
      actor: null,
      outcome: null,
      cutoff: 0,
      selected: null,
      invalid: 0,
      ...(opts.profile && opts.profile !== "control" && { profile: opts.profile, key: opts.key ?? "" }),
      environment: structuredClone(opts.environment ?? null),
    };
    if (opts.region_modifiers) scoped(entities, opts.region_modifiers, "region", "terrain");
    if (opts.world_modifiers) scoped(entities, opts.world_modifiers, "world", "deck");
    for (const e of entities) {
      e.ct = e.current_energy = 0;
      e.hand_slots = [];
      initializeDeck(e, e.is_alive ? (e.is_player ? cards : this.enemyCards) : {}, this.rng, true);
    }
    if (this.s.environment && enabled(this.s.profile ?? "control", "tempo"))
      this.s.hazard = puzzle.setup(this.s.key!, opts.difficulty ?? 1, this.s.environment, entities);
    this.check([]);
    if (enabled(this.s.profile ?? "control", "plans")) {
      this.s.forced = null;
      this.s.plans = {};
      for (const e of entities) if (!e.is_player && e.is_alive && !this.outcome)
        this.s.plans[e.id] = reserve(this.s, e, this.enemyCards);
    }
  }

  get encounterId() {
    return this.s.encounter;
  }
  get revision() {
    return this.s.revision;
  }
  get outcome() {
    return this.s.outcome;
  }
  get turn() {
    return this.s.turn;
  }
  get currentActor() {
    return this.s.actor;
  }
  get selection() {
    return this.s.selected;
  }
  get invalidProposals() {
    return this.s.invalid;
  }
  private get actor() {
    return this.s.entities.find((e) => e.id === this.s.actor);
  }
  private card(copy: string) {
    return (this.actor!.is_player ? this.cards : this.enemyCards)[copy.split("#")[0]];
  }

  forecasts() {
    return Object.keys(this.s.plans ?? {}).map(id => forecast(this.s, id, this.enemyCards));
  }
  revealable() {
    const plans = this.s.plans ?? {};
    return Object.values(plans).some(p => p.shown) ? [] : Object.keys(plans);
  }
  reveal(id: string, token: Token): Receipt {
    if (!this.issued.has(token) || token.revision !== this.revision) return reject("stale");
    if (!this.revealable().includes(id) || this.selection) return reject("phase");
    this.s.plans![id].shown = true;
    this.s.revision++;
    return { ok: true, events: [] };
  }
  snapshot() {
    return structuredClone(this.s);
  }
  toJSON(): CombatStepperState {
    return { ...this.snapshot(), rng: this.rng.getState() };
  }
  static fromJSON(data: CombatStepperState, cards: Cards, enemyCards = cards, rng?: SeededRng) {
    const step = new CombatStepper([], [], cards, { enemyCards, rng });
    const { rng: state, ...s } = structuredClone(data);
    step.s = s;
    step.rng.setState(state);
    if (s.selected) s.selected = step.capture(s.selected.slot);
    return step;
  }

  capture(slot?: number): Token {
    const actor = this.actor;
    const copy = actor?.hand[actor.hand_slots!.indexOf(slot ?? -1)];
    const token = Object.freeze({
      encounter: this.encounterId,
      revision: this.revision,
      actor: this.currentActor,
      ...(slot === undefined ? {} : { slot, copy }),
    });
    this.issued.add(token);
    return token;
  }
  private validate(token: Token | undefined, play = false): Rejection | null {
    if (!token) return "missing";
    if (!this.issued.has(token)) return "foreign";
    if (token.revision !== this.revision || token.actor !== this.currentActor) return "stale";
    if (this.outcome) return "terminal";
    const e = this.actor;
    if (!e?.is_player) return "phase";
    if (!e.is_alive) return "dead";
    if (!play) return token.slot === undefined ? null : "range";
    if (!token.copy) return "range";
    if (costRaw(this.card(token.copy)) > e.current_energy) return "unaffordable";
    return null;
  }
  legal(): Decision[] {
    const e = this.actor;
    if (this.outcome) return [];
    if (!e) return [{ kind: this.s.hazard && !this.s.hazard.queue.length ? "impact" : "advance" }];
    const plays: Play[] = e.hand.flatMap((copy, i) =>
      targets(this.card(copy), e, this.s.entities).map((t) => ({
        kind: "play" as const,
        slot: e.hand_slots![i],
        copy,
        target: t?.id ?? null,
      })),
    );
    const legal: Decision[] = [...plays];
    if (this.s.hazard && !this.s.hazard.played) for (const a of this.s.entities)
      if (a.is_alive) legal.push({ kind: "brace", target: a.id });
    return [...legal, { kind: "end" }];
  }
  wounds(cmd?: Decision) {
    if (!this.s.hazard) return [];
    return puzzle.forecast(this.s, this.cards, cmd);
  }
  brace(token: Token, target: string): Receipt {
    const why = this.validate(token);
    if (why) return reject(why);
    if (this.selection || !this.legal().some(c => c.kind === "brace" && c.target === target)) return reject("target");
    return this.commit({ kind: "brace", target });
  }
  getLegalTargets(token?: Token): (string | null)[] {
    if (this.validate(token, true)) return [];
    return this.legal().flatMap((p) => (p.kind === "play" && p.copy === token!.copy ? [p.target] : []));
  }
  selectCard(token?: Token): Receipt {
    const reason = this.validate(token, true);
    if (reason) return reject(reason);
    if (!this.getLegalTargets(token).length) return reject("target");
    this.s.selected = token!;
    return { ok: true, events: [] };
  }
  cancelSelection() {
    this.s.selected = null;
  }
  playCard(token?: Token, target: string | null = null): Receipt {
    const reason = this.validate(token, true);
    if (reason) return reject(reason);
    if (this.selection && token !== this.selection) return reject("selection");
    if (target && this.s.entities.some((e) => e.id === target && !e.is_alive)) return reject("dead");
    if (!this.getLegalTargets(token).includes(target)) return reject("target");
    return this.commit({ kind: "play", slot: token!.slot!, copy: token!.copy!, target });
  }
  previewPlay(token?: Token, target: string | null = null): Receipt {
    const reason = this.validate(token, true);
    if (reason) return reject(reason);
    if (this.selection && token !== this.selection) return reject("selection");
    const clone = CombatStepper.fromJSON(this.toJSON(), this.cards, this.enemyCards);
    return clone.playCard(clone.selection ?? clone.capture(token!.slot), target);
  }
  endTurn(token?: Token): Receipt {
    const reason = this.validate(token);
    return reason ? reject(reason) : this.commit({ kind: "end" });
  }
  advance(): Receipt {
    const result = this.resolveAdvance();
    if (!result.ok || !result.events.some(e => (e.type === "draw" || e.type === "discard") &&
      this.s.entities.some(a => !a.is_player && a.id === e.id))) return result;
    return { ok: true, events: publicEvents(result.events) };
  }
  /** Privileged receipt for the campaign and batch replay. */
  resolveAdvance(): Receipt {
    if (this.outcome) return reject("terminal");
    if (this.actor?.is_player) return reject("phase");
    return this.commit(this.recommend()!);
  }

  /** Project CT assuming passes. No RNG calls, draws, or card information. */
  previewTurnOrder(count: number): string[] {
    if (!Number.isSafeInteger(count) || count < 1 || this.outcome) return [];
    if (this.s.hazard) return this.s.hazard.queue.slice(0, count);
    const clone = CombatStepper.fromJSON(this.toJSON(), this.cards, this.enemyCards);
    const result: string[] = [];
    if (clone.actor) clone.commit({ kind: "end" }, true);
    while (!clone.outcome && result.length < count) {
      const receipt = clone.commit({ kind: "advance" }, true);
      for (const ev of receipt.events) if (ev.type === "turn") result.push(ev.id);
      if (clone.actor) clone.commit({ kind: "end" }, true);
    }
    return result;
  }

  recommend(strategy?: PlayerStrategy): Decision | undefined {
    if (this.s.forced) return { ...this.s.forced };
    const legal = this.legal();
    if (legal.length <= 1) return legal[0];
    if (this.s.hazard) return puzzle.best(this.s, this.cards, legal);
    const e = this.actor!;
    const plays = legal.filter((p): p is Play => p.kind === "play");
    const cards = e.hand.filter((c) => plays.some((p) => p.copy === c)).map((c) => this.card(c));
    const allies = this.s.entities.filter((a) => a.is_alive && a.is_player === e.is_player);
    const foes = this.s.entities.filter((a) => a.is_alive && a.is_player !== e.is_player);
    if (!foes.length) return plays[0];
    const visible = foes.map(a => ({ ...a, card_pool: [], hand: [], hand_slots: [], draw_pile: [], discard_pile: [] }));
    const team = allies.map(a => ({ ...a, draw_pile: [], discard_pile: [] }));
    const proposal = propose(team.find(a => a.id === e.id)!, cards, team, visible, this.turn, strategy);
    if (!proposal) return { kind: "end" };
    const choices = plays.filter((p) => this.card(p.copy) === proposal[0]);
    if (!choices.length) {
      this.s.invalid++;
      return { kind: "end" };
    }
    for (const preferred of [...proposal[1], e]) {
      const match = choices.find((p) => p.target === preferred.id);
      if (match) return match;
    }
    return choices[0];
  }

  private pulse(clock: Environment, events: StepEvent[]) {
    clock.remaining--;
    for (const e of this.s.entities) {
      if (!e.is_alive) continue;
      const mods = [...e.active_modifiers];
      for (const [i, m] of clock.terms.entries()) {
        if (m.stat === Stat.HP && m.operation === Operation.FLAT_SUB) {
          hpEvent(e, -Math.max(0, m.value - getCurrentStat(e, Stat.Defense)), events, "pulse", "environment");
          if (!e.is_alive) break;
        } else
          events.push({
            type: "grant",
            id: e.id,
            term: grant(e, mods, m, "hazard", "pulse", i, "environment"),
          });
      }
      replaceModifiers(e, mods);
    }
  }

  private finish(events: StepEvent[]) {
    const e = this.actor!;
    events.push({ type: "discard", id: e.id, copies: [...e.hand] });
    discardHand(e);
    e.hand_slots = [];
    expire(e, this.s.cutoff, events);
    this.s.actor = null;
  }

  private check(events: StepEvent[]) {
    const s = this.s;
    if (!s.entities.some((e) => e.is_player && e.is_alive)) s.outcome = "defeat";
    else if (s.environment) {
      if (!s.environment.remaining) s.outcome = "victory";
    } else if (!s.entities.some((e) => !e.is_player && e.is_alive)) s.outcome = "victory";
    else if (!this.actor && s.turn >= COMBAT_TURN_CAP) s.outcome = "timeout";
    if (s.outcome && this.actor) this.finish(events);
    if (s.outcome) events.push({ type: "outcome", value: s.outcome });
  }

  private commit(cmd: Decision, project = false): Receipt {
    const s = this.s;
    const events: StepEvent[] = [];
    const prior = this.actor;
    if (s.plans) s.forced = null;
    s.selected = null;
    if (cmd.kind === "impact") puzzle.impact(s, this.cards, events);
    else if (cmd.kind === "brace") {
      puzzle.brace(this.actor!, s.entities.find(e => e.id === cmd.target)!, events);
      this.finish(events);
    } else if (cmd.kind === "advance") {
      const next = s.hazard?.queue.shift();
      if (s.hazard) s.hazard.played = false;
      const e = next ? s.entities.find(a => a.id === next)! : tickUntilNextTurn(s.entities, s.environment);
      s.turn++;
      events.push({ type: "turn", id: e.id });
      if ("remaining" in e) this.pulse(e, events);
      else s.cutoff = start(e, events, s.profile);
      if ("is_alive" in e && e.is_alive) {
        s.actor = e.id;
        const plan = s.plans?.[e.id];
        if (!project && plan) {
          delete s.plans![e.id];
          deal(e, plan);
          let why = plan.broken ?? reason(e, plan.play, s.entities, this.enemyCards);
          if (!why && !plan.play && this.legal().length > 1) why = "new options";
          s.forced = why ? null : plan.play;
          events.push({ type: "intent", id: e.id, value: why ?? (s.forced ? "committed" : "pass") });
        } else if (!project) drawCards(e, HAND_SIZE, this.rng);
        e.hand_slots = e.hand.map((_, i) => i);
        events.push({ type: "draw", id: e.id, copies: [...e.hand] });
      }
    } else if (cmd.kind === "play") {
      const e = this.actor!;
      if (s.hazard) s.hazard.played = true;
      const idx = e.hand_slots!.indexOf(cmd.slot);
      const picks = s.entities.filter((a) => a.id === cmd.target);
      events.push(...playCard(this.card(cmd.copy), e, picks, s.entities));
      e.discard_pile.push(...e.hand.splice(idx, 1));
      e.hand_slots!.splice(idx, 1);
      events.push({ type: "discard", id: e.id, copies: [cmd.copy] });
      if (!e.is_alive) this.finish(events);
    } else this.finish(events);
    if (s.hazard) s.hazard.queue = s.entities.filter(a => a.is_alive && s.hazard!.queue.includes(a.id)).map(a => a.id);
    this.check(events);
    if (!project && s.plans) {
      const alive = new Set(s.entities.filter(a => a.is_alive).map(a => a.id));
      for (const [id, p] of Object.entries(s.plans)) {
        if (!alive.has(id) || s.outcome) {
          events.push({ type: "intent", id, value: alive.has(id) ? "battle ended" : "caster" });
          delete s.plans[id];
        } else if (!p.broken && p.play?.target && !alive.has(p.play.target)) {
          p.broken = "target";
          events.push({ type: "intent", id, value: "target" });
        }
      }
      if (!s.outcome && prior && !prior.is_player && prior.is_alive && !this.actor)
        s.plans[prior.id] = reserve(s, prior, this.enemyCards);
    }
    s.revision++;
    events.push({ type: "phase", value: s.outcome ?? s.actor ?? "ready" });
    return { ok: true, events: structuredClone(events) };
  }
}
