/**
 * Multidimensional mathematical profile of a puzzle (target + spec). These are
 * structural measurements of the solution space, not a validated measure of
 * human difficulty; no aggregate score is computed here on purpose.
 */
import { constraintLabel } from "./constraints";
import { operatorShape, parseExpression, structuralForm } from "./grammar";
import type { SearchBudget, SearchCache, SearchSpec } from "./solver";

export type ConstraintImpactStatus =
  /** Removing the constraint gives a shorter optimum. */
  | "lengthens"
  /** Same optimal length, strictly fewer optimal sequences with the constraint. */
  | "narrows"
  /** Same optimal length and same number of optimal sequences: the optimal set is unchanged. */
  | "redundant"
  /** The relaxed search was interrupted or rejected. */
  | "unmeasured";

export interface ConstraintImpact {
  label: string;
  status: ConstraintImpactStatus;
  relaxedOperands?: number;
  relaxedOptimalSequences?: number;
}

export interface DifficultyProfile {
  target: number;
  operands: number;
  witness: string;
  /** Exact number of optimal written sequences (two orders count twice). */
  optimalSequences: number;
  enumerated: number;
  enumerationComplete: boolean;
  /** Distinct structural forms (commutative reorderings merged) among enumerated optima. */
  structures: number;
  operatorShapes: number;
  /** Exact [min, max] over all optimal sequences. */
  multiplications: [number, number];
  /** Exact [min, max] number of additive terms over all optimal sequences. */
  terms: [number, number];
  /** [min, max] over enumerated optima of the largest number of factors in one term. */
  longestProduct: [number, number];
  /** [min, max] over enumerated optima of the highest occurrence count of a single digit. */
  digitRepetition: [number, number];
  /** An optimum uses no multiplication. */
  additiveOptimum: boolean;
  /** An optimum has at most two terms (product ± adjustment), a typical mental shortcut. */
  twoTermOptimum: boolean;
  constraintCount: number;
  constraints: ConstraintImpact[];
  /** Same alphabet, no constraint. */
  unconstrained: { operands: number; optimalSequences: number } | null;
}

export function constraintImpacts(
  spec: SearchSpec,
  target: number,
  operands: number,
  optimalSequences: number,
  cache: SearchCache,
  budget: SearchBudget,
): ConstraintImpact[] {
  return spec.constraints.map((constraint, index) => {
    const label = constraintLabel(constraint);
    const relaxed = cache.get({ ...spec, constraints: spec.constraints.filter((_, i) => i !== index) }, budget);
    const outcome = relaxed.outcome(target);
    if (outcome.kind !== "solved") return { label, status: "unmeasured" };
    const status: ConstraintImpactStatus =
      outcome.operands < operands ? "lengthens" : outcome.optimalSequences > optimalSequences ? "narrows" : "redundant";
    return { label, status, relaxedOperands: outcome.operands, relaxedOptimalSequences: outcome.optimalSequences };
  });
}

export function analyzeTarget(
  spec: SearchSpec,
  target: number,
  cache: SearchCache,
  budget: SearchBudget,
  enumerationLimit = 5000,
): DifficultyProfile | null {
  const search = cache.get(spec, budget);
  const outcome = search.outcome(target);
  if (outcome.kind !== "solved") return null;
  const extremes = search.optimalExtremes(target)!;
  const listing = search.optimalSolutions(target, enumerationLimit)!;
  const parsed = listing.expressions.map((e) => parseExpression(e)!);
  const range = (values: number[]): [number, number] => [Math.min(...values), Math.max(...values)];
  const longest = parsed.map((p) => {
    let best = 1, run = 1;
    for (const op of p.operators) { run = op === "*" ? run + 1 : 1; best = Math.max(best, run); }
    return best;
  });
  const repetition = parsed.map((p) => Math.max(...[...new Set(p.digits)].map((d) => p.digits.filter((x) => x === d).length)));
  const bare = spec.constraints.length ? cache.get({ ...spec, constraints: [] }, budget).outcome(target) : outcome;
  return {
    target,
    operands: outcome.operands,
    witness: outcome.witness,
    optimalSequences: outcome.optimalSequences,
    enumerated: listing.expressions.length,
    enumerationComplete: listing.complete,
    structures: new Set(parsed.map(structuralForm)).size,
    operatorShapes: new Set(parsed.map(operatorShape)).size,
    multiplications: extremes.multiplications,
    terms: extremes.terms,
    longestProduct: range(longest),
    digitRepetition: range(repetition),
    additiveOptimum: extremes.multiplications[0] === 0,
    twoTermOptimum: extremes.terms[0] <= 2,
    constraintCount: spec.constraints.length,
    constraints: constraintImpacts(spec, target, outcome.operands, outcome.optimalSequences, cache, budget),
    unconstrained: bare.kind === "solved" ? { operands: bare.operands, optimalSequences: bare.optimalSequences } : null,
  };
}
