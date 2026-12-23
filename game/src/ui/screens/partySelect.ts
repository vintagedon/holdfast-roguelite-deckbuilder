import { partySize } from "../../sim/campaign";
import { STAT_SCALE } from "../../sim/types";
import { type ScreenDefinition, makePanel } from "./shared";
export const partySelectScreen: ScreenDefinition = {
  name: "party-select",
  render(ctx) {
    const s = ctx.stepper,
      state = s.state;
    const suggestion = import.meta.env.DEV && new URLSearchParams(location.search).get("manual")==="1"?undefined:s.recommend();
    const ids = suggestion?.kind === "party" ? [...suggestion.ids] : [];
    const ticket = s.capture();
    const rows = state.roster.map((c) => {
      const row = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.value = c.id;
      check.checked = ids.includes(c.id);
      check.onchange = () => {
        if (check.checked) ids.push(c.id);
        else ids.splice(ids.indexOf(c.id), 1);
        update();
      };
      row.append(check, " " + c.name + " · " + c.id + " · " + c.base_stats.HP / STAT_SCALE + " HP · " + s.deploymentEnergy(c.id)/STAT_SCALE + " Energy");
      return row;
    });
    const panel = makePanel({
      title: "Party Select",
      readout: "Choose up to " + partySize(state) + " heroes. Selection order breaks ties.",
      body: rows,
      advanceLabel: "Deploy party",
      onAdvance: () => ctx.submit({ kind: "party", ids }, ticket),
    });
    const update = () => {
      const btn = panel.querySelector<HTMLButtonElement>("[data-advance]")!;
      btn.disabled = !ids.length || ids.length > partySize(state);
      btn.textContent = "Deploy · " + (ids.join(" → ") || "choose a hero");
    };
    update();
    return panel;
  },
};
