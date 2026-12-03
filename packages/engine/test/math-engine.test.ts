import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EXPERIMENTAL_BUDGET, EXPERIMENTAL_SPECS, ExpressionSearch, SearchCache, analyzeTarget, atLeast, atMost, compare,
  compileConstraints, constraintHolds, encounterPool, evaluateParsed, exactly, forbid, generateEncounter,
  generateWithAlternatives, legacySpec, parseExpression, solve, specKey, staticContradictions, structuralForm,
  violatedConstraints,
} from "../src/math";
import type { Constraint, EncounterSpec, Operator, SearchSpec } from "../src/math";
import { solveRules } from "../src/rogue-v1/math";
import { DEFAULT_CONFIG, random } from "../src/rogue-v1/model";
import { rulesContract, ROGUE_RULESET, LEGACY_ROGUE_RULESET } from "../src/rogue-v1/contracts";
import type { Rules } from "../src/rogue-v1/model";
import { oracleAccepts, oracleSatisfies, oracleSolve, oracleValue } from "./math-oracle";

const D = [3, 5, 7];
const O: Operator[] = ["+", "-", "*"];
const BIG = { maxStates: 2_000_000 };
const spec = (over: Partial<SearchSpec>): SearchSpec => ({
  digits: D, operators: O, constraints: [], maxOperands: 5, magnitude: 500, minTarget: 1, maxTarget: 150, ...over,
});

/** Full differential comparison against the exhaustive oracle. */
function assertMatchesOracle(s: SearchSpec, label: string, enumerate = true): number {
  const search = solve(s, BIG);
  assert.equal(search.status, "complete", label);
  const oracle = oracleSolve(s);
  let checked = 0;
  for (let target = s.minTarget; target <= s.maxTarget; target++) {
    const expected = oracle.get(target);
    const outcome = search.outcome(target);
    if (!expected) {
      assert.equal(outcome.kind, "none-within-bound", `${label} target ${target}: ${JSON.stringify(outcome)}`);
      continue;
    }
    assert.equal(outcome.kind, "solved", `${label} target ${target}`);
    if (outcome.kind !== "solved") continue;
    assert.equal(outcome.operands, expected.operands, `${label} length of ${target}`);
    assert.equal(outcome.optimalSequences, expected.expressions.length, `${label} count of ${target}`);
    assert.equal(oracleAccepts(outcome.witness, s), target, `${label} witness ${outcome.witness}`);
    if (enumerate) {
      const listing = search.optimalSolutions(target, 100_000)!;
      assert.ok(listing.complete);
      assert.deepEqual([...listing.expressions].sort(), [...expected.expressions].sort(), `${label} optimal set of ${target}`);
      const muls = expected.expressions.map((e) => (e.match(/\*/g) ?? []).length);
      const terms = expected.expressions.map((e) => 1 + (e.match(/[+-]/g) ?? []).length);
      const ext = search.optimalExtremes(target)!;
      assert.deepEqual(ext.multiplications, [Math.min(...muls), Math.max(...muls)], `${label} × extremes of ${target}`);
      assert.deepEqual(ext.terms, [Math.min(...terms), Math.max(...terms)], `${label} term extremes of ${target}`);
    }
    checked++;
  }
  return checked;
}

test("R4.7A grammar: precedence, negative intermediates and structural equivalence", () => {
  for (const [text, value] of [["3+5*7", 38], ["3-5*7", -32], ["7*7-5*5*3", -26], ["3-7-7+5*5", 14], ["5", 5]] as const) {
    const parsed = parseExpression(text)!;
    assert.equal(evaluateParsed(parsed).value, value, text);
    assert.equal(oracleValue(text), value, text);
  }
  assert.equal(parseExpression("3+-5"), null);
  assert.equal(parseExpression("35+7"), null);
  assert.equal(parseExpression("(3+5)"), null);
  assert.equal(parseExpression("3/5"), null);
  assert.equal(structuralForm(parseExpression("3*5+7")!), structuralForm(parseExpression("7+5*3")!));
  assert.notEqual(structuralForm(parseExpression("3*5-7")!), structuralForm(parseExpression("7-5*3")!));
  // magnitude domain: 7*7*7 = 343 is within 500, ×3 leaves it even if later terms come back.
  assert.equal(evaluateParsed(parseExpression("7*7*7*3-7*7*7*3+5")!, 500).withinMagnitude, false);
  assert.equal(evaluateParsed(parseExpression("7*7*7-7*7*7+5")!, 500).withinMagnitude, true);
});

test("R4.7A oracle: every constraint family matches the direct specification", () => {
  const families: Constraint[] = [
    atLeast(7, 2), atMost(3, 1), exactly(5, 2), forbid(7), forbid("*"), atLeast("-", 1), atMost("*", 1), exactly("+", 2),
    compare(3, "=", 5), compare(7, ">", 3), compare("+", "<=", "-"), compare("*", "!=", "+"),
    { type: "first-digit", digit: 5 }, { type: "last-digit", digit: 3 }, { type: "first-operator", operator: "*" },
    { type: "last-operator", operator: "-" }, { type: "first-last-digit-equal" }, { type: "first-last-operator-equal" },
    { type: "no-adjacent-equal-digits" }, { type: "no-adjacent-equal-operators" }, { type: "operator-cycle", pattern: ["*", "+"] },
  ];
  const samples = ["7", "3*5", "7-7*3+5", "5+5-3*7", "3*3*3", "7*5-3+7-3", "5-7+5*3", "3+7*7*5-3"];
  for (const c of families) for (const text of samples)
    assert.equal(constraintHolds(c, parseExpression(text)!), oracleSatisfies(text, c), `${JSON.stringify(c)} on ${text}`);
});

test("R4.7A solver = oracle for each constraint family (≤ 5 operands, full optimal sets)", () => {
  const sets: [string, Constraint[], Partial<SearchSpec>?][] = [
    ["none", []],
    ["digit at least / at most / exactly", [atLeast(7, 2), atMost(3, 1), exactly(5, 1)]],
    ["forbidden digit, several required", [forbid(3), atLeast(5, 1), atLeast(7, 1)]],
    ["digit equality and comparison", [compare(3, "=", 7), compare(5, "<", 3)]],
    ["operator counts", [atLeast("-", 1), atMost("*", 1), exactly("+", 1)]],
    ["operator comparison", [compare("*", ">=", "+"), forbid("-")]],
    ["first/last digit", [{ type: "first-digit", digit: 7 }, { type: "last-digit", digit: 3 }]],
    ["first/last operator", [{ type: "first-operator", operator: "*" }, { type: "last-operator", operator: "-" }]],
    ["first = last", [{ type: "first-last-digit-equal" }, { type: "first-last-operator-equal" }]],
    ["adjacency", [{ type: "no-adjacent-equal-digits" }, { type: "no-adjacent-equal-operators" }]],
    ["cycle", [{ type: "operator-cycle", pattern: ["*", "-", "+"] }]],
    ["redundant duplicates", [atLeast(7, 1), atLeast(7, 1), atMost("*", 4)]],
    ["negative targets and tight magnitude", [atLeast("-", 2)], { minTarget: -60, maxTarget: 60, magnitude: 60 }],
    ["negative running total leaves the magnitude domain", [], { minTarget: -60, maxTarget: 60, magnitude: 12 }],
  ];
  let checked = 0;
  for (const [label, constraints, over] of sets) checked += assertMatchesOracle(spec({ constraints, ...over }), label);
  assert.ok(checked > 600, `checked ${checked}`);
});

test("R4.7A solver = oracle at 6 operands with combined constraints", () => {
  const checked = assertMatchesOracle(
    spec({ maxOperands: 6, constraints: [atLeast(7, 1), { type: "no-adjacent-equal-operators" }, atMost("*", 2)] }),
    "six operands", false,
  );
  assert.ok(checked > 100);
});

test("R4.7A property: random constraint sets agree with the oracle", () => {
  let seed = 4_707;
  const next = (n: number) => { const [r, s] = random(seed); seed = s; return Math.floor(r * n); };
  const symbols: (number | Operator)[] = [3, 5, 7, "+", "-", "*"];
  const pick = <T,>(xs: readonly T[]) => xs[next(xs.length)];
  const generators: (() => Constraint)[] = [
    () => ({ type: "count", symbol: pick(symbols), min: next(3) }),
    () => ({ type: "count", symbol: pick(symbols), max: next(3) }),
    () => exactly(pick(symbols), next(3)),
    () => compare(pick(symbols), pick(["=", "!=", "<", "<=", ">", ">="] as const), pick(symbols)),
    () => ({ type: "first-digit", digit: pick(D) }),
    () => ({ type: "last-digit", digit: pick(D) }),
    () => ({ type: "first-operator", operator: pick(O) }),
    () => ({ type: "last-operator", operator: pick(O) }),
    () => ({ type: "first-last-digit-equal" }),
    () => ({ type: "first-last-operator-equal" }),
    () => ({ type: "no-adjacent-equal-digits" }),
    () => ({ type: "no-adjacent-equal-operators" }),
    () => ({ type: "operator-cycle", pattern: [pick(O), pick(O)] }),
  ];
  let accepted = 0, rejected = 0;
  for (let round = 0; round < 45; round++) {
    const constraints = Array.from({ length: 1 + next(3) }, () => pick(generators)());
    const digits = next(4) === 0 ? [3, 7] : D;
    const operators: Operator[] = next(4) === 0 ? ["+", "*"] : O;
    const s = spec({ digits, operators, constraints, maxOperands: 4 + next(2), magnitude: 40 + next(400), minTarget: -20, maxTarget: 120 });
    const search = solve(s, BIG);
    if (search.status !== "complete") {
      // A rejection must be justified: the oracle finds no expression at all.
      assert.ok(["contradictory", "unsatisfiable-within-bound"].includes(search.status), search.status);
      const any = oracleSolve({ ...s, minTarget: -1e9, maxTarget: 1e9, magnitude: 1e9 });
      assert.equal(any.size, 0, `${search.status} but oracle found ${JSON.stringify([...any.values()][0])} for ${JSON.stringify(constraints)}`);
      rejected++;
      continue;
    }
    assertMatchesOracle(s, `round ${round} ${JSON.stringify(constraints)}`);
    accepted++;
  }
  assert.ok(accepted >= 20 && rejected >= 1, `${accepted} accepted, ${rejected} rejected`);
});

test("R4.7A differential: legacy R4.2 rules give the same optimal lengths as solveRules", () => {
  let seed = 9_001;
  const next = (n: number) => { const [r, s] = random(seed); seed = s; return Math.floor(r * n); };
  let compared = 0;
  for (let round = 0; round < 24; round++) {
    const rules: Rules = {
      numbers: next(5) === 0 ? [3, 5] : [3, 5, 7], operations: ["+", "-", "*"],
      minimumOccurrences: next(2) ? { 7: 1 + next(2) } : next(2) ? { 3: 1, 5: 1 } : {},
      requireSubtraction: next(2) === 0, maxMultiplications: next(3) === 0 ? null : next(4),
    };
    if (rules.minimumOccurrences[7] && !rules.numbers.includes(7)) rules.minimumOccurrences = {};
    const limits = { ...DEFAULT_CONFIG.search, maxOperands: 5 + next(3) };
    const legacy = solveRules(rules, limits);
    const modern = solve(legacySpec(rules, limits), BIG);
    assert.ok(legacy.complete && modern.status === "complete");
    for (let target = 1; target <= limits.maxTarget; target++) {
      const before = legacy.solutions.get(target);
      const after = modern.outcome(target);
      assert.equal(after.kind === "solved", Boolean(before), `${JSON.stringify(rules)} ${target}`);
      if (before && after.kind === "solved") {
        assert.equal(after.operands, before.operands, `${JSON.stringify(rules)} ${target}`);
        assert.equal(modern.optimalExtremes(target)!.multiplications[1], legacy.optimalMaximumMultiplications.get(target));
        compared++;
      }
    }
  }
  assert.ok(compared > 2000, `${compared}`);
});

test("R4.7A bounds: a solution exactly at the bound is found and one operand less proves nothing beyond it", () => {
  const constraints: Constraint[] = [{ type: "operator-cycle", pattern: ["+", "*"] }];
  const full = solve(spec({ constraints, maxOperands: 8 }), BIG);
  const atEight = full.solvedTargets().find((t) => t.operands === 8)!;
  assert.ok(atEight);
  const exact = solve(spec({ constraints, maxOperands: 8, minTarget: atEight.target, maxTarget: atEight.target }), BIG);
  assert.equal(exact.outcome(atEight.target).kind, "solved");
  const short = solve(spec({ constraints, maxOperands: 7 }), BIG).outcome(atEight.target);
  assert.deepEqual(short, { kind: "none-within-bound", maxOperands: 7, closedDomain: false });
  // Base rules close the domain only when the layer runs dry with no constraint cut.
  const closed = solve(spec({ operators: ["*"], digits: [7], maxOperands: 6, magnitude: 400 }), BIG);
  assert.deepEqual(closed.outcome(5), { kind: "none-within-bound", maxOperands: 6, closedDomain: true });
});

test("R4.7A budget exhaustion and cancellation never pass for impossibility or optimality", () => {
  const s = spec({ maxOperands: 8, magnitude: 1000, maxTarget: 500 });
  const full = solve(s, BIG);
  const tiny = solve(s, { maxStates: 900 });
  assert.equal(tiny.status, "budget-exhausted");
  assert.ok(tiny.reasons[0].startsWith("state-budget-exhausted"));
  let unknown = 0;
  for (let target = 1; target <= 500; target++) {
    const o = tiny.outcome(target);
    assert.notEqual(o.kind, "none-within-bound");
    if (o.kind === "solved") {
      const truth = full.outcome(target);
      assert.ok(truth.kind === "solved" && truth.operands === o.operands && truth.optimalSequences === o.optimalSequences);
    } else {
      assert.equal(o.kind, "unknown");
      if (o.kind === "unknown") assert.equal(o.searchedOperands, tiny.completedDepth);
      unknown++;
    }
  }
  assert.ok(unknown > 0);
  let polls = 0;
  const cancelled = solve(s, { maxStates: 2_000_000, shouldCancel: () => ++polls > 2 });
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.outcome(499).kind, "unknown");
  const cache = new SearchCache();
  cache.get(s, { maxStates: 2_000_000, shouldCancel: () => true });
  assert.equal(cache.size, 0, "a cancelled search is never cached");
});

test("R4.7A incremental execution yields the same results as one run", () => {
  const s = spec({ maxOperands: 7, constraints: [atLeast(7, 1), { type: "no-adjacent-equal-digits" }] });
  const once = solve(s, BIG);
  const stepped = new ExpressionSearch(s, BIG);
  let chunks = 0;
  while (!stepped.run(64)) chunks++;
  assert.ok(chunks > 10);
  assert.equal(stepped.states, once.states);
  assert.deepEqual(stepped.solvedTargets(), once.solvedTargets());
});

test("R4.7A caches separate rules and limits but merge reordered constraints", () => {
  const cache = new SearchCache(8);
  const a = spec({ constraints: [atLeast(7, 1), forbid("*")] });
  const b = spec({ constraints: [forbid("*"), atLeast(7, 1)] });
  const c = spec({ constraints: [atLeast(7, 1)] });
  const d = spec({ constraints: [atLeast(7, 1), forbid("*")], maxOperands: 6 });
  assert.equal(specKey(a), specKey(b));
  assert.notEqual(specKey(a), specKey(c));
  assert.notEqual(specKey(a), specKey(d));
  const first = cache.get(a, BIG);
  assert.equal(cache.get(b, BIG), first);
  const other = cache.get(c, BIG);
  assert.notEqual(other, first);
  assert.notDeepEqual(first.solvedTargets(), other.solvedTargets());
  assert.notEqual(cache.get(a, { maxStates: 10 }), first, "a different budget is a different entry");
  assert.equal(cache.hits, 1);
});

test("R4.7A contradictions: static proofs, exact automaton decision and no silent relaxation", () => {
  assert.deepEqual(staticContradictions(D, O, [atLeast(7, 1), forbid(7)], 8), ["count-bounds-conflict:7:1>0"]);
  assert.ok(staticContradictions(D, O, [atLeast(3, 3), atLeast(5, 3)], 5)[0].startsWith("digit-minimums-exceed-bound"));
  assert.ok(staticContradictions(D, O, [compare(3, ">", 5), forbid(3)], 6).length);
  assert.ok(staticContradictions(D, ["+", "*"], [atLeast("-", 1)], 6).includes("required-symbol-unavailable:-"));
  assert.deepEqual(staticContradictions(D, O, [{ type: "first-digit", digit: 3 }, { type: "last-digit", digit: 5 }, { type: "first-last-digit-equal" }], 6),
    ["first-last-digit-equality-conflict"]);
  // Not caught statically, decided exactly by the automaton:
  const cycle: Constraint[] = [{ type: "operator-cycle", pattern: ["+"] }, atLeast("*", 1)];
  assert.deepEqual(staticContradictions(D, O, cycle, 8), []);
  const compiled = compileConstraints(D, O, cycle, 8);
  assert.equal(compiled.ok ? "ok" : compiled.status, "unsatisfiable-within-bound");
  const parity = compileConstraints(D, O, [exactly(3, 2), exactly(5, 2), exactly(7, 2)], 5);
  assert.equal(parity.ok ? "ok" : parity.status, "contradictory");
  const sat = compileConstraints(D, O, [exactly(3, 2), exactly(5, 2), exactly(7, 2)], 6);
  assert.ok(sat.ok && sat.automaton.minimumSatisfyingLength === 6);
  const contradictory = EXPERIMENTAL_SPECS.find((x) => x.name === "contradictory")!;
  const result = generateEncounter(contradictory, { random: 0.5, recent: [], cache: new SearchCache(), budget: EXPERIMENTAL_BUDGET });
  assert.ok(!result.ok && result.cause === "contradictory");
  assert.equal(solve(contradictory, BIG).outcome(10).kind, "rejected");
});

test("R4.7A constraint impact: redundant, narrowing and lengthening constraints are told apart exactly", () => {
  const cache = new SearchCache();
  const s = spec({ maxOperands: 5, constraints: [atLeast(7, 1), atLeast(7, 1), forbid("*")] });
  const search = cache.get(s, BIG);
  const relaxedOracles = s.constraints.map((_, drop) => oracleSolve({ ...s, constraints: s.constraints.filter((_, i) => i !== drop) }));
  const oracleRelaxed = (drop: number) => relaxedOracles[drop];
  const oracleFull = oracleSolve(s);
  const seen = new Set<string>();
  for (const { target } of search.solvedTargets()) {
    const profile = analyzeTarget(s, target, cache, BIG)!;
    profile.constraints.forEach((impact, i) => {
      const before = oracleFull.get(target)!, relaxed = oracleRelaxed(i).get(target)!;
      const expected = relaxed.operands < before.operands ? "lengthens"
        : relaxed.expressions.length > before.expressions.length ? "narrows" : "redundant";
      assert.equal(impact.status, expected, `${target} ${impact.label}`);
      seen.add(`${i}:${impact.status}`);
    });
  }
  // Each duplicated occurrence is redundant given the other one.
  assert.ok(seen.has("0:redundant") && seen.has("1:redundant") && !seen.has("0:narrows"));
  assert.ok(seen.has("2:lengthens") && seen.has("2:narrows"));
});

test("R4.7A experimental generation: witnesses, minimality and diagnostics are checked independently", () => {
  const cache = new SearchCache();
  const accepted = new Set<string>();
  for (const s of EXPERIMENTAL_SPECS) {
    const ctx = { random: 0.61, recent: [], cache, budget: EXPERIMENTAL_BUDGET };
    const result = generateEncounter(s, ctx);
    if (!result.ok) {
      assert.ok(["contradictory", "unsatisfiable-within-bound"].includes(result.cause), `${s.name}: ${result.cause}`);
      continue;
    }
    const e = result.encounter;
    accepted.add(s.name);
    assert.ok(e.operands >= s.minimumOptimalOperands && e.operands <= s.maximumOptimalOperands);
    assert.deepEqual(violatedConstraints(e.witness, s.constraints), []);
    assert.equal(oracleAccepts(e.witness, s), e.target);
    // Independent minimality check: no valid expression with one operand less.
    const fresh = solve({ ...s, maxOperands: e.operands - 1, minTarget: e.target, maxTarget: e.target }, BIG);
    assert.equal(fresh.outcome(e.target).kind, "none-within-bound", `${s.name} ${e.target}`);
    assert.deepEqual(generateEncounter(s, { ...ctx, cache: new SearchCache() }), result, "reproducible");
  }
  for (const name of ["long-7-wide-targets", "long-8-wide-targets", "alternating-operators-7-8", "multi-constraint-6-8", "structural-6-8"])
    assert.ok(accepted.has(name), name);
  const multi = EXPERIMENTAL_SPECS.find((x) => x.name === "multi-constraint-6-8")! as EncounterSpec;
  const pool = encounterPool(multi, cache, EXPERIMENTAL_BUDGET);
  assert.ok(pool.ok && pool.diagnostics.some((d) => d.startsWith("redundant-constraint:")));
  const fallback = generateWithAlternatives(
    [EXPERIMENTAL_SPECS.find((x) => x.name === "unsatisfiable-language")!, { ...multi, name: "tight", minimumPool: 10_000 }, multi],
    { random: 0.2, recent: [], cache, budget: EXPERIMENTAL_BUDGET, activeConstraints: [] },
  );
  assert.deepEqual(fallback.rejections.map((r) => r.cause), ["unsatisfiable-within-bound", "insufficient-pool"]);
  assert.ok(fallback.result.ok && fallback.result.encounter.spec === "multi-constraint-6-8");
  assert.deepEqual(fallback.result.encounter.constraints.length, multi.constraints.length, "no constraint dropped");
  const budgetLimited = generateEncounter(multi, { random: 0.2, recent: [], cache: new SearchCache(), budget: { maxStates: 500 } });
  assert.ok(!budgetLimited.ok && budgetLimited.cause === "budget-exhausted");
});

test("R4.7A leaves the production contracts untouched", () => {
  for (const ruleset of [LEGACY_ROGUE_RULESET, ROGUE_RULESET]) {
    const { config } = rulesContract(ruleset);
    assert.deepEqual(config.search, { maxOperands: 6, magnitude: 500, maxTarget: 150, maxStates: 350000 });
    assert.deepEqual(config.rules.numbers, [3, 5, 7]);
  }
  assert.deepEqual(DEFAULT_CONFIG.search, { maxOperands: 6, magnitude: 500, maxTarget: 150, maxStates: 350_000 });
});
