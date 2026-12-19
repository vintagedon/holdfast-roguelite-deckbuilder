import { readFileSync } from "node:fs";
import { loadGameDataFromPath } from "../src/sim/loader.node";
import { CampaignStepper } from "../src/sim/campaignStepper";
import { compareTrace } from "../src/sim/replay";
import { AggressiveAI } from "../src/sim/strategies";
import { runCampaign, upgrades } from "../src/sim/campaign";
import assert from "node:assert/strict";

const data = await loadGameDataFromPath("../data");
for (const line of readFileSync(process.argv[2], "utf8").trim().split("\n")) {
  const { profile, seed, policy, trace, win } = JSON.parse(line);
  console.log({ profile, seed, policy, frames: trace.length, win });
  const actual: any[] = [];
  {
    const review = new AggressiveAI();
    Object.assign(review, { acceptPending: false });
    review.selectCardUpgrade = (_a, _b, _c, state) => {
      const u = upgrades(state, data)[0];
      return [u.card, u.branch];
    };
    if (policy === "Pass") {
      review.selectRegion = s => s.region_states.at(-1)!;
      review.selectParty = s => s.roster.slice(0, 1);
      review.selectCard = () => null;
    }
    const r = runCampaign(seed, data, policy.endsWith("AI") ? policy.slice(0, -2).toLowerCase() : review, { profile, trace: actual });
    compareTrace(trace, actual);
    assert.equal(r.victory, win);
  }
  let s = new CampaignStepper(seed, data, profile);
  const seen = [s.diagnosticFrame];
  for (let i = 1; i < trace.length; i++) {
    const c = trace[i].cmd;
    const cmd = s.legal()[0]?.kind === "advance" ? { kind: "advance" } : c;
    if (policy === "Review") assert.deepEqual(s.recommend(), cmd, "recommendation " + i);
    const prior = trace[i - 1];
    const boundary = prior.hazard && (i < 60 || ["play", "brace", "impact"].includes(prior.cmd.kind));
    const casualty = prior.events?.some((e: { type: string }) => e.type === "death");
    const firstDraw = trace[i].events?.some((e: { type: string; id: string }) =>
      e.type === "draw" && e.id.startsWith("enemy-")) && trace[i].turn <= 4;
    if (i <= 12 || c.kind === "route" || boundary || casualty || firstDraw || i % 47 === 0) {
      const before = s.toJSON();
      const stale = s.capture(cmd.slot);
      s = CampaignStepper.fromJSON(JSON.parse(JSON.stringify(before)), data);
      assert.deepEqual(s.toJSON(), before);
      assert.equal(s.submit(cmd, stale).ok, false);
      assert.deepEqual(s.toJSON(), before);
    }
    const ticket = s.capture(cmd.slot);
    const result = s.submit(cmd, ticket);
    if (!result.ok) throw Error(i + " " + JSON.stringify(cmd) + " " + result.reason);
    const rev = s.revision;
    assert.equal(s.submit(cmd, ticket).ok, false);
    assert.equal(s.revision, rev);
    seen.push(s.diagnosticFrame);
    try { compareTrace([trace[i]], [seen[i]]); } catch (err) { throw Error("first mismatch at " + i + " " + err); }
  }
  compareTrace(trace, seen);
  assert.equal(s.state.victory, win);
}

if (process.argv[3]) {
  const fork = JSON.parse(readFileSync(process.argv[3], "utf8"));
  const base = new CampaignStepper(fork.seed, data, "tempo");
  const submit = (s: CampaignStepper, cmd: any) => {
    if (s.legal()[0].kind === "advance") cmd = { kind: "advance" };
    assert.ok(s.submit(cmd, s.capture(cmd.slot)).ok);
  };
  for (const cmd of fork.commands.slice(1)) submit(base, cmd);
  assert.deepEqual(base.getCombatStepper()!.forecasts(), fork.hidden);
  const start = base.toJSON();
  assert.deepEqual(start.combat!.plans, fork.plans);
  for (const name of ["passed", "blind", "guard", "slow"]) {
    const s = CampaignStepper.fromJSON(start, data);
    const b = s.getCombatStepper()!;
    if ((name === "guard" || name === "slow")) {
      submit(s, { kind: "reveal", id: fork.enemy });
      assert.deepEqual(b.forecasts().find(p => p.actor === fork.enemy), fork[name].before);
    }
    for (const [i, { cmd, events }] of fork[name].steps.entries()) {
      submit(s, cmd);
      assert.deepEqual((s.diagnosticFrame as any).events, events);
      if (i === 0 && (name === "guard" || name === "slow")) assert.deepEqual(b.forecasts().find(p => p.actor === fork.enemy), fork[name].after);
    }
    console.log(name, "actual raw loss", fork[name].loss, "hero activations", fork[name].heroes);
  }
  console.log("saved branch parity passed");
}
