import { readFileSync, writeFileSync } from 'node:fs';
import { canonicalConstraints } from '../src/math/constraints';
import type { Constraint } from '../src/math/constraints';
import { operatorShape, parseExpression } from '../src/math/grammar';
import { solve } from '../src/math/solver';
import type { ExpressionSearch, OptimalCount, SearchSpec } from '../src/math/solver';
import { DEFAULT_CONFIG } from '../src/rogue-v1/model';
import type { Phase, Rules } from '../src/rogue-v1/model';
import type { Catalogue, CataloguePool, CatalogueRow } from '../src/rogue-v1/r47/catalogue-types';
import { decodedShardBytes, encodedCatalogueBytes, MAX_ESTIMATED_BYTES } from '../src/rogue-v1/r47/memory';
import { catalogueKeys as historicalKeys, cataloguePayload as historicalPayload } from '../src/rogue-v1/r47/catalogue-data';
import { cataloguePhasesC, encounterKeyC, familiesC, R47C_MAX_CANDIDATES } from '../src/rogue-v1/r47/spec-c';
import {
  buildObligations, candidateBuild, cataloguePhases, catalogueRules, encounterKey, families, mandatoryBossRules,
  R47_MAX_CANDIDATES, R47_MAX_CATALOGUE_BYTES, R47_SEARCH,
} from '../src/rogue-v1/r47/spec';

const option = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
// Review option: compile another capacity into another file. The shipped catalogue keeps R47_MAX_CANDIDATES.
const revisionC = process.argv.includes('--r4.7c');
const shippedCapacity = revisionC ? R47C_MAX_CANDIDATES : R47_MAX_CANDIDATES;
const capacity = Number(option('capacity') ?? shippedCapacity);
if (!Number.isInteger(capacity) || capacity < 2 || capacity > 150) throw new Error('invalid-capacity');
if (capacity !== shippedCapacity && !option('output')) throw new Error('alternate-capacity-requires-output');
const outputName = revisionC ? 'catalogue-data-c.ts' : 'catalogue-data.ts';
const output = option('output') ? new URL(option('output')!, `file://${process.cwd()}/`) : new URL(`../src/rogue-v1/r47/${outputName}`, import.meta.url);
const byteLimit = capacity === shippedCapacity ? R47_MAX_CATALOGUE_BYTES : Infinity;
const keyFor = revisionC ? encounterKeyC : encounterKey;
const budget = { maxStates: 160_000, maxAutomatonStates: 12_000 };
const summaryLimit = 64;
const attemptsLimit = 4;
type Minimum = { operands: number; optimalSequences: OptimalCount };
const summaries = new Map<string, Map<number, Minimum>>();
const metrics = { attempts: 0, searches: 0, maximumStates: 0, largestSearchArrays: 0, maximumSearchMs: 0, refusals: {} as Record<string, number> };
const started = performance.now();

function runSearch(spec: SearchSpec): ExpressionSearch {
  if (metrics.searches >= 6000 || performance.now() - started > 180_000) throw new Error('catalogue-cumulative-budget');
  const start = performance.now();
  // The compiler is a build tool. Deadline polling limits even a small but unusually expensive spec.
  const search = solve(spec, { ...budget, shouldCancel: () => performance.now() - start > 1000 });
  // A deadline depends on the machine. It must stop the build, never select another family:
  // only the deterministic state and automaton budgets may reject a family.
  if (search.status === 'cancelled') throw new Error(`catalogue-search-deadline:${JSON.stringify(spec.constraints)}`);
  metrics.searches++;
  metrics.maximumStates = Math.max(metrics.maximumStates, search.states);
  metrics.largestSearchArrays = Math.max(metrics.largestSearchArrays, search.arrayBytes);
  metrics.maximumSearchMs = Math.max(metrics.maximumSearchMs, performance.now() - start);
  return search;
}

function summary(spec: SearchSpec): Map<number, Minimum> | null {
  const key = `${spec.maxOperands}:${canonicalConstraints(spec.constraints)}`;
  const cached = summaries.get(key);
  if (cached) return cached;
  const search = runSearch(spec);
  if (search.status !== 'complete') return null;
  const targets = new Map(search.solvedTargets().map(({ target, operands, optimalSequences }) => [target, { operands, optimalSequences }]));
  if (summaries.size >= summaryLimit) summaries.delete(summaries.keys().next().value!);
  summaries.set(key, targets);
  return targets;
}

function selectRows(search: ExpressionSearch, candidates: number[]): CatalogueRow[] {
  if (revisionC) return stratifiedRows(search, candidates);
  const groups = new Map<string, { target: number; witness: string; count: OptimalCount }[]>();
  for (const target of candidates) {
    const result = search.outcome(target);
    if (result.kind !== 'solved') throw new Error('proof-missing');
    const key = `${result.operands}:${operatorShape(parseExpression(result.witness)!)}`;
    const group = groups.get(key) ?? [];
    group.push({ target, witness: result.witness, count: result.optimalSequences });
    groups.set(key, group);
  }
  const rows: CatalogueRow[] = [];
  for (let batch = 0; rows.length < Math.min(capacity, candidates.length); batch++) {
    for (const group of groups.values()) {
      const candidate = group[batch];
      if (!candidate) continue;
      const { target, witness, count } = candidate;
      const { multiplications } = search.optimalExtremes(target)!;
      rows.push([target, witness, count, ...multiplications]);
      if (rows.length === capacity) break;
    }
  }
  return rows;
}

function stratifiedRows(search: ExpressionSearch, candidates: number[]): CatalogueRow[] {
  const rows = [...candidates].sort((a, b) => a - b).map((target) => {
    const result = search.outcome(target);
    if (result.kind !== 'solved') throw new Error('proof-missing');
    return { target, result, form: operatorShape(parseExpression(result.witness)!) };
  });
  const seen = new Map<string, number>();
  const count = Math.min(capacity, rows.length);
  return Array.from({ length: count }, (_, index) => {
    const start = Math.floor(index * rows.length / count);
    const end = Math.floor((index + 1) * rows.length / count);
    const center = rows[Math.floor((start + end - 1) / 2)].target;
    const stratum = rows.slice(start, end).sort((a, b) =>
      (seen.get(a.form) ?? 0) - (seen.get(b.form) ?? 0) ||
      Math.abs(a.target - center) - Math.abs(b.target - center));
    const { target, result, form } = stratum[0];
    seen.set(form, (seen.get(form) ?? 0) + 1);
    return [target, result.witness, result.optimalSequences, ...search.optimalExtremes(target)!.multiplications];
  });
}

function compilePool(phase: Phase, rules: Rules, verifyReserve = false): CataloguePool {
  const mandatory = [...buildObligations(rules).map(({ rule }) => rule), ...mandatoryBossRules(phase)];
  const rejected: string[] = [];
  const options = revisionC ? familiesC(phase) : families(phase);
  const choices = verifyReserve ? options.slice(-1) : options;
  if (choices.length > attemptsLimit) throw new Error('catalogue-attempt-limit');
  for (const family of choices) {
    metrics.attempts++;
    const fail = (reason: string): void => {
      rejected.push(`${family.name}:${reason}`);
      metrics.refusals[reason] = (metrics.refusals[reason] ?? 0) + 1;
    };
    const spec = {
      digits: rules.numbers, operators: rules.operations, constraints: [...mandatory, ...family.experimental],
      maxOperands: family.maximum, magnitude: R47_SEARCH.magnitude, minTarget: 1, maxTarget: R47_SEARCH.maxTarget,
    };
    const baseline = family.experimental.length ? summary({ ...spec, constraints: mandatory }) : null;
    if (family.experimental.length && !baseline) { fail('impact-non-prouvé'); continue; }
    const unconstrainedD2 = rules.maxMultiplications === null ? null : summary({
      ...spec, constraints: spec.constraints.filter((rule: Constraint) => rule !== mandatory.find((r) => r.type === 'count' && r.symbol === '*' && r.max === rules.maxMultiplications)),
    });
    if (rules.maxMultiplications !== null && !unconstrainedD2) { fail('budget-D2-non-prouvé'); continue; }
    const search = runSearch(spec);
    if (search.status !== 'complete') { fail(search.status); continue; }
    const inWindow = search.solvedTargets().filter(({ operands }) => operands >= family.minimum);
    const candidates = inWindow.filter(({ target, operands, optimalSequences }) => {
      const before = baseline?.get(target);
      const withoutD2 = unconstrainedD2?.get(target);
      return (!baseline || (before && (before.operands < operands || BigInt(before.optimalSequences) > BigInt(optimalSequences))))
        && (!unconstrainedD2 || (withoutD2 && operands - withoutD2.operands <= DEFAULT_CONFIG.maxLengthInflation));
    });
    const d2Meaningful = candidates.filter(({ target, operands, optimalSequences }) => {
      const before = unconstrainedD2?.get(target);
      return before && (before.operands < operands || BigInt(before.optimalSequences) > BigInt(optimalSequences));
    });
    const minimumPool = family.name === 'secours compatible' ? 2 : revisionC && family.experimental.length ? 8 : 4;
    if (candidates.length < minimumPool) { fail(`pool-${candidates.length}`); continue; }
    const eligible = d2Meaningful.length >= (revisionC ? 16 : minimumPool) ? d2Meaningful : candidates;
    return {
      family: family.name, experimental: family.experimental, rows: selectRows(search, eligible.map(({ target }) => target)),
      raw: inWindow.length, admissible: eligible.length, states: search.states, rejected,
    };
  }
  throw new Error(`aucun-secours:${keyFor(phase, rules)}:${rejected.join(',')}`);
}

const catalogue: Catalogue = {};
const verifyReserve = process.argv.includes('--verify-fallback');
let certifiedFallbacks = 0;
for (const phase of revisionC ? cataloguePhasesC() : cataloguePhases()) {
  for (const d1 of [0, 1, 2]) for (const d2 of [0, 1, 2]) for (const t3 of [false, true]) {
    const rules = catalogueRules(DEFAULT_CONFIG, candidateBuild(d1, d2, t3), phase);
    const key = keyFor(phase, rules);
    if (catalogue[key]) continue;
    catalogue[key] = compilePool(phase, rules);
    if (verifyReserve) {
      compilePool(phase, rules, true);
      certifiedFallbacks++;
    }
  }
}
const shards: Record<string, string> = {};
const poolIndex: Record<string, string> = {};
if (revisionC) {
  const known = new Map<string, string>();
  for (const [key, pool] of Object.entries(catalogue)) {
    const raw = JSON.stringify(pool);
    let shard = known.get(raw);
    if (shard === undefined) {
      shard = String(known.size);
      known.set(raw, shard);
      shards[shard] = raw;
    }
    poolIndex[key] = shard;
  }
} else {
  const phases: Record<string, Catalogue> = {};
  for (const [key, pool] of Object.entries(catalogue)) (phases[key.split(':')[0]] ??= {})[key] = pool;
  for (const [phase, pools] of Object.entries(phases)) shards[phase] = JSON.stringify(pools);
}
const payload = shards;
const bytes = Object.values(payload).reduce((sum, shard) => sum + Buffer.byteLength(shard), 0);
if (bytes > byteLimit) throw new Error(`catalogue-memory-limit:${bytes}`);
// The runtime refuses to decode a shard beyond its own estimate: check the same model here.
const retainedBytes = encodedCatalogueBytes(payload, Object.keys(catalogue).length) +
  (revisionC ? encodedCatalogueBytes(historicalPayload, historicalKeys.length) : 0);
const runtimeBytes = retainedBytes + Math.max(...Object.values(payload).map(decodedShardBytes),
  ...(revisionC ? Object.values(historicalPayload).map(decodedShardBytes) : []));
if (capacity === shippedCapacity && runtimeBytes > MAX_ESTIMATED_BYTES) throw new Error(`catalogue-runtime-memory-limit:${runtimeBytes}`);
const index = revisionC
  ? `export const catalogueIndex: Record<string, string> = ${JSON.stringify(poolIndex)};\nexport const catalogueKeys: readonly string[] = Object.keys(catalogueIndex);\n`
  : `export const catalogueKeys: readonly string[] = ${JSON.stringify(Object.keys(catalogue))};\n`;
const file = `// Generated by scripts/build-r47-catalogue.ts. One lazy shard per ${revisionC ? 'distinct pool' : 'phase'}.\nexport const cataloguePayload: Record<string, string> = ${JSON.stringify(payload, null, 2)};\n${index}`;
if (process.argv.includes('--check')) {
  if (readFileSync(output, 'utf8') !== file) throw new Error('catalogue-out-of-date');
} else writeFileSync(output, file);
const report = { capacity, runtimeBytes, runtimeLoadable: runtimeBytes <= MAX_ESTIMATED_BYTES, pools: Object.keys(catalogue).length, certifiedFallbacks, bytes, ...metrics,
  buildMs: performance.now() - started, maxRssKiB: process.resourceUsage().maxRSS };
const reportPath = process.argv.find((arg) => arg.startsWith('--report='))?.slice(9);
if (reportPath) writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report));
