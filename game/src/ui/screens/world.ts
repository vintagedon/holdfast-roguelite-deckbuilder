import { type ScreenDefinition, choice, makePanel, readoutLine } from "./shared";
import { describeAction } from "../flow";
export const worldScreen: ScreenDefinition = {
  name: "world",
  render(ctx) {
    const s = ctx.stepper,
      w = s.offer;
    const rows = w
      ? [
          readoutLine(w.description),
          readoutLine(
            w.pending
              ? "Pending rule · neither effect applies in this build."
              : "Both effects apply in future regions.",
          ),
          ...s.legal().map((cmd) => choice(ctx, describeAction(s, cmd), cmd)),
        ]
      : [readoutLine("Choose your next region on the map.")];
    return makePanel({
      title: w?.name ?? "World phase complete",
      readout: "Skip tokens " + s.state.skip_tokens,
      body: rows,
      advanceLabel: ctx.suggested,
      onAdvance: ctx.advance,
    });
  },
};
