
import { CampaignStepper, CampaignStepperPhase } from "../sim/campaignStepper";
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

/**
 * Perform the placeholder's default advancing action for the stepper's current
 * phase. The stepper mutates to its next phase; the caller re-routes.
 */
export function defaultAdvance(stepper: CampaignStepper): void {
  const cmd=stepper.recommend();
  if(cmd) stepper.submit(cmd,stepper.capture(cmd.kind==="play"?cmd.slot:undefined));
}
