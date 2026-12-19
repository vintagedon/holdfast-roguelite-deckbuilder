/** @vitest-environment happy-dom */
import { expect, it } from "vitest";
import { CampaignStepper, type Command } from "../campaignStepper";
import { fingerprint } from "../snapshot";
import { loadGameDataFromPath } from "../loader.node";
import { loadCampaign, saveCampaign } from "../../systems/saveLoad";
import { characterToCombatEntity, applyCardUpgrade, pending } from "../campaign";
import { Stat, type Card } from "../types";
import { getCurrentStat, maximumHp } from "../turnOrder";
import { carry } from "../encounters";
import { CombatStepper } from "../combatStepper";
const data = await loadGameDataFromPath("../data");

function step(s: CampaignStepper, cmd: Command = s.recommend()!) {
  const token = s.capture(cmd.kind === "play" ? cmd.slot : undefined);
  if (!s.submit(cmd, token).ok) throw new Error("rejected " + JSON.stringify(cmd));
}
it("preserves legacy, corrupt and incompatible saves and refuses bad references even with a fresh checksum", () => {
  localStorage.setItem("holdfast_save", "old");
  expect(() => loadCampaign(data)).toThrow(/legacy/);
  const s = new CampaignStepper(88, data);
  step(s);
  step(s);
  step(s);
  saveCampaign(s);
  expect(localStorage.getItem("holdfast_save")).toBe("old");
  expect(JSON.stringify(loadCampaign(data))).toBe(JSON.stringify(s));
  expect(() => loadCampaign({ ...data, world_deck: [] })).toThrow();
  for (const corrupt of ["{", "{}", '{"version":1}', '{"version":2}']) {
    localStorage.setItem("holdfast_save_v2", corrupt);
    expect(() => loadCampaign(data)).toThrow();
    expect(localStorage.getItem("holdfast_save_v2")).toBe(corrupt);
  }
  for (const key of [
    "copy",
    "identity",
    "upgrade",
    "rng",
    "pool",
    "result",
    "candidate",
    "hp",
    "side",
    "phase",
    "ct",
    "scope",
  ]) {
    const { checksum, ...v } = s.toJSON();
    if (key === "copy") v.combat!.entities[0].draw_pile.push("bogus");
    if (key === "identity") v.state.roster[1].id = v.state.roster[0].id;
    if (key === "upgrade") v.history.push(["arcane_strike_01", "3A_from_2A"]);
    if (key === "rng") v.rng.index = 625;
    if (key === "pool") v.remaining.push(v.remaining[0]);
    if (key === "result") v.state.victory = true;
    if (key === "hp") v.combat!.entities[0].current_hp = -1;
    if (key === "side") v.combat!.entities[0].is_player = false;
    if (key === "ct") v.combat!.entities[0].ct = -1;
    if (key === "scope") v.party[0].active_modifiers[0].sequence = 0;
    if (key === "phase") v.encounterIndex = -1;
    if (key === "candidate") v.worldCandidates.push("missing");
    expect(() => CampaignStepper.fromJSON({ ...v, checksum: fingerprint(v) }, data)).toThrow();
  }
});

it("keeps all twenty offers serializable and pending pairs inert across real generation", () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 80 && seen.size < 20; seed++) {
    let s = new CampaignStepper(seed, data);
    for (let i = 0; i < 1200 && s.legal().length; i++) {
      if (s.offer) {
        const { id, pending: inert } = s.offer;
        const count = s.state.active_world_modifiers.length;
        const result = s.submit({ kind: "world", id, accept: true }, s.capture());
        expect(result.ok).toBe(true);
        expect(JSON.stringify(result.events).includes("pending")).toBe(inert);
        s = CampaignStepper.fromJSON(s.toJSON(), data);
        expect(s.state.active_world_modifiers).toHaveLength(count + (inert ? 0 : 2));
        expect(s.toJSON().offers.at(-1)).toEqual({ id, accept: true, pending: inert });
        seen.add(id);
      } else if (s.phase === "RESEARCH_PHASE") break;
      else step(s);
    }
  }
  expect(seen.size).toBe(20);
}, 20000);

it("applies four complete world pairs at authored scale for the player", () => {
  const expected = [
    [112000, 104000],
    [5000, 9000],
    [16800, 15000],
    [57500, 56000],
  ];
  const stats = [
    [Stat.HP, Stat.Speed],
    [Stat.Energy, Stat.Power],
    [Stat.Power, Stat.Defense],
    [Stat.Defense, Stat.Speed],
  ];
  for (const [i, w] of data.world_deck.slice(0, 4).entries()) {
    expect(pending(w.id)).toBe(false);
    const e = characterToCombatEntity(data.characters[0], [...w.upside, ...w.downside], []);
    expect(stats[i].map((k) => getCurrentStat(e, k))).toEqual(expected[i]);
    expect(e.active_modifiers.filter((m) => m.scope === "world").every((m) => m.duration === -1)).toBe(true);
  }
  expect(maximumHp(characterToCombatEntity(data.characters[0], [], []))).toBe(140000);
});

it("resolves each tier-three path against an enemy using the unchanged base card", () => {
  const base = data.cards_by_id.arcane_strike_01;
  for (const path of [
    ["1A", "2A_from_1A", "3A_from_2A"],
    ["1B", "2B_from_1B", "3B_from_2B"],
  ]) {
    const upgraded = path.reduce<Card>((c, k) => applyCardUpgrade(c, k, data.upgrade_trees), base);
    const hero = characterToCombatEntity(data.characters[0], [], []);
    hero.card_pool = [base.id];
    const foe = { ...hero, id: "mirror", is_player: false };
    const b = new CombatStepper([hero], [foe], { [base.id]: upgraded }, { enemyCards: data.cards_by_id });
    b.advance();
    const effects = b.playCard(b.capture(0), foe.id).events;
    expect(effects[0]).toMatchObject({ type: "payment", tier: 3 });
    if (path[0] === "1A") {
      // Vanguard defense goes from 23000 to 20000 × (100 + 15 − 15 − 10) / 100.
      expect(effects.flatMap((e) => (e.type === "hp" ? [e.damageRaw] : []))).toEqual([4000, 2000]);
    }
    expect(effects.filter((e) => e.type === "grant" || e.type === "hp")).toHaveLength(4);
    b.endTurn(b.capture());
    b.advance();
    const response = b.advance().events;
    expect(response[0]).toMatchObject({ type: "payment", tier: 0 });
    expect(response.filter((e) => e.type === "grant" || e.type === "hp")).toHaveLength(1);
  }
});

it("reaches a sixth conquest without a sixth draft, upgrade or world round", () => {
  const s = new CampaignStepper(42, data);
  for (let i = 0; i < 4000 && s.legal().length; i++) step(s);
  expect(s.state.victory).toBe(true);
  expect(s.toJSON().participants).toHaveLength(6);
  expect(s.state.drafted_characters).toHaveLength(5);
  expect(s.toJSON().offers).toHaveLength(15);
  expect(s.legal()).toEqual([]);
}, 15000);

it("keeps 1 HP and a fallen ally through encounter carry, restore and three safe hazards", () => {
  const live = characterToCombatEntity(data.characters[0], [], []);
  const fallen = characterToCombatEntity(data.characters[1], [], []);
  live.current_hp = 1000;
  fallen.current_hp = 0;
  fallen.is_alive = false;
  let party = [live, fallen];
  for (let i = 0; i < 3; i++) {
    const b = new CombatStepper(party, [], data.cards_by_id, {
      environment: { id: "environment", ct: 0, terms: [], remaining: 2 },
    });
    b.advance();
    const resumed = CombatStepper.fromJSON(JSON.parse(JSON.stringify(b)), data.cards_by_id);
    while (!resumed.outcome) {
      const result = resumed.currentActor ? resumed.endTurn(resumed.capture()) : resumed.advance();
      expect(result.ok).toBe(true);
    }
    party = carry(resumed.snapshot().entities);
    expect(party.map((e) => [e.current_hp, e.is_alive])).toEqual([
      [1000, true],
      [0, false],
    ]);
  }
});

it.each(["card", "stats", "collision"])("refuses future enemy %s before replacing a good save", (kind) => {
  const run = new CampaignStepper(1, data);
  saveCampaign(run);
  const good = localStorage.getItem("holdfast_save_v2");
  const {checksum, ...value} = run.toJSON();
  const foe = value.enemyRegistry[0];
  if (kind === "card") foe.card_pool[0] = "unknown";
  if (kind === "stats") Reflect.deleteProperty(foe.base_stats, "HP");
  if (kind === "collision") {
    const fight = value.state.region_states.flatMap(r=>r.region.encounters).find(e=>e.type==="combat")!;
    fight.enemies[0] = foe.id = value.state.roster[0].id;
  }
  expect(()=>CampaignStepper.fromJSON({...value,checksum:fingerprint(value)},data)).toThrow();
  expect(localStorage.getItem("holdfast_save_v2")).toEqual(good);
});

it("binds v3 to its profile and reconstructs reservations, visibility and fresh tickets",()=>{
  const v2=new CampaignStepper(1,data);
  saveCampaign(v2);
  const control=localStorage.getItem("holdfast_save_v2");
  let s=new CampaignStepper(1,data,"tempo");
  for(let i=0;i<5;i++)step(s);
  const hidden=s.toJSON();
  const reveal=s.legal().find(c=>c.kind==="reveal")!;
  const old=s.capture();
  const suggestion=s.recommend();
  expect(s.submit(reveal,old).ok).toBe(true);
  expect(s.submit(reveal,old).ok).toBe(false);
  saveCampaign(s);
  s=loadCampaign(data,"tempo")!;
  expect(s.recommend()).toEqual(suggestion);
  expect(s.getCombatStepper()!.forecasts().filter(p=>p.card)).toHaveLength(1);
  expect(s.submit(reveal,old).ok).toBe(false);
  expect(JSON.stringify(s.receipt)).not.toMatch(/copies|refill|draw_pile|#[0-9]/);
  expect(localStorage.getItem("holdfast_save_v2")).toBe(control);
  const good=localStorage.getItem("holdfast_experiment_v3_tempo")!;
  localStorage.setItem("holdfast_experiment_v3_tough",good);
  expect(()=>loadCampaign(data,"tough")).toThrow(/profile/);
  expect(localStorage.getItem("holdfast_experiment_v3_tough")).toBe(good);
  const a=CampaignStepper.fromJSON(hidden,data);
  for(let i=0;i<20;i++){
    step(s);step(a);
    expect(s.receipt).toEqual(a.receipt);
    expect(s.party).toEqual(a.party);
    expect(s.recommend()).toEqual(a.recommend());
  }
  for(const mutate of [
    (v:typeof hidden)=>v.combat!.entities[0].ct++,
    (v:typeof hidden)=>v.combat!.entities[0].current_energy++,
    (v:typeof hidden)=>v.combat!.entities[0].draw_pile.reverse(),
    (v:typeof hidden)=>v.rng.mt[5]++,
    (v:typeof hidden)=>v.combat!.entities[0].active_modifiers[0].duration++,
    (v:typeof hidden)=>v.experiment!.version++,
    (v:typeof hidden)=>Object.values(v.combat!.plans!)[0].shown=true,
    (v:typeof hidden)=>Object.values(v.combat!.plans!)[0].refill=["bad#1"],
    (v:typeof hidden)=>Object.values(v.combat!.plans!)[0].play!.copy="bad#1",
  ]){
    const v=structuredClone(hidden);
    mutate(v);
    const {checksum,...content}=v;
    expect(()=>CampaignStepper.fromJSON({...content,checksum:fingerprint(content)},data)).toThrow();
  }
});
