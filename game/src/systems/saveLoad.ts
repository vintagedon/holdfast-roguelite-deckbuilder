import type { GameData } from "../sim/types";
import { CampaignStepper } from "../sim/campaignStepper";

import type { Profile } from "../sim/tempo";
const SAVE_KEY = "holdfast_save_v2";
export const saveKey = (profile: Profile) => profile === "control" ? SAVE_KEY : "holdfast_experiment_v3_" + profile;

export function saveCampaign(stepper: CampaignStepper): void {
  localStorage.setItem(saveKey(stepper.profile), JSON.stringify(stepper.toJSON()));
}

export function loadCampaign(gameData: GameData, profile: Profile = "control"): CampaignStepper | null {
  const raw = localStorage.getItem(saveKey(profile));
  if (raw === null) {
    if (profile === "control" && localStorage.getItem("holdfast_save") !== null) throw new Error("Unsupported legacy save. Original preserved.");
    return null;
  }
  const save = JSON.parse(raw);
  if ((save?.experiment?.profile ?? "control") !== profile)
    throw new Error("Incompatible campaign profile. Original preserved.");
  return CampaignStepper.fromJSON(save, gameData);
}

export function clearSave(): void {
  localStorage.removeItem(SAVE_KEY);
}

export function exportBugReport(stepper: CampaignStepper): void {
  const blob = new Blob([JSON.stringify(stepper.toJSON(), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `holdfast-run-${stepper.seed}.json`;
  link.click();
  URL.revokeObjectURL(url);
}
