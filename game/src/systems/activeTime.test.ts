import { it, expect } from "vitest";
import { ActiveTime } from "./activeTime";

it("counts thinking and presentation once and excludes breaks, hiding, reload and postgame", () => {
  let now = 0;
  const t = new ActiveTime(() => now);
  t.enter("planning"); now = 5; t.enter("event"); now = 10; t.hide(true);
  now = 40; t.pause(); now = 80; t.hide(false); now = 100; t.pause();
  now = 200; t.enter("settlement"); now = 207; t.enter("stronghold"); now = 210;
  t.label("assisted");
  const saved = t.read(); now = 1200;
  const r = new ActiveTime(() => now, saved); r.enter("hazard"); now = 1250; r.enter("final");
  now += 1_000_000; r.enter(null); now += 50;
  expect(r.read().totals).toEqual({ planning: 5, event: 105, settlement: 7, stronghold: 3, hazard: 50, final: 1000000 });
  expect(r.read().mode).toBe("assisted");
  expect(r.read().intervals.reduce((n, x) => n + x.ms, 0)).toBe(1_000_170);
});
