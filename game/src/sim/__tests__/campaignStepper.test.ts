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
      const policy: PlayerStrategy = new AggressiveAI();
      policy.acceptPending = false;
      policy.selectCardUpgrade = (_ids, _trees, _prior, state) => {
        const u = upgrades(state, content)[0];
        return [u.card, u.branch];
      };
      if (route.name === "loss") {
        policy.selectRegion = (state) => state.region_states[5];
        policy.selectParty = (state) => state.roster.slice(0, 1);
        policy.selectCard = () => null;
      }
      const balanced = route.name.startsWith("balanced");
      runCampaign(route.seed, content, balanced ? "balanced" : policy, {
        trace,
        limit: balanced ? 1 : 2,
        choosePlay: () => route.commands[trace.length] as import("../combatStepper").Decision | undefined,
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
          expect(hash(restored.receipt), "restore " + i).toBe(expected);
          expect(restored.legal()).toEqual(control.legal());
          expect(JSON.stringify(restored)).toBe(JSON.stringify(control));
          restored = reload(restored);
        }
        expect(hash(control.receipt), "interactive " + i).toBe(expected);
        if ((control.receipt as { events?: { tier?: number }[] }).events?.some((e) => e.tier === 2))
          used = true;
      }
      if (!balanced && route.name !== "loss") expect(used).toBe(true);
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
  expect(fresh.effectiveCard(upgrade.card).effects[1].tags).toContain("shred");
  expect(new CampaignStepper(42, data).effectiveCard(upgrade.card).effects).toHaveLength(1);
  expect(s.submit(s.recommend()!, s.capture()).ok).toBe(true);
  reject({ kind: "draft", id: "draft-2-0" });
  s.submit(s.recommend()!, s.capture());
  const skip = { kind: "world" as const, id: s.offer!.id, accept: false };
  expect(s.submit(skip, s.capture()).ok).toBe(true);
  reject(skip);
  reject({ ...skip, id: s.offer!.id });
});
