/** Compare JSON records in decision order. Object field order is immaterial. */
export function compareTrace(expected: unknown[], observed: unknown[]): void {
  function visit(a: unknown, b: unknown, decision: number, path: string): void {
    if (a === b) return;
    if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        visit(Reflect.get(a, key), Reflect.get(b, key), decision, path + "." + key);
      }
      return;
    }
    throw new Error(`decision ${decision} ${path}: expected ${JSON.stringify(a)}, observed ${JSON.stringify(b)}`);
  }
  for (let i = 0; i < Math.max(expected.length, observed.length); i++) visit(expected[i], observed[i], i, "$");
}
