/**
 * Holdfast boot path.
 *
 * Parses a seed (default fixed), loads the shared game data, constructs a
 * CampaignStepper, and routes to the main-menu placeholder. The campaign
 * stepper is authoritative for which screen comes next; the router's advance
 * callback drives it and re-routes to the phase it returns.
 */

import { loadGameData } from "./data";
import { CampaignStepper } from "./sim/campaignStepper";
import { initRouter, showScreen, showCardGallery } from "./ui/router";

const DEFAULT_SEED = 12345;

async function main(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const seedParam = params.get("seed");
  const seed = seedParam && Number.isFinite(Number.parseInt(seedParam, 10))
    ? Number.parseInt(seedParam, 10)
    : DEFAULT_SEED;

  const gameData = await loadGameData();
  const stepper = new CampaignStepper(seed, gameData);

  const root = document.getElementById("game-root");
  if (!root) throw new Error("#game-root mount node missing");
  initRouter(root);
  showScreen("main-menu", stepper);

  if (import.meta.env.DEV) Object.assign(window,{__holdfast:{showCardGallery}});
}

void main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  const root = document.getElementById("game-root");
  if (root) {
    root.innerHTML = `<div class="gui-panel gui-panel--danger" style="margin:2rem"><div class="gui-panel__header"><div class="gui-panel__title">Boot failed</div></div><div class="gui-panel__body"><p>${String(error)}</p></div></div>`;
  }
});
