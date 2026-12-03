/**
 * Platform-neutral R4.7A benchmark workload. The clock is injected so the same
 * code runs in Node (scripts/r4-7a-benchmark.ts) and Hermes on Android
 * (apps/mobile/scripts/math-benchmark.tsx). Development tooling only.
 */
import { solveRules } from "../rogue-v1/math";
import { DEFAULT_CONFIG, random } from "../rogue-v1/model";
import type { Rules } from "../rogue-v1/model";
import { atLeast, atMost, compare, exactly, forbid } from "./constraints";
import type { Constraint } from "./constraints";
import { EXPERIMENTAL_BUDGET, EXPERIMENTAL_SPECS } from "./experimental";
import { generateEncounter } from "./generation";
import type { RecentEncounterShape } from "./generation";
import { legacySpec } from "./legacy";
import { ExpressionSearch, SearchCache } from "./solver";
import type { SearchSpec } from "./solver";
import type { Operator } from "./grammar";

export interface Stats { n: number; median: number; p95: number; p99: number; max: number; mean: number }
export function stats(values: number[]): Stats {
  const v = [...values].sort((a, b) => a - b);
  const at = (q: number) => v[Math.min(v.length - 1, Math.ceil(q * v.length) - 1)] ?? 0;
  return { n: v.length, median: at(0.5), p95: at(0.95), p99: at(0.99), max: v[v.length - 1] ?? 0,
    mean: v.reduce((a, b) => a + b, 0) / (v.length || 1) };
}

const base = DEFAULT_CONFIG.rules;
const LEGACY_RULES: [string, Rules][] = [
  ["base", base],
  ["D1 (7≥1)", { ...base, minimumOccurrences: { 7: 1 } }],
  ["T3 (−≥1)", { ...base, requireSubtraction: true }],
  ["D2 (×≤2)", { ...base, maxMultiplications: 2 }],
  ["D1 II + T3 + D2 II", { ...base, minimumOccurrences: { 7: 2 }, requireSubtraction: true, maxMultiplications: 1 }],
  ["boss pair 3≥1 5≥1 −≥1", { ...base, minimumOccurrences: { 3: 1, 5: 1 }, requireSubtraction: true }],
];

/** Seeded random constraint sets of the R4.7A families (1 to 4 constraints). */
export function randomConstraintSet(seed: number): Constraint[] {
  let s = seed >>> 0;
  const next = (n: number) => { const [r, t] = random(s); s = t; return Math.floor(r * n); };
  const digits = [3, 5, 7];
  const ops: Operator[] = ["+", "-", "*"];
  const symbols = [...digits, ...ops];
  const pick = <T>(xs: readonly T[]) => xs[next(xs.length)];
  const makers: (() => Constraint)[] = [
    () => atLeast(pick(digits), 1 + next(2)), () => atMost(pick(symbols), 1 + next(2)), () => forbid(pick(symbols)),
    () => exactly(pick(digits), 1 + next(2)), () => atLeast(pick(ops), 1 + next(2)),
    () => compare(pick(symbols), pick(["=", "<", ">=", "!="] as const), pick(symbols)),
    () => ({ type: "first-digit", digit: pick(digits) }), () => ({ type: "last-digit", digit: pick(digits) }),
    () => ({ type: "first-operator", operator: pick(ops) }), () => ({ type: "last-operator", operator: pick(ops) }),
    () => ({ type: "first-last-digit-equal" }), () => ({ type: "first-last-operator-equal" }),
    () => ({ type: "no-adjacent-equal-digits" }), () => ({ type: "no-adjacent-equal-operators" }),
    () => ({ type: "operator-cycle", pattern: [pick(ops), pick(ops), ...(next(2) ? [pick(ops)] : [])] }),
  ];
  return Array.from({ length: 1 + next(4) }, () => pick(makers)());
}

export interface MathBenchmarkOptions {
  repeats: number;
  bounds: number[];
  population: number;
  populationBounds: number[];
  generationSteps: number;
  legacyMaxStates: number;
}

export function runMathBenchmark(now: () => number, options: MathBenchmarkOptions) {
  const timed = <T>(fn: () => T): [T, number] => { const t = now(); const r = fn(); return [r, now() - t]; };
  const coldStart = timed(() => new ExpressionSearch({ ...legacySpec(base, DEFAULT_CONFIG.search) }, { maxStates: 350_000 }).run())[1];

  // 1. Legacy R4.2 rule sets: historical solver vs R4.7A solver, same domain.
  const legacy = [];
  for (const [name, rules] of LEGACY_RULES) for (const maxOperands of options.bounds) for (const wide of [false, true]) {
    const limits = { ...DEFAULT_CONFIG.search, maxOperands, maxStates: options.legacyMaxStates,
      ...(wide ? { magnitude: 1000, maxTarget: 500 } : {}) };
    const before: number[] = [], after: number[] = [];
    let legacyStates = 0, modernStates = 0, legacyComplete = true, status = "", arrayBytes = 0, mismatches = 0;
    for (let r = 0; r < options.repeats; r++) {
      const [old, oldMs] = timed(() => solveRules(rules, limits));
      const [modern, newMs] = timed(() => { const s = new ExpressionSearch(legacySpec(rules, limits), { maxStates: options.legacyMaxStates }); s.run(); return s; });
      before.push(oldMs); after.push(newMs);
      legacyStates = old.states; legacyComplete = old.complete; modernStates = modern.states; status = modern.status; arrayBytes = modern.arrayBytes;
      if (r === 0 && old.complete && modern.status === "complete")
        for (let t = 1; t <= limits.maxTarget; t++) {
          const o = modern.outcome(t), l = old.solutions.get(t);
          if ((o.kind === "solved") !== Boolean(l) || (l && o.kind === "solved" && o.operands !== l.operands)) mismatches++;
        }
    }
    legacy.push({ name, maxOperands, magnitude: limits.magnitude, maxTarget: limits.maxTarget,
      legacy: { states: legacyStates, complete: legacyComplete, withinProductionBudget: legacyStates <= 350_000, ms: stats(before) },
      modern: { states: modernStates, status, arrayBytes, ms: stats(after) }, mismatches });
  }

  // 2. Population of random constraint sets (one cold search each, no cache).
  const population = [];
  for (const maxOperands of options.populationBounds) {
    const times: number[] = [], states: number[] = [];
    const statuses: Record<string, number> = {};
    for (let i = 0; i < options.population; i++) {
      const spec: SearchSpec = { digits: [3, 5, 7], operators: ["+", "-", "*"], constraints: randomConstraintSet(1000 + i),
        maxOperands, magnitude: 1000, minTarget: 1, maxTarget: 500 };
      const [search, ms] = timed(() => { const s = new ExpressionSearch(spec, { maxStates: 2_000_000 }); s.run(); return s; });
      times.push(ms); states.push(search.states);
      statuses[search.status] = (statuses[search.status] ?? 0) + 1;
    }
    population.push({ maxOperands, magnitude: 1000, maxTarget: 500, ms: stats(times), states: stats(states), statuses });
  }

  // 3. Successive experimental encounters (cold then warm cache), as a run would request them.
  const sequence = (cache: SearchCache) => {
    const recent: RecentEncounterShape[] = [];
    const times: number[] = [];
    let seed = 4242, accepted = 0;
    const specs = EXPERIMENTAL_SPECS.filter((s) => !["contradictory", "unsatisfiable-language"].includes(s.name));
    for (let i = 0; i < options.generationSteps; i++) {
      const [value, next] = random(seed); seed = next;
      const spec = specs[i % specs.length];
      const [result, ms] = timed(() => generateEncounter(spec, { random: value, recent, cache, budget: EXPERIMENTAL_BUDGET }));
      times.push(ms);
      if (result.ok) { accepted++; recent.push({ target: result.encounter.target, witness: result.encounter.witness }); }
    }
    return { accepted, ms: stats(times), cacheEntries: cache.size, cacheHits: cache.hits, cacheMisses: cache.misses };
  };
  const cache = new SearchCache(16);
  const cold = sequence(cache);
  const warm = sequence(cache);

  // 4. Incremental execution: worst single chunk while a heavy search is split.
  const chunking = [];
  for (const chunk of [500, 2000, 8000]) {
    const search = new ExpressionSearch({ ...legacySpec(base, DEFAULT_CONFIG.search), maxOperands: 10, magnitude: 1000, maxTarget: 500 },
      { maxStates: 2_000_000 });
    const slices: number[] = [];
    let finished = false;
    while (!finished) { const [done, ms] = timed(() => search.run(chunk)); finished = done; slices.push(ms); }
    chunking.push({ expansionsPerChunk: chunk, chunks: slices.length, states: search.states, chunkMs: stats(slices),
      totalMs: slices.reduce((a, b) => a + b, 0) });
  }

  return { coldStartMs: coldStart, legacy, population, generation: { cold, warm }, chunking };
}
