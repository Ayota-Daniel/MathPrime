import { readFileSync, writeFileSync } from 'node:fs';
import { canonicalConstraints } from '../src/math/constraints';
import type { Constraint } from '../src/math/constraints';
import { operatorShape, parseExpression, structuralForm } from '../src/math/grammar';
import { solve } from '../src/math/solver';
import type { ExpressionSearch, SearchSpec } from '../src/math/solver';
import type { CatalogueRow } from '../src/rogue-v1/r47/catalogue-types';
import { catalogueKeys, cataloguePayload } from '../src/rogue-v1/r47/catalogue-data';
import { catalogueKeys as keysC, cataloguePayload as payloadC } from '../src/rogue-v1/r47/catalogue-data-c';
import { decodedShardBytes, encodedCatalogueBytes } from '../src/rogue-v1/r47/memory';
import { MATH_BUILDS } from '../src/rogue-v1/r48/registry';
import type { MathBuild } from '../src/rogue-v1/r48/registry';
import { bossClauses, chapters, encounterVariants, variantKeys, windows } from '../src/rogue-v1/r48/windows';
import type { BuildChapter, BuildWindow } from '../src/rogue-v1/r48/windows';
import { MAX_MATH_CATALOGUE_BYTES, mathPoolKey } from '../src/rogue-v1/r48/catalogue-spec';

const budgets = { maxStates: 400_000, maxAutomatonStates: 12_000 };
const metrics = { searches: 0, rejected: 0, maxStates: 0, maxSearchArrays: 0, rows: 0, strategyRows: 0 };
const spec = (constraints: Constraint[], maxOperands: number): SearchSpec => ({
  digits: [3, 5, 7], operators: ['+', '-', '*'], magnitude: 500,
  minTarget: 1, maxTarget: 150, maxOperands, constraints,
});
function search(constraints: Constraint[], maxOperands: number) {
  const result = solve(spec(constraints, maxOperands), budgets);
  metrics.searches++;
  metrics.maxStates = Math.max(metrics.maxStates, result.states);
  metrics.maxSearchArrays = Math.max(metrics.maxSearchArrays, result.arrayBytes);
  if (!['complete', 'contradictory', 'unsatisfiable-within-bound'].includes(result.status))
    throw new Error(`Incomplete proof: ${result.status} ${canonicalConstraints(constraints)}`);
  return result;
}

type Metric = { operands: number; count: bigint; form: string };
const references = new Map<string, Map<number, Metric>>();
function reference(clauses: Constraint[], maximum: number) {
  const key = `${maximum}:${canonicalConstraints(clauses)}`;
  const cached = references.get(key);
  if (cached) return cached;
  const result = search(clauses, maximum);
  const rows = new Map(result.solvedTargets().map(({ target, operands, optimalSequences }) => {
    const witness = result.outcome(target);
    if (witness.kind !== 'solved') throw new Error('Missing optimum');
    return [target, { operands, count: BigInt(optimalSequences), form: structuralForm(parseExpression(witness.witness)!) }];
  }));
  references.set(key, rows);
  return rows;
}

function changesOptimum(before: Metric | undefined, operands: number, count: bigint): before is Metric {
  return Boolean(before && (before.operands < operands || (before.operands === operands && before.count > count)));
}
function changesStrategy(result: ExpressionSearch, target: number, before: Metric, operands: number, count: bigint) {
  if (before.operands < operands) return true;
  if (count > 128n) return false;
  const forms = result.optimalSolutions(target, 129);
  if (!forms?.complete) throw new Error('Incomplete form proof');
  return forms.expressions.every((expression) => structuralForm(parseExpression(expression)!) !== before.form);
}

function compile(build: MathBuild, window: BuildWindow, variant: number) {
  const [minimum, maximum] = windows[window];
  const boss = bossClauses(window);
  const optional = encounterVariants[variant].experimental;
  const base = reference([...boss, ...optional], maximum);
  const withoutVariant = variant ? reference([...boss, ...build.clauses], maximum) : null;
  const result = search([...boss, ...build.clauses, ...optional], maximum);
  const eligible = result.solvedTargets().flatMap(({ target, operands, optimalSequences }) => {
    if (operands < minimum || target === build.exampleTarget) return [];
    const count = BigInt(optimalSequences);
    const before = base.get(target);
    if (!changesOptimum(before, operands, count) ||
      (withoutVariant && !changesOptimum(withoutVariant.get(target), operands, count))) return [];
    const outcome = result.outcome(target);
    if (outcome.kind !== 'solved') throw new Error('Missing optimum');
    const shape = operatorShape(parseExpression(outcome.witness)!);
    return [{ target, shape, outcome, strategic: false, before, count }];
  });
  const bands = new Set(eligible.map(({ target }) => Math.floor((target - 1) / 30)));
  if (eligible.length < 12 || bands.size < 3) return null;
  for (const candidate of eligible) {
    candidate.strategic = changesStrategy(result, candidate.target, candidate.before, candidate.outcome.operands, candidate.count);
  }
  if (!eligible.some(({ strategic }) => strategic)) return null;

  // Sample across target ranks, favouring real strategy changes and less-used operator motifs.
  const limit = Math.min(eligible.length, window[0] === 'S' ? 32 : 20);
  const usedShapes = new Map<string, number>();
  const chosen = Array.from({ length: limit }, (_, index) => {
    const start = Math.floor(index * eligible.length / limit);
    const end = Math.floor((index + 1) * eligible.length / limit);
    const middle = eligible[Math.floor((start + end - 1) / 2)].target;
    const stratum = eligible.slice(start, end).sort((a, b) =>
      Number(b.strategic) - Number(a.strategic) || (usedShapes.get(a.shape) ?? 0) - (usedShapes.get(b.shape) ?? 0) ||
      Math.abs(a.target - middle) - Math.abs(b.target - middle));
    const pick = stratum[0];
    usedShapes.set(pick.shape, (usedShapes.get(pick.shape) ?? 0) + 1);
    return pick;
  });
  if (new Set(chosen.map(({ target }) => Math.floor((target - 1) / 30))).size < 3) {
    // A very small outer band may lose its only member in a quantile. Keep a member of each missing band.
    const missing = [...bands].filter((band) => !chosen.some(({ target }) => Math.floor((target - 1) / 30) === band));
    for (const band of missing) {
      const byBand = (target: number) => Math.floor((target - 1) / 30);
      const replace = chosen.findIndex((row) =>
        chosen.filter(({ target }) => byBand(target) === byBand(row.target)).length > 1);
      chosen[replace] = eligible.find(({ target }) => byBand(target) === band)!;
    }
  }
  const rows: CatalogueRow[] = chosen.sort((a, b) => a.target - b.target).map(({ target, outcome }) => [
    target, outcome.witness, outcome.optimalSequences, ...result.optimalExtremes(target)!.multiplications,
  ]);
  return { rows, strategic: chosen.filter(({ strategic }) => strategic).length };
}

const gates = {} as Record<BuildChapter, string[]>;
const payload: Record<string, string> = {};
for (const chapter of Object.keys(chapters) as BuildChapter[]) {
  const { level, phases } = chapters[chapter];
  gates[chapter] = [];
  for (const build of MATH_BUILDS) {
    if (build.level > level) continue;
    const core = phases.map((window) => compile(build, window, 0));
    if (core.some((entry) => !entry)) { metrics.rejected++; continue; }
    gates[chapter].push(build.id);
    for (const [index, window] of phases.entries()) {
      for (const variant of variantKeys(window)) {
        const compiled = variant === 0 ? core[index] : compile(build, window, variant);
        if (!compiled) { metrics.rejected++; continue; }
        payload[mathPoolKey(build.id, window, variant)] = JSON.stringify(compiled.rows);
        metrics.rows += compiled.rows.length;
        metrics.strategyRows += compiled.strategic;
      }
    }
  }
  if (gates[chapter].length < 3 || new Set(gates[chapter].map((id) => MATH_BUILDS.find((build) => build.id === id)!.family)).size < 2)
    throw new Error(`No viable choices for ${chapter}`);
}
const covered = new Set(Object.values(gates).flat());
if (MATH_BUILDS.some(({ id }) => !covered.has(id))) throw new Error(`Unreachable builds: ${MATH_BUILDS.filter(({id}) => !covered.has(id)).map(({id}) => id)}`);
const historicalBytes = encodedCatalogueBytes(cataloguePayload, catalogueKeys.length) + encodedCatalogueBytes(payloadC, keysC.length);
const encodedBytes = encodedCatalogueBytes(payload, Object.keys(payload).length);
const largestShard = Math.max(...[cataloguePayload, payloadC, payload].flatMap((data) => Object.values(data).map(decodedShardBytes)));
if (historicalBytes + encodedBytes + largestShard > MAX_MATH_CATALOGUE_BYTES) throw new Error(`Catalogue memory: ${historicalBytes + encodedBytes + largestShard}`);
const output = new URL('../src/rogue-v1/r48/catalogue-data.ts', import.meta.url);
const code = '// Generated by scripts/build-r48-catalogue.ts. One lazy shard per certified pool.\n' +
  `export const mathCatalogueGates = ${JSON.stringify(gates, null, 2)};\n` +
  `export const mathCataloguePayload: Record<string, string> = ${JSON.stringify(payload, null, 2)};\n`;
if (process.argv.includes('--check')) {
  if (readFileSync(output, 'utf8') !== code) throw new Error('Catalogue out of date');
} else writeFileSync(output, code);
console.log(JSON.stringify({ ...metrics, builds: covered.size, gates, pools: Object.keys(payload).length,
  encodedBytes, historicalBytes, largestShard }, null, 2));
