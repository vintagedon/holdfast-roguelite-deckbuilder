import { it, expect } from "vitest";
import { compareTrace } from "../replay";

it("locates a changed pick even with identical HP totals", () => {
  const trace = [{ play: { target: "a" }, events: ["pay", "hit"], rng: 9, hp: [100, 100] }];
  for (const change of [{ play: { target: "b" } }, { events: ["hit", "pay"] }, { rng: 10 }]) {
    expect(() => compareTrace(trace, [{ ...trace[0], ...change }])).toThrow(
      /decision 0 \$\.(play.target|events.0|rng): expected .*observed/,
    );
  }
  expect(() => compareTrace(trace, [])).toThrow(/observed undefined/);
});
