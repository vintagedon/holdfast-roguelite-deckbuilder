import { describe, expect, it } from "vitest";
import { loadGameDataFromPath } from "../loader.node";
import { CombatStepper } from "../combatStepper";
import { Operation, Stacking, Stat, Target, type Card, type CombatEntity } from "../types";

const entity = (id: string, player: boolean, hp = 50_000): CombatEntity => ({
  id,
  name: id,
  base_stats: { HP: hp, Power: 10_000, Speed: 100_000, Defense: 2_000, Energy: 3_000 },
  active_modifiers: [],
  ct: 0,
  is_player: player,
  card_pool: ["strike"],
  is_alive: true,
  current_energy: 0,
  draw_pile: [],
  hand: [],
  discard_pile: [],
});

const strike: Card = {
  id: "strike",
  name: "Strike",
  energy_cost: 1,
  effects: [
    {
      stat: Stat.HP,
      operation: Operation.FLAT_SUB,
      value: 15_000,
      duration: 0,
      target: Target.ENEMY_SINGLE,
      stacking: Stacking.replace,
      tags: [],
    },
  ],
  tags: [],
  deck_copies: 5,
  upgrade_tier: 0,
  upgrade_paths: {},
};

const create = () =>
  new CombatStepper([entity("hero", true)], [entity("enemy", false, 200_000)], { strike }, { seed: 7 });
describe("CombatStepper", () => {
  it("waits for explicit play, preserves duplicate slots and rejects bad gestures atomically", () => {
    const b = create(),
      control = create();
    expect(b.advance().events.map((e) => e.type)).toEqual(["turn", "draw", "phase"]);
    control.advance();
    const start = b.toJSON();
    const token = b.capture(2);
    expect(b.currentActor).toBe("hero");
    for (const bad of [
      () => b.playCard(),
      () => b.playCard(control.capture(2), "enemy"),
      () => b.advance(),
      () => b.playCard(token, "hero"),
      () => b.playCard(b.capture(5), "enemy"),
      () => b.playCard(token),
    ]) {
      expect(bad().ok).toBe(false);
      expect(b.toJSON()).toEqual(start);
      expect(b.legal()).toEqual(control.legal());
    }
    for (let i = 0; i < 500; i++) {
      expect(b.selectCard(token).ok).toBe(true);
      expect(b.previewTurnOrder(2)).toEqual(["enemy", "hero"]);
      expect(b.getLegalTargets(token)).toEqual(["enemy"]);
      b.previewPlay(token, "enemy");
      b.cancelSelection();
    }
    expect(b.toJSON()).toEqual(start);
    const preview = b.previewPlay(token, "enemy");
    const receipt = b.playCard(token, "enemy");
    expect(receipt).toEqual(preview);
    expect(receipt).toEqual(control.playCard(control.capture(2), "enemy"));
    expect(b.toJSON()).toEqual(control.toJSON());
    expect(b.snapshot().entities[0].hand_slots).toEqual([0, 1, 3, 4]);
    expect(b.snapshot().entities[0].discard_pile).toEqual([token.copy]);
    expect(b.playCard(token, "enemy")).toMatchObject({ reason: "stale" });
    const end = b.capture();
    b.endTurn(end);
    const after = b.toJSON();
    expect(b.endTurn(end).ok).toBe(false);
    expect(b.toJSON()).toEqual(after);
  });
  it("resolves enemy payments with no player commands, and restores", () => {
    const b = create();
    b.advance();
    b.endTurn(b.capture());
    b.advance();
    const before = b.toJSON();
    expect(b.selectCard(b.capture(0)).ok).toBe(false);
    expect(b.toJSON()).toEqual(before);
    expect(b.advance().events[0]).toMatchObject({ type: "payment", paidRaw: 1000, id: "enemy" });
    const restored = CombatStepper.fromJSON(b.toJSON(), { strike });
    expect(restored.toJSON()).toEqual(b.toJSON());
    expect(restored.advance()).toEqual(b.advance());
  });
  it("pays exact cost, including zero, without negative energy or permanent gains", () => {
    for (const energy of [0, 1999, 2000, 3000])
      for (const cost of [0, 2, 4]) {
        const hero = entity("hero", true);
        hero.base_stats.Energy = energy;
        const b = new CombatStepper([hero], [entity("enemy", false)], {
          strike: { ...strike, energy_cost: cost },
        });
        b.advance();
        const before = b.toJSON();
        const result = b.playCard(b.capture(0), "enemy");
        expect(result.ok).toBe(energy >= cost * 1000);
        if (!result.ok) expect(b.toJSON()).toEqual(before);
        else expect(b.snapshot().entities[0].current_energy).toBe(energy - cost * 1000);
      }
  });
});

it("keeps A, B at slots 0 and 1 when the last A is paid for", () => {
  const hero = entity("hero", true),
    foe = entity("foe", false);
  hero.card_pool = ["strike", "other"];
  const cards = { strike: { ...strike, deck_copies: 2 }, other: { ...strike, id: "other", deck_copies: 1 } };
  const b = new CombatStepper([hero], [foe], cards, { seed: 0 });
  b.advance();
  const actor = b.snapshot().entities[0];
  expect(actor.hand).toEqual(["strike#0", "other#2", "strike#1"]);
  const t = b.capture(2);
  expect(b.playCard(t, foe.id).ok).toBe(true);
  expect(b.snapshot().entities[0]).toMatchObject({
    hand: ["strike#0", "other#2"],
    hand_slots: [0, 1],
    discard_pile: [t.copy],
  });
});
it("requires an explicit automatic play, refreshes Deep Focus and distinguishes dead targets", async () => {
  const data = await loadGameDataFromPath("../data");
  for (const energy of [0, 3000]) {
    const hero = entity("hero", true);
    const dead = { ...entity("dead", false), is_alive: false, current_hp: 0 };
    hero.card_pool = ["deep_focus_01"];
    hero.base_stats.Energy = energy;
    const foe = entity("foe", false);
    foe.card_pool = [];
    const b = new CombatStepper([hero], [dead, foe], data.cards_by_id);
    b.advance();
    const t = b.capture(0),
      before = b.toJSON();
    expect(b.getLegalTargets(t)).toEqual(energy ? [null] : []);
    if (!energy) {
      expect(b.playCard(t)).toMatchObject({ reason: "unaffordable" });
    } else {
      expect(b.playCard(t, "dead")).toMatchObject({ reason: "dead" });
      expect(b.playCard(t, "hero")).toMatchObject({ reason: "target" });
    }
    expect(b.toJSON()).toEqual(before);
    if (energy) {
      expect(b.selectCard(t).ok).toBe(true);
      expect(b.revision).toBe(1);
      expect(b.playCard(t)).toEqual(expect.objectContaining({ ok: true }));
      expect(b.snapshot().entities[0].current_energy).toBe(energy);
    }
    b.endTurn(b.capture());
    for (let i = 0; i < 3; i++) b.advance();
    expect(b.currentActor).toBe("hero");
    expect(b.snapshot().entities[0].current_energy).toBe(energy);
  }
});
it("resolves the final legal hit before the cap and refuses further advance", () => {
  const b = create();
  b.advance();
  const state = b.toJSON();
  state.turn = 200;
  state.entities[1].current_hp = 1;
  const c = CombatStepper.fromJSON(state, { strike });
  expect(c.playCard(c.capture(0), "enemy").ok).toBe(true);
  expect(c.outcome).toBe("victory");
  const terminal = c.toJSON();
  expect(c.advance()).toMatchObject({ ok: false, reason: "terminal" });
  expect(c.toJSON()).toEqual(terminal);
});

it("scores support on the wounded ally even with a healthy caster", async () => {
  const {AggressiveAI, DefensiveAI, BalancedAI} = await import("../strategies");
  const data = await loadGameDataFromPath("../data");
  const caster = entity("hero",true), ally = entity("ally",true);
  caster.current_energy = 3000;
  ally.current_hp = 1000;
  for (const ai of [new AggressiveAI(),new DefensiveAI(),new BalancedAI()]) {
    expect(ai.selectCard(caster,[data.cards_by_id.phalanx_01],[caster,ally],[entity("foe",false)])![1]).toEqual([ally]);
  }
});

it("presents 310 raw HP as living and hides draw and discard copies", async () => {
  const { publicEvents } = await import("../public");
  const hp = {type:"tick" as const,id:"hero",source:"burn",damageDisplay:4,damageRaw:4000,
    healingDisplay:0,healingRaw:0,hpRaw:310,hpDisplay:0};
  expect(publicEvents([{type:"draw",id:"foe",copies:["secret"]},hp,
    {type:"discard",id:"foe",copies:["secret"]}])).toEqual([{...hp,hpDisplay:0.31}]);
});
