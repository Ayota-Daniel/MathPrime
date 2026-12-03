/**
 * MathPrime expression grammar shared by the R4.7A engine.
 *
 *   expression := digit (operator digit)*
 *   digit      := one of the allowed digits (MathPrime uses 3, 5 and 7)
 *   operator   := '+' | '-' | '*'
 *
 * Standard precedence, no parentheses, no unary minus: the value is the sum of
 * signed terms, each term being the product of consecutive digits joined by '*'.
 */
export type Operator = "+" | "-" | "*";
/** A constraint symbol: a digit (number) or an operator (string). */
export type SymbolRef = number | Operator;

export const MATHPRIME_DIGITS: readonly number[] = [3, 5, 7];
export const MATHPRIME_OPERATORS: readonly Operator[] = ["+", "-", "*"];
export const OPERATORS: readonly Operator[] = ["+", "-", "*"];

export interface ParsedExpression {
  digits: number[];
  operators: Operator[];
}

/** Strict syntax: single-digit operands 1–9 separated by binary operators. */
export function parseExpression(expression: string): ParsedExpression | null {
  if (typeof expression !== "string" || !/^[1-9](?:[+*-][1-9])*$/.test(expression)) return null;
  const digits: number[] = [];
  const operators: Operator[] = [];
  for (let i = 0; i < expression.length; i++) {
    if (i % 2 === 0) digits.push(Number(expression[i]));
    else operators.push(expression[i] as Operator);
  }
  return { digits, operators };
}

export function formatExpression(digits: number[], operators: Operator[]): string {
  let text = String(digits[0]);
  for (let i = 0; i < operators.length; i++) text += operators[i] + digits[i + 1];
  return text;
}

/**
 * Left-to-right evaluation with precedence, exposing the same intermediate
 * quantities as the search: `total` (sum of completed signed terms) and
 * `term` (current signed partial product). `withinMagnitude` is false when one
 * of them leaves [-magnitude, magnitude] after any operand, the domain rule
 * also applied to player input by the legacy `inspectExpression`. The value
 * is exact when `withinMagnitude` is true, including with the default bound.
 */
export function evaluateParsed(
  parsed: ParsedExpression,
  magnitude = Infinity,
): { value: number; withinMagnitude: boolean } {
  let total = 0;
  let term = parsed.digits[0];
  let within = Number.isSafeInteger(term) && Math.abs(term) <= magnitude;
  for (let i = 0; i < parsed.operators.length; i++) {
    const op = parsed.operators[i];
    const digit = parsed.digits[i + 1];
    if (op === "*") term *= digit;
    else {
      total += term;
      term = op === "-" ? -digit : digit;
    }
    if (!Number.isSafeInteger(total) || !Number.isSafeInteger(term)
      || Math.abs(total) > magnitude || Math.abs(term) > magnitude) within = false;
  }
  const value = total + term;
  return { value, withinMagnitude: within && Number.isSafeInteger(value) };
}

/**
 * Structural form: the multiset of signed terms, each term being the multiset
 * of its factors. Two expressions with the same form differ only by the order
 * of commutative factors or terms (e.g. `3*5+7` and `7+5*3`). The first term of
 * an expression is always positive, so a reordering is only textual when the
 * result still starts with a positive term; the form ignores that detail.
 */
export function structuralForm(parsed: ParsedExpression): string {
  const terms: string[] = [];
  let sign = "+";
  let factors = [parsed.digits[0]];
  const close = () => terms.push(sign + [...factors].sort((a, b) => a - b).join("*"));
  for (let i = 0; i < parsed.operators.length; i++) {
    const op = parsed.operators[i];
    if (op === "*") factors.push(parsed.digits[i + 1]);
    else {
      close();
      sign = op === "-" ? "-" : "+";
      factors = [parsed.digits[i + 1]];
    }
  }
  close();
  return terms.sort().join(" ");
}

/** Operator skeleton, e.g. `n*n+n-n`. */
export function operatorShape(parsed: ParsedExpression): string {
  return "n" + parsed.operators.map((op) => op + "n").join("");
}

export function isOperator(symbol: SymbolRef): symbol is Operator {
  return typeof symbol === "string";
}
