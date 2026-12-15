/**
 * R4.7B-R: exhaustive independent audit of every embedded catalogue row.
 * `node --import tsx scripts/review/r47-catalogue-audit.ts [--out file]`
 */
import { writeFileSync } from 'node:fs';
import type { Constraint } from '../../src/math/constraints';
import { DEFAULT_CONFIG } from '../../src/rogue-v1/model';
import type { Puzzle } from '../../src/rogue-v1/model';
import { catalogueHint, fragmentHint } from '../../src/rogue-v1/hints';
import { catalogueKeys, cataloguePayload } from '../../src/rogue-v1/r47/catalogue-data';
import { catalogueIndex, catalogueKeys as keysC, cataloguePayload as payloadC } from '../../src/rogue-v1/r47/catalogue-data-c';
import type { Catalogue, CataloguePool } from '../../src/rogue-v1/r47/catalogue-types';
import { cataloguePhasesC, encounterKeyC, familiesC, R47C_MAX_CANDIDATES } from '../../src/rogue-v1/r47/spec-c';
import {
  buildObligations, candidateBuild, cataloguePhases, catalogueRules, encounterKey, families, mandatoryBossRules,
} from '../../src/rogue-v1/r47/spec';
import type { EncounterConstraint } from '../../src/rogue-v1/r47/spec';
import { DIGITS, OPS, decode, enumerateUniverse, holds, optimum, text } from '../../test/r47-oracle';
import type { Universe } from '../../test/r47-oracle';

const args = process.argv.slice(2);
const revisionC = args.includes('--r4.7c');
const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const started = performance.now();
const u = enumerateUniverse();

function parse(expression: string): { d: number[]; o: string[] } | null {
  if (!/^[357]([-+*][357])*$/.test(expression)) return null;
  return { d: [...expression].filter((_, i) => i % 2 === 0).map(Number), o: [...expression].filter((_, i) => i % 2 === 1) };
}
function value(e: { d: number[]; o: string[] }): { value: number; ok: boolean } {
  const terms = [e.d[0]];
  let ok = Math.abs(e.d[0]) <= 500;
  for (let i = 0; i < e.o.length; i++) {
    if (e.o[i] === '*') terms[terms.length - 1] *= e.d[i + 1];
    else terms.push(e.o[i] === '-' ? -e.d[i + 1] : e.d[i + 1]);
    const completed = terms.slice(0, -1).reduce((a, b) => a + b, 0);
    if (Math.abs(completed) > 500 || Math.abs(terms[terms.length - 1]) > 500) ok = false;
  }
  return { value: terms.reduce((a, b) => a + b, 0), ok };
}
const mul = (e: { o: string[] }) => e.o.filter((x) => x === '*').length;

// Memo: is "≥ n multiplications" implied for every satisfying expression of length L (all targets 1..150)?
const impliedMemo = new Map<string, number>();
function minimumMultiplicationsAtLength(constraints: Constraint[], length: number): number {
  const key = JSON.stringify([constraints, length]);
  const memo = impliedMemo.get(key);
  if (memo !== undefined) return memo;
  let min = Infinity;
  for (let i = 0; i < u.codes.length && min > 0; i++) {
    if (u.lengths[i] !== length) continue;
    const e = decode(u.codes[i], length);
    if (constraints.every((c) => holds(c, e))) min = Math.min(min, mul(e));
  }
  impliedMemo.set(key, min);
  return min;
}

const expected = new Map<string, { phase: ReturnType<typeof cataloguePhases>[number]; rules: ReturnType<typeof catalogueRules> }>();
for (const phase of revisionC ? cataloguePhasesC() : cataloguePhases()) for (const d1 of [0, 1, 2]) for (const d2 of [0, 1, 2]) for (const t3 of [false, true]) {
  const rules = catalogueRules(DEFAULT_CONFIG, candidateBuild(d1, d2, t3), phase);
  expected.set((revisionC ? encounterKeyC : encounterKey)(phase, rules), { phase, rules });
}
const catalogue: Catalogue = revisionC
  ? Object.fromEntries(keysC.map((key) => [key, JSON.parse(payloadC[catalogueIndex[key]]) as CataloguePool]))
  : Object.assign({}, ...Object.values(cataloguePayload).map((s) => JSON.parse(s) as Catalogue));
const failures: string[] = [];
const fail = (message: string) => { if (failures.length < 200) failures.push(message); };
if (expected.size !== (revisionC ? 558 : 450)) fail(`expected-combinations:${expected.size}`);
for (const key of expected.keys()) if (!catalogue[key]) fail(`missing:${key}`);
for (const key of Object.keys(catalogue)) if (!expected.has(key)) fail(`unexpected:${key}`);
if (JSON.stringify([...expected.keys()].sort()) !== JSON.stringify([...(revisionC ? keysC : catalogueKeys)].sort())) fail('catalogueKeys-mismatch');

const stats = { pools: 0, rows: 0, minRows: Infinity, rowsHistogram: {} as Record<number, number>, families: {} as Record<string, number>,
  rawVsEmbedded: [] as [number, number, number][], hint1: {} as Record<string, number>, hint1Redundant: 0, hint1RedundantExamples: [] as string[],
  fragment: { remainingAfter2: [] as number[], remainingAfter3: [] as number[], uniqueAfter3: 0, prefixImpliedByConstraints: 0 },
  targetsBelow50Share: 0, targetMedianEmbedded: [] as number[], targetMedianAdmissibleUnknown: 0 };
let below50 = 0;
for (const [key, { phase, rules }] of expected) {
  const pool = catalogue[key];
  if (!pool) continue;
  stats.pools++;
  stats.rowsHistogram[pool.rows.length] = (stats.rowsHistogram[pool.rows.length] ?? 0) + 1;
  stats.minRows = Math.min(stats.minRows, pool.rows.length);
  stats.families[pool.family] = (stats.families[pool.family] ?? 0) + 1;
  stats.rawVsEmbedded.push([pool.raw, pool.admissible, pool.rows.length]);
  const capacity = revisionC ? R47C_MAX_CANDIDATES : 16;
  if (pool.rows.length !== Math.min(pool.admissible, capacity)) fail(`${key}:wrong-capacity`);
  const family = (revisionC ? familiesC : families)(phase).find((f) => f.name === pool.family);
  if (!family) { fail(`${key}:unknown-family:${pool.family}`); continue; }
  if (JSON.stringify(family.experimental) !== JSON.stringify(pool.experimental)) fail(`${key}:experimental-mismatch`);
  const mandatory = [...buildObligations(rules).map((c) => c.rule), ...mandatoryBossRules(phase)];
  const constraints = [...mandatory, ...pool.experimental];
  const targets = new Set<number>();
  const d2 = mandatory.find((r) => r.type === 'count' && r.symbol === '*' && r.max === rules.maxMultiplications);
  for (const [target, witness, count, mulMin, mulMax] of pool.rows) {
    stats.rows++;
    if (target <= 50) below50++;
    if (targets.has(target)) fail(`${key}:duplicate-target:${target}`);
    targets.add(target);
    const e = parse(witness);
    if (!e) { fail(`${key}/${target}:witness-syntax:${witness}`); continue; }
    const v = value(e);
    if (!v.ok || v.value !== target) fail(`${key}/${target}:witness-value:${witness}=${v.value}`);
    if (!constraints.every((c) => holds(c, e))) fail(`${key}/${target}:witness-constraints:${witness}`);
    if (e.d.length < family.minimum || e.d.length > family.maximum) fail(`${key}/${target}:window:${e.d.length}`);
    const truth = optimum(u, target, constraints);
    if (!truth) { fail(`${key}/${target}:oracle-unsolvable`); continue; }
    if (truth.operands !== e.d.length) fail(`${key}/${target}:not-minimal:${e.d.length}>${truth.operands}`);
    if (truth.count !== BigInt(count)) fail(`${key}/${target}:count:${count}≠${truth.count}`);
    if (truth.mulMin !== mulMin || truth.mulMax !== mulMax) fail(`${key}/${target}:mul:${mulMin}-${mulMax}≠${truth.mulMin}-${truth.mulMax}`);
    if (pool.experimental.length) {
      const base = optimum(u, target, mandatory, family.maximum);
      if (!base || !(base.operands < truth.operands || base.count > truth.count)) fail(`${key}/${target}:family-not-restrictive`);
    }
    if (d2) {
      const without = optimum(u, target, constraints.filter((c) => c !== d2), family.maximum);
      if (!without || truth.operands - without.operands > DEFAULT_CONFIG.maxLengthInflation) fail(`${key}/${target}:d2-inflation`);
    }
    // Hints, evaluated with the production function on a minimal puzzle.
    const proofConstraints: EncounterConstraint[] = constraints.map((rule) => ({ source: 'encounter', rule }));
    const puzzle = { expression: witness, operands: e.d.length, multiplications: mul(e), target,
      r47: { constraints: proofConstraints, multiplications: [mulMin, mulMax], optimalSequences: count } } as unknown as Puzzle;
    if (revisionC) {
      const fragments = [0, 1, 2].map((index) =>
        (fragmentHint(puzzle, index) ?? '').split(' : ')[1]?.replace('…', '').replace(/×/g, '*').replace(/−/g, '-') ?? '');
      const [first, second, full] = fragments;
      if (!first || !second.startsWith(first) || first.length >= second.length ||
        !full.startsWith(second) || second.length >= full.length || full !== witness) {
        fail(`${key}/${target}:fragments:${fragments}`);
      }
      continue;
    }
    const h1 = catalogueHint(puzzle, 0) ?? 'none';
    const kind = h1.startsWith('Tout optimum nécessite') ? 'universal-min' : h1.startsWith('Tout optimum utilise au plus') ? 'universal-max'
      : h1.startsWith('Aucun optimum') ? 'universal-none' : h1.includes('soustraction') ? 'witness-subtractions' : h1.includes('terme') ? 'witness-terms' : h1;
    stats.hint1[kind] = (stats.hint1[kind] ?? 0) + 1;
    const claimed = Number(h1.match(/\d+/)?.[0]);
    if (kind === 'universal-min' && truth.mulMin < claimed) fail(`${key}/${target}:hint1-false:${h1}`);
    if ((kind === 'universal-max' && truth.mulMax > claimed) || (kind === 'universal-none' && truth.mulMax !== 0)) fail(`${key}/${target}:hint1-false:${h1}`);
    if (kind === 'universal-min' && minimumMultiplicationsAtLength(constraints, e.d.length) >= claimed) {
      stats.hint1Redundant++;
      if (stats.hint1RedundantExamples.length < 5) stats.hint1RedundantExamples.push(`${key}/${target}: ${h1} (${pool.experimental.map((c) => c.type).join(',')})`);
    }
    // Fragments: how many optimal sequences remain compatible with each revealed prefix.
    const prefixes = [1, 2].map((i) => (catalogueHint(puzzle, i) ?? '').split(' : ')[1]?.replace('…', '').replace(/×/g, '*').replace(/−/g, '-') ?? '');
    if (prefixes.some((p) => !witness.startsWith(p) || p.length >= witness.length)) fail(`${key}/${target}:fragment:${prefixes}`);
    let after2 = 0, after3 = 0;
    for (let i = u.offsets[target]; i < u.offsets[target + 1]; i++) {
      if (u.lengths[i] !== truth.operands) continue;
      const x = decode(u.codes[i], truth.operands);
      if (!constraints.every((c) => holds(c, x))) continue;
      const t = text(x);
      if (t.startsWith(prefixes[0])) after2++;
      if (t.startsWith(prefixes[1])) after3++;
    }
    stats.fragment.remainingAfter2.push(after2);
    stats.fragment.remainingAfter3.push(after3);
    if (after3 === 1) stats.fragment.uniqueAfter3++;
  }
}
stats.targetsBelow50Share = below50 / stats.rows;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const report = {
  schemaVersion: 1, universe: { enumerated: u.enumerated, inMagnitude: u.inMagnitude, targetRecords: u.codes.length },
  pools: stats.pools, rows: stats.rows, minRows: stats.minRows, rowsHistogram: stats.rowsHistogram, families: stats.families,
  pool: { rawMedian: median(stats.rawVsEmbedded.map((x) => x[0])), admissibleMedian: median(stats.rawVsEmbedded.map((x) => x[1])),
    embeddedMedian: median(stats.rawVsEmbedded.map((x) => x[2])), admissibleBelow16: stats.rawVsEmbedded.filter((x) => x[1] < 16).length },
  targetsAtMost50Share: Number(stats.targetsBelow50Share.toFixed(3)),
  hints: { first: stats.hint1, firstRedundantWithVisibleConstraintsAndLength: stats.hint1Redundant, examples: stats.hint1RedundantExamples,
    remainingOptimaAfterSecond: { median: median(stats.fragment.remainingAfter2) }, remainingOptimaAfterThird: { median: median(stats.fragment.remainingAfter3),
      unique: stats.fragment.uniqueAfter3 } },
  failures, ms: Math.round(performance.now() - started),
};
if (out) writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 1));
if (failures.length) process.exitCode = 1;
