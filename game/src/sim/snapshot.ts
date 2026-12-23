import type { CampaignStepperState } from "./campaignStepper";
import { pending, pool, upgrades } from "./campaign";
import { getCurrentStat, maximumHp } from "./turnOrder";
import { AiHeuristic, COMBAT_TURN_CAP, Stat, type GameData } from "./types";
import { normalizeModifier } from "./loader";

// Accidental corruption and content identity only. Saves are local, untrusted JSON.
export function fingerprint(value: unknown) {
  const json = JSON.stringify(value);
  let hash = 2166136261;
  for (let i = 0; i < json.length; i++) hash = Math.imul(hash ^ json.charCodeAt(i), 16777619);
  return json.length + "-" + (hash >>> 0).toString(16);
}
const unique = (ids: string[]) => new Set(ids).size === ids.length;
const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
function requireValid(ok: unknown) {
  if (!ok) throw new Error("Invalid v2 campaign");
}

export function validate(input: CampaignStepperState, data: GameData) {
  if (input?.version !== 2) throw new Error("Unsupported save version. A v2 save is required.");
  const { checksum, ...s } = input;
  requireValid(s.content === fingerprint(data) && checksum === fingerprint(s));
  const { state, combat, rng, phase } = s;
  const ids = state.roster.map((c) => c.id);
  const regions = state.region_states;
  requireValid(natural(s.encounterIndex) && s.encounterIndex < 3 && typeof s.eventDone === "boolean");
  requireValid(
    s.selectedRegionIndex === null ||
      (natural(s.selectedRegionIndex) && s.selectedRegionIndex < regions.length),
  );
  requireValid(natural(s.revision) && natural(state.resources) && natural(state.skip_tokens));
  requireValid(
    regions.length === 6 &&
      regions.every((r, i) => r.region.id === "region-" + (i + 1) && r.region.encounters.length === 3),
  );
  requireValid(
    regions.filter((r) => r.conquered).length === state.turn_number &&
      s.participants.length === state.turn_number,
  );
  requireValid(ids.length === 2 + state.drafted_characters.length && unique(ids));
  for (const c of [...state.roster, ...s.draftCandidates]) {
    requireValid(typeof c.name === "string" && Object.values(Stat).every((k) => natural(c.base_stats[k])));
    normalizeModifier(c.innate_passive);
  }
  for (const r of regions) {
    requireValid(
      natural(r.research_level) &&
        r.research_level <= r.region.research_layers.length &&
        typeof r.conquered === "boolean",
    );
    r.region.modifier_stack.forEach(normalizeModifier);
    normalizeModifier(r.region.meta_reward);
    for (const encounter of r.region.encounters) {
      if (encounter.type === "event") {
        requireValid(encounter.choices.length > 0);
        for (const c of encounter.choices) [...c.cost, ...c.effects].forEach(normalizeModifier);
      } else if (encounter.type === "hazard") {
        requireValid(natural(encounter.hazard_duration) && encounter.hazard_duration > 0);
        encounter.hazard_modifiers.forEach(normalizeModifier);
      } else requireValid(encounter.type === "combat" && encounter.enemies.length > 0);
    }
  }
  for (const group of [...s.participants, s.selectedPartyIds])
    requireValid(unique(group) && group.every((id) => ids.includes(id)) && group.length <= 3);
  const foes = regions.flatMap((r) =>
    r.region.encounters.flatMap((e) => (e.type === "combat" ? e.enemies : [])),
  );
  requireValid(
    unique(foes) &&
      s.enemyRegistry.length === foes.length &&
      s.enemyRegistry.every((e, i) => e.id === foes[i]),
  );
  requireValid(
    natural(rng.callCount) &&
      natural(rng.index) &&
      rng.index <= 624 &&
      rng.mt.length === 624 &&
      rng.mt.every((n) => natural(n) && n <= 0xffffffff),
  );
  for (const e of s.enemyRegistry) {
    requireValid(/^enemy-\d+:/.test(e.id) && !ids.includes(e.id) && typeof e.name === "string");
    requireValid(Object.keys(e.base_stats).length === Object.values(Stat).length &&
      Object.values(Stat).every(k => natural(e.base_stats[k]) && e.base_stats[k] > 0));
    requireValid(typeof e.is_elite === "boolean" && Object.values(AiHeuristic).includes(e.ai_heuristic_tag));
    requireValid(e.card_pool.length > 0 && unique(e.card_pool) && e.card_pool.every(id => pool(data).includes(id)));
  }
  const worlds = [...s.offers.map((o) => o.id), ...s.worldCandidates, ...s.remaining];
  requireValid(
    unique(worlds) &&
      worlds.length === data.world_deck.length &&
      data.world_deck.every((w) => worlds.includes(w.id)),
  );
  requireValid(s.offers.every((o) => o.pending === pending(o.id) && typeof o.accept === "boolean"));
  const terms = s.offers
    .filter((o) => o.accept && !o.pending)
    .flatMap((o) => {
      const w = data.world_deck.find((w) => w.id === o.id)!;
      return [...w.upside, ...w.downside];
    });
  requireValid(JSON.stringify(terms) === JSON.stringify(state.active_world_modifiers));
  const applied: Record<string, string[]> = {};
  for (const [card, branch] of s.history) {
    requireValid(
      upgrades({ ...state, card_upgrades_applied: applied }, data).some(
        (u) => u.card === card && u.branch === branch,
      ),
    );
    (applied[card] ??= []).push(branch);
  }
  requireValid(JSON.stringify(applied) === JSON.stringify(state.card_upgrades_applied));
  requireValid(
    natural(s.upgradesLeft) &&
      s.history.length + s.upgradesLeft === s.participants.slice(0, 5).reduce((n, a) => n + a.length, 0),
  );
  requireValid(
    [
      "REGION_SELECT",
      "PARTY_SELECT",
      "ENCOUNTER_ACTIVE",
      "POST_CONQUEST_UPGRADES",
      "POST_CONQUEST_DRAFT",
      "WORLD_PHASE",
      "RESEARCH_PHASE",
      "VICTORY",
      "DEFEAT",
    ].includes(phase),
  );
  requireValid(
    (phase === "WORLD_PHASE") === s.worldCandidates.length > 0 &&
      (phase === "POST_CONQUEST_UPGRADES") === s.upgradesLeft > 0,
  );
  requireValid(
    s.draftCandidates.length === (phase === "POST_CONQUEST_DRAFT" ? 3 : 0) &&
      s.draftCandidates.every((c, i) => c.id === `draft-${state.turn_number}-${i}`),
  );
  requireValid(
    (phase === "DEFEAT") === state.game_over &&
      (phase === "VICTORY") === state.victory &&
      state.victory === (state.turn_number === 6),
  );
  const rs = regions[s.selectedRegionIndex ?? -1],
    enc = rs?.region.encounters[s.encounterIndex];
  requireValid(
    (phase === "ENCOUNTER_ACTIVE" || phase === "PARTY_SELECT" || phase === "DEFEAT") === !!enc &&
      !rs?.conquered,
  );
  requireValid(
    enc || (s.selectedRegionIndex === null && s.encounterIndex === 0 && !s.selectedPartyIds.length),
  );
  if (phase === "PARTY_SELECT") requireValid(!s.selectedPartyIds.length && s.encounterIndex === 0);
  requireValid(!!combat === (phase === "ENCOUNTER_ACTIVE" && enc?.type !== "event"));
  requireValid(!s.eventDone || (phase === "ENCOUNTER_ACTIVE" && enc?.type === "event"));
  requireValid(JSON.stringify(s.party.map((e) => e.id)) === JSON.stringify(s.selectedPartyIds));
  const playerCards = pool(data);
  for (const e of s.party)
    requireValid(
      !e.ct && !e.current_energy && !e.hand.length && !e.draw_pile.length && !e.discard_pile.length,
    );
  for (const e of [...s.party, ...(combat?.entities ?? [])]) {
    const hero = state.roster.find((c) => c.id === e.id);
    const foe = s.enemyRegistry.find((c) => c.id === e.id);
    const original = hero ?? foe;
    requireValid(
      e.is_player === !!hero &&
        original &&
        original.name === e.name &&
        Object.values(Stat).every(
          (k) => natural(e.base_stats[k]) && e.base_stats[k] === original.base_stats[k],
        ),
    );
    requireValid(JSON.stringify(e.card_pool) === JSON.stringify(hero ? playerCards : foe?.card_pool));
    if (foe) requireValid(e.ai_heuristic === foe.ai_heuristic_tag);
    const hp = getCurrentStat(e, Stat.HP);
    requireValid(
      natural(e.ct) &&
        natural(e.current_energy) &&
        natural(hp) &&
        e.current_hp === hp &&
        hp <= maximumHp(e) &&
        e.is_alive === hp > 0,
    );
    for (const m of e.active_modifiers) {
      normalizeModifier(m);
      requireValid(
        m.duration !== 0 &&
          m.scope &&
          ["combat", "region", "event", "hazard", "trait", "world", "outpost"].includes(m.scope) &&
          m.family?.startsWith(m.scope + "/") &&
          m.family.endsWith("/" + e.id) &&
          typeof m.periodic === "boolean" &&
          natural(m.sequence!) &&
          m.sequence! > 0 &&
          natural(e.application!) &&
          m.sequence! <= e.application!,
      );
    }
  }
  const paidSkips = s.offers.filter((o) => !o.accept).length;
  requireValid(state.skip_tokens === Math.min(5, state.turn_number) - paidSkips);
  requireValid(s.participants.every((p) => p.length > 0));
  requireValid(
    ids.slice(0, 2).every((id) => /^starter-[0-4]$/.test(id)) &&
      state.drafted_characters.every(
        (id, i) => ids[i + 2] === id && new RegExp("^draft-" + (i + 1) + "-[0-2]$").test(id),
      ),
  );
  const drafts =
    Math.min(5, state.turn_number) -
    Number(phase === "POST_CONQUEST_UPGRADES" || phase === "POST_CONQUEST_DRAFT");
  requireValid(
    drafts === state.drafted_characters.length &&
      s.offers.length + s.worldCandidates.length === Math.min(drafts * 3, worlds.length),
  );
  requireValid(!enc || phase === "PARTY_SELECT" || s.selectedPartyIds.length > 0);
  if (phase === "ENCOUNTER_ACTIVE") requireValid(s.party.some((e) => e.is_alive));
  if (combat) {
    requireValid(natural(combat.cutoff) && natural(combat.invalid) && combat.revision >= combat.turn);
    if (!combat.environment) requireValid(combat.turn <= COMBAT_TURN_CAP);
    for (const [i, e] of s.party.entries()) if (!e.is_alive) requireValid(!combat.entities[i].is_alive);
    requireValid(
      combat.encounter === rs.region.id + "/" + s.encounterIndex &&
        JSON.stringify(rng) === JSON.stringify(combat.rng),
    );
    requireValid(
      !!combat.environment === (enc?.type === "hazard") && natural(combat.revision) && natural(combat.turn),
    );
    const actorIds = [...s.selectedPartyIds, ...(enc?.type === "combat" ? enc.enemies : [])];
    requireValid(JSON.stringify(combat.entities.map((e) => e.id)) === JSON.stringify(actorIds));
    for (const e of combat.entities) {
      const copies = [...e.draw_pile, ...e.hand, ...e.discard_pile];
      const deck = e.card_pool
        .flatMap((id) => Array(data.cards_by_id[id].deck_copies).fill(id))
        .map((id, i) => id + "#" + i);
      requireValid(
        unique(copies) &&
          copies.every((id) => deck.includes(id)) &&
          (copies.length === deck.length || (!e.is_alive && !copies.length)),
      );
      requireValid(
        e.hand.length === e.hand_slots?.length &&
          e.hand.length <= 5 &&
          e.hand_slots.every((v, i, a) => natural(v) && v < 5 && (!i || v > a[i - 1])),
      );
      requireValid(!e.hand.length || combat.actor === e.id);
    }
    const alive = combat.entities.some((e) => e.is_player && e.is_alive);
    const won = combat.environment
      ? combat.environment.remaining === 0
      : !combat.entities.some((e) => !e.is_player && e.is_alive);
    if (combat.environment)
      requireValid(
        enc?.type === "hazard" &&
          combat.environment.id === "environment" &&
          natural(combat.environment.remaining) &&
          combat.environment.remaining <= enc.hazard_duration &&
          natural(combat.environment.ct) &&
          JSON.stringify(combat.environment.terms) === JSON.stringify(enc.hazard_modifiers),
      );
    requireValid(
      combat.outcome ===
        (!alive
          ? "defeat"
          : won
            ? "victory"
            : !combat.environment && combat.turn >= COMBAT_TURN_CAP && !combat.actor
              ? "timeout"
              : null),
    );
    const actor = combat.entities.find((e) => e.id === combat.actor);
    requireValid(
      combat.actor === null ||
        (actor?.is_alive && !combat.outcome && combat.turn > 0 && combat.cutoff <= (actor.application ?? 0)),
    );
    const t = combat.selected;
    if (t)
      requireValid(
        actor?.is_player &&
          t.actor === actor.id &&
          t.encounter === combat.encounter &&
          t.revision === combat.revision &&
          !!t.copy &&
          actor.hand[actor.hand_slots!.indexOf(t.slot!)] === t.copy,
      );
  }
}
