import { it, expect } from "vitest";
import { createHash } from "node:crypto";
import { CampaignStepper, type Command } from "../campaignStepper";
import { loadGameDataFromPath } from "../loader.node";
import { runCampaign, pending, upgrades } from "../campaign";
import { AggressiveAI, type PlayerStrategy } from "../strategies";
import routes from "../__fixtures__/routes.json";

const data = await loadGameDataFromPath("../data");
const canonical = (v: unknown): string =>
  v && typeof v === "object"
    ? Array.isArray(v)
      ? "[" + v.map(canonical).join(",") + "]"
      : "{" +
        Object.keys(v)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canonical(Reflect.get(v, k)))
          .join(",") +
        "}"
    : JSON.stringify(v);
const hash = (v: unknown) => createHash("sha256").update(canonical(v)).digest("hex");
const reload = (s: CampaignStepper) => CampaignStepper.fromJSON(JSON.parse(JSON.stringify(s)), s.gameData);

for (const route of routes) {
  it(
    "replays Python decisions in batch and uninterrupted and restored sessions: " + route.name,
    () => {
      const content =
        route.name === "controlled"
          ? { ...data, world_deck: data.world_deck.filter((w) => !pending(w.id)) }
          : data;
      const trace: unknown[] = [];
      const attrition = route.name === "attrition";
      const balanced = route.name.startsWith("balanced");
      const next = () => route.commands[trace.length] as Command | undefined;
      // Supply the recorded player decisions. Enemy turns still use the live role policy.
      // Some records end on the battle itself. The batch runner can finish that region
      // after the last compared frame using its usual choices.
      const fallback = new AggressiveAI();
      const policy: PlayerStrategy = {
        selectResearch(state) {
          const c = next();
          return c?.kind === "research" ? state.region_states.find((r) => r.region.id === c.region)! : null;
        },
        selectRegion(state) {
          const c = next();
          if (c?.kind !== "region") throw new Error("missing route decision");
          return state.region_states.find((r) => r.region.id === c.region)!;
        },
        selectParty(state) {
          const c = next();
          if (c?.kind !== "party") throw new Error("missing deployment");
          return c.ids.map((id) => state.roster.find((hero) => hero.id === id)!);
        },
        selectEventChoice(choices) {
          const c = next();
          return c?.kind === "event" ? c.choice : fallback.selectEventChoice(choices);
        },
        selectCard: (...args) => fallback.selectCard(...args),
        selectCardUpgrade(_ids, _trees, _prior, state) {
          const c = next();
          const u = c?.kind === "upgrade" ? c : upgrades(state, content)[0];
          return [u.card, u.branch];
        },
        selectDraftedCharacter(candidates, state) {
          const c = next();
          return c?.kind === "draft"
            ? candidates.find((a) => a.id === c.id)!
            : fallback.selectDraftedCharacter(candidates, state);
        },
        get acceptPending() {
          const c = next();
          return c?.kind === "world" ? c.accept : false;
        },
        evaluateWorldCard() {
          const c = next();
          return c?.kind === "world" ? c.accept : true;
        },
      };
      runCampaign(route.seed, content, policy, {
        trace,
        limit: balanced || attrition ? 1 : 2,
        choosePlay: () => {
          const c = next();
          return c?.kind === "play" || c?.kind === "end" ? c : undefined;
        },
      });
      const control = new CampaignStepper(route.seed, content);
      let restored = reload(control);
      let used = false;
      for (const [i, expected] of route.frames.entries()) {
        expect(hash(trace[i]), "batch " + i).toBe(expected);
        if (i) {
          const cmd = route.commands[i] as Command;
          for (const s of [control, restored]) {
            const input = s.legal()[0]?.kind === "advance" ? { kind: "advance" as const } : cmd;
            if (s === control && ["crossing", "default", "casualty"].includes(route.name)) {
              expect(s.recommend(), "suggestion " + i).toEqual(input);
            }
            const slot = input.kind === "play" ? input.slot : undefined;
            const ticket = s.capture(slot);
            if (slot !== undefined) {
              const combat = s.getCombatStepper()!;
              expect(combat.selectCard(ticket.battle!).ok).toBe(true);
              if (s === restored) {
                restored = reload(s);
                const clone = restored.getCombatStepper()!;
                expect(clone.selection?.copy).toBe(ticket.battle?.copy);
                expect(restored.submit(input, restored.capture(slot)).ok).toBe(true);
                continue;
              }
            }
            expect(s.submit(input, ticket).ok, "decision " + i).toBe(true);
          }
          expect(hash(restored.diagnosticFrame), "restore " + i).toBe(expected);
          expect(restored.legal()).toEqual(control.legal());
          expect(JSON.stringify(restored)).toBe(JSON.stringify(control));
          restored = reload(restored);
        }
        expect(hash(control.diagnosticFrame), "interactive " + i).toBe(expected);
        if ((control.diagnosticFrame as { events?: { tier?: number }[] }).events?.some((e) => e.tier === 2))
          used = true;
      }
      if (attrition) {
        const outcomes = trace.filter(
          (r): r is { actors: [string, number, number][]; outcome: string } =>
            !!(r as { outcome?: string }).outcome,
        );
        expect(outcomes.map((r) => r.outcome)).toEqual(["victory", "victory", "victory"]);
        expect(outcomes[1].actors.map((a) => a.slice(0, 3))).toEqual([
          ["starter-1", 0, 58000],
          ["starter-3", 118440, 153440],
        ]);
        expect(outcomes[2].actors[0][1]).toBe(0);
        expect(restored.toJSON().participants).toEqual([["starter-1", "starter-3"]]);
        expect(restored.toJSON().history).toHaveLength(2);
      }
      if (!balanced && !attrition && route.name !== "loss") expect(used).toBe(true);
      if (route.name === "loss") expect(control.state.game_over).toBe(true);
    },
    20000,
  );
}
it("rejects forged, stale and duplicate completion, candidate and branch commands", () => {
  const s = new CampaignStepper(42, data);
  const reject = (cmd: Command) => {
    const before = JSON.stringify(s);
    expect(s.submit(cmd, s.capture()).ok).toBe(false);
    expect(JSON.stringify(s)).toBe(before);
  };
  reject({ kind: "upgrade", card: "arcane_strike_01", branch: "1A" });
  for (let i = 0; i < 150 && s.state.turn_number < 1; i++) {
    const cmd = s.recommend()!;
    const token = s.capture(cmd.kind === "play" ? cmd.slot : undefined);
    const before = JSON.stringify(s);
    if (cmd.kind !== "complete") expect(s.completeEncounter(token).ok).toBe(false);
    expect(s.completeEncounter({ playerWon: true, survivors: [] } as never).ok).toBe(false);
    expect(s.submit({ kind: "complete", playerWon: true } as never, token).ok).toBe(false);
    expect(JSON.stringify(s)).toBe(before);
    expect(s.submit(cmd, token).ok).toBe(true);
    expect(s.submit(cmd, token).ok).toBe(false);
  }
  expect(s.toJSON().upgradesLeft).toBe(2);
  const upgrade = { kind: "upgrade" as const, card: "arcane_strike_01", branch: "1A" };
  reject({ ...upgrade, branch: "3A_from_2A" });
  expect(s.submit(upgrade, s.capture()).ok).toBe(true);
  reject(upgrade);
  reject({ ...upgrade, branch: "1B" });
  const fresh = reload(reload(s));
  expect(fresh.effectiveCard(upgrade.card).effects[1]).toMatchObject({ tags: ["shred"] });
  expect(new CampaignStepper(42, data).effectiveCard(upgrade.card).effects).toHaveLength(1);
  expect(s.submit(s.recommend()!, s.capture()).ok).toBe(true);
  reject({ kind: "draft", id: "draft-2-0" });
  s.submit(s.recommend()!, s.capture());
  const skip = { kind: "world" as const, id: s.offer!.id, accept: false };
  expect(s.submit(skip, s.capture()).ok).toBe(true);
  reject(skip);
  reject({ ...skip, id: s.offer!.id });
});
