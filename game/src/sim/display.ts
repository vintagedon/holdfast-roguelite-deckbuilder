import { Operation, STAT_SCALE, type Card, type Modifier, type UpgradeTree } from "./types";

function freeze<T>(item: T): T {
  if (item && typeof item === "object") {
    for (const value of Object.values(item)) freeze(value);
    Object.freeze(item);
  }
  return item;
}

function displayEffect(effect: Modifier) {
  const copy = structuredClone(effect);
  if (copy.operation === Operation.FLAT_ADD || copy.operation === Operation.FLAT_SUB)
    copy.value /= STAT_SCALE;
  return copy;
}

export function displayTree(tree: UpgradeTree): UpgradeTree {
  return freeze(
    Object.fromEntries(
      Object.entries(tree).map(([id, entry]) => [
        id,
        { ...structuredClone(entry), added_effects: entry.added_effects.map(displayEffect) },
      ]),
    ),
  );
}

/** Accept either a loaded definition or its resolved player-side variant. */
export function displayCard(card: Card): Card {
  return freeze({
    ...structuredClone(card),
    effects: card.effects.map(displayEffect),
    upgrade_paths: displayTree(card.upgrade_paths),
  });
}
