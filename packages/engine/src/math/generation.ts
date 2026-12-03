/**
 * Experimental encounter generation on top of the R4.7A solver. Not wired to
 * production Rogue: it exercises longer optima and new constraints without
 * changing the shipped difficulty. Every accepted puzzle has a checked witness
 * and a proven optimal length; a candidate whose proof is missing is rejected,
 * never repaired by dropping a constraint.
 */
import { constraintImpacts } from "./analysis";
import { constraintLabel, violatedConstraints } from "./constraints";
import { evaluateParsed, operatorShape, parseExpression } from "./grammar";
import type { SearchBudget, SearchCache, SearchSpec, SearchStatus } from "./solver";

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
  | "no-new-target";

export interface EncounterCandidate {
  target: number;
  operands: number;
  optimalSequences: number;
}

export interface GeneratedEncounter {
  spec: string;
  target: number;
  operands: number;
  witness: string;
  optimalSequences: number;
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

export function encounterPool(spec: EncounterSpec, cache: SearchCache, budget: SearchBudget):
  | { ok: true; candidates: EncounterCandidate[]; diagnostics: string[] }
  | { ok: false; cause: RejectionCause; diagnostics: string[] } {
  const search = cache.get(spec, budget);
  if (search.status !== "complete")
    return { ok: false, cause: search.status as RejectionCause, diagnostics: search.reasons };
  const solved = search.solvedTargets();
  const inWindow = solved.filter((c) => c.operands >= spec.minimumOptimalOperands && c.operands <= spec.maximumOptimalOperands);
  const diagnostics = [`solved-targets:${solved.length}`, `length-window:${inWindow.length}`];
  if (!inWindow.length) return { ok: false, cause: "no-target-in-length-window", diagnostics };
  let candidates = inWindow;
  if (spec.requireRestrictive && spec.constraints.length) {
    const redundant = new Map<string, number>();
    let unmeasured = 0;
    candidates = inWindow.filter((c) => {
      const impacts = constraintImpacts(spec, c.target, c.operands, c.optimalSequences, cache, budget);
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
export function generateEncounter(
  spec: EncounterSpec,
  context: { random: number; recent: RecentEncounterShape[]; cache: SearchCache; budget: SearchBudget },
): GenerationResult {
  const pool = encounterPool(spec, context.cache, context.budget);
  if (!pool.ok) return { ok: false, spec: spec.name, cause: pool.cause, diagnostics: pool.diagnostics };
  const diagnostics = [...pool.diagnostics];
  const recentTargets = new Set(context.recent.map((r) => r.target));
  let choices = pool.candidates.filter((c) => !recentTargets.has(c.target));
  if (!choices.length) return { ok: false, spec: spec.name, cause: "no-new-target", diagnostics };
  const search = context.cache.get(spec, context.budget);
  const shapes = new Set(context.recent.slice(-3).map((r) => operatorShape(parseExpression(r.witness)!)));
  const fresh = choices.filter((c) => {
    const outcome = search.outcome(c.target);
    return outcome.kind === "solved" && !shapes.has(operatorShape(parseExpression(outcome.witness)!));
  });
  if (fresh.length) choices = fresh;
  else if (shapes.size) diagnostics.push("recent-shape-preference-relaxed");
  const chosen = choices[Math.min(choices.length - 1, Math.floor(context.random * choices.length))];
  const outcome = search.outcome(chosen.target);
  if (outcome.kind !== "solved") throw new Error("pool-target-lost");
  // Defensive re-check of the witness against the direct specification.
  const parsed = parseExpression(outcome.witness)!;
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
  context: { random: number; recent: RecentEncounterShape[]; cache: SearchCache; budget: SearchBudget },
): { result: GenerationResult; rejections: { spec: string; cause: RejectionCause; diagnostics: string[] }[] } {
  const rejections: { spec: string; cause: RejectionCause; diagnostics: string[] }[] = [];
  for (const spec of specs) {
    const result = generateEncounter(spec, context);
    if (result.ok) return { result, rejections };
    rejections.push({ spec: result.spec, cause: result.cause, diagnostics: result.diagnostics });
  }
  const last = rejections[rejections.length - 1];
  return {
    result: { ok: false, spec: last?.spec ?? "none", cause: last?.cause ?? "insufficient-pool", diagnostics: ["no-alternative-accepted"] },
    rejections,
  };
}
