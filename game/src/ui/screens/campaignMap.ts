import { type ScreenDefinition, choice, makePanel, readoutLine } from "./shared";
export const campaignMapScreen: ScreenDefinition = {
  name: "campaign-map",
  render(ctx) {
    const s = ctx.stepper;
    const rows = s.state.region_states.map((r) => {
      const row = document.createElement("div");
      const region = r.region.id;
      row.append(
        readoutLine(
          r.region.name + " · difficulty " + r.assigned_difficulty + (r.conquered ? " · conquered" : ""),
        ),
      );
      for (const cmd of s.legal())
        if ("region" in cmd && cmd.region === region) {
          const cost = r.region.research_layers[r.research_level]?.cost;
          row.append(choice(ctx, cmd.kind === "region" ? "Assault " + region : "Research · " + cost, cmd));
        }
      return row;
    });
    return makePanel({
      title: "Campaign Map",
      readout: "Choose a region",
      body: rows,
      advanceLabel: ctx.suggested,
      onAdvance: ctx.advance,
    });
  },
};
