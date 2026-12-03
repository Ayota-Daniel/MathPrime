/**
 * Experimental encounter generation on top of the R4.7A solver. Not wired to
 * production Rogue: it exercises longer optima and new constraints without
 * changing the shipped difficulty. Every accepted puzzle has a checked witness
 * and a proven optimal length; a candidate whose proof is missing is rejected,
 * never repaired by dropping a constraint.
 */
import { prepareConstraintImpacts } from "./analysis";
import { canonicalConstraints, constraintLabel, constraintShapeErrors, violatedConstraints } from "./constraints";
import type { Constraint } from "./constraints";
import { evaluateParsed, operatorShape, parseExpression } from "./grammar";
import type { ExpressionSearch, OptimalCount, SearchBudget, SearchCache, SearchSpec, SearchStatus } from "./solver";

export interface EncounterSpec extends SearchSpec {
  name: string;
  /** Optimal-length window of admissible targets. */
  minimumOptimalOperands: number;
  maximumOptimalOperands: number;
  /** Minimum number of admissible targets for the pool to be used. */
  minimumPool: number;
  /** Every constraint must lengthen or narrow the optimal set of the chosen target. */
  requireRestrictive: boolean;
}

export type RejectionCause =
  | Exclude<SearchStatus, "running" | "complete">
  | "no-target-in-length-window"
  | "insufficient-pool"
  | "no-new-target"
  | "active-constraint-missing";

export interface EncounterCandidate {
  target: number;
  operands: number;
  optimalSequences: OptimalCount;
}

export interface GeneratedEncounter {
  spec: string;
  target: number;
  operands: number;
  witness: string;
  optimalSequences: OptimalCount;
  constraints: string[];
  pool: number;
  diagnostics: string[];
}

export type GenerationResult =
  | { ok: true; encounter: GeneratedEncounter }
  | { ok: false; spec: string; cause: RejectionCause; diagnostics: string[] };

export interface RecentEncounterShape {
  target: number;
  witness: string;
}

interface EncounterContext {
  random: number;
  recent: RecentEncounterShape[];
  cache: SearchCache;
  budget: SearchBudget;
  /** Required build obligations, kept explicitly in every alternative spec. */
  activeConstraints?: readonly Constraint[];
}

type PoolResult =
  | { ok: true; candidates: EncounterCandidate[]; diagnostics: string[] }
  | { ok: false; cause: RejectionCause; diagnostics: string[] };

function encounterErrors(spec: EncounterSpec): string[] {
  if (!spec || typeof spec.name !== "string" || !spec.name || typeof spec.requireRestrictive !== "boolean")
    return ["invalid-encounter-spec"];
  const errors: string[] = [];
  const { minimumOptimalOperands: lo, maximumOptimalOperands: hi } = spec;
  if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 1 || hi < lo || hi > spec.maxOperands) errors.push("invalid-optimal-window");
  if (!Number.isSafeInteger(spec.minimumPool) || spec.minimumPool < 1) errors.push("invalid-minimum-pool");
  return errors;
}

export function encounterPool(spec: EncounterSpec, cache: SearchCache, budget: SearchBudget): PoolResult {
  const errors = encounterErrors(spec);
  return errors.length ? { ok: false, cause: "invalid", diagnostics: errors } : buildPool(spec, cache.get(spec, budget), cache, budget);
}

function buildPool(spec: EncounterSpec, search: ExpressionSearch, cache: SearchCache, budget: SearchBudget): PoolResult {
  if (search.status !== "complete")
    return { ok: false, cause: search.status as RejectionCause, diagnostics: search.reasons };
  const solved = search.solvedTargets();
  const inWindow = solved.filter((c) => c.operands >= spec.minimumOptimalOperands && c.operands <= spec.maximumOptimalOperands);
  const diagnostics = [`solved-targets:${solved.length}`, `length-window:${inWindow.length}`];
  if (!inWindow.length) return { ok: false, cause: "no-target-in-length-window", diagnostics };
  let candidates = inWindow;
  if (spec.requireRestrictive && spec.constraints.length) {
    const impactsFor = prepareConstraintImpacts(spec, cache, budget);
    if (impactsFor.cancelled) return { ok: false, cause: "cancelled", diagnostics: ["impact-search-cancelled"] };
    const redundant = new Map<string, number>();
    let unmeasured = 0;
    candidates = inWindow.filter((c) => {
      const impacts = impactsFor.at(c.target, c.operands, c.optimalSequences);
      for (const impact of impacts) {
        if (impact.status === "redundant") redundant.set(impact.label, (redundant.get(impact.label) ?? 0) + 1);
        if (impact.status === "unmeasured") unmeasured++;
      }
      return impacts.every((impact) => impact.status === "lengthens" || impact.status === "narrows");
    });
    for (const [label, n] of redundant) diagnostics.push(`redundant-constraint:${label}:${n}`);
    if (unmeasured) diagnostics.push(`impact-unmeasured:${unmeasured}`);
  }
  diagnostics.push(`pool:${candidates.length}`);
  if (candidates.length < spec.minimumPool) {
    diagnostics.push(`insufficient-pool:${candidates.length}/${spec.minimumPool}`);
    return { ok: false, cause: "insufficient-pool", diagnostics };
  }
  return { ok: true, candidates, diagnostics };
}

/** Picks a target from a validated pool; avoids recent targets and recent witness shapes when the pool allows it. */
export function generateEncounter(spec: EncounterSpec, context: EncounterContext): GenerationResult {
  const errors = encounterErrors(spec);
  if (!Number.isFinite(context.random) || context.random < 0 || context.random >= 1) errors.push("invalid-random");
  if (!Array.isArray(context.recent)) errors.push("invalid-recent-encounters");
  const active = context.activeConstraints ?? [];
  if (!Array.isArray(active) || [...active].some((c) => constraintShapeErrors(c).length)) errors.push("invalid-active-constraints");
  if (errors.length) return { ok: false, spec: spec?.name ?? "none", cause: "invalid", diagnostics: errors };
  const recent = [...context.recent].map((r) => ({ target: r?.target, parsed: typeof r?.witness === "string" ? parseExpression(r.witness) : null }));
  if (recent.some((r) => !Number.isInteger(r.target) || !r.parsed))
    return { ok: false, spec: spec.name, cause: "invalid", diagnostics: ["invalid-recent-encounter"] };
  const search = context.cache.get(spec, context.budget);
  if (search.status === "complete") {
    const keys = new Set(spec.constraints.map((c) => canonicalConstraints([c])));
    const missing = active.filter((c) => !keys.has(canonicalConstraints([c])));
    if (missing.length)
      return { ok: false, spec: spec.name, cause: "active-constraint-missing", diagnostics: missing.map(constraintLabel) };
  }
  const pool = buildPool(spec, search, context.cache, context.budget);
  if (!pool.ok) return { ok: false, spec: spec.name, cause: pool.cause, diagnostics: pool.diagnostics };
  const diagnostics = [...pool.diagnostics];
  const recentTargets = new Set(recent.map((r) => r.target));
  let choices = pool.candidates.filter((c) => !recentTargets.has(c.target));
  if (!choices.length) return { ok: false, spec: spec.name, cause: "no-new-target", diagnostics };
  const shapes = new Set(recent.slice(-3).map((r) => operatorShape(r.parsed!)));
  const fresh = choices.filter((c) => {
    const outcome = search.outcome(c.target);
    return outcome.kind === "solved" && !shapes.has(operatorShape(parseExpression(outcome.witness)!));
  });
  if (fresh.length) choices = fresh;
  else if (shapes.size) diagnostics.push("recent-shape-preference-relaxed");
  const chosen = choices[Math.floor(context.random * choices.length)];
  const outcome = search.outcome(chosen.target);
  if (outcome.kind !== "solved") throw new Error("pool-target-lost");
  // Defensive re-check of the witness against the direct specification.
  const parsed = parseExpression(outcome.witness);
  if (!parsed || parsed.digits.length !== outcome.operands || parsed.digits.length > spec.maxOperands
    || !parsed.digits.every((d) => spec.digits.includes(d)) || !parsed.operators.every((o) => spec.operators.includes(o)))
    throw new Error(`invalid-witness:${outcome.witness}`);
  const value = evaluateParsed(parsed, spec.magnitude);
  if (value.value !== chosen.target || !value.withinMagnitude || violatedConstraints(outcome.witness, spec.constraints)!.length)
    throw new Error(`invalid-witness:${outcome.witness}`);
  return {
    ok: true,
    encounter: {
      spec: spec.name,
      target: chosen.target,
      operands: outcome.operands,
      witness: outcome.witness,
      optimalSequences: outcome.optimalSequences,
      constraints: spec.constraints.map(constraintLabel),
      pool: pool.candidates.length,
      diagnostics,
    },
  };
}

/**
 * Tries each spec in order. Each alternative is a complete, independently
 * validated spec; a rejected spec is reported with its cause, never edited.
 */
export function generateWithAlternatives(
  specs: EncounterSpec[],
  context: EncounterContext & { activeConstraints: readonly Constraint[] },
): { result: GenerationResult; rejections: { spec: string; cause: RejectionCause; diagnostics: string[] }[] } {
  const rejections: { spec: string; cause: RejectionCause; diagnostics: string[] }[] = [];
  if (!Array.isArray(context.activeConstraints)) {
    return { result: { ok: false, spec: "none", cause: "invalid", diagnostics: ["missing-active-constraints"] }, rejections };
  }
  for (const spec of specs) {
    const result = generateEncounter(spec, context);
    if (result.ok) return { result, rejections };
    rejections.push({ spec: result.spec, cause: result.cause, diagnostics: result.diagnostics });
    if (result.cause === "cancelled") return { result, rejections };
  }
  const last = rejections[rejections.length - 1];
  return {
    result: { ok: false, spec: last?.spec ?? "none", cause: last?.cause ?? "insufficient-pool", diagnostics: ["no-alternative-accepted"] },
    rejections,
  };
}
