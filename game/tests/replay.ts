import { isDeepStrictEqual } from "node:util";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { loadGameDataFromPath } from "../src/sim/loader.node";
import { runCampaign } from "../src/sim/campaign";
import { compareTrace } from "../src/sim/replay";

const data = await loadGameDataFromPath("../data");
const pairs = new Set<string>();
let runs = 0,
  errors = 0;
for await (const line of createInterface({ input: createReadStream(process.argv[2]) })) {
  const { policy, seed, trace } = JSON.parse(line);
  const actual: any[] = [];
  pairs.add(policy + "/" + seed);
  runs++;
  try {
    runCampaign(seed, data, policy, { trace: actual, limit: 1, auditPolicy: true });
    compareTrace(trace, actual);
    let illegal = 0,
      invalid = 0;
    for (const [i, r] of actual.entries()) {
      if (r.revision === undefined) continue;
      const previous = actual[i - 1];
      const legal = r.revision === 1 ? [{ kind: "advance" }] : previous.legal;
      if (!legal.some((option: unknown) => isDeepStrictEqual(option, r.cmd))) illegal++;
      invalid += r.invalid - (r.revision === 1 ? 0 : previous.invalid);
    }
    if (illegal) errors++;
    const reason = actual.filter((r) => r.outcome).at(-1).outcome;
    console.log(
      JSON.stringify({
        seed,
        policy,
        reason,
        steps: actual.length,
        invalid,
        illegal,
      }),
    );
  } catch (e) {
    console.error(policy, seed, String(e).slice(0, 250));
    errors++;
  }
}
console.log({ runs, errors });
for (const name of ["aggressive", "balanced", "defensive"])
  for (let seed = 1; seed <= 50; seed++) if (!pairs.has(name + "/" + seed)) errors++;
if (errors || runs !== 150) process.exitCode = 1;
