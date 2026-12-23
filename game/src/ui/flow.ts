import type { StepEvent } from "../sim/actions";
import { type Command, CampaignStepper, CampaignStepperPhase } from "../sim/campaignStepper";
import type { ScreenName } from "./screens";

export function phaseToScreen(phase: CampaignStepperPhase): ScreenName {
  switch (phase) {
    case CampaignStepperPhase.REGION_SELECT:
      return "campaign-map";
    case CampaignStepperPhase.PARTY_SELECT:
      return "party-select";
    case CampaignStepperPhase.ENCOUNTER_ACTIVE:
    case CampaignStepperPhase.ENCOUNTER_TRANSITION:
      return "encounter";
    case CampaignStepperPhase.POST_CONQUEST_UPGRADES:
    case CampaignStepperPhase.POST_CONQUEST_DRAFT:
      return "reward";
    case CampaignStepperPhase.WORLD_PHASE:
    case CampaignStepperPhase.RESEARCH_PHASE:
      return "world";
    case CampaignStepperPhase.VICTORY:
    case CampaignStepperPhase.DEFEAT:
      return "game-over";
  }
}

export function describeAction(s: CampaignStepper, c?: Command) {
  if (!c) return "Finished";
  switch (c.kind) {
    case "brace":return "Brace · "+c.target;
    case "impact":return "Confirm impact";
    case "reveal": return "Reveal "+c.id;
    case "advance":
      return s.getCombatStepper()?.snapshot().hazard?"Prepare next hero":"Advance time";
    case "end":
      return "End turn";
    case "play":
      return "Play " + s.effectiveCard(c.copy.split("#")[0]).name + " · " + (c.target ?? "automatic");
    case "event":
      return c.payer ? "Option " + (c.choice + 1) + " · " + c.payer : "Leave without a benefit";
    case "region":
      return "Assault " + c.region;
    case "party":
      return "Deploy party";
    case "upgrade":
      return s.effectiveCard(c.card).name + " · " + c.branch;
    case "draft":
      return "Recruit " + c.id;
    case "world":
      return c.accept ? "Accept offer" : "Spend one skip";
    case "complete":
      return "Continue";
    case "research":
      return "Research " + c.region;
    case "route":
      return "Return to map";
  }
}

export function receiptPanel(s: CampaignStepper) {
  const div = document.createElement("div");
  const receipt = s.receipt as
    | {
        cmd: Command;
        events?: StepEvent[];
        outcome?: string;
        pending?: boolean;
        conquered: number;
        resources: number;
        skips: number;
      }
    | undefined;
  if (!receipt) {
    div.textContent = "Campaign restored";
    return div;
  }
  const { cmd, events, outcome, pending, conquered, resources, skips } = receipt;
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  const steps = (events ?? []).flatMap((e) => {
    if (e.type === "payment") return [e.id + " played " + e.card + " · paid " + e.paidDisplay];
    if(e.type==="intent") return [e.id+" · "+e.value+(["committed","pass"].includes(e.value)?"":" · plan canceled")];
    if (e.type === "death") return [e.id + " fell"];
    if ("damageRaw" in e)
      return [e.id + " " + (e.healingRaw ? "+" + e.healingDisplay : "−" + e.damageDisplay) + " HP"];
    if (e.type === "grant") return [e.id + " " + e.term.stat + " " + e.term.operation];
    if (e.type === "outcome") return [e.value];
    return [];
  });
  summary.textContent =
    "Last action · " + (steps.join(" · ") || outcome || cmd.kind) + (pending ? " · pending, no effects" : "");
  const pre = document.createElement("pre");
  pre.textContent = JSON.stringify({ cmd, events, outcome, pending, conquered, resources, skips }, null, 2);
  details.append(summary, pre);
  div.append(details);
  return div;
}
