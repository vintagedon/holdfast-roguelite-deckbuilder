/**
 * Vanilla DOM screen router.
 *
 * Exposes `showScreen(name, stepper)` over a single root mount node. Each call
 * tears down the previous screen, composes a GameUI shell (header + status side
 * + main), and renders the requested placeholder screen inside the shell's main
 * viewport. The router is hand-rolled: no router library, no UI-framework
 * runtime dependency. The campaign stepper is authoritative for routing — the
 * advance callback drives the stepper and re-routes to the phase it returns.
 *
 * @module ui/router
 */

import type { Command, Ticket, CampaignStepper } from "../sim/campaignStepper";
import { ActiveTime, type Activity } from "../systems/activeTime";
import { saveKey, saveCampaign } from "../systems/saveLoad";
import { createShell, createButton } from "./gameui";
import { describeAction, phaseToScreen, receiptPanel } from "./flow";
import { SCREENS, type ScreenName } from "./screens";

let mount: HTMLElement | null = null;
let renderNonce = 0;

let clock: ActiveTime | undefined;
const timeKey = (s: CampaignStepper) => saveKey(s.profile) + "_time";
export function initRouter(root: HTMLElement, stepper?: CampaignStepper, resume = false): void {
  mount = root;
  if (import.meta.env.DEV && stepper) {
    const saved = resume && localStorage.getItem(timeKey(stepper));
    clock = new ActiveTime(() => performance.now(), saved ? JSON.parse(saved) : undefined);
    if (!saved) clock.label(location.search.includes("replay=1") ? "replay" : manual() ? "unassisted" : "assisted");
    clock.hide(document.hidden);
    document.addEventListener("visibilitychange", () => clock?.hide(document.hidden));
  }
}

export const manual = () => import.meta.env.DEV && new URLSearchParams(location.search).get("manual") === "1";
function activity(name: ScreenName, s: CampaignStepper): Activity | null {
  if (name === "game-over" || name === "main-menu") return null;
  if (name !== "encounter") return "planning";
  const e = s.encounter!;
  if (e.type !== "combat") return e.type;
  return e.narrative_position === "settlement" ? "settlement" : s.state.turn_number === 5 ? "final" : "stronghold";
}

const PHASE_LABEL: Record<ScreenName, string> = {
  "main-menu": "Main Menu",
  "campaign-map": "Campaign Map",
  "party-select": "Party Select",
  encounter: "Encounter",
  reward: "Reward",
  world: "World Phase",
  "game-over": "Game Over",
};

function buildStatusSide(stepper: CampaignStepper): HTMLElement {
  const panel = document.createElement("div");
  panel.className = "gui-panel gui-panel--primary";

  const header = document.createElement("div");
  header.className = "gui-panel__header";
  const title = document.createElement("div");
  title.className = "gui-panel__title";
  title.textContent = "Holdfast";
  header.appendChild(title);
  panel.appendChild(header);

  const body = document.createElement("div");
  body.className = "gui-panel__body";
  const conquered = stepper.state.region_states.filter((r) => r.conquered).length;
  const stats = [
    `Seed: ${stepper.seed}`,
    `Turn: ${stepper.state.turn_number}`,
    `Regions: ${conquered}/6`,
    `Resources: ${stepper.state.resources}`,
    `Phase: ${stepper.phase}`,
  ];
  for (const line of stats) {
    const p = document.createElement("p");
    p.textContent = line;
    body.appendChild(p);
  }
  panel.appendChild(body);
  return panel;
}

function buildHeader(name: ScreenName): HTMLElement {
  const bar = document.createElement("div");
  bar.style.display = "flex";
  bar.style.gap = "var(--gui-space-md)";
  bar.style.alignItems = "baseline";
  const brand = document.createElement("strong");
  brand.textContent = "HOLDFAST";
  brand.style.fontFamily = "var(--gui-font-display)";
  brand.style.letterSpacing = "0.08em";
  const phase = document.createElement("span");
  phase.textContent = PHASE_LABEL[name];
  phase.style.color = "var(--gui-text-muted)";
  bar.append(brand, phase);
  return bar;
}

export function showScreen(name: ScreenName, stepper: CampaignStepper): void {
  if (!mount) throw new Error("Router not initialised. Call initRouter(root) first.");

  // Tear down the previous screen.
  mount.innerHTML = "";

  const refresh = () => showScreen(phaseToScreen(stepper.phase), stepper);
  const submit = (cmd: Command, ticket: Ticket) => {
    const result = stepper.submit(cmd, ticket);
    if (result.ok) refresh();
    else {
      const status = mount?.querySelector("[role=status]");
      if (status) status.textContent = "Action rejected · " + result.reason;
    }
  };
  const cmd = stepper.recommend();
  const ticket = stepper.capture(cmd?.kind === "play" ? cmd.slot : undefined);
  const advance = () => {
    if (name === "main-menu") refresh();
    else if (cmd) submit(cmd, ticket);
  };
  const panel = SCREENS[name].render({
    stepper,
    advance,
    submit,
    refresh,
    suggested: describeAction(stepper, cmd),
  });
  panel.classList.add("hf-review");
  if (name !== "main-menu") panel.append(receiptPanel(stepper));
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  panel.prepend(status);
  if (import.meta.env.DEV && name === "main-menu") {
    for (const [profile, label] of [["control", "07a control"], ["tempo", "Tempo"], ["tough", "Tempo + elite HP"]]) {
      const btn = createButton({
        label, variant: "ghost", onClick: () => {
          const url = new URL(location.href);
          url.searchParams.delete("resume");
          url.searchParams.set("profile", profile);
          location.assign(url);
        }
      });
      panel.append(btn.el);
    }
  }
  if (import.meta.env.DEV && name !== "main-menu") {
    if (manual() && name !== "party-select" && stepper.legal().filter(c => c.kind !== "reveal").length > 1)
      panel.querySelector("[data-advance]")?.remove();
    if (clock) {
      clock.enter(activity(name, stepper));
      const timer = document.createElement("details"), summary = document.createElement("summary");
      const update = () => {
        const session = clock!.read();
        const ms = Object.values(session.totals).reduce((n, x) => n + x, 0);
        summary.textContent = session.mode + " · " + Math.round(ms / 1000) + " active seconds" + (session.paused ? " · paused" : "");
        timing.textContent = JSON.stringify(session, null, 2);
      };
      const timing = document.createElement("pre");
      timer.append(summary, timing);
      timer.ontoggle = update;
      const pause = createButton({
        label: clock.read().paused ? "Resume" : "Pause", variant: "ghost", onClick: () => {
          clock!.pause(); refresh();
        }
      });
      update(); panel.append(timer);
      if (name !== "game-over") panel.append(pause.el);
    }
    const save = createButton({
      label: "Save and reload (DEV)",
      variant: "ghost",
      onClick: () => {
        saveCampaign(stepper);
        if (clock) localStorage.setItem(timeKey(stepper), JSON.stringify(clock.read()));
        const url = new URL(location.href);
        url.searchParams.set("resume", "1");
        location.assign(url);
      },
    });
    panel.append(save.el);
  }

  const shell = createShell({
    side: "left",
    sideWidth: "300px",
    sideLabel: "Campaign status",
    header: buildHeader(name),
    sideContent: buildStatusSide(stepper),
    mainContent: panel,
  });
  shell.main.setAttribute("data-screen", name);
  shell.main.setAttribute("data-render", String(++renderNonce));
  mount.appendChild(shell.el);

}

/**
 * DEV-only card-gallery route. Gated behind `import.meta.env.DEV` and a dynamic
 * import, so the gallery module and its card-renderer dependency are tree-shaken
 * out of production builds entirely. Has no CampaignStepper: it renders every
 * card straight from the shared JSON as a standalone showcase.
 */
export async function showCardGallery(): Promise<void> {
  if (!import.meta.env.DEV) return;
  if (!mount) throw new Error("Router not initialised. Call initRouter(root) first.");

  mount.innerHTML = "";
  const { renderCardGallery } = await import("./screens/card-gallery");
  const main = await renderCardGallery();

  const header = document.createElement("div");
  header.style.display = "flex";
  header.style.gap = "var(--gui-space-md)";
  header.style.alignItems = "baseline";
  const brand = document.createElement("strong");
  brand.textContent = "HOLDFAST";
  brand.style.fontFamily = "var(--gui-font-display)";
  brand.style.letterSpacing = "0.08em";
  const phase = document.createElement("span");
  phase.textContent = "Card Gallery (DEV)";
  phase.style.color = "var(--gui-text-muted)";
  header.append(brand, phase);

  const side = document.createElement("div");
  side.className = "gui-panel gui-panel--primary";
  const sideHead = document.createElement("div");
  sideHead.className = "gui-panel__header";
  const sideTitle = document.createElement("div");
  sideTitle.className = "gui-panel__title";
  sideTitle.textContent = "Card Gallery";
  sideHead.appendChild(sideTitle);
  side.appendChild(sideHead);
  const sideBody = document.createElement("div");
  sideBody.className = "gui-panel__body";
  const note = document.createElement("p");
  note.textContent = "DEV showcase. Every card renders from shared JSON. Inspect opens a detail modal.";
  sideBody.appendChild(note);
  side.appendChild(sideBody);

  const shell = createShell({
    side: "left",
    sideWidth: "300px",
    sideLabel: "Card gallery",
    header,
    sideContent: side,
    mainContent: main,
  });
  shell.main.setAttribute("data-screen", "card-gallery");
  shell.main.setAttribute("data-render", String(++renderNonce));
  mount.appendChild(shell.el);
}
