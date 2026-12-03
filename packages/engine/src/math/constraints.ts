/**
 * Typed constraints over the token sequence of an expression. Each constraint
 * is a predicate on the digits and operators in written order. They are engine
 * capabilities and candidates for future mechanics; their presence here does
 * not activate them in production gameplay.
 */
import { OPERATORS, isOperator, parseExpression } from "./grammar";
import type { Operator, ParsedExpression, SymbolRef } from "./grammar";

export type Relation = "=" | "!=" | "<" | "<=" | ">" | ">=";

export type Constraint =
  /** min ≤ occurrences(symbol) ≤ max. Covers at least, at most, exactly, forbidden (max 0) and required (min 1). */
  | { type: "count"; symbol: SymbolRef; min?: number; max?: number }
  /** occurrences(left) relation occurrences(right). */
  | { type: "compare"; left: SymbolRef; right: SymbolRef; relation: Relation }
  | { type: "first-digit"; digit: number }
  | { type: "last-digit"; digit: number }
  /** Requires at least one operator. */
  | { type: "first-operator"; operator: Operator }
  /** Requires at least one operator. */
  | { type: "last-operator"; operator: Operator }
  /** Always true for a single operand. */
  | { type: "first-last-digit-equal" }
  /** Requires at least one operator. */
  | { type: "first-last-operator-equal" }
  /** Two consecutive operands (whatever the operator between them) differ. */
  | { type: "no-adjacent-equal-digits" }
  /** Two consecutive operators differ (operator alternation). */
  | { type: "no-adjacent-equal-operators" }
  /** The i-th operator equals pattern[i mod pattern.length]; vacuous without operators. */
  | { type: "operator-cycle"; pattern: Operator[] };

export const atLeast = (symbol: SymbolRef, n: number): Constraint => ({ type: "count", symbol, min: n });
export const atMost = (symbol: SymbolRef, n: number): Constraint => ({ type: "count", symbol, max: n });
export const exactly = (symbol: SymbolRef, n: number): Constraint => ({ type: "count", symbol, min: n, max: n });
export const forbid = (symbol: SymbolRef): Constraint => ({ type: "count", symbol, max: 0 });
export const requireAll = (...symbols: SymbolRef[]): Constraint[] => symbols.map((symbol) => atLeast(symbol, 1));
export const compare = (left: SymbolRef, relation: Relation, right: SymbolRef): Constraint => ({
  type: "compare", left, right, relation,
});

export function constraintLabel(constraint: Constraint): string {
  switch (constraint.type) {
    case "count": {
      const { symbol, min, max } = constraint;
      if (max === 0) return `forbid(${symbol})`;
      if (min !== undefined && min === max) return `exactly(${symbol},${min})`;
      return [min !== undefined ? `atLeast(${symbol},${min})` : "", max !== undefined ? `atMost(${symbol},${max})` : ""]
        .filter(Boolean).join("&");
    }
    case "compare": return `count(${constraint.left})${constraint.relation}count(${constraint.right})`;
    case "first-digit": return `firstDigit(${constraint.digit})`;
    case "last-digit": return `lastDigit(${constraint.digit})`;
    case "first-operator": return `firstOperator(${constraint.operator})`;
    case "last-operator": return `lastOperator(${constraint.operator})`;
    case "operator-cycle": return `operatorCycle(${constraint.pattern.join("")})`;
    default: return constraint.type;
  }
}

/** Order-independent key; duplicates are kept (they are redundant but harmless). */
export function canonicalConstraints(constraints: Constraint[]): string {
  return JSON.stringify(constraints.map((c) => JSON.stringify(c, Object.keys(c).sort())).sort());
}

const isNonNegativeInteger = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;

/** Shape errors that make a constraint meaningless (not contradictions). */
export function constraintShapeErrors(input: unknown): string[] {
  if (!input || typeof input !== "object" || Array.isArray(input)) return ["invalid-constraint"];
  const constraint = input as Constraint;
  const symbolOk = (symbol: SymbolRef) =>
    isOperator(symbol) ? OPERATORS.includes(symbol) : Number.isInteger(symbol) && symbol >= 1 && symbol <= 9;
  switch (constraint.type) {
    case "count":
      if (!symbolOk(constraint.symbol)) return ["invalid-count-symbol"];
      if (constraint.min === undefined && constraint.max === undefined) return ["empty-count"];
      if ((constraint.min !== undefined && !isNonNegativeInteger(constraint.min))
        || (constraint.max !== undefined && !isNonNegativeInteger(constraint.max))) return ["invalid-count-bound"];
      return [];
    case "compare":
      return symbolOk(constraint.left) && symbolOk(constraint.right) && ["=", "!=", "<", "<=", ">", ">="].includes(constraint.relation)
        ? [] : ["invalid-compare"];
    case "first-digit":
    case "last-digit":
      return Number.isInteger(constraint.digit) && symbolOk(constraint.digit) ? [] : ["invalid-position-digit"];
    case "first-operator":
    case "last-operator":
      return OPERATORS.includes(constraint.operator) ? [] : ["invalid-position-operator"];
    case "operator-cycle":
      return Array.isArray(constraint.pattern) && constraint.pattern.length >= 1 && constraint.pattern.length <= 6
        && [...constraint.pattern].every((op) => OPERATORS.includes(op)) ? [] : ["invalid-operator-cycle"];
    case "first-last-digit-equal":
    case "first-last-operator-equal":
    case "no-adjacent-equal-digits":
    case "no-adjacent-equal-operators":
      return [];
    default:
      return ["unknown-constraint-type"];
  }
}

export function relationHolds(left: number, relation: Relation, right: number): boolean {
  switch (relation) {
    case "=": return left === right;
    case "!=": return left !== right;
    case "<": return left < right;
    case "<=": return left <= right;
    case ">": return left > right;
    case ">=": return left >= right;
  }
}

function occurrences(parsed: ParsedExpression, symbol: SymbolRef): number {
  return isOperator(symbol)
    ? parsed.operators.filter((op) => op === symbol).length
    : parsed.digits.filter((digit) => digit === symbol).length;
}

/** Direct specification of each constraint on a parsed expression. */
export function constraintHolds(constraint: Constraint, parsed: ParsedExpression): boolean {
  const { digits, operators } = parsed;
  switch (constraint.type) {
    case "count": {
      const n = occurrences(parsed, constraint.symbol);
      return (constraint.min === undefined || n >= constraint.min) && (constraint.max === undefined || n <= constraint.max);
    }
    case "compare":
      return relationHolds(occurrences(parsed, constraint.left), constraint.relation, occurrences(parsed, constraint.right));
    case "first-digit": return digits[0] === constraint.digit;
    case "last-digit": return digits[digits.length - 1] === constraint.digit;
    case "first-operator": return operators.length > 0 && operators[0] === constraint.operator;
    case "last-operator": return operators.length > 0 && operators[operators.length - 1] === constraint.operator;
    case "first-last-digit-equal": return digits[0] === digits[digits.length - 1];
    case "first-last-operator-equal": return operators.length > 0 && operators[0] === operators[operators.length - 1];
    case "no-adjacent-equal-digits": return digits.every((digit, i) => i === 0 || digit !== digits[i - 1]);
    case "no-adjacent-equal-operators": return operators.every((op, i) => i === 0 || op !== operators[i - 1]);
    case "operator-cycle": return operators.every((op, i) => op === constraint.pattern[i % constraint.pattern.length]);
  }
}

export function violatedConstraints(expression: string, constraints: Constraint[]): string[] | null {
  const parsed = parseExpression(expression);
  if (!parsed) return null;
  return constraints.filter((c) => !constraintHolds(c, parsed)).map(constraintLabel);
}

/**
 * Cheap static contradiction proofs. Each returned reason is a sufficient proof
 * of unsatisfiability on its own. An empty list proves nothing: the exact
 * decision is `analyzeConstraintLanguage` (automaton search) in `automaton.ts`.
 */
export function staticContradictions(
  digits: readonly number[],
  operators: readonly Operator[],
  constraints: Constraint[],
  maxOperands: number,
): string[] {
  const reasons: string[] = [];
  const allowed = (symbol: SymbolRef) => (isOperator(symbol) ? operators.includes(symbol) : digits.includes(symbol));
  const low = new Map<SymbolRef, number>();
  const high = new Map<SymbolRef, number>();
  for (const symbol of [...digits, ...operators]) high.set(symbol, isOperator(symbol) ? maxOperands - 1 : maxOperands);
  for (const c of constraints) {
    if (c.type === "count") {
      if (c.min !== undefined) low.set(c.symbol, Math.max(low.get(c.symbol) ?? 0, c.min));
      if (c.max !== undefined) high.set(c.symbol, Math.min(high.get(c.symbol) ?? Infinity, c.max));
      if (c.min !== undefined && c.min > 0 && !allowed(c.symbol)) reasons.push(`required-symbol-unavailable:${c.symbol}`);
    }
    if ((c.type === "first-digit" || c.type === "last-digit") && !digits.includes(c.digit)) reasons.push(`${c.type}-unavailable:${c.digit}`);
    if ((c.type === "first-operator" || c.type === "last-operator") && !operators.includes(c.operator)) reasons.push(`${c.type}-unavailable:${c.operator}`);
  }
  for (const [symbol, min] of low) {
    const max = allowed(symbol) ? high.get(symbol) ?? Infinity : 0;
    if (min > max) reasons.push(`count-bounds-conflict:${symbol}:${min}>${max}`);
  }
  const digitMinimum = digits.reduce((sum, d) => sum + (low.get(d) ?? 0), 0);
  const operatorMinimum = operators.reduce((sum, op) => sum + (low.get(op) ?? 0), 0);
  if (digitMinimum > maxOperands) reasons.push(`digit-minimums-exceed-bound:${digitMinimum}>${maxOperands}`);
  if (operatorMinimum > maxOperands - 1) reasons.push(`operator-minimums-exceed-bound:${operatorMinimum}>${maxOperands - 1}`);
  const firsts = new Set(constraints.flatMap((c) => (c.type === "first-digit" ? [c.digit] : [])));
  const lasts = new Set(constraints.flatMap((c) => (c.type === "last-digit" ? [c.digit] : [])));
  if (firsts.size > 1) reasons.push("conflicting-first-digits");
  if (lasts.size > 1) reasons.push("conflicting-last-digits");
  const firstOps = new Set(constraints.flatMap((c) => (c.type === "first-operator" ? [c.operator] : [])));
  const lastOps = new Set(constraints.flatMap((c) => (c.type === "last-operator" ? [c.operator] : [])));
  if (firstOps.size > 1) reasons.push("conflicting-first-operators");
  if (lastOps.size > 1) reasons.push("conflicting-last-operators");
  if (constraints.some((c) => c.type === "first-last-digit-equal") && firsts.size === 1 && lasts.size === 1
    && [...firsts][0] !== [...lasts][0]) reasons.push("first-last-digit-equality-conflict");
  if (constraints.some((c) => c.type === "first-last-operator-equal") && firstOps.size === 1 && lastOps.size === 1
    && [...firstOps][0] !== [...lastOps][0]) reasons.push("first-last-operator-equality-conflict");
  for (const c of constraints) {
    if (c.type !== "compare") continue;
    const lMin = low.get(c.left) ?? 0, lMax = allowed(c.left) ? high.get(c.left) ?? 0 : 0;
    const rMin = low.get(c.right) ?? 0, rMax = allowed(c.right) ? high.get(c.right) ?? 0 : 0;
    const possible =
      c.relation === "=" ? Math.max(lMin, rMin) <= Math.min(lMax, rMax)
      : c.relation === "<" ? lMin < rMax
      : c.relation === "<=" ? lMin <= rMax
      : c.relation === ">" ? lMax > rMin
      : c.relation === ">=" ? lMax >= rMin
      : !(lMin === lMax && rMin === rMax && lMin === rMin) && c.left !== c.right;
    if (!possible || (c.left === c.right && ["<", ">", "!="].includes(c.relation)))
      reasons.push(`compare-bounds-conflict:${constraintLabel(c)}`);
  }
  return [...new Set(reasons)];
}
