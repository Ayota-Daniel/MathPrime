/**
 * Independent exhaustive oracle for the R4.7A solver. It shares no code with
 * `src/math` except the constraint *data* type: expressions are enumerated as
 * strings, evaluated by splitting on additive operators, and each constraint is
 * re-implemented on the text. Usable only on small spaces.
 */
import type { Constraint } from "../src/math/constraints";

export interface OracleSpec {
  digits: number[];
  operators: string[];
  constraints: Constraint[];
  maxOperands: number;
  magnitude: number;
  minTarget: number;
  maxTarget: number;
}
export interface OracleEntry {
  operands: number;
  expressions: string[];
}

function evalText(text: string): number {
  // "7-3*5+5" → ["7", "-3*5", "+5"]
  return text.split(/(?=[+-])/).reduce((sum, chunk) => {
    const sign = chunk.startsWith("-") ? -1 : 1;
    const body = chunk.replace(/^[+-]/, "");
    return sum + sign * body.split("*").reduce((p, f) => p * Number(f), 1);
  }, 0);
}

/** Every prefix ending on an operand keeps |completed terms| and |current product| ≤ magnitude. */
export function oracleWithinMagnitude(text: string, magnitude: number): boolean {
  for (let end = 1; end <= text.length; end += 2) {
    const chunks = text.slice(0, end).split(/(?=[+-])/);
    const last = chunks.pop()!;
    const completed = chunks.length ? evalText(chunks.join("")) : 0;
    const current = evalText(last); // signed current product, e.g. "-3*5" → -15
    if (Math.abs(completed) > magnitude || Math.abs(current) > magnitude) return false;
  }
  return true;
}

const countIn = (text: string, symbol: number | string) => text.split("").filter((c) => c === String(symbol)).length;

export function oracleSatisfies(text: string, constraint: Constraint): boolean {
  const digits = text.replace(/[^0-9]/g, "");
  const ops = text.replace(/[0-9]/g, "");
  switch (constraint.type) {
    case "count": {
      const n = countIn(text, constraint.symbol);
      return n >= (constraint.min ?? -Infinity) && n <= (constraint.max ?? Infinity);
    }
    case "compare": {
      const l = countIn(text, constraint.left), r = countIn(text, constraint.right);
      return { "=": l === r, "!=": l !== r, "<": l < r, "<=": l <= r, ">": l > r, ">=": l >= r }[constraint.relation];
    }
    case "first-digit": return digits[0] === String(constraint.digit);
    case "last-digit": return digits[digits.length - 1] === String(constraint.digit);
    case "first-operator": return ops.length > 0 && ops[0] === constraint.operator;
    case "last-operator": return ops.length > 0 && ops[ops.length - 1] === constraint.operator;
    case "first-last-digit-equal": return digits[0] === digits[digits.length - 1];
    case "first-last-operator-equal": return ops.length > 0 && ops[0] === ops[ops.length - 1];
    case "no-adjacent-equal-digits": return !/(\d)\1/.test(digits);
    case "no-adjacent-equal-operators": return !/([-+*])\1/.test(ops);
    case "operator-cycle": return [...ops].every((op, i) => op === constraint.pattern[i % constraint.pattern.length]);
  }
}

export function oracleAccepts(text: string, spec: OracleSpec): number | null {
  if (text.length % 2 !== 1 || (text.length + 1) / 2 > spec.maxOperands) return null;
  for (let i = 0; i < text.length; i++) {
    const token = text[i];
    if (i % 2 === 0) {
      if (token < "1" || token > "9" || !spec.digits.includes(Number(token))) return null;
    } else if (!"+-*".includes(token) || !spec.operators.includes(token)) return null;
  }
  if (!oracleWithinMagnitude(text, spec.magnitude)) return null;
  if (!spec.constraints.every((c) => oracleSatisfies(text, c))) return null;
  const value = evalText(text);
  return value >= spec.minTarget && value <= spec.maxTarget ? value : null;
}

/** target → minimal operand count and every optimal written sequence. */
export function oracleSolve(spec: OracleSpec): Map<number, OracleEntry> {
  const result = new Map<number, OracleEntry>();
  const nd = spec.digits.length, no = spec.operators.length;
  for (let length = 1; length <= spec.maxOperands; length++) {
    const total = nd ** length * no ** (length - 1);
    for (let index = 0; index < total; index++) {
      let rest = index;
      let text = "";
      for (let k = 0; k < length; k++) {
        if (k > 0) { text += spec.operators[rest % no]; rest = Math.floor(rest / no); }
        text += spec.digits[rest % nd]; rest = Math.floor(rest / nd);
      }
      const value = oracleAccepts(text, spec);
      if (value === null) continue;
      const entry = result.get(value);
      if (!entry) result.set(value, { operands: length, expressions: [text] });
      else if (entry.operands === length) entry.expressions.push(text);
    }
  }
  return result;
}

export function oracleValue(text: string): number {
  return evalText(text);
}
