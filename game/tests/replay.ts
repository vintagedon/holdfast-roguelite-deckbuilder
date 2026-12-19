import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { loadGameDataFromPath } from "../src/sim/loader.node";
import { runCampaign } from "../src/sim/campaign";
import { compareTrace } from "../src/sim/replay";

const data = await loadGameDataFromPath("../data");
let runs = 0,
  errors = 0;
for await (const line of createInterface({ input: createReadStream(process.argv[2]) })) {
  const { policy, seed, trace } = JSON.parse(line);
  const actual: any[] = [];
  runCampaign(seed, data, policy, { trace: actual, limit: 1 });
  runs++;
  try {
    compareTrace(trace, actual);
    const reason = actual.filter((r) => r.outcome).at(-1).outcome;
    console.log(
      JSON.stringify({
        seed,
        policy,
        reason,
        steps: actual.length,
        invalid: Math.max(...actual.map((r) => r.invalid ?? 0)),
        illegal: 0,
      }),
    );
  } catch (e) {
    console.error(policy, seed, String(e).slice(0, 250));
    errors++;
  }
}
console.log({ runs, errors });
if (errors || runs !== 150) process.exitCode = 1;
