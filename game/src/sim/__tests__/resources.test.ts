import { expect, it } from "vitest";
import { loadGameDataFromPath } from "../loader.node";
import { normalizeModifier } from "../loader";
import { displayCard, displayTree } from "../display";
import { createCombatEntity, changeHp, maximumHp, replaceModifiers, getCurrentStat } from "../turnOrder";
import { Operation, Stat } from "../types";
import { CampaignStepper } from "../campaignStepper";

it("normalizes all terms without scaling world values or leaking tag arrays", async () => {
  const data = await loadGameDataFromPath("../data");
  const terms = structuredClone(data.world_deck).flatMap((w) => [...w.upside, ...w.downside]);
  expect(new Set(terms.map((t) => t.tags)).size).toBe(40);
  expect(terms.every((t) => Array.isArray(t.tags))).toBe(true);
  for (const key of ["stat", "operation", "target", "duration", "value", "stacking", "tags"]) {
    expect(() => normalizeModifier({ ...terms[0], [key]: null })).toThrow();
  }
  const card = data.cards_by_id.arcane_strike_01;
  expect(displayCard(card).effects[0].value).toBe(15);
  expect(card.effects[0].value).toBe(15000);
  expect(Object.isFrozen(displayTree(data.upgrade_trees[card.id])["1A"].added_effects[0])).toBe(true);
  const hero = createCombatEntity(data.characters[0]);
  changeHp(hero, -18000);
  expect([hero.current_hp, maximumHp(hero)]).toEqual([122000, 140000]);
  changeHp(hero, 28000);
  expect(hero.current_hp).toBe(140000);
  const e = createCombatEntity({ ...data.characters[0], base_stats: { ...hero.base_stats, HP: 100000 } });
  changeHp(e, -40000);
  const shrink = [{ ...terms[0], stat: Stat.HP, operation: Operation.PCT_SUB, value: 20 }];
  replaceModifiers(e, shrink);
  for (let i = 0; i < 100; i++) expect(getCurrentStat(e, Stat.HP)).toBe(48000);
  replaceModifiers(e, []);
  expect(e.current_hp).toBe(60000);
  replaceModifiers(e, shrink);
  changeHp(e, -8000);
  replaceModifiers(e, []);
  expect(e.current_hp).toBe(50000);
  changeHp(e, -50000);
  changeHp(e, 10000);
  expect(e.current_hp).toBe(0);
});

it("addresses each generated slot and encounter after an immediate round trip", async () => {
  const data = await loadGameDataFromPath("../data");
  for (const seed of [2244, 3126, ...Array.from({ length: 500 }, (_, i) => i + 1)]) {
    const step = new CampaignStepper(seed, data);
    const json = step.toJSON();
    const enemies = json.enemyRegistry.map((e) => e.id);
    const refs = step.state.region_states.flatMap((r) =>
      r.region.encounters.flatMap((e) => (e.type === "combat" ? e.enemies : [])),
    );
    expect(refs).toEqual(enemies);
    expect(new Set(refs).size).toBe(refs.length);
    expect(new Set(step.state.region_states.map((r) => r.region.id)).size).toBe(6);
    expect(new Set(step.state.roster.map((c) => c.id)).size).toBe(2);
    expect(JSON.stringify(CampaignStepper.fromJSON(JSON.parse(JSON.stringify(json)), data).toJSON())).toBe(
      JSON.stringify(json),
    );
  }
}, 30000);
