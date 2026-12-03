/**
 * Compiles a constraint set into a finite automaton over (operator, digit)
 * steps. An automaton state keeps exactly the information about the written
 * prefix that the constraints can still observe:
 *
 * - occurrence counters, saturated at the first value where every count
 *   constraint on that symbol has a fixed outcome (min for lower bounds,
 *   max + 1 for upper bounds), exact when a comparison reads the symbol;
 * - first / last digit and operator only when an equality or a final
 *   position constraint needs them;
 * - the operator index modulo the cycle length for operator cycles.
 *
 * Two prefixes with the same automaton state accept exactly the same set of
 * suffixes (Myhill–Nerode for this finite language family), which is what
 * makes deduplication in the value search exact.
 *
 * The reachable part of the automaton within `maxOperands` is explored once.
 * Reverse breadth-first search then gives, for each state, the exact minimum
 * number of further steps to an accepting state. The value search uses it as
 * an admissible cut: a prefix of length d in state q is kept iff
 * d + distance(q) ≤ maxOperands.
 */
import { constraintShapeErrors, staticContradictions } from "./constraints";
import type { Constraint } from "./constraints";
import type { Operator, SymbolRef } from "./grammar";

export interface CompiledConstraints {
  digits: number[];
  operators: Operator[];
  /** Automaton state after the first operand, or -1 when rejected. */
  start: Int32Array;
  /** edges[q * operators.length * digits.length + op * digits.length + digit] → state or -1 (only for explored states). */
  edges: Int32Array;
  accepting: Uint8Array;
  /** Minimum further steps to acceptance, or a large value when impossible within the bound. */
  distance: Int32Array;
  /** Smallest operand count of an expression satisfying the constraints (value ignored), or null. */
  minimumSatisfyingLength: number | null;
  states: number;
  maxOperands: number;
}

export type CompileResult =
  | { ok: true; automaton: CompiledConstraints }
  | { ok: false; status: "invalid" | "cancelled"; reasons: string[] }
  | { ok: false; status: "contradictory"; reasons: string[] }
  | { ok: false; status: "unsatisfiable-within-bound"; reasons: string[] }
  | { ok: false; status: "automaton-budget-exhausted"; reasons: string[] };

const UNREACHABLE = 0x3fffffff;
// Paired with magnitude ≤ 100,000 this keeps packed search keys below 2^53.
const AUTOMATON_STATE_LIMIT = 200_000;

export function languageErrors(
  digitsInput: readonly number[],
  operatorsInput: readonly Operator[],
  constraints: Constraint[],
  maxOperands: number,
): string[] {
  const invalid: string[] = [];
  if (!Array.isArray(constraints)) invalid.push("invalid-constraints");
  else for (const constraint of constraints) invalid.push(...constraintShapeErrors(constraint));
  if (!Array.isArray(digitsInput) || !digitsInput.length
    || [...digitsInput].some((d) => !Number.isInteger(d) || d < 1 || d > 9)) invalid.push("invalid-digits");
  if (!Array.isArray(operatorsInput) || [...operatorsInput].some((op) => !["+", "-", "*"].includes(op))) invalid.push("invalid-operators");
  if (!Number.isInteger(maxOperands) || maxOperands < 1 || maxOperands > 24) invalid.push("invalid-max-operands");
  return invalid;
}

export function compileConstraints(
  digitsInput: readonly number[],
  operatorsInput: readonly Operator[],
  constraints: Constraint[],
  maxOperands: number,
  maxAutomatonStates = AUTOMATON_STATE_LIMIT,
  shouldCancel?: () => boolean,
): CompileResult {
  const invalid = languageErrors(digitsInput, operatorsInput, constraints, maxOperands);
  if (!Number.isInteger(maxAutomatonStates) || maxAutomatonStates < 1 || maxAutomatonStates > AUTOMATON_STATE_LIMIT)
    invalid.push("invalid-automaton-budget");
  if (shouldCancel !== undefined && typeof shouldCancel !== "function") invalid.push("invalid-cancellation");
  if (invalid.length) return { ok: false, status: "invalid", reasons: invalid };
  const cancellation = (): CompileResult => ({ ok: false, status: "cancelled", reasons: ["search-cancelled"] });
  if (shouldCancel?.()) return cancellation();
  const digits = [...new Set(digitsInput)].sort((a, b) => a - b);
  const operators = (["+", "-", "*"] as Operator[]).filter((op) => operatorsInput.includes(op));
  const contradictions = staticContradictions(digits, operators, constraints, maxOperands);
  if (contradictions.length) return { ok: false, status: "contradictory", reasons: contradictions };

  // ---- feature layout ----
  const tracked: SymbolRef[] = [];
  const caps: number[] = [];
  const exact = new Set<SymbolRef>();
  for (const c of constraints) if (c.type === "compare") exact.add(c.left).add(c.right);
  const capOf = new Map<SymbolRef, number>();
  for (const c of constraints) {
    if (c.type !== "count") continue;
    const need = Math.max(c.min ?? 0, c.max !== undefined ? c.max + 1 : 0);
    capOf.set(c.symbol, Math.max(capOf.get(c.symbol) ?? 0, need));
  }
  for (const symbol of exact) capOf.set(symbol, maxOperands);
  for (const [symbol, cap] of capOf) {
    tracked.push(symbol);
    caps.push(cap);
  }
  const has = (type: Constraint["type"]) => constraints.some((c) => c.type === type);
  const trackFirstDigit = has("first-last-digit-equal");
  const trackLastDigit = trackFirstDigit || has("last-digit") || has("no-adjacent-equal-digits");
  const trackFirstOp = has("first-last-operator-equal");
  const trackLastOp = trackFirstOp || has("last-operator") || has("no-adjacent-equal-operators");
  const trackOpSeen = has("first-operator") || trackFirstOp || has("last-operator");
  const cycles = constraints.flatMap((c) => (c.type === "operator-cycle" ? [c.pattern] : []));
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const cycleLength = cycles.reduce((l, p) => (l * p.length) / gcd(l, p.length), 1);
  const firstDigit = constraints.flatMap((c) => (c.type === "first-digit" ? [c.digit] : []))[0];
  const firstOperator = constraints.flatMap((c) => (c.type === "first-operator" ? [c.operator] : []))[0];

  const F_COUNTS = 0;
  const F_FD = tracked.length;
  const F_LD = F_FD + 1;
  const F_FO = F_FD + 2;
  const F_LO = F_FD + 3;
  const F_SEEN = F_FD + 4;
  const F_CYCLE = F_FD + 5;
  const width = F_CYCLE + 1;
  const opCode = (op: Operator) => (op === "+" ? 1 : op === "-" ? 2 : 3);

  const features: Int32Array[] = [];
  const index = new Map<string, number>();
  const depthOf: number[] = [];
  let overflow = false;
  function intern(f: Int32Array, depth: number): number {
    const key = f.join(",");
    const found = index.get(key);
    if (found !== undefined) return found;
    if (features.length >= maxAutomatonStates) {
      overflow = true;
      return -1;
    }
    index.set(key, features.length);
    features.push(f);
    depthOf.push(depth);
    return features.length - 1;
  }
  function bump(f: Int32Array, symbol: SymbolRef): boolean {
    const k = tracked.indexOf(symbol);
    if (k < 0) return true;
    f[F_COUNTS + k] = Math.min(caps[k], f[F_COUNTS + k] + 1);
    // A saturated counter above an upper bound can never satisfy it again.
    for (const c of constraints)
      if (c.type === "count" && c.symbol === symbol && c.max !== undefined && f[F_COUNTS + k] > c.max) return false;
    return true;
  }
  function isAccepting(f: Int32Array): boolean {
    for (const c of constraints) {
      switch (c.type) {
        case "count": {
          const n = f[F_COUNTS + tracked.indexOf(c.symbol)];
          if ((c.min !== undefined && n < c.min) || (c.max !== undefined && n > c.max)) return false;
          break;
        }
        case "compare": {
          const l = f[F_COUNTS + tracked.indexOf(c.left)], r = f[F_COUNTS + tracked.indexOf(c.right)];
          const ok = c.relation === "=" ? l === r : c.relation === "!=" ? l !== r : c.relation === "<" ? l < r
            : c.relation === "<=" ? l <= r : c.relation === ">" ? l > r : l >= r;
          if (!ok) return false;
          break;
        }
        case "last-digit": if (f[F_LD] !== c.digit) return false; break;
        case "first-operator": if (!f[F_SEEN]) return false; break;
        case "last-operator": if (f[F_LO] !== opCode(c.operator)) return false; break;
        case "first-last-digit-equal": if (f[F_FD] !== f[F_LD]) return false; break;
        case "first-last-operator-equal": if (!f[F_SEEN] || f[F_FO] !== f[F_LO]) return false; break;
        default: break; // first-digit, adjacency and cycles are enforced on transitions
      }
    }
    return true;
  }

  const nD = digits.length, nO = operators.length, fan = nD * nO;
  const start = new Int32Array(nD).fill(-1);
  for (let d = 0; d < nD; d++) {
    const digit = digits[d];
    if (firstDigit !== undefined && digit !== firstDigit) continue;
    const f = new Int32Array(width);
    if (!bump(f, digit)) continue;
    if (trackFirstDigit) f[F_FD] = digit;
    if (trackLastDigit) f[F_LD] = digit;
    start[d] = intern(f, 1);
  }
  const edgeList: number[] = [];
  for (let q = 0; q < features.length && !overflow; q++) {
    if ((q & 255) === 0 && shouldCancel?.()) return cancellation();
    const base = q * fan;
    const explore = depthOf[q] < maxOperands;
    for (let o = 0; o < nO; o++) for (let d = 0; d < nD; d++) {
      edgeList[base + o * nD + d] = -1;
      if (!explore) continue;
      const from = features[q];
      const op = operators[o], digit = digits[d];
      if (trackLastDigit && constraints.some((c) => c.type === "no-adjacent-equal-digits") && from[F_LD] === digit) continue;
      if (trackLastOp && constraints.some((c) => c.type === "no-adjacent-equal-operators") && from[F_LO] === opCode(op)) continue;
      if (cycles.length && cycles.some((p) => p[from[F_CYCLE] % p.length] !== op)) continue;
      if (firstOperator && !from[F_SEEN] && op !== firstOperator) continue;
      const f = Int32Array.from(from);
      if (!bump(f, op) || !bump(f, digit)) continue;
      if (trackFirstOp && !from[F_SEEN]) f[F_FO] = opCode(op);
      if (trackLastOp) f[F_LO] = opCode(op);
      if (trackOpSeen) f[F_SEEN] = 1;
      if (trackLastDigit) f[F_LD] = digit;
      if (cycles.length) f[F_CYCLE] = (from[F_CYCLE] + 1) % cycleLength;
      edgeList[base + o * nD + d] = intern(f, depthOf[q] + 1);
    }
  }
  if (overflow) return { ok: false, status: "automaton-budget-exhausted", reasons: [`automaton-states>${maxAutomatonStates}`] };
  const states = features.length;
  const edges = Int32Array.from(edgeList);
  const accepting = new Uint8Array(states);
  // Reverse BFS from accepting states gives exact distances to acceptance.
  const reverse: number[][] = Array.from({ length: states }, () => []);
  for (let q = 0; q < states; q++) {
    if ((q & 255) === 0 && shouldCancel?.()) return cancellation();
    accepting[q] = isAccepting(features[q]) ? 1 : 0;
    for (let k = 0; k < fan; k++) {
      const r = edges[q * fan + k];
      if (r >= 0) reverse[r].push(q);
    }
  }
  const distance = new Int32Array(states).fill(UNREACHABLE);
  const queue: number[] = [];
  for (let q = 0; q < states; q++) if (accepting[q]) { distance[q] = 0; queue.push(q); }
  for (let head = 0; head < queue.length; head++) {
    if ((head & 255) === 0 && shouldCancel?.()) return cancellation();
    const q = queue[head];
    for (const p of reverse[q]) if (distance[p] === UNREACHABLE) { distance[p] = distance[q] + 1; queue.push(p); }
  }
  let minimumSatisfyingLength: number | null = null;
  for (let q = 0; q < states; q++)
    if (accepting[q] && (minimumSatisfyingLength === null || depthOf[q] < minimumSatisfyingLength)) minimumSatisfyingLength = depthOf[q];
  if (minimumSatisfyingLength === null)
    return { ok: false, status: "unsatisfiable-within-bound", reasons: [`no-expression-of-at-most-${maxOperands}-operands-satisfies-the-constraints`] };
  return {
    ok: true,
    automaton: { digits, operators, start, edges, accepting, distance, minimumSatisfyingLength, states, maxOperands },
  };
}
