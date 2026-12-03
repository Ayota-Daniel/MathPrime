/**
 * R4.7A experimental catalogue. These specs exercise longer optima and the new
 * constraint families. They are not reachable from the Web or Android apps and
 * do not alter production Rogue difficulty. Digits stay 3, 5, 7 and operators
 * +, −, × with standard precedence and no parentheses.
 */
import { atLeast, atMost, forbid } from "./constraints";
import type { EncounterSpec } from "./generation";
import { MATHPRIME_DIGITS, MATHPRIME_OPERATORS } from "./grammar";

const base = {
  digits: [...MATHPRIME_DIGITS],
  operators: [...MATHPRIME_OPERATORS],
  minTarget: 1,
  minimumPool: 4,
  requireRestrictive: true,
};

export const EXPERIMENTAL_BUDGET = { maxStates: 400_000 };

export const EXPERIMENTAL_SPECS: EncounterSpec[] = [
  { ...base, name: "historical-6", constraints: [], maxOperands: 6, magnitude: 500, maxTarget: 150,
    minimumOptimalOperands: 5, maximumOptimalOperands: 6, minimumPool: 2, requireRestrictive: false },
  { ...base, name: "long-7-wide-targets", constraints: [], maxOperands: 8, magnitude: 1000, minTarget: 151, maxTarget: 500,
    minimumOptimalOperands: 7, maximumOptimalOperands: 7, requireRestrictive: false },
  { ...base, name: "long-8-wide-targets", constraints: [], maxOperands: 8, magnitude: 1000, minTarget: 151, maxTarget: 500,
    minimumOptimalOperands: 8, maximumOptimalOperands: 8, requireRestrictive: false },
  { ...base, name: "alternating-operators-7-8", constraints: [{ type: "no-adjacent-equal-operators" }], maxOperands: 8,
    magnitude: 500, maxTarget: 150, minimumOptimalOperands: 7, maximumOptimalOperands: 8 },
  { ...base, name: "operator-cycle-8", constraints: [{ type: "operator-cycle", pattern: ["+", "*"] }], maxOperands: 8,
    magnitude: 500, maxTarget: 150, minimumOptimalOperands: 8, maximumOptimalOperands: 8 },
  { ...base, name: "without-seven-7", constraints: [forbid(7)], maxOperands: 8, magnitude: 500, maxTarget: 150,
    minimumOptimalOperands: 7, maximumOptimalOperands: 7 },
  { ...base, name: "multi-constraint-6-8", maxOperands: 8, magnitude: 1000, maxTarget: 300,
    constraints: [atLeast(7, 2), atLeast("-", 1), { type: "no-adjacent-equal-digits" }, atMost("*", 2)],
    minimumOptimalOperands: 6, maximumOptimalOperands: 8 },
  { ...base, name: "structural-6-8", maxOperands: 8, magnitude: 500, maxTarget: 150,
    constraints: [{ type: "first-last-digit-equal" }, { type: "last-operator", operator: "-" }, { type: "no-adjacent-equal-operators" }],
    minimumOptimalOperands: 6, maximumOptimalOperands: 8 },
  { ...base, name: "contradictory", maxOperands: 8, magnitude: 500, maxTarget: 150,
    constraints: [atLeast(7, 1), forbid(7)], minimumOptimalOperands: 1, maximumOptimalOperands: 8 },
  { ...base, name: "unsatisfiable-language", maxOperands: 8, magnitude: 500, maxTarget: 150,
    constraints: [{ type: "operator-cycle", pattern: ["+"] }, atLeast("*", 1)], minimumOptimalOperands: 1, maximumOptimalOperands: 8 },
];
