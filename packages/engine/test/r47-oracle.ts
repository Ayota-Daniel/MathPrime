/**
 * R4.7B-R independent exhaustive oracle. Shares no evaluation or constraint
 * code with src/math or src/rogue-v1 (only the Constraint data type): it enumerates every expression of at
 * most 8 operands over {3,5,7} × {+,−,×}, evaluates it with its own term list
 * and checks constraints with its own implementation.
 */
import type { Constraint } from '../src/math/constraints';

export const DIGITS = [3, 5, 7];
export const OPS = ['+', '-', '*'] as const;
export const MAX = 8;

export interface Universe {
  /** Per target 1..150: start offsets into codes/lengths. */
  offsets: Int32Array;
  codes: Int32Array;
  lengths: Uint8Array;
  enumerated: number;
  inMagnitude: number;
}

/** code: digit index i at bits 2i, operator index j at bits 16+2j. */
export function enumerateUniverse(magnitude = 500, maxTarget = 150, keep?: ReadonlySet<number>): Universe {
  const perTarget: number[][] = Array.from({ length: maxTarget + 1 }, () => []);
  const perLength: number[][] = Array.from({ length: maxTarget + 1 }, () => []);
  let enumerated = 0, inMagnitude = 0;
  const terms: number[] = [];
  function walk(depth: number, code: number) {
    // terms holds signed products; the last one is the current term.
    enumerated++;
    let completed = 0;
    for (let i = 0; i < terms.length - 1; i++) completed += terms[i];
    const current = terms[terms.length - 1];
    if (Math.abs(completed) > magnitude || Math.abs(current) > magnitude) return; // prefix leaves the domain
    inMagnitude++;
    const value = completed + current;
    if (value >= 1 && value <= maxTarget && (!keep || keep.has(value))) { perTarget[value].push(code); perLength[value].push(depth); }
    if (depth === MAX) return;
    for (let o = 0; o < 3; o++) for (let d = 0; d < 3; d++) {
      const digit = DIGITS[d];
      const next = code | (d << (2 * depth)) | (o << (16 + 2 * (depth - 1)));
      if (OPS[o] === '*') {
        const saved = terms[terms.length - 1];
        terms[terms.length - 1] = saved * digit;
        walk(depth + 1, next);
        terms[terms.length - 1] = saved;
      } else {
        terms.push(OPS[o] === '-' ? -digit : digit);
        walk(depth + 1, next);
        terms.pop();
      }
    }
  }
  for (let d = 0; d < 3; d++) { terms.push(DIGITS[d]); walk(1, d); terms.pop(); }
  const total = perTarget.reduce((s, a) => s + a.length, 0);
  const codes = new Int32Array(total), lengths = new Uint8Array(total), offsets = new Int32Array(maxTarget + 2);
  let at = 0;
  for (let t = 0; t <= maxTarget; t++) {
    offsets[t] = at;
    codes.set(perTarget[t], at); lengths.set(perLength[t], at); at += perTarget[t].length;
  }
  offsets[maxTarget + 1] = at;
  return { offsets, codes, lengths, enumerated, inMagnitude };
}

export function decode(code: number, length: number): { d: number[]; o: string[] } {
  const d: number[] = [], o: string[] = [];
  for (let i = 0; i < length; i++) d.push(DIGITS[(code >> (2 * i)) & 3]);
  for (let j = 0; j < length - 1; j++) o.push(OPS[(code >> (16 + 2 * j)) & 3]);
  return { d, o };
}
export const text = ({ d, o }: { d: number[]; o: string[] }) => d.map((x, i) => (i ? o[i - 1] : '') + x).join('');

function occurrences(e: { d: number[]; o: string[] }, symbol: number | string): number {
  let n = 0;
  if (typeof symbol === 'number') { for (const x of e.d) if (x === symbol) n++; }
  else for (const x of e.o) if (x === symbol) n++;
  return n;
}

export function holds(c: Constraint, e: { d: number[]; o: string[] }): boolean {
  const { d, o } = e;
  switch (c.type) {
    case 'count': { const n = occurrences(e, c.symbol); return (c.min === undefined || n >= c.min) && (c.max === undefined || n <= c.max); }
    case 'compare': {
      const l = occurrences(e, c.left), r = occurrences(e, c.right);
      return c.relation === '=' ? l === r : c.relation === '!=' ? l !== r : c.relation === '<' ? l < r
        : c.relation === '<=' ? l <= r : c.relation === '>' ? l > r : l >= r;
    }
    case 'first-digit': return d[0] === c.digit;
    case 'last-digit': return d[d.length - 1] === c.digit;
    case 'first-operator': return o.length > 0 && o[0] === c.operator;
    case 'last-operator': return o.length > 0 && o[o.length - 1] === c.operator;
    case 'first-last-digit-equal': return d[0] === d[d.length - 1];
    case 'first-last-operator-equal': return o.length > 0 && o[0] === o[o.length - 1];
    case 'no-adjacent-equal-digits': for (let i = 1; i < d.length; i++) if (d[i] === d[i - 1]) return false; return true;
    case 'no-adjacent-equal-operators': for (let i = 1; i < o.length; i++) if (o[i] === o[i - 1]) return false; return true;
    case 'operator-cycle': for (let i = 0; i < o.length; i++) if (o[i] !== c.pattern[i % c.pattern.length]) return false; return true;
  }
}

export interface OracleOptimum { operands: number; count: bigint; mulMin: number; mulMax: number; witnesses: number }
/** Exact optimum of `target` among expressions of ≤ maxOperands satisfying every constraint. */
export function optimum(u: Universe, target: number, constraints: Constraint[], maxOperands = MAX): OracleOptimum | null {
  let best: OracleOptimum | null = null;
  for (let i = u.offsets[target]; i < u.offsets[target + 1]; i++) {
    const length = u.lengths[i];
    if (length > maxOperands || (best && length > best.operands)) continue;
    const e = decode(u.codes[i], length);
    if (!constraints.every((c) => holds(c, e))) continue;
    const mul = occurrences(e, '*');
    if (!best || length < best.operands) best = { operands: length, count: 1n, mulMin: mul, mulMax: mul, witnesses: 1 };
    else { best.count++; best.mulMin = Math.min(best.mulMin, mul); best.mulMax = Math.max(best.mulMax, mul); }
  }
  return best;
}
