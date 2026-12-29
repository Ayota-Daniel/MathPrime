import assert from 'node:assert/strict';
import { effectiveConstraints } from '../../src/rogue-v1/r47/answer';
import type { EncounterConstraint } from '../../src/rogue-v1/r47/spec';
import { oracleAccepts } from '../../test/math-oracle';
import { enumerateUniverse, optimum } from '../../test/r47-oracle';
import type { CatalogueRow } from '../../src/rogue-v1/r47/catalogue-types';
import { mathCatalogueGates, mathCataloguePayload } from '../../src/rogue-v1/r48/catalogue-data';
import { mathPoolKey } from '../../src/rogue-v1/r48/catalogue-spec';
import { MATH_BUILDS, mathBuildById } from '../../src/rogue-v1/r48/registry';
import { bossClauses, chapters, encounterVariants, variantKeys, windows } from '../../src/rogue-v1/r48/windows';
import type { BuildChapter, BuildWindow } from '../../src/rogue-v1/r48/windows';

const data = enumerateUniverse();
const seen = new Set<string>();
const reachableBuilds = new Set<string>();
let witnesses = 0;
let originalClauses = 0;
let displayedClauses = 0;
let simplifiedPools = 0;
for (const chapter of Object.keys(chapters) as BuildChapter[]) {
  const available = mathCatalogueGates[chapter];
  assert.ok(available.length >= 3);
  assert.ok(new Set(available.map((id) => mathBuildById.get(id)!.family)).size >= 2);
  for (const id of available) {
    reachableBuilds.add(id);
    const build = mathBuildById.get(id)!;
    assert.ok(build.level <= chapters[chapter].level);
    for (const window of chapters[chapter].phases as readonly BuildWindow[]) {
      for (const variant of variantKeys(window)) {
        const key = mathPoolKey(id, window, variant);
        const encoded = mathCataloguePayload[key];
        if (!encoded) { assert.notEqual(variant, 0, key); continue; }
        assert.ok(!seen.has(key), key);
        seen.add(key);
        const rows: CatalogueRow[] = JSON.parse(encoded);
        assert.ok(rows.length >= 12 && rows.length <= 32, key);
        assert.equal(new Set(rows.map(([target]) => target)).size, rows.length, key);
        assert.ok(new Set(rows.map(([target]) => Math.floor((target - 1) / 30))).size >= 3, key);
        const [min, max] = windows[window];
        const boss = bossClauses(window);
        const extra = encounterVariants[variant].experimental;
        const constraints = [...boss, ...build.clauses, ...extra];
        const origins: EncounterConstraint[] = [
          ...build.clauses.map(rule => ({ source: 'build' as const, buildId: id, rule })),
          ...boss.map(rule => ({ source: 'boss' as const, rule })),
          ...extra.map(rule => ({ source: 'encounter' as const, rule })),
        ];
        const displayed = effectiveConstraints(origins).map(({ rule }) => rule);
        originalClauses += constraints.length;
        displayedClauses += displayed.length;
        const changed = JSON.stringify(origins.map(({ rule }) => rule)) !== JSON.stringify(displayed);
        if (changed) simplifiedPools++;
        for (const [target, expression, count, mulMin, mulMax] of rows) {
          const label = `${key}/${target}`;
          assert.notEqual(target, build.exampleTarget, label);
          assert.equal(oracleAccepts(expression, {
            digits: [3, 5, 7], operators: ['+', '-', '*'], constraints,
            maxOperands: max, magnitude: 500, minTarget: 1, maxTarget: 150,
          }), target, label);
          const oracle = optimum(data, target, constraints, max);
          assert.ok(oracle, label);
          if (changed) assert.deepEqual(optimum(data, target, displayed, max), oracle, label);
          assert.equal(oracle.operands, (expression.length + 1) / 2, label);
          assert.ok(oracle.operands >= min, label);
          assert.equal(oracle.count, BigInt(count), label);
          assert.deepEqual([oracle.mulMin, oracle.mulMax], [mulMin, mulMax], label);
          const relaxedBuild = optimum(data, target, [...boss, ...extra], max)!;
          assert.ok(relaxedBuild.operands < oracle.operands || relaxedBuild.count > oracle.count, label);
          if (variant) {
            const relaxedEncounter = optimum(data, target, [...boss, ...build.clauses], max)!;
            assert.ok(relaxedEncounter.operands < oracle.operands || relaxedEncounter.count > oracle.count, label);
          }
          witnesses++;
        }
      }
    }
  }
}
assert.equal(seen.size, Object.keys(mathCataloguePayload).length);
assert.equal(reachableBuilds.size, MATH_BUILDS.length);
console.log(JSON.stringify({ expressionsEnumerated: data.enumerated, builds: reachableBuilds.size, pools: seen.size, witnesses, originalClauses, displayedClauses, simplifiedPools, discrepancies: 0 }));
