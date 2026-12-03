import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ExpressionSearch, SearchCache } from '../src/math/solver';
import { phaseAt, random } from '../src/rogue-v1/model';
import { rulesContract, R47_RULESET, ROGUE_RULESET } from '../src/rogue-v1/contracts';
import { CatalogueGenerator } from '../src/rogue-v1/r47/catalogue';
import { catalogueKeys, cataloguePayload } from '../src/rogue-v1/r47/catalogue-data';
import type { Catalogue } from '../src/rogue-v1/r47/catalogue-types';
import { candidateBuild, cataloguePhases, encounterKey, mandatoryBossRules, phaseKey } from '../src/rogue-v1/r47/spec';
import { buildRules } from '../src/rogue-v1/cards';
import { inspectPuzzleExpression, puzzleValue } from '../src/rogue-v1/r47/answer';
import { DurableSession, validateRogueSave } from '../src/rogue-v1/saved-session';
import { newRun, recentPuzzles, transition } from '../src/rogue-v1/run';
import { oracleAccepts } from './math-oracle';
import type { Puzzle } from '../src/rogue-v1/model';

const config = rulesContract(R47_RULESET).config;

function assertWitness(puzzle: Puzzle) {
  const proof = puzzle.r47!;
  assert.ok(inspectPuzzleExpression(puzzle.expression, puzzle, 1));
  assert.equal(oracleAccepts(puzzle.expression, {
    digits: puzzle.rules.numbers, operators: puzzle.rules.operations,
    constraints: proof.constraints.map(({ rule }) => rule), maxOperands: proof.maxOperands,
    magnitude: proof.magnitude, minTarget: 1, maxTarget: 150,
  }), puzzle.target);
}

test('R4.7B: all phase/build pools preserve the obligations and contain independently valid witnesses', () => {
  const generator = new CatalogueGenerator();
  const keys = new Set<string>();
  for (const phase of cataloguePhases()) {
    const shard = JSON.parse(cataloguePayload[phaseKey(phase)]) as Catalogue;
    for (const d1 of [0, 1, 2]) for (const d2 of [0, 1, 2]) for (const t3 of [false, true]) {
      const effects = candidateBuild(d1, d2, t3);
      const rules = buildRules(config, effects, phase);
      const key = encounterKey(phase, rules);
      keys.add(key);
      assert.equal(generator.covers(config, effects, phase), true, key);
      const pool = shard[key];
      assert.ok(pool.rows.length >= 2 && pool.rows.length <= 16, key);
      for (let row = 0; row < pool.rows.length; row++) {
        const result = generator.generate(config, effects, phase, (row + 0.5) / pool.rows.length, 0, null);
        assert.ok(result.puzzle, key);
        assertWitness(result.puzzle);
        const proof = result.puzzle.r47!;
        assert.deepEqual(proof.constraints.filter((c) => c.source === 'boss').map((c) => c.rule), mandatoryBossRules(phase));
        assert.deepEqual(proof.constraints.filter((c) => c.source === 'build').map((c) => c.card).sort(),
          effects.map((effect) => effect.id).sort());
      }
    }
  }
  assert.deepEqual([...keys], catalogueKeys);
  assert.ok(generator.diagnostics().peakEstimatedBytes <= generator.diagnostics().limitBytes);
  assert.ok(generator.diagnostics().evictions > 0);
});

test('R4.7B: T3 coexists with a terminal minus and is neither removed nor required to be restrictive', () => {
  const generator = new CatalogueGenerator();
  const phase = phaseAt(5, config);
  const chosen = generator.generate(config, candidateBuild(0, 0, true), phase, 0.5, 0, null);
  assert.equal(chosen.puzzle?.variant, 'structure');
  const puzzle = chosen.puzzle!;
  assert.ok(puzzle.r47!.constraints.some((c) => c.card === 'T3'));
  assert.ok(puzzle.r47!.constraints.some((c) => c.source === 'encounter' && c.rule.type === 'last-operator' && c.rule.operator === '-'));
  assert.ok(puzzle.candidateCount >= 4);
  assert.match(puzzle.expression, /-[357]$/);
  assert.equal(inspectPuzzleExpression('3+3+3+3+3+3+3+3+3', puzzle, 500), null);
});

test('R4.7B: stale reservations are discarded and a technical refusal spends no game resource', () => {
  const phase = phaseAt(16, config);
  const generator = new CatalogueGenerator();
  generator.reserve(config, [], phase, 0.2, 0, null, []);
  const changed = candidateBuild(2, 2, true);
  assert.deepEqual(generator.generate(config, changed, phase, 0.2, 0, null),
    new CatalogueGenerator().generate(config, changed, phase, 0.2, 0, null));
  const run = newRun(42, config);
  const blocked = transition(run, { type: 'start' }, {
    generate: () => ({ puzzle: null, diagnostics: ['search-budget-exhausted'] }), pool: generator.pool.bind(generator),
  });
  assert.equal(blocked.status, 'blocked');
  assert.deepEqual([blocked.seed, blocked.lives, blocked.hints, blocked.score], [run.seed, run.lives, run.hints, run.score]);
});

test('R4.7B: durable replay preserves the exact encounter, hints, three boss refills and victory', () => {
  let now = 0;
  let civil = 100;
  const env = {
    clock: { now: () => now, schedule: () => undefined, cancel: () => {} },
    civilNow: () => civil, newId: () => 'playtest-r47',
  };
  const session = new DurableSession(777, env, () => {}, undefined, R47_RULESET);
  assert.equal(session.checkpoint().puzzle?.proof?.maxOperands, 8);
  session.command('demarrer');
  for (let n = 0; n < 3; n++) session.command('indice');
  const hintMessages = session.checkpoint().revealedHints!;
  assert.equal(new Set(hintMessages).size, 3);
  const witness = session.game.run.current!.expression;
  const fragment = (text: string) => text.split(' : ')[1].slice(0, -1).replace(/×/g, '*').replace(/−/g, '-');
  assert.ok(fragment(hintMessages[2]).startsWith(fragment(hintMessages[1])));
  assert.ok(witness.startsWith(fragment(hintMessages[2])) && witness !== fragment(hintMessages[2]));
  const save = session.capture();
  assert.equal(validateRogueSave(save).status, 'valid');
  const changed = structuredClone(save);
  changed.checkpoint.puzzle!.proof!.magnitude++;
  assert.equal(validateRogueSave(changed).status, 'invalid');
  civil += 1200;
  now += 10;
  const resumed = DurableSession.restore(save, env, () => {});
  assert.equal(resumed.game.run.elapsed, 1.2);
  assert.deepEqual(resumed.checkpoint().revealedHints, hintMessages);
  for (let i = 0; i < 17 && resumed.game.screen !== 'victory'; i++) {
    if (resumed.game.screen === 'preparation') resumed.command('demarrer');
    resumed.command(`soumettre ${resumed.game.run.current!.expression}`);
    resumed.command('suivant');
    if (resumed.game.screen === 'reward') resumed.command('choisir 0');
  }
  assert.equal(resumed.game.run.stage, 16);
  assert.equal(resumed.game.run.officialVictory, true);
  const rewards = resumed.game.run.events.filter(({ type }) => type === 'boss-defeated');
  assert.deepEqual(rewards.map(({ detail }) => (detail as { hintRecharge: number }).hintRecharge), [1, 1, 1]);
  assert.equal(resumed.game.run.hints, 3);
  const postBoss = DurableSession.replay(resumed.capture(), env, () => {});
  postBoss.command('survie');
  assert.equal(postBoss.game.run.hints, 3);
  for (let i = 0; i < 3; i++) {
    postBoss.command('demarrer');
    postBoss.command('soumettre 3');
    postBoss.command('suivant');
  }
  assert.equal(postBoss.game.run.officialVictory, true);
  assert.equal(postBoss.game.run.lives, 0);
  const historical = new DurableSession(777, env, () => {}, 'historic', ROGUE_RULESET);
  assert.ok(!historical.checkpoint().puzzle?.proof);
  assert.equal(validateRogueSave(historical.capture()).status, 'valid');
});

test('R4.7B: prolonged survival rotates families at the bound with bounded shard retention', () => {
  const generator = new CatalogueGenerator();
  let run = { ...newRun(61, config), stage: 16, officialVictory: true, effects: candidateBuild(2, 2, true) };
  let previous: number | null = null;
  const lengths = new Set<number>();
  for (let i = 0; i < 300; i++) {
    run = transition(run, { type: 'start' }, generator);
    const puzzle = run.current!;
    assert.ok(puzzle && puzzle.target !== previous);
    assert.equal(puzzleValue(puzzle.expression, puzzle), puzzle.target);
    assert.equal(puzzle.r47?.maxOperands, 8);
    if (i > 9) lengths.add(puzzle.operands);
    previous = puzzle.target;
    // T3 remains active across this adversarial sweep; its normal expiry is exercised by campaign replay.
    run = { ...transition(run, { type: 'submit', expression: puzzle.expression }, generator), effects: candidateBuild(2, 2, true) };
  }
  assert.deepEqual([...lengths].sort(), [7, 8]);
  assert.ok(generator.diagnostics().peakEstimatedBytes < generator.diagnostics().limitBytes);
  assert.equal(generator.diagnostics().samples, 256);
  const simultaneous = new CatalogueGenerator();
  simultaneous.generate(config, [], phaseAt(1, config), 0.7, 0, null);
  assert.equal(simultaneous.diagnostics().estimatedBytes, generator.diagnostics().estimatedBytes);
  assert.equal(simultaneous.diagnostics().peakEstimatedBytes, generator.diagnostics().peakEstimatedBytes);
  assert.equal(run.stage, 316);
  assert.equal(recentPuzzles(run).length, 6);
  assert.ok(random(run.seed)[0] < 1);
});

test('R4.7B: compiler budget is enforced and included in cached search identity', () => {
  const spec = { digits: [3, 5, 7], operators: ['+' as const], constraints: [{ type: 'last-digit' as const, digit: 3 }],
    maxOperands: 4, magnitude: 500, minTarget: 1, maxTarget: 150 };
  const cache = new SearchCache();
  const search = cache.get(spec, { maxStates: 1000 });
  assert.equal(search.status, 'complete');
  assert.equal(cache.get(spec, { maxStates: 1000, maxAutomatonStates: 1 }).status, 'automaton-budget-exhausted');
  assert.equal(new ExpressionSearch(spec, { maxStates: 1000, maxAutomatonStates: 0 }).status, 'invalid');
});
