/**
 * Holdfast boot path.
 *
 * Parses a seed (default fixed), loads the shared game data, constructs a
 * CampaignStepper, and routes to the main-menu placeholder. The campaign
 * stepper is authoritative for which screen comes next; the router's advance
 * callback drives it and re-routes to the phase it returns.
 */

import { loadCampaign } from "./systems/saveLoad";
import { phaseToScreen } from "./ui/flow";
import "./ui/screens/review.css";
import { loadGameData } from "./data";
import { CampaignStepper } from "./sim/campaignStepper";
import { initRouter, showScreen, showCardGallery } from "./ui/router";

const DEFAULT_SEED = 12345;

async function main(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const seedParam = params.get("seed");
  const seed =
    seedParam && /^\d+$/.test(seedParam) && Number(seedParam) <= 0xffffffff
      ? Number.parseInt(seedParam, 10)
      : DEFAULT_SEED;

  const gameData = await loadGameData();

  const selected = import.meta.env.DEV ? params.get("profile") : null;
  const profile = selected==="tempo"||selected==="tough"||selected==="plans"?selected:"control";
  const resume = import.meta.env.DEV && params.get("resume") === "1" ? loadCampaign(gameData,profile) : null;
  const stepper = resume ?? new CampaignStepper(seed, gameData,profile);

  const root = document.getElementById("game-root");
  if (!root) throw new Error("#game-root mount node missing");
  initRouter(root,stepper,!!resume);
  showScreen(resume ? phaseToScreen(stepper.phase) : "main-menu", stepper);

  if (import.meta.env.DEV) Object.assign(window, { __holdfast: { showCardGallery } });
}

void main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  const root = document.getElementById("game-root");
  if (root) root.textContent = "Boot failed · " + String(error);
});
