import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ExpressionSearch, SearchCache, atLeast, atMost, compare, compileConstraints, constraintImpacts, encounterPool,
  evaluateParsed, exactly, generateEncounter, generateWithAlternatives, parseExpression, solve,
} from "../src/math";
import type { Constraint, EncounterSpec, GenerationResult, SearchSpec } from "../src/math";
import { oracleAccepts, oracleSolve } from "./math-oracle";

const budget = { maxStates: 400_000 };
const base: SearchSpec = {
  digits: [3, 5, 7], operators: ["+", "-", "*"], constraints: [], maxOperands: 8, magnitude: 500, minTarget: -60, maxTarget: 90,
};

// Coefficients of (x + x² + … + x⁹)^length, computed without expressions or solver states.
function additiveCount(length: number, target: number): bigint {
  let coefficients = [1n];
  for (let i = 0; i < length; i++) {
    const next = new Array<bigint>(target + 1).fill(0n);
    for (let sum = 0; sum < coefficients.length; sum++) {
      for (let digit = 1; digit <= 9 && sum + digit <= target; digit++) next[sum + digit] += coefficients[sum];
    }
    coefficients = next;
  }
  return coefficients[target];
}

function additiveSpec(length: number, target: number): SearchSpec {
  return {
    ...base, digits: [1, 2, 3, 4, 5, 6, 7, 8, 9], operators: ["+"], constraints: [exactly("+", length - 1)],
    maxOperands: length, minTarget: target, maxTarget: target,
  };
}

test("review: integer counts survive large states and large sums of individually safe states", () => {
  assert.equal(additiveCount(24, 120), 2499606098574955160949n);
  for (const [length, target] of [[17, 85], [18, 90], [19, 95], [24, 120]]) {
    const spec = additiveSpec(length, target);
    const expected = additiveCount(length, target);
    const publicCount = expected > BigInt(Number.MAX_SAFE_INTEGER) ? String(expected) : Number(expected);
    const search = solve(spec, budget);
    const outcome = search.outcome(target);
    assert.ok(outcome.kind === "solved");
    assert.equal(outcome.operands, length);
    assert.equal(outcome.optimalSequences, publicCount);
    assert.equal(oracleAccepts(outcome.witness, spec), target);
    assert.deepEqual(search.solvedTargets(), [{ target, operands: length, optimalSequences: publicCount }]);
    assert.deepEqual(search.optimalExtremes(target), { multiplications: [0, 0], terms: [length, length] });
    const listing = search.optimalSolutions(target, 7)!;
    assert.equal(listing.complete, false);
    assert.equal(new Set(listing.expressions).size, 7);
    assert.ok(listing.expressions.every((e) => oracleAccepts(e, spec) === target));
  }
  assert.ok(additiveCount(19, 95) > BigInt(Number.MAX_SAFE_INTEGER));
  assert.ok([1, 2, 3, 4, 5, 6, 7, 8, 9].every((d) => additiveCount(18, 95 - d) <= BigInt(Number.MAX_SAFE_INTEGER)));
  const spec = additiveSpec(24, 120);
  spec.constraints.push(atLeast(9, 1));
  const outcome = solve(spec, budget).outcome(120);
  assert.ok(outcome.kind === "solved" && typeof outcome.optimalSequences === "string");
  assert.equal(constraintImpacts(spec, 120, 24, outcome.optimalSequences, new SearchCache(), budget)[1].status, "narrows");
});

test("review: oracle checks syntax, every symbol, length and magnitude on its own", () => {
  const spec = { ...base, digits: [3, 5], operators: ["+"], maxOperands: 2, magnitude: 5 };
  assert.equal(oracleAccepts("5+5", spec), 10);
  for (const invalid of ["", "3+", "+3", "33", "3++5", "3/5", "3*5", "3+7", "3+4", "5-3", "3+5+3", "3+5\n", "3 5"])
    assert.equal(oracleAccepts(invalid, spec), null, invalid);
  assert.equal(oracleAccepts("3-3*3", { ...base, magnitude: 8 }), null);
  assert.equal(evaluateParsed(parseExpression(Array(24).fill(9).join("*"))!).withinMagnitude, false);
});

const dualCycle: Constraint[] = [
  { type: "operator-cycle", pattern: ["-", "*"] },
  { type: "operator-cycle", pattern: ["-", "*", "-", "*"] },
];
const cases: SearchSpec[] = [
  { ...base, digits: [3, 5], constraints: [...dualCycle, compare("-", ">", "*"), compare(3, "=", 5), atMost(5, 4),
    { type: "last-operator", operator: "-" }, { type: "no-adjacent-equal-digits" }] },
  { ...base, digits: [3, 5], operators: ["-", "*"], magnitude: 60,
    constraints: [compare(3, ">", 5), exactly("-", 3), { type: "first-last-digit-equal" }, { type: "first-last-operator-equal" }] },
  { ...base, digits: [1, 3], operators: ["+", "-"], magnitude: 3,
    constraints: [compare(1, "!=", "+"), { type: "first-digit", digit: 1 }, atLeast("-", 1), atLeast("-", 1)] },
  { ...base, digits: [1, 2], operators: ["*", "-"], magnitude: 4,
    constraints: [{ type: "no-adjacent-equal-operators" }, { type: "last-digit", digit: 1 }, atLeast(2, 1)] },
  { ...base, digits: [3], operators: ["-"], constraints: [{ type: "no-adjacent-equal-digits" }, atLeast("-", 1)] },
  { ...base, digits: [3], operators: [], constraints: [compare("-", "=", "*")] },
  { ...base, digits: [3, 5], operators: ["+", "-"], constraints: [
    { type: "operator-cycle", pattern: ["+", "-"] }, { type: "operator-cycle", pattern: ["+", "-", "-"] }, atLeast("-", 2),
  ] },
];

test("review: differential optima, graph and metamorphic properties through eight operands", () => {
  let solved = 0;
  let lengthEight = 0;
  for (const [index, spec] of cases.entries()) {
    const truth = oracleSolve(spec);
    const search = solve(spec, budget);
    const relaxed = solve({ ...spec, constraints: spec.constraints.slice(1) }, budget);
    const reordered = solve({ ...spec, constraints: [...spec.constraints].reverse() }, budget);
    const extended = solve({ ...spec, maxOperands: 9 }, budget);
    assert.deepEqual(search.solvedTargets(), reordered.solvedTargets(), String(index));
    for (let target = spec.minTarget; target <= spec.maxTarget; target++) {
      const expected = truth.get(target);
      const got = search.outcome(target);
      if (!expected) {
        assert.ok(got.kind === "none-within-bound" || (got.kind === "rejected" && got.status === "unsatisfiable-within-bound"));
        continue;
      }
      assert.ok(got.kind === "solved", `case ${index}, target ${target}`);
      solved++;
      if (got.operands === 8) lengthEight++;
      assert.equal(got.operands, expected.operands);
      assert.equal(got.optimalSequences, expected.expressions.length);
      assert.equal(oracleAccepts(got.witness, spec), target);
      const listing = search.optimalSolutions(target, expected.expressions.length)!;
      assert.equal(listing.complete, true);
      assert.deepEqual(listing.expressions.sort(), expected.expressions.sort());
      const stars = expected.expressions.map((e) => [...e].filter((c) => c === "*").length);
      assert.deepEqual(search.optimalExtremes(target), {
        multiplications: [Math.min(...stars), Math.max(...stars)],
        terms: [got.operands - Math.max(...stars), got.operands - Math.min(...stars)],
      });
      const without = relaxed.outcome(target);
      assert.ok(without.kind === "solved" && without.operands <= got.operands);
      if (without.operands === got.operands) assert.ok(Number(without.optimalSequences) >= expected.expressions.length);
      assert.deepEqual(extended.outcome(target), got);
    }
  }
  assert.ok(solved > 30 && lengthEight > 0);
});

test("review: seed failure and partial layers never expose incomplete counts", () => {
  const spec = { ...base, constraints: [atLeast(7, 2), atMost("*", 2)] };
  const complete = solve(spec, budget);
  const depths = new Set<number>();
  for (const maxStates of [1, 2, 10, 89, 400, 1200, 2300, 4500]) {
    const sliced = solve(spec, { maxStates });
    assert.equal(sliced.status, "budget-exhausted");
    assert.deepEqual(sliced.reasons, [`state-budget-exhausted:${maxStates}`]);
    depths.add(sliced.completedDepth);
    for (let target = spec.minTarget; target <= spec.maxTarget; target++) {
      const got = sliced.outcome(target);
      if (got.kind === "solved") assert.deepEqual(got, complete.outcome(target));
      else assert.deepEqual(got, { kind: "unknown", reason: "budget-exhausted", searchedOperands: sliced.completedDepth });
    }
  }
  assert.ok(depths.size >= 4);
  let cancel = false;
  const sliced = new ExpressionSearch(spec, { ...budget, shouldCancel: () => cancel });
  assert.equal(sliced.run(7), false);
  const depth = sliced.completedDepth;
  cancel = true;
  assert.equal(sliced.run(7), true);
  assert.deepEqual(sliced.outcome(90), { kind: "unknown", reason: "cancelled", searchedOperands: depth });
  const duringCompile = solve(spec, { ...budget, shouldCancel: (() => { let n = 0; return () => ++n === 2; })() });
  assert.equal(duringCompile.status, "cancelled");
  assert.equal(duringCompile.arrayBytes, 0);
});

test("review: invalid inputs and bounds fail before allocation", () => {
  for (const invalid of [null, { digits: null }, { operators: ["/"] }, { constraints: [null] }, { constraints: [{ type: "unknown" }] },
    { constraints: [{ type: "operator-cycle" }] }, { constraints: [{ type: "operator-cycle", pattern: new Array(2) }] },
    { magnitude: -1 }, { maxOperands: 25 }, { minTarget: 100 }, { maxTarget: 1_000_001 }]) {
    const spec = (invalid === null ? null : { ...base, ...invalid }) as unknown as SearchSpec;
    const rejected = new SearchCache().get(spec, budget);
    assert.equal(rejected.status, "invalid");
    assert.equal(rejected.arrayBytes, 0);
  }
  for (const maxStates of [0, 2.5, Infinity, NaN, 5_000_001]) assert.equal(solve(base, { maxStates }).status, "invalid");
  for (const invalid of [0, 2.5, Infinity, NaN, 200_001]) assert.deepEqual(
    compileConstraints([3], ["-"], [], 3, invalid), { ok: false, status: "invalid", reasons: ["invalid-automaton-budget"] });
  assert.deepEqual(compileConstraints([3], ["-"], [compare(3, "<", 3)], 3),
    { ok: false, status: "contradictory", reasons: ["compare-bounds-conflict:count(3)<count(3)"] });
  const wide = solve({ ...base, magnitude: 5, minTarget: -1_000_000, maxTarget: 1_000_000 }, budget);
  assert.ok(wide.arrayBytes < 30_000);
  const maximumMagnitude = solve({ ...base, magnitude: 100_000, minTarget: -500, maxTarget: 500,
    constraints: [compare(3, "!=", 5), { type: "last-operator", operator: "-" }] }, budget);
  assert.equal(maximumMagnitude.status, "complete");
  assert.equal(wide.outcome(1_000_000).kind, "none-within-bound");
  assert.throws(() => new SearchCache(NaN), RangeError);
  assert.throws(() => wide.optimalSolutions(3, 0), RangeError);
  assert.throws(() => wide.run(NaN), RangeError);
});

test("review: mutating input after compilation cannot change prior results or cache keys", () => {
  const pattern: SearchSpec["operators"] = ["-"];
  const input = { ...base, constraints: [{ type: "operator-cycle", pattern } as const], digits: [3, 5], operators: ["+", "-"] } as SearchSpec;
  const cache = new SearchCache(1);
  const original = cache.get(input, budget);
  const previous = original.solvedTargets();
  pattern[0] = "+";
  assert.notDeepEqual(cache.get(input, budget).solvedTargets(), previous);
  assert.deepEqual(original.solvedTargets(), previous);
  const mutableBudget = { maxStates: 100 };
  const pending = new ExpressionSearch(base, mutableBudget);
  mutableBudget.maxStates = 1;
  pending.run();
  assert.equal(pending.states, 100);
  assert.equal(cache.get(input, { ...budget, shouldCancel: () => true }).status, "cancelled");
  assert.equal(cache.size, 1);
  const disabled = new SearchCache(0);
  disabled.get(input, budget);
  assert.equal(disabled.size, 0);
});

const candidate: EncounterSpec = {
  ...base, name: "review", maxOperands: 6, minimumOptimalOperands: 3, maximumOptimalOperands: 6,
  minimumPool: 1, requireRestrictive: true, constraints: [atLeast(7, 1), atMost("*", 1), atLeast("-", 1)],
};
const causeOf = (result: GenerationResult) => result.ok ? "success" : result.cause;

test("review: pool is stable under eviction and alternatives retain declared build constraints", () => {
  const small = new SearchCache(1);
  const ctx = { budget, cache: small, random: 0.375, recent: [] };
  assert.deepEqual(generateEncounter(candidate, ctx), generateEncounter(candidate, { ...ctx, cache: new SearchCache(16) }));
  assert.equal(small.misses, 1 + candidate.constraints.length);
  for (const random of [NaN, -0.5, 1, Infinity]) assert.equal(causeOf(generateEncounter(candidate, { ...ctx, random })), "invalid");
  assert.equal(causeOf(generateEncounter(candidate, { ...ctx, recent: [{ target: 1, witness: "3++5" }] })), "invalid");
  assert.ok(!encounterPool({ ...candidate, minimumPool: 0 }, small, budget).ok);
  const [active] = candidate.constraints;
  const results = generateWithAlternatives([
    { ...candidate, name: "conflict", constraints: [active, atMost(7, 0)] },
    { ...candidate, name: "would-drop-active", constraints: [] },
    candidate,
  ], { ...ctx, activeConstraints: [active] });
  assert.equal(causeOf(results.result), "success");
  assert.deepEqual(results.rejections.map((r) => r.cause), ["contradictory", "active-constraint-missing"]);
  const cancelled = generateWithAlternatives([candidate, candidate], { ...ctx, activeConstraints: [], budget: { ...budget, shouldCancel: () => true } });
  assert.equal(causeOf(cancelled.result), "cancelled");
  assert.equal(cancelled.rejections.length, 1);
});
