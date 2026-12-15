import assert from 'node:assert/strict';
import { test } from 'node:test';
import { puzzleScore } from '../src/rogue-v1/cards';
import { rulesContract, R47C_RULESET, R47_RULESET } from '../src/rogue-v1/contracts';
import { fragmentHint } from '../src/rogue-v1/hints';
import { phaseAt, random } from '../src/rogue-v1/model';
import { inspectPuzzleExpression, puzzleValue } from '../src/rogue-v1/r47/answer';
import { CatalogueGenerator } from '../src/rogue-v1/r47/catalogue';
import { candidateBuild } from '../src/rogue-v1/r47/spec';
import { R47C_ENGINE } from '../src/rogue-v1/r47/spec-c';
import { newRun, transition } from '../src/rogue-v1/run';
import { DurableSession, validateRogueSave } from '../src/rogue-v1/saved-session';
import { oracleAccepts } from './math-oracle';

const config = rulesContract(R47C_RULESET).config;

test('R4.7C: nine operands can score under the old star rules without redefining the eight-operand proof', () => {
  const generator = new CatalogueGenerator();
  const historic = rulesContract(R47_RULESET).config;
  const puzzle = generator.generate(historic, [], phaseAt(16, historic), random(123)[0], 0, null).puzzle!;
  const expression = '5*7+7-3+7*7-5+5-5';
  assert.equal(puzzle.target, 83);
  assert.equal(puzzle.operands, 7);
  assert.equal(inspectPuzzleExpression(expression, puzzle, 500), null);
  const modern = { ...puzzle, r47: { ...puzzle.r47!, engine: R47C_ENGINE } };
  assert.equal(puzzleValue(expression, modern), 83);
  assert.equal(inspectPuzzleExpression(expression, modern, 500)?.operands, 9);
  const run = { ...newRun(123, config), status: 'playing' as const, stage: 16, current: modern };
  const submitted = transition(run, { type: 'submit', expression }, generator);
  assert.equal(submitted.lives, run.lives);
  assert.equal(submitted.score, puzzleScore(config, [], 1, 0, 5));
  const precision = transition({ ...run, current: { ...modern, minimumStars: 2 } }, { type: 'submit', expression }, generator);
  assert.equal(precision.lives, run.lives - 1);
  const exceedsLimit = transition(run, { type: 'submit', expression: expression + '+3-3'.repeat(34) }, generator);
  assert.deepEqual(exceedsLimit, run);
  assert.equal(modern.r47.maxOperands, 8);
});

test('R4.7C: progressive fragments use one optimum, disclose it once and survive process restart with their cost', () => {
  let civil = 100;
  const clock = { now: () => 0, schedule: () => undefined, cancel: () => {} };
  const env = { clock, civilNow: () => civil, newId: () => 'r47c-hints' };
  const game = new DurableSession(777, env, () => {}, undefined, R47C_RULESET);
  game.command('demarrer');
  for (let i = 0; i < 3; i++) game.command('indice');
  const puzzle = game.game.run.current!;
  const hints = game.checkpoint().revealedHints!;
  const [first, second, full] = hints.map((hint) => hint.split(' : ')[1].replace('…', '').replace(/×/g, '*').replace(/−/g, '-'));
  assert.ok(first.length < second.length && second.length < full.length);
  assert.ok(second.startsWith(first) && full.startsWith(second));
  assert.equal(full, puzzle.expression);
  assert.equal(fragmentHint({ ...puzzle, expression: '5', operands: 1 }, 1), null);
  const twoOperands = { ...puzzle, expression: '5+7', operands: 2 };
  assert.equal(fragmentHint(twoOperands, 1), 'Solution optimale : 5+7');
  assert.equal(fragmentHint(twoOperands, 2), null);
  const before = game.capture();
  assert.equal(validateRogueSave(before).status, 'valid');
  civil += 1200;
  const restored = DurableSession.restore(before, env, () => {});
  assert.deepEqual(restored.checkpoint().revealedHints, hints);
  assert.equal(restored.game.run.elapsed, 1.2);
  assert.equal(restored.game.run.hints, 0);
  restored.command('soumettre ' + '3+'.repeat(100) + '3');
  assert.equal(restored.game.screen, 'playing');
  assert.equal(restored.game.run.lives, 3);
  assert.match(restored.game.message, /trop longue/);
  assert.equal(validateRogueSave(restored.capture()).status, 'valid');
  restored.command('soumettre ' + full);
  assert.equal(restored.game.attempts[0].stars, 3);
  assert.equal(restored.game.run.score, puzzleScore(config, [], 3, 3, 1));
});

test('R4.7C: combined obligations, boss refills and victory persist through long survival and replay', () => {
  const env = {
    clock: { now: () => 0, schedule: () => undefined, cancel: () => {} },
    civilNow: () => 100, newId: () => 'r47c-victory',
  };
  const session = new DurableSession(514136, env, () => {}, undefined, R47C_RULESET);
  for (let stage = 0; stage < 16; stage++) {
    assert.equal(session.game.screen, 'preparation');
    session.command('demarrer');
    if ([0, 5, 10].includes(stage)) session.command('indice');
    session.command('soumettre ' + session.game.run.current!.expression);
    session.command('suivant');
    if (session.game.screen === 'reward') session.command('choisir 1');
  }
  assert.equal(session.game.run.officialVictory, true);
  const charges = session.game.run.events.filter((event) => event.type === 'boss-defeated');
  assert.deepEqual(charges.map(({ detail }) => (detail as { hintRecharge: number }).hintRecharge), [1, 1, 1]);
  const restored = DurableSession.replay(session.capture(), env, () => {});
  restored.command('survie');
  for (let i = 0; i < 3; i++) {
    restored.command('demarrer');
    restored.command('soumettre 3');
    restored.command('suivant');
  }
  assert.equal(restored.game.run.officialVictory, true);
  assert.equal(restored.game.screen, 'ended');
  const generator = new CatalogueGenerator();
  const effects = candidateBuild(2, 2, true);
  const names = new Set<string>();
  for (let stage = 16; stage < 64; stage++) {
    const phase = phaseAt(stage, config);
    const puzzle = generator.generate(config, effects, phase, 0.317, 0, null).puzzle!;
    const proof = puzzle.r47!;
    names.add(puzzle.variant);
    assert.deepEqual(proof.constraints.filter(({ source }) => source === 'build').map(({ card }) => card).sort(), ['D1', 'D2', 'T3']);
    assert.equal(oracleAccepts(puzzle.expression, {
      digits: puzzle.rules.numbers, operators: puzzle.rules.operations, constraints: proof.constraints.map(({ rule }) => rule),
      maxOperands: proof.maxOperands, magnitude: proof.magnitude, minTarget: 1, maxTarget: 150,
    }), puzzle.target);
  }
  assert.ok(names.size >= 3);
  assert.ok(generator.diagnostics().peakEstimatedBytes <= generator.diagnostics().limitBytes);
});
