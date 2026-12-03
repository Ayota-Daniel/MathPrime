import { writeFileSync } from "node:fs";
import { runIndependentBenchmark } from "../src/math/review-benchmark";
import { EXPERIMENTAL_SPECS, ExpressionSearch, SearchCache, atLeast, atMost, compare } from "../src/math";

const output = process.argv[2];
if (!output || !globalThis.gc) throw new Error("provide an output filename and run with --expose-gc");
const gc = globalThis.gc;
const used = () => {
  gc(); gc();
  const { heapUsed, arrayBuffers } = process.memoryUsage();
  return heapUsed + arrayBuffers;
};

const independent = runIndependentBenchmark(() => performance.now());
const budget = { maxStates: 400_000 };
const multi = EXPERIMENTAL_SPECS.find((spec) => spec.name === "multi-constraint-6-8")!;
const stress = {
  ...multi,
  constraints: [...([3, 5, 7, "+", "-", "*"] as const).map((symbol) => compare(symbol, "=", symbol)),
    { type: "first-last-digit-equal" } as const],
};
const memory = (interrupt = false) => {
  const before = used();
  let cancel = false;
  const search = new ExpressionSearch(stress, { ...budget, shouldCancel: () => cancel });
  if (interrupt) {
    search.run(50_000);
    cancel = true;
  }
  search.run();
  const after = used();
  return { status: search.status, states: search.states, arrayBytes: search.arrayBytes, retainedBytes: after - before };
};
const capped = memory();
const cancelled = memory(true);
const cache = new SearchCache(16);
const before = used();
let arrayBytes = 0;
for (let i = 0; i < 16; i++) {
  arrayBytes += cache.get({ ...multi, magnitude: 500 + i * 27, constraints: [atLeast(7, 1 + i % 2), atMost("*", i % 3)] }, budget).arrayBytes;
}
const after = used();
const entries = cache.size;
cache.clear();
const cleared = used();
const report = {
  runtime: `Node ${process.version} (${process.arch})`, independent,
  memory: { capped, cancelled, typicalCache: { entries, arrayBytes, retainedBytes: after - before, releasedBytes: after - cleared },
    peakRssKiB: process.resourceUsage().maxRSS },
};
writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
