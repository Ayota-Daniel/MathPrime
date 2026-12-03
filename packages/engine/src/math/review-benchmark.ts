/** Independent R4.7A workload. Shared by the Node and isolated Hermes runners. */
import { prepareConstraintImpacts } from "./analysis";
import { compileConstraints } from "./automaton";
import { randomConstraintSet, stats } from "./benchmark";
import { atLeast, atMost, compare, exactly, forbid } from "./constraints";
import { EXPERIMENTAL_SPECS } from "./experimental";
import { encounterPool, generateEncounter, generateWithAlternatives } from "./generation";
import { operatorShape, parseExpression, structuralForm } from "./grammar";
import { ExpressionSearch, SearchCache, solve } from "./solver";
import type { Constraint } from "./constraints";
import type { EncounterSpec } from "./generation";
import type { SearchSpec } from "./solver";

const budget = { maxStates: 400_000 };
const multi = EXPERIMENTAL_SPECS.find((spec) => spec.name === "multi-constraint-6-8")!;
const structural = EXPERIMENTAL_SPECS.find((spec) => spec.name === "structural-6-8")!;
const attack: SearchSpec = {
  ...multi, magnitude: 100_000, minTarget: -500, maxTarget: 500,
  constraints: [compare(3, "!=", 5), compare(5, "<=", 7), compare("+", ">=", "-"), compare("-", "<=", "*")],
};
const capped: SearchSpec = {
  ...attack, magnitude: 1000,
  constraints: [...([3, 5, 7, "+", "-", "*"] as const).map((symbol) => compare(symbol, "=", symbol)),
    { type: "first-last-digit-equal" }],
};
const exact: SearchSpec = {
  ...multi, maxOperands: 24, magnitude: 500, minTarget: 120, maxTarget: 120,
  digits: [1, 2, 3, 4, 5, 6, 7, 8, 9], operators: ["+"], constraints: [exactly("+", 23)],
};
const variants: [string, Constraint[]][] = [
  ["base", []], ["D1 I", [atLeast(7, 1)]], ["D1 II", [atLeast(7, 2)]],
  ["D2 ×≤1", [atMost("*", 1)]], ["T3", [atLeast("-", 1)]],
  ["D1 II + D2 ×≤1 + T3", [atLeast(7, 2), atMost("*", 1), atLeast("-", 1)]],
];

export function runIndependentBenchmark(now: () => number) {
  const timed = <T>(run: () => T): [T, number] => {
    const start = now();
    const result = run();
    return [result, now() - start];
  };
  const population = [];
  for (const [label, n] of [["catalogue", 300], ["combined exact counters", 120]] as const) {
    const compileTimes: number[] = [], searchTimes: number[] = [], sizes: number[] = [];
    const statuses: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const spec = label === "catalogue"
        ? { ...multi, constraints: randomConstraintSet(92_627 + i), magnitude: [500, 1000, 2000][i % 3] }
        : { ...attack, constraints: [...attack.constraints, ...(i % 2 ? [{ type: "no-adjacent-equal-digits" } as const] : [])],
          magnitude: 500 + i * 75, maxTarget: 150 + i };
      const [search, compileMs] = timed(() => new ExpressionSearch(spec, budget));
      const [, searchMs] = timed(() => search.run());
      statuses[search.status] = (statuses[search.status] ?? 0) + 1;
      sizes.push(search.states);
      compileTimes.push(compileMs);
      searchTimes.push(searchMs);
    }
    population.push({ label, statuses, states: stats(sizes), compileAndSeedMs: stats(compileTimes), layersMs: stats(searchTimes) });
  }

  const stages = [multi, structural].map((spec) => {
    const timing = {
      automaton: [] as number[], layers: [] as number[], graphAndExtremes: [] as number[], graphAndEnumeration: [] as number[],
      relaxedSearches: [] as number[], poolWarm: [] as number[], selectionWarm: [] as number[],
      generationCold: [] as number[], alternativesCold: [] as number[],
    };
    const onlyImpossible: EncounterSpec = { ...spec, name: "no-pool", minTarget: 300, maxTarget: 300, minimumPool: 4 };
    for (let i = 0; i < 12; i++) {
      const cache = new SearchCache();
      const context = { cache, budget, recent: [], random: (i * 7 % 13) / 13 };
      const [, automatonMs] = timed(() => compileConstraints(spec.digits, spec.operators, spec.constraints, spec.maxOperands));
      const search = new ExpressionSearch(spec, budget);
      const [, layersMs] = timed(() => search.run());
      const [, relaxedSearchesMs] = timed(() => prepareConstraintImpacts(spec, cache, budget));
      cache.get(spec, budget);
      const [pool, poolMs] = timed(() => encounterPool(spec, cache, budget));
      if (!pool.ok) throw new Error(`benchmark-pool:${spec.name}`);
      const target = pool.candidates[(i * 17) % pool.candidates.length].target;
      const [, graphAndExtremesMs] = timed(() => search.optimalExtremes(target));
      const [, graphAndEnumerationMs] = timed(() => search.optimalSolutions(target, 5000));
      const [, selectionMs] = timed(() => generateEncounter(spec, context));
      const [, coldMs] = timed(() => generateEncounter(spec, { ...context, cache: new SearchCache() }));
      const [fallback, fallbackMs] = timed(() => generateWithAlternatives([onlyImpossible, spec], { ...context, cache: new SearchCache(), activeConstraints: [] }));
      if (!fallback.result.ok || fallback.rejections.length !== 1) throw new Error(`benchmark-alternatives:${spec.name}`);
      timing.automaton.push(automatonMs);
      timing.layers.push(layersMs);
      timing.graphAndExtremes.push(graphAndExtremesMs);
      timing.graphAndEnumeration.push(graphAndEnumerationMs);
      timing.relaxedSearches.push(relaxedSearchesMs);
      timing.poolWarm.push(poolMs);
      timing.selectionWarm.push(selectionMs);
      timing.generationCold.push(coldMs);
      timing.alternativesCold.push(fallbackMs);
    }
    const cache = new SearchCache(1);
    const [, evictedMs] = timed(() => generateEncounter(spec, { cache, budget, recent: [], random: 0.5 }));
    return { spec: spec.name, phasesMs: Object.fromEntries(Object.entries(timing).map(([name, values]) => [name, stats(values)])),
      cacheCapacity1: { ms: evictedMs, misses: cache.misses } };
  });

  const compatibility = [multi, structural].flatMap((base) => variants.map(([variant, constraints]) => {
    // Coalesce identical count obligations for the experimental spec. A duplicate
    // makes both individual relaxations redundant by definition.
    const combined = [...base.constraints];
    for (const constraint of constraints) {
      if (constraint.type !== "count") throw new Error("benchmark-count-required");
      const i = combined.findIndex((c) => c.type === "count" && c.symbol === constraint.symbol);
      const existing = combined[i];
      if (existing?.type !== "count") { combined.push(constraint); continue; }
      const min = Math.max(existing.min ?? 0, constraint.min ?? 0);
      const max = Math.min(existing.max ?? Infinity, constraint.max ?? Infinity);
      combined[i] = { type: "count", symbol: constraint.symbol, min: min || undefined, max: Number.isFinite(max) ? max : undefined };
    }
    const spec = { ...base, constraints: combined };
    const cache = new SearchCache();
    const search = cache.get(spec, budget);
    const [pool, ms] = timed(() => encounterPool(spec, cache, budget));
    const lengths: Record<number, number> = {};
    const witnessShapes = new Set<string>(), witnessForms = new Set<string>();
    const counts: number[] = [];
    if (pool.ok) for (const { target, operands, optimalSequences } of pool.candidates) {
      const result = search.outcome(target);
      if (result.kind !== "solved") throw new Error("benchmark-missing-solution");
      const parsed = parseExpression(result.witness)!;
      witnessShapes.add(operatorShape(parsed));
      witnessForms.add(structuralForm(parsed));
      lengths[operands] = (lengths[operands] ?? 0) + 1;
      counts.push(Number(optimalSequences)); // This domain is provably below MAX_SAFE_INTEGER.
    }
    return { spec: spec.name, variant, status: pool.ok ? "complete" : pool.cause, ms, states: search.states,
      diagnostics: pool.diagnostics, lengths, witnessShapes: witnessShapes.size, witnessForms: witnessForms.size, counts: stats(counts) };
  }));

  const [heavy, constructMs] = timed(() => new ExpressionSearch(capped, budget));
  const slices: number[] = [];
  while (!heavy.done) {
    const [, ms] = timed(() => heavy.run(2000));
    slices.push(ms);
  }
  let cancel = false;
  const pending = new ExpressionSearch(attack, { ...budget, shouldCancel: () => cancel });
  pending.run(123);
  const expansionsBefore = pending.expansions;
  const [, cancelMs] = timed(() => { cancel = true; pending.run(2000); });
  const [automatonAttack, automatonAttackMs] = timed(() => compileConstraints([1, 2, 3, 4, 5, 6, 7, 8, 9], ["+", "-", "*"],
    [1, 2, 3, 4, 5, 6, 7, 8].map((d) => compare(d, ">=", d + 1)), 24));
  let compilePolls = 0;
  const [abortedCompile, abortedCompileMs] = timed(() => compileConstraints([1, 2, 3, 4, 5, 6, 7, 8, 9], ["+", "-", "*"],
    [1, 2, 3, 4, 5, 6, 7, 8].map((d) => compare(d, ">=", d + 1)), 24, undefined, () => ++compilePolls === 10));
  const [large, exactMs] = timed(() => solve(exact, budget));
  const [, incompatibleMs] = timed(() => generateEncounter({ ...multi, constraints: [...multi.constraints, forbid(7)] },
    { cache: new SearchCache(), random: 0.5, recent: [], budget }));

  const sequenceCache = new SearchCache();
  const recent: { target: number; witness: string }[] = [];
  const sequenceMs: number[] = [];
  let accepted = 0;
  const sequenceSpecs = EXPERIMENTAL_SPECS.filter((spec) => !["contradictory", "unsatisfiable-language"].includes(spec.name));
  for (let i = 0; i < 64; i++) {
    const [result, ms] = timed(() => generateWithAlternatives([sequenceSpecs[i % sequenceSpecs.length], multi, structural],
      { cache: sequenceCache, budget, recent: recent.slice(-8), random: (i * 31 % 67) / 67, activeConstraints: [] }));
    sequenceMs.push(ms);
    if (result.result.ok) { accepted++; recent.push(result.result.encounter); }
  }
  return { population, stages, compatibility,
    heavy: { states: heavy.states, status: heavy.status, depth: heavy.completedDepth, arrayBytes: heavy.arrayBytes, constructMs, sliceMs: stats(slices),
      cancelled: pending.status, discardedExpansions: pending.expansions - expansionsBefore, cancelMs },
    compilerLimit: { status: automatonAttack.ok ? "complete" : automatonAttack.status, ms: automatonAttackMs,
      interruptedStatus: abortedCompile.ok ? "complete" : abortedCompile.status, interruptedMs: abortedCompileMs, compilePolls },
    exact: { outcome: large.outcome(120), states: large.states, ms: exactMs, incompatibleMs },
    sequence: { accepted, timesMs: stats(sequenceMs), totalMs: sequenceMs.reduce((sum, ms) => sum + ms, 0), cacheMisses: sequenceCache.misses },
  };
}
