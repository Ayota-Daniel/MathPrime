/**
 * R4.7A layered breadth-first search over prefix states.
 *
 * Domain D(spec): expressions of 1..maxOperands operands over the allowed
 * digits and operators whose intermediate `total` and `term` (see grammar.ts)
 * stay within [-magnitude, magnitude] after every operand, and which satisfy
 * every constraint. Player input is held to the same magnitude rule.
 *
 * Search state: (total, term, automaton state). Correctness argument:
 * 1. The value of any completion depends only on (total, term) and the
 *    completion; constraint acceptance depends only on the automaton state and
 *    the completion. Two prefixes with the same state therefore have the same
 *    set of valid completions with the same values.
 * 2. Layers are built by increasing operand count; a state is kept at the
 *    first layer that reaches it. If a later prefix reaches it, every
 *    completion was already available with fewer operands, so the minimum
 *    length of every target is preserved.
 * 3. The automaton distance cut only removes prefixes that cannot satisfy the
 *    constraints within maxOperands, whatever the value.
 * 4. A target first met at layer L, with layers 1..L-1 fully built, has no
 *    valid expression with fewer operands: minimality is proven in D(spec).
 * 5. Optimal sequences of length L only traverse states at their first layer
 *    (otherwise a shorter expression would exist), so summing path counts over
 *    first-layer states gives the exact number of optimal sequences.
 *
 * The search is incremental: `run(maxExpansions)` returns after a bounded
 * amount of work so that an interface can yield between chunks.
 */
import { compileConstraints, languageErrors } from "./automaton";
import type { CompiledConstraints } from "./automaton";
import type { Constraint } from "./constraints";
import { canonicalConstraints } from "./constraints";
import { formatExpression } from "./grammar";
import type { Operator } from "./grammar";

export interface SearchSpec {
  digits: number[];
  operators: Operator[];
  constraints: Constraint[];
  maxOperands: number;
  magnitude: number;
  minTarget: number;
  maxTarget: number;
}
export interface SearchBudget {
  /** Maximum number of distinct value states. */
  maxStates: number;
  /** Optional tighter limit for callers compiling a known catalogue. */
  maxAutomatonStates?: number;
  /** Polled every few thousand expansions; returning true cancels the search. */
  shouldCancel?: () => boolean;
}

export type SearchStatus =
  | "running"
  | "complete"
  | "budget-exhausted"
  | "cancelled"
  | "invalid"
  | "contradictory"
  | "unsatisfiable-within-bound"
  | "automaton-budget-exhausted";

/** An exact integer: a number up to MAX_SAFE_INTEGER, otherwise a decimal string. */
export type OptimalCount = number | string;

export type TargetOutcome =
  /** Minimal within D(spec). `optimalSequences` counts written sequences, not structures. */
  | { kind: "solved"; operands: number; witness: string; optimalSequences: OptimalCount }
  /** Search completed: no expression of D(spec) has this value. */
  | { kind: "none-within-bound"; maxOperands: number; closedDomain: boolean }
  /** Search interrupted. Only "no solution with ≤ searchedOperands operands" is proven. */
  | { kind: "unknown"; reason: "budget-exhausted" | "cancelled" | "running"; searchedOperands: number }
  /** Constraint set rejected before any value search. */
  | { kind: "rejected"; status: SearchStatus; reasons: string[] }
  | { kind: "out-of-range" };

export function specKey(spec: SearchSpec): string {
  return JSON.stringify([
    [...new Set(spec.digits)].sort(), [...new Set(spec.operators)].sort(), canonicalConstraints(spec.constraints),
    spec.maxOperands, spec.magnitude, spec.minTarget, spec.maxTarget,
  ]);
}

export function specErrors(spec: SearchSpec): string[] {
  if (!spec || typeof spec !== "object") return ["invalid-spec"];
  const errors: string[] = [];
  if (!Number.isInteger(spec.magnitude) || spec.magnitude < 1 || spec.magnitude > 100_000) errors.push("invalid-magnitude");
  if (!Number.isInteger(spec.minTarget) || !Number.isInteger(spec.maxTarget) || spec.minTarget > spec.maxTarget
    || Math.abs(spec.minTarget) > 1_000_000 || Math.abs(spec.maxTarget) > 1_000_000) errors.push("invalid-target-range");
  return errors.concat(languageErrors(spec.digits, spec.operators, spec.constraints, spec.maxOperands));
}

function budgetErrors(budget: SearchBudget): string[] {
  if (!Number.isInteger(budget?.maxStates) || budget.maxStates < 1 || budget.maxStates > 5_000_000)
    return ["invalid-state-budget"];
  if (budget.maxAutomatonStates !== undefined &&
    (!Number.isInteger(budget.maxAutomatonStates) || budget.maxAutomatonStates < 1 || budget.maxAutomatonStates > 200_000))
    return ["invalid-automaton-budget"];
  return budget.shouldCancel !== undefined && typeof budget.shouldCancel !== "function" ? ["invalid-cancellation"] : [];
}

export class ExpressionSearch {
  private readonly spec: SearchSpec;
  private readonly budget: SearchBudget;
  status: SearchStatus = "running";
  reasons: string[] = [];
  /** Deepest layer fully built and recorded. */
  completedDepth = 0;
  /** Expanded parent states (work unit). */
  expansions = 0;
  /** Children discarded because the constraints cannot be met within the bound. */
  boundCuts = 0;

  private automaton: CompiledConstraints | null = null;
  private width = 0;
  private readonly visited = new Map<number, number>();
  private size = 0;
  private capacity = 0;
  private total = new Int32Array(0);
  private term = new Int32Array(0);
  private auto = new Int32Array(0);
  private parent = new Int32Array(0);
  private token = new Uint8Array(0);
  private count = new Float64Array(0);
  // Only allocate map entries for counts beyond the safe integer range.
  // Nonnegative keys are states; negative keys are target slots (-1 - slot).
  private readonly largeCounts = new Map<number, bigint>();
  private countsMayOverflow = false;
  private layerStart: number[] = [0, 0];
  /** False while analysis passes re-traverse stored layers. */
  private tally = true;
  private cursor = 0;
  private depth = 1;
  private targetOffset = 0;
  private targetLength = new Int32Array(0);
  private targetWitness = new Int32Array(0);
  private targetCount = new Float64Array(0);

  constructor(spec: SearchSpec, budget: SearchBudget) {
    this.spec = { ...spec };
    this.budget = { ...budget };
    const errors = specErrors(spec).concat(budgetErrors(budget));
    if (errors.length) {
      this.status = "invalid";
      this.reasons = errors;
      return;
    }
    this.width = 2 * spec.magnitude + 1;
    const compiled = compileConstraints(
      spec.digits, spec.operators, spec.constraints, spec.maxOperands, this.budget.maxAutomatonStates, this.budget.shouldCancel,
    );
    if (!compiled.ok) {
      this.status = compiled.status;
      this.reasons = compiled.reasons;
      return;
    }
    this.automaton = compiled.automaton;
    const { digits, operators } = this.automaton;
    this.countsMayOverflow = digits.length * (digits.length * operators.length) ** (spec.maxOperands - 1) > Number.MAX_SAFE_INTEGER;
    this.targetOffset = Math.max(spec.minTarget, -2 * spec.magnitude);
    const span = Math.max(0, Math.min(spec.maxTarget, 2 * spec.magnitude) - this.targetOffset + 1);
    this.targetLength = new Int32Array(span);
    this.targetWitness = new Int32Array(span).fill(-1);
    this.targetCount = new Float64Array(span);
    this.seed();
  }

  get states(): number {
    return this.size;
  }
  get done(): boolean {
    return this.status !== "running";
  }
  /** Retained typed arrays only, including the dense target index and automaton. */
  get arrayBytes(): number {
    const A = this.automaton;
    const automatonBytes = A ? A.start.byteLength + A.edges.byteLength + A.accepting.byteLength + A.distance.byteLength : 0;
    return this.capacity * (4 * 4 + 1 + 8) + this.targetLength.length * 16 + automatonBytes;
  }

  private grow(): void {
    const next = Math.min(this.budget.maxStates, Math.max(1024, this.capacity * 2));
    const copy = <T extends Int32Array | Uint8Array | Float64Array>(a: T, make: (n: number) => T): T => {
      const b = make(next);
      b.set(a);
      return b;
    };
    this.total = copy(this.total, (n) => new Int32Array(n));
    this.term = copy(this.term, (n) => new Int32Array(n));
    this.auto = copy(this.auto, (n) => new Int32Array(n));
    this.parent = copy(this.parent, (n) => new Int32Array(n));
    this.token = copy(this.token, (n) => new Uint8Array(n));
    this.count = copy(this.count, (n) => new Float64Array(n));
    this.capacity = next;
  }

  private key(a: number, total: number, term: number): number {
    const m = this.spec.magnitude;
    return (a * this.width + (total + m)) * this.width + (term + m);
  }

  private add(a: number, total: number, term: number, parent: number, token: number, count: number): boolean {
    if (this.size >= this.budget.maxStates) return false;
    if (this.size === this.capacity) this.grow();
    const i = this.size++;
    this.total[i] = total;
    this.term[i] = term;
    this.auto[i] = a;
    this.parent[i] = parent;
    this.token[i] = token;
    if (parent < 0) this.count[i] = count;
    else this.addCount(this.count, i, i, parent, count);
    this.visited.set(this.key(a, total, term), i);
    return true;
  }

  private addCount(array: Float64Array, slot: number, key: number, source: number, count: number): void {
    const sum = array[slot] + count;
    if (!this.countsMayOverflow || sum <= Number.MAX_SAFE_INTEGER) {
      array[slot] = sum;
      return;
    }
    const previous = this.largeCounts.get(key) ?? BigInt(array[slot]);
    const added = this.largeCounts.get(source) ?? BigInt(count);
    this.largeCounts.set(key, previous + added);
    array[slot] = Number.MAX_SAFE_INTEGER + 1;
  }

  private optimalCount(slot: number): OptimalCount {
    return this.largeCounts.get(-1 - slot)?.toString() ?? this.targetCount[slot];
  }

  private seed(): void {
    const A = this.automaton!;
    for (let d = 0; d < A.digits.length; d++) {
      const a = A.start[d];
      const digit = A.digits[d];
      if (a < 0 || digit > this.spec.magnitude) continue;
      if (1 + A.distance[a] > this.spec.maxOperands) { this.boundCuts++; continue; }
      if (!this.add(a, 0, digit, -1, d, 1)) { this.exhaustBudget(); return; }
    }
    this.layerStart = [0, 0, this.size];
    this.finishLayer();
  }

  /** Records layer `depth` (complete) and prepares the next one. */
  private finishLayer(): void {
    const from = this.layerStart[this.depth], to = this.layerStart[this.depth + 1];
    const A = this.automaton!;
    for (let i = from; i < to; i++) {
      if (!A.accepting[this.auto[i]]) continue;
      const value = this.total[i] + this.term[i];
      if (value < this.spec.minTarget || value > this.spec.maxTarget) continue;
      const slot = value - this.targetOffset;
      if (this.targetWitness[slot] < 0) {
        this.targetWitness[slot] = i;
        this.targetLength[slot] = this.depth;
      }
      if (this.targetLength[slot] === this.depth) this.addCount(this.targetCount, slot, -1 - slot, i, this.count[i]);
    }
    this.completedDepth = this.depth;
    this.cursor = from;
    if (this.depth >= this.spec.maxOperands || from === to) this.status = "complete";
  }

  /** Calls `visit(childIndexOrMinus1, token, childAuto, total, term)` for each admissible child of state i. */
  private children(i: number, depth: number, visit: (child: number, token: number, a: number, total: number, term: number) => boolean): void {
    const A = this.automaton!;
    const nD = A.digits.length, nO = A.operators.length, fan = nD * nO, m = this.spec.magnitude;
    const t = this.total[i], u = this.term[i], base = this.auto[i] * fan;
    for (let o = 0; o < nO; o++) {
      const op = A.operators[o];
      for (let d = 0; d < nD; d++) {
        const a = A.edges[base + o * nD + d];
        if (a < 0) continue;
        if (depth + 1 + A.distance[a] > this.spec.maxOperands) { if (this.tally) this.boundCuts++; continue; }
        const digit = A.digits[d];
        let total = t, term: number;
        if (op === "*") term = u * digit;
        else { total = t + u; term = op === "-" ? -digit : digit; }
        if (total > m || total < -m || term > m || term < -m) continue;
        const existing = this.visited.get(this.key(a, total, term));
        if (!visit(existing ?? -1, o * nD + d, a, total, term)) return;
      }
    }
  }

  /** Performs at most `maxExpansions` parent expansions. Returns true when finished. */
  run(maxExpansions = Infinity): boolean {
    if (maxExpansions !== Infinity && (!Number.isSafeInteger(maxExpansions) || maxExpansions < 1))
      throw new RangeError("invalid-expansion-budget");
    let work = 0;
    while (this.status === "running") {
      if ((work === 0 || (this.expansions & 2047) === 0) && this.budget.shouldCancel?.()) {
        this.status = "cancelled";
        this.reasons = ["search-cancelled"];
        break;
      }
      const end = this.layerStart[this.depth + 1];
      if (this.cursor === end) {
        this.layerStart[this.depth + 2] = this.size;
        this.depth++;
        this.finishLayer();
        continue;
      }
      if (work >= maxExpansions) return false;
      const i = this.cursor++;
      const nextStart = end;
      const c = this.count[i];
      let ok = true;
      this.children(i, this.depth, (child, token, a, total, term) => {
        if (child >= 0) {
          if (child >= nextStart) this.addCount(this.count, child, child, i, c);
          return true;
        }
        ok = this.add(a, total, term, i, token, c);
        return ok;
      });
      this.expansions++;
      work++;
      if (!ok) this.exhaustBudget();
    }
    return true;
  }

  private exhaustBudget(): void {
    this.status = "budget-exhausted";
    this.reasons = [`state-budget-exhausted:${this.budget.maxStates}`];
  }

  private expression(i: number): string {
    const A = this.automaton!;
    const nD = A.digits.length;
    const digits: number[] = [];
    const ops: Operator[] = [];
    for (let k = i; k >= 0; k = this.parent[k]) {
      const tok = this.token[k];
      digits.push(A.digits[tok % nD]);
      if (this.parent[k] >= 0) ops.push(A.operators[Math.floor(tok / nD)]);
    }
    return formatExpression(digits.reverse(), ops.reverse());
  }

  outcome(target: number): TargetOutcome {
    if (!this.automaton && this.status !== "cancelled") return { kind: "rejected", status: this.status, reasons: this.reasons };
    if (!Number.isInteger(target) || target < this.spec.minTarget || target > this.spec.maxTarget) return { kind: "out-of-range" };
    const slot = target - this.targetOffset;
    const w = this.targetWitness[slot];
    if (w >= 0) return { kind: "solved", operands: this.targetLength[slot], witness: this.expression(w), optimalSequences: this.optimalCount(slot) };
    if (this.status === "complete")
      return { kind: "none-within-bound", maxOperands: this.spec.maxOperands, closedDomain: this.completedDepth < this.spec.maxOperands && this.boundCuts === 0 };
    const reason = this.status === "cancelled" ? "cancelled" : this.status === "running" ? "running" : "budget-exhausted";
    return { kind: "unknown", reason, searchedOperands: this.completedDepth };
  }

  /** Targets proven minimal so far, by increasing value. */
  solvedTargets(): { target: number; operands: number; optimalSequences: OptimalCount }[] {
    const out: { target: number; operands: number; optimalSequences: OptimalCount }[] = [];
    for (let slot = 0; slot < this.targetWitness.length; slot++)
      if (this.targetWitness[slot] >= 0)
        out.push({ target: slot + this.targetOffset, operands: this.targetLength[slot], optimalSequences: this.optimalCount(slot) });
    return out;
  }

  /**
   * Marks the states lying on an optimal path to `target` (backward pass over
   * the stored layers). Returns null if the target is not solved.
   */
  private optimalGraph(target: number): { length: number; marked: Uint8Array } | null {
    const outcome = this.outcome(target);
    if (outcome.kind !== "solved") return null;
    this.tally = false;
    try {
      return this.markOptimal(target, outcome.operands);
    } finally {
      this.tally = true;
    }
  }

  private markOptimal(target: number, L: number): { length: number; marked: Uint8Array } {
    const A = this.automaton!;
    const marked = new Uint8Array(this.size);
    for (let i = this.layerStart[L]; i < this.layerStart[L + 1]; i++)
      if (A.accepting[this.auto[i]] && this.total[i] + this.term[i] === target) marked[i] = 1;
    for (let d = L - 1; d >= 1; d--) {
      const lo = this.layerStart[d + 1], hi = this.layerStart[d + 2];
      for (let i = this.layerStart[d]; i < this.layerStart[d + 1]; i++)
        this.children(i, d, (child) => {
          if (child >= lo && child < hi && marked[child]) {
            marked[i] = 1;
            return false;
          }
          return true;
        });
    }
    return { length: L, marked };
  }

  /**
   * Exact extremes over all optimal sequences of `target`, by dynamic
   * programming on the optimal-path graph (no enumeration needed).
   */
  optimalExtremes(target: number): { multiplications: [number, number]; terms: [number, number] } | null {
    const graph = this.optimalGraph(target);
    if (!graph) return null;
    this.tally = false;
    try {
      return this.extremes(graph.length, graph.marked);
    } finally {
      this.tally = true;
    }
  }

  private extremes(L: number, marked: Uint8Array): { multiplications: [number, number]; terms: [number, number] } {
    const A = this.automaton!;
    const nD = A.digits.length;
    const star = A.operators.indexOf("*");
    // best[i] = [minMul, maxMul, minAdd, maxAdd] over optimal suffixes from i.
    const best = new Map<number, [number, number, number, number]>();
    for (let i = this.layerStart[L]; i < this.layerStart[L + 1]; i++) if (marked[i]) best.set(i, [0, 0, 0, 0]);
    for (let d = L - 1; d >= 1; d--) {
      const lo = this.layerStart[d + 1], hi = this.layerStart[d + 2];
      for (let i = this.layerStart[d]; i < this.layerStart[d + 1]; i++) {
        if (!marked[i]) continue;
        const acc: [number, number, number, number] = [Infinity, -Infinity, Infinity, -Infinity];
        this.children(i, d, (child, token) => {
          if (child < lo || child >= hi || !marked[child]) return true;
          const b = best.get(child)!;
          const isMul = Math.floor(token / nD) === star ? 1 : 0;
          acc[0] = Math.min(acc[0], b[0] + isMul);
          acc[1] = Math.max(acc[1], b[1] + isMul);
          acc[2] = Math.min(acc[2], b[2] + 1 - isMul);
          acc[3] = Math.max(acc[3], b[3] + 1 - isMul);
          return true;
        });
        best.set(i, acc);
      }
    }
    const roots = [...best.entries()].filter(([i]) => i < this.layerStart[2]).map(([, b]) => b);
    return {
      multiplications: [Math.min(...roots.map((b) => b[0])), Math.max(...roots.map((b) => b[1]))],
      terms: [1 + Math.min(...roots.map((b) => b[2])), 1 + Math.max(...roots.map((b) => b[3]))],
    };
  }

  /** Enumerates optimal written sequences of `target`, up to `limit`. */
  optimalSolutions(target: number, limit = 2000): { expressions: string[]; complete: boolean } | null {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError("invalid-enumeration-limit");
    const graph = this.optimalGraph(target);
    if (!graph) return null;
    this.tally = false;
    try {
      return this.enumerate(graph.length, graph.marked, limit);
    } finally {
      this.tally = true;
    }
  }

  private enumerate(L: number, marked: Uint8Array, limit: number): { expressions: string[]; complete: boolean } {
    const A = this.automaton!;
    const nD = A.digits.length;
    const expressions: string[] = [];
    let complete = true;
    const walk = (i: number, d: number, digits: number[], ops: Operator[]): boolean => {
      if (d === L) {
        if (expressions.length >= limit) { complete = false; return false; }
        expressions.push(formatExpression(digits, ops));
        return true;
      }
      const lo = this.layerStart[d + 1], hi = this.layerStart[d + 2];
      let go = true;
      this.children(i, d, (child, token) => {
        if (child < lo || child >= hi || !marked[child]) return true;
        go = walk(child, d + 1, [...digits, A.digits[token % nD]], [...ops, A.operators[Math.floor(token / nD)]]);
        return go;
      });
      return go;
    };
    for (let i = this.layerStart[1]; i < this.layerStart[2]; i++)
      if (marked[i] && !walk(i, 1, [A.digits[this.token[i]]], [])) break;
    return { expressions, complete };
  }
}

/** Convenience: run a search to completion (or budget/cancellation). */
export function solve(spec: SearchSpec, budget: SearchBudget): ExpressionSearch {
  const search = new ExpressionSearch(spec, budget);
  search.run();
  return search;
}

/** Bounded LRU-free cache keyed by the full canonical spec and budget. */
export class SearchCache {
  private readonly entries = new Map<string, ExpressionSearch>();
  hits = 0;
  misses = 0;
  constructor(readonly capacity = 16) {
    if (!Number.isSafeInteger(capacity) || capacity < 0) throw new RangeError("invalid-cache-capacity");
  }
  get(spec: SearchSpec, budget: SearchBudget): ExpressionSearch {
    if (specErrors(spec).length || budgetErrors(budget).length) return solve(spec, budget);
    const key = specKey(spec) + "|" + budget.maxStates + "|" + (budget.maxAutomatonStates ?? "");
    const found = this.entries.get(key);
    if (found && found.status !== "cancelled") {
      if (budget.shouldCancel?.()) return solve(spec, { ...budget, shouldCancel: () => true });
      this.hits++;
      return found;
    }
    this.misses++;
    const search = solve(spec, budget);
    if (this.capacity === 0 || search.status === "cancelled") return search;
    if (this.entries.size >= this.capacity) this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(key, search);
    return search;
  }
  get size(): number {
    return this.entries.size;
  }
  clear(): void {
    this.entries.clear();
  }
}
