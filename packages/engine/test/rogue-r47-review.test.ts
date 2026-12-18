/**
 * R4.7B-R independent review: non-regression tests that do not rely on the
 * solver that compiled the catalogue.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { rulesContract, R47_RULESET } from '../src/rogue-v1/contracts';
import { catalogueHint } from '../src/rogue-v1/hints';
import { CatalogueGenerator } from '../src/rogue-v1/r47/catalogue';
import { catalogueKeys, cataloguePayload } from '../src/rogue-v1/r47/catalogue-data';
import { decodedShardBytes, encodedCatalogueBytes, MAX_ESTIMATED_BYTES } from '../src/rogue-v1/r47/memory';
import { candidateBuild, cataloguePhases, families } from '../src/rogue-v1/r47/spec';
import type { Puzzle } from '../src/rogue-v1/model';
import { enumerateUniverse, holds, optimum } from './r47-oracle';

const config = rulesContract(R47_RULESET).config;
const BUILDS: [number, number, boolean][] = [[0, 0, false], [1, 0, true], [0, 2, false], [2, 1, false], [2, 2, true]];

test('R4.7B-R: a stratified sample of catalogue rows matches an independent exhaustive oracle', () => {
  const generator = new CatalogueGenerator();
  const sample: Puzzle[] = [];
  for (const phase of cataloguePhases()) for (const [d1, d2, t3] of BUILDS) {
    const effects = candidateBuild(d1, d2, t3);
    const pool = generator.pool(config, effects, phase);
    const n = pool.candidates.length;
    for (const index of new Set([0, Math.floor(n / 2), n - 1])) {
      const puzzle = generator.generate(config, effects, phase, (index + 0.5) / n, 0, null).puzzle!;
      assert.equal(puzzle.target, pool.candidates[index].target);
      sample.push(puzzle);
    }
  }
  const families_ = new Set(sample.map((p) => p.variant));
  assert.ok(families_.size >= 5, [...families_].join());
  const universe = enumerateUniverse(500, 150, new Set(sample.map((p) => p.target)));
  for (const puzzle of sample) {
    const proof = puzzle.r47!;
    const constraints = proof.constraints.map(({ rule }) => rule);
    const label = `${proof.key} ${puzzle.expression}`;
    const truth = optimum(universe, puzzle.target, constraints, proof.maxOperands);
    assert.ok(truth, label);
    assert.equal(puzzle.operands, truth.operands, `minimality ${label}`);
    assert.equal(BigInt(proof.optimalSequences), truth.count, `count ${label}`);
    assert.deepEqual(proof.multiplications, [truth.mulMin, truth.mulMax], `× extremes ${label}`);
    const digits = puzzle.expression.split(/[-+*]/).map(Number);
    const operators = puzzle.expression.replace(/\d/g, '').split('');
    assert.ok(constraints.every((c) => holds(c, { d: digits, o: operators })), `witness ${label}`);
    const hint = catalogueHint(puzzle, 0)!;
    const claimed = Number(hint.match(/\d+/)?.[0]);
    if (hint.startsWith('Tout optimum nécessite')) assert.ok(truth.mulMin >= claimed, hint);
    if (hint.startsWith('Tout optimum utilise au plus')) assert.ok(truth.mulMax <= claimed, hint);
    if (hint.startsWith('Aucun optimum')) assert.equal(truth.mulMax, 0, hint);
  }
  assert.ok(sample.length >= 300, `${sample.length}`);
});

test('R4.7B-R: a machine-dependent deadline stops the catalogue build instead of changing a family', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const data = new URL('../src/rogue-v1/r47/catalogue-data.ts', import.meta.url);
  const before = readFileSync(data, 'utf8');
  // One 1.5 s stall during a search used to reject that family silently (e.g. 1b1:0:1:0 became the fallback window).
  const result = spawnSync(process.execPath, ['--import', './test/fixtures/stall-clock.mjs', '--import', 'tsx',
    'scripts/build-r47-catalogue.ts', '--check'], { cwd: root, env: { ...process.env, STALL_AT: '700' }, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /catalogue-search-deadline/);
  assert.equal(readFileSync(data, 'utf8'), before);
});

test('R4.7B-R: every shard fits the runtime memory model used by the compiler', () => {
  const encoded = encodedCatalogueBytes(cataloguePayload, catalogueKeys.length);
  for (const [key, shard] of Object.entries(cataloguePayload))
    assert.ok(encoded + decodedShardBytes(shard) <= MAX_ESTIMATED_BYTES, key);
  // The catalogue families keep their declared windows.
  for (const phase of cataloguePhases()) for (const family of families(phase)) assert.ok(family.minimum <= family.maximum);
});
