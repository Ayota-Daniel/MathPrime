/** R4.7A Node benchmark: `npm run benchmark:r4-7a -w @shortest/engine -- --out <file>`. */
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { runMathBenchmark } from "../src/math/benchmark";
import { ExpressionSearch, SearchCache, legacySpec } from "../src/math";
import type { SearchSpec } from "../src/math";
import { solveRules } from "../src/rogue-v1/math";
import { DEFAULT_CONFIG } from "../src/rogue-v1/model";

const args = process.argv.slice(2);
const out = args[args.indexOf("--out") + 1] ?? "../../docs/assets/R4.7A/benchmark-node.json";
const gc = (globalThis as { gc?: () => void }).gc;
if (!gc) throw new Error("run with --expose-gc");

function retained<T>(build: () => T): { bytes: number; value: T } {
  gc!(); gc!();
  const before = process.memoryUsage().heapUsed + process.memoryUsage().arrayBuffers;
  const value = build();
  gc!(); gc!();
  const after = process.memoryUsage().heapUsed + process.memoryUsage().arrayBuffers;
  return { bytes: after - before, value };
}

const workload = runMathBenchmark(() => performance.now(), {
  repeats: 7, bounds: [6, 7, 8, 9, 10], population: 150, populationBounds: [6, 8, 10], generationSteps: 40, legacyMaxStates: 5_000_000,
});

// Retained memory (heap + array buffers after GC) for representative searches.
const memorySpecs: [string, SearchSpec][] = [
  ["base 6 (production domain)", legacySpec(DEFAULT_CONFIG.rules, DEFAULT_CONFIG.search)],
  ["base 8, magnitude 1000", { ...legacySpec(DEFAULT_CONFIG.rules, DEFAULT_CONFIG.search), maxOperands: 8, magnitude: 1000, maxTarget: 500 }],
  ["base 10, magnitude 1000", { ...legacySpec(DEFAULT_CONFIG.rules, DEFAULT_CONFIG.search), maxOperands: 10, magnitude: 1000, maxTarget: 500 }],
  ["3 = 5 = 7 counts, 10 operands", { ...legacySpec(DEFAULT_CONFIG.rules, DEFAULT_CONFIG.search), maxOperands: 10,
    constraints: [{ type: "compare", left: 3, right: 5, relation: "=" }, { type: "compare", left: 5, right: 7, relation: "=" }] }],
];
const memory = memorySpecs.map(([name, spec]) => {
  const { bytes, value } = retained(() => { const s = new ExpressionSearch(spec, { maxStates: 5_000_000 }); s.run(); return s; });
  return { name, states: value.states, status: value.status, retainedBytes: bytes, bytesPerState: Math.round(bytes / value.states), arrayBytes: value.arrayBytes };
});
const cacheMemory = retained(() => {
  const cache = new SearchCache(16);
  for (let i = 0; i < 16; i++) cache.get({ ...legacySpec(DEFAULT_CONFIG.rules, DEFAULT_CONFIG.search), maxOperands: 8,
    constraints: [{ type: "count", symbol: [3, 5, 7][i % 3], min: 1 + (i % 2) }, { type: "count", symbol: "*", max: i % 4 }] }, { maxStates: 400_000 });
  return cache;
});

const report = {
  schemaVersion: 1,
  environment: { runtime: "Node", node: process.version, platform: process.platform, arch: process.arch },
  disclaimer: "Mesures locales d'un poste de développement. Les temps du solveur ne mesurent pas la difficulté humaine.",
  ...workload,
  memory,
  cacheMemory: { entries: cacheMemory.value.size, retainedBytes: cacheMemory.bytes },
};
writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ coldStartMs: report.coldStartMs, chunking: report.chunking, cacheMemory: report.cacheMemory, memory, population: report.population.map((p) => ({ maxOperands: p.maxOperands, ms: p.ms, states: p.states.max, statuses: p.statuses })), generation: report.generation }, null, 1));
