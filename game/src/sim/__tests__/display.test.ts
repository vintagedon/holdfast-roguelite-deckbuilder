/** @vitest-environment happy-dom */
import { it, expect } from "vitest";
import { createHoldfastCard } from "../../ui/cards/holdfastCard";
import { loadGameDataFromPath } from "../loader.node";
import { displayCard, displayTree } from "../display";
import { applyCardUpgrade } from "../campaign";

it("renders display scale from immutable base, upgrade tree and effective card", async () => {
  const data = await loadGameDataFromPath("../data");
  const base = data.cards_by_id.arcane_strike_01;
  const variant = applyCardUpgrade(base, "1A", data.upgrade_trees);
  const tree = displayTree(data.upgrade_trees[base.id]);
  for (const card of [base, variant]) {
    const { el } = createHoldfastCard(displayCard(card), { upgradeTree: tree });
    expect(el.querySelector(".gui-card__tag")?.textContent).toBe("2");
    expect(el.querySelectorAll(".hf-card__effect")).toHaveLength(card.effects.length);
    expect(el.textContent).toContain("-15");
    expect(el.textContent).not.toContain("15000");
  }
  expect(base.effects).toHaveLength(1);
});
