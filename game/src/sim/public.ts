import type { StepEvent } from "./actions";
import type { Command } from "./campaignStepper";

// Draw order, spent copies and slot IDs belong only in the private replay.
export function publicEvents(events: StepEvent[]): StepEvent[] {
  return events.filter(e => e.type !== "draw" && e.type !== "discard").map(e =>
    "hpRaw" in e ? {
      ...e, hpDisplay: e.hpRaw / 1000, damageDisplay: e.damageRaw / 1000,
      healingDisplay: e.healingRaw / 1000
    } : e);
}

export function publicFrame(frame: unknown) {
  if (!frame) return;
  const { cmd, events, outcome, pending, resources, skips, conquered } = frame as {
    cmd: Command; events?: StepEvent[]; outcome?: string; pending?: boolean;
    resources: number; skips: number; conquered: number;
  };
  return structuredClone({
    cmd: cmd.kind === "play" ? { kind: cmd.kind, target: cmd.target } : cmd,
    ...(events && { events: publicEvents(events) }),
    ...(outcome !== undefined && { outcome }), ...(pending !== undefined && { pending }),
    resources, skips, conquered
  });
}
