import { type ScreenDefinition, choice, makePanel } from "./shared";
import { describeAction } from "../flow";
import { displayTree } from "../../sim/display";
export const rewardScreen: ScreenDefinition = {
  name: "reward",
  render(ctx) {
    const s = ctx.stepper;
    const rows = s.legal().map((cmd) => {
      let label = describeAction(s, cmd);
      if (cmd.kind === "draft") label = s.candidates.find((c) => c.id === cmd.id)!.name + " · " + cmd.id;
      if (cmd.kind === "upgrade")
        label +=
          " · " +
          displayTree(s.gameData.upgrade_trees[cmd.card])
            [cmd.branch].added_effects.map((m) => m.stat + " " + m.operation + " " + m.value + " " + m.target)
            .join(", ");
      return choice(ctx, label, cmd);
    });
    return makePanel({
      title: "Conquest rewards",
      accent: "magic",
      readout: s.candidates.length
        ? "Recruit one hero"
        : "Choose one upgrade · " + s.toJSON().upgradesLeft + " remaining",
      body: rows,
      advanceLabel: ctx.suggested,
      onAdvance: ctx.advance,
    });
  },
};
