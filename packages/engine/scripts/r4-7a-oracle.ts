/**
 * Offline differential campaign: R4.7A solver vs the independent exhaustive
 * oracle (test/math-oracle.ts) on lengths too costly for the unit tests.
 * `npm run oracle:r4-7a -w @shortest/engine -- [--quick | --review-only] [--out file]`
 */
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { atLeast, atMost, compare, solve } from "../src/math";
import type { Constraint, Operator, SearchSpec } from "../src/math";
import { oracleAccepts, oracleSolve } from "../test/math-oracle";

const args = process.argv.slice(2);
const quick = args.includes("--quick");
const out = args.includes("--out") ? args[args.indexOf("--out") + 1] : "../../docs/assets/R4.7A/oracle.json";
const D = [3, 5, 7];
const O: Operator[] = ["+", "-", "*"];
const make = (name: string, constraints: Constraint[], over: Partial<SearchSpec> = {}): [string, SearchSpec] =>
  [name, { digits: D, operators: O, constraints, maxOperands: 7, magnitude: 500, minTarget: 1, maxTarget: 150, ...over }];

const cases: [string, SearchSpec][] = [
  make("7 operands, no constraint, targets 1–500, magnitude 1000", [], { maxTarget: 500, magnitude: 1000 }),
  make("7 operands, alternating operators", [{ type: "no-adjacent-equal-operators" }]),
  make("7 operands, operator cycle +×", [{ type: "operator-cycle", pattern: ["+", "*"] }]),
  make("7 operands, 7 ≥ 2, − ≥ 1, × ≤ 2, no equal adjacent digits",
    [atLeast(7, 2), atLeast("-", 1), atMost("*", 2), { type: "no-adjacent-equal-digits" }], { maxTarget: 300, magnitude: 1000 }),
  make("7 operands, first = last digit, last operator −", [{ type: "first-last-digit-equal" }, { type: "last-operator", operator: "-" }]),
  make("7 operands, count(3) = count(5), count(+) ≥ count(×)", [compare(3, "=", 5), compare("+", ">=", "*")], { minTarget: -150 }),
  make("10 operands, digits 3 and 7, operators + and ×", [{ type: "no-adjacent-equal-operators" }],
    { digits: [3, 7], operators: ["+", "*"], maxOperands: 10, maxTarget: 400, magnitude: 1000 }),
  make("10 operands, digits 5 and 7, operators − and ×, − ≥ 3", [atLeast("-", 3)],
    { digits: [5, 7], operators: ["-", "*"], maxOperands: 10, minTarget: -300, maxTarget: 300 }),
  ...(quick ? [] : [make("8 operands, no constraint, targets 1–500, magnitude 1000", [], { maxOperands: 8, maxTarget: 500, magnitude: 1000 })]),
];
const reviewCases = [make("8 operands, full alphabet, counts/comparison/position/adjacency", [
  atLeast(7, 2), atLeast("-", 2), compare("-", "<=", "*"), { type: "last-operator", operator: "-" },
  { type: "no-adjacent-equal-digits" },
], { maxOperands: 8, minTarget: -150, maxTarget: 300, magnitude: 1000 })];

const results = [];
for (const [name, spec] of args.includes("--review-only") ? reviewCases : cases) {
  const t0 = performance.now();
  const oracle = oracleSolve(spec);
  const oracleMs = performance.now() - t0;
  const t1 = performance.now();
  const search = solve(spec, { maxStates: 5_000_000 });
  const solverMs = performance.now() - t1;
  let solved = 0, absent = 0, optimalSequences = 0, enumerated = 0;
  const mismatches: string[] = [];
  const lengths: Record<number, number> = {};
  for (let target = spec.minTarget; target <= spec.maxTarget; target++) {
    const expected = oracle.get(target);
    const o = search.outcome(target);
    if (!expected) {
      if (o.kind !== "none-within-bound") mismatches.push(`${target}: expected none, got ${o.kind}`);
      absent++;
      continue;
    }
    if (o.kind !== "solved") { mismatches.push(`${target}: expected ${expected.operands}, got ${o.kind}`); continue; }
    if (o.operands !== expected.operands) mismatches.push(`${target}: length ${o.operands} ≠ ${expected.operands}`);
    if (o.optimalSequences !== expected.expressions.length) mismatches.push(`${target}: count ${o.optimalSequences} ≠ ${expected.expressions.length}`);
    if (oracleAccepts(o.witness, spec) !== target) mismatches.push(`${target}: invalid witness ${o.witness}`);
    if (expected.expressions.length <= 3000) {
      const listing = search.optimalSolutions(target, 5000)!;
      const a = [...listing.expressions].sort().join(), b = [...expected.expressions].sort().join();
      if (a !== b) mismatches.push(`${target}: optimal sets differ`);
      enumerated++;
    }
    lengths[o.operands] = (lengths[o.operands] ?? 0) + 1;
    optimalSequences += expected.expressions.length;
    solved++;
  }
  const row = { name, maxOperands: spec.maxOperands, solved, absent, lengths, optimalSequences, optimalSetsCompared: enumerated,
    mismatches, oracleMs: Math.round(oracleMs), solverMs: Math.round(solverMs * 10) / 10, solverStates: search.states };
  results.push(row);
  console.log(JSON.stringify(row));
}
writeFileSync(out, JSON.stringify({ schemaVersion: 1, node: process.version, results }, null, 2) + "\n");
if (results.some((r) => r.mismatches.length)) process.exit(1);
