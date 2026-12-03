/**
 * Translation of the R4.2 Rogue `Rules` into R4.7A constraints. Used for
 * differential tests; production generation still calls `solveRules`, so
 * saved runs keep their original contract and fingerprints.
 */
import type { Rules, SearchLimits } from "../rogue-v1/model";
import type { Constraint } from "./constraints";
import type { SearchSpec } from "./solver";

export function legacyConstraints(rules: Rules): Constraint[] {
  const constraints: Constraint[] = [];
  for (const [digit, count] of Object.entries(rules.minimumOccurrences))
    if (count > 0) constraints.push({ type: "count", symbol: Number(digit), min: count });
  if (rules.requireSubtraction) constraints.push({ type: "count", symbol: "-", min: 1 });
  if (rules.maxMultiplications !== null) constraints.push({ type: "count", symbol: "*", max: rules.maxMultiplications });
  return constraints;
}

export function legacySpec(rules: Rules, limits: SearchLimits): SearchSpec {
  return {
    digits: [...rules.numbers],
    operators: [...rules.operations],
    constraints: legacyConstraints(rules),
    maxOperands: limits.maxOperands,
    magnitude: limits.magnitude,
    minTarget: 1,
    maxTarget: limits.maxTarget,
  };
}
