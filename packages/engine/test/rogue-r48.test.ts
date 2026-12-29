import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acquire, eligibility, puzzleScore } from '../src/rogue-v1/cards';
import { presentCard } from '../src/rogue-v1/card-presentation';
import { hintGain, hintCapacity } from '../src/rogue-v1/hints';
import { draft, applyOffer } from '../src/rogue-v1/rewards';
import { holds } from './r47-oracle';
import { rulesContract, R48R_RULESET, playtestRuleset } from '../src/rogue-v1/contracts';
import { CatalogueGenerator } from '../src/rogue-v1/r47/catalogue';
import { constraintStatus, effectiveConstraints, inspectPuzzleExpression } from '../src/rogue-v1/r47/answer';
import { R48_CATALOGUE, R48_RULESET, MATH_BUILDS, mathBuildById } from '../src/rogue-v1/r48/registry';
import { certifiedChoices, mathBuildOffers } from '../src/rogue-v1/r48/choices';
import { buildChapter, chapters, isBuildMilestone, windows, buildWindow } from '../src/rogue-v1/r48/windows';
import type { BuildChapter } from '../src/rogue-v1/r48/windows';
import { DurableSession, ROGUE_RULESET, R47C_RULESET, validateRogueSave } from '../src/rogue-v1/saved-session';
import { RogueSaveRepository, r47PlaytestStorage, r48PlaytestStorage } from '../src/rogue-v1/save-repository';
import { phaseAt } from '../src/rogue-v1/model';

function fixture(ruleset = R48_RULESET) {
  let time = 0;
  let timerArms = 0;
  const env = {
    clock: { now: () => time, schedule: () => ++timerArms, cancel: () => {} },
    civilNow: () => 10_000 + time,
    newId: () => 'r48-test',
  };
  const session = new DurableSession(19, env, () => {}, undefined, ruleset);
  return { session, env, advance: (milliseconds: number) => { time += milliseconds; }, timerArms: () => timerArms };
}

test('R4.8B requires an offered contract, with no puzzle or clock while choosing', () => {
  const f = fixture();
  const { session } = f;
  const waiting = session.checkpoint();
  assert.equal(waiting.screen, 'build-choice');
  assert.equal(waiting.puzzle, null);
  assert.equal(waiting.buildOffers?.length, 3);
  assert.equal(f.timerArms(), 0);
  const choice = waiting.buildOffers![0].id;
  for (const command of ['demarrer', 'choisir 1', 'suivant', 'batir UNKNOWN', `batir ${choice} `]) session.command(command);
  f.advance(60_000);
  assert.deepEqual(session.checkpoint(), waiting);
  const stored = session.capture();
  assert.equal(validateRogueSave(stored).status, 'valid');
  const restored = DurableSession.restore(stored, f.env, () => {});
  assert.deepEqual(restored.checkpoint(), waiting);
  restored.command(`batir ${choice}`);
  assert.equal(restored.game.screen, 'preparation');
  assert.equal(restored.checkpoint().configuration.r48?.buildId, choice);
  assert.equal(restored.game.run.elapsed, 0);
  assert.notEqual(restored.checkpoint().puzzle?.target, mathBuildById.get(choice)!.exampleTarget);
  restored.command('demarrer');
  restored.command('indice');
  restored.command('indice');
  restored.command('indice');
  const attempt = restored.game.run.current!;
  assert.ok(inspectPuzzleExpression(attempt.expression, attempt, 500));
  assert.equal(restored.game.run.hints, 0);
  const before = restored.capture();
  f.advance(1_200);
  const playing = DurableSession.restore(before, f.env, () => {});
  assert.deepEqual(playing.checkpoint().revealedHints, before.checkpoint.revealedHints);
  assert.equal(playing.game.run.elapsed, 1.2);
  assert.equal(playing.checkpoint().configuration.r48?.buildId, choice);
  assert.equal(validateRogueSave(playing.capture()).status, 'valid');
});

test('R4.8B keeps contracts through the seven boss phases and renews them at survival milestones', () => {
  const { session } = fixture();
  const gates = [];
  const bosses = [];
  const variants = new Set<string>();
  const activeByAct = new Map<number, string>();
  for (let stage = 0; stage < 38; stage++) {
    const phase = phaseAt(stage, session.game.run.config);
    if (session.game.screen === 'build-choice') {
      gates.push(stage);
      assert.equal(session.game.run.stage, stage);
      const options = session.game.run.buildOffers!;
      assert.equal(options.length, 3);
      assert.ok(new Set(options.map(({ id }) => mathBuildById.get(id)!.family)).size >= 2);
      if (phase.survival >= 4) assert.ok(options.every(({ id }) => !['O7', 'O8'].includes(id)));
      const chosen = options[options.length - 1];
      session.command(`batir ${chosen.id}`);
      activeByAct.set(phase.act, chosen.id);
    }
    assert.equal(session.game.screen, 'preparation');
    const puzzle = session.game.run.current!;
    const active = session.game.run.config.r48!.buildId!;
    assert.equal(active, activeByAct.get(phase.act));
    const build = mathBuildById.get(active)!;
    assert.deepEqual(puzzle.r47!.constraints.filter(({ source }) => source === 'build').map(({ rule }) => rule), build.clauses);
    const [min, max] = windows[buildWindow(phase)];
    assert.ok(puzzle.operands >= min && puzzle.operands <= max);
    if (phase.boss) bosses.push(stage);
    if (phase.survival) variants.add(puzzle.variant);
    session.command('demarrer');
    session.command(`soumettre ${puzzle.expression}`);
    session.command('suivant');
    const screen: string = session.game.screen;
    if (screen === 'reward') {
      assert.ok(session.game.run.offers.every(({ card }) => !['D1', 'D2', 'T3'].includes(card)));
      session.command(session.game.run.offers.length ? 'choisir 1' : 'choisir 0');
    }
    if (screen === 'victory') session.command('survie');
  }
  assert.deepEqual(bosses, [3, 4, 8, 9, 13, 14, 15]);
  assert.deepEqual(gates, [0, 5, 10, 16, 19, 25, 31, 37]);
  assert.ok(session.game.run.officialVictory);
  assert.ok(variants.size >= 2);
  assert.equal(validateRogueSave(session.capture()).status, 'valid');
});

test('all R4.8B transition destinations have runtime pools and deterministic offers', () => {
  const base = rulesContract(R48_RULESET).config;
  const generator = new CatalogueGenerator(() => 0, R48_CATALOGUE);
  for (const previous of [null, ...MATH_BUILDS.map(({id}) => id)]) {
    for (const chapter of Object.keys(chapters) as BuildChapter[]) {
      const all = certifiedChoices(chapter, previous);
      assert.ok(new Set(all.map(({ id }) => mathBuildById.get(id)!.family)).size >= 2);
      for (const seed of [0, 7, 0xffffffff]) {
        const offers = mathBuildOffers(chapter, previous, seed);
        assert.deepEqual(offers, mathBuildOffers(chapter, previous, seed));
        assert.equal(offers.selected.length, 3);
        assert.ok(offers.selected.every((offer) => all.some((item) => item.id === offer.id)));
      }
      for (const { id } of all) for (let stage = 0; stage < 40; stage++) {
        const phase = phaseAt(stage, base);
        if (buildChapter(phase) !== chapter) continue;
        const config = { ...base, r48: { ...base.r48!, buildId: id } };
        assert.ok(generator.generate(config, [], phase, 0.173, 0, null).puzzle, `${id}/${stage}`);
        assert.equal(generator.covers(config, [{ id: 'D1', level: 1, remaining: null, shieldUsed: false }], phase), false);
      }
    }
  }
  assert.ok(isBuildMilestone(phaseAt(19, base)));
  assert.ok(generator.diagnostics().peakEstimatedBytes <= generator.diagnostics().limitBytes);
});

test('R4.8B merges equivalent displayed bounds and keeps the sources of the original clauses', () => {
  const constraints = [
    { source: 'build', buildId: 'CH4', rule: { type: 'count', symbol: 7, min: 2, max: 2 } },
    { source: 'boss', rule: { type: 'count', symbol: 7, min: 1 } },
  ] as const;
  assert.deepEqual(constraintStatus('7+7', [...constraints]), [{ label: 'Contrat + Boss · 7 : exactement 2', satisfied: true }]);
  assert.equal(constraints.length, 2);
});

test('R4.8B, R4.7C and public saves and archives occupy independent stores', async () => {
  const data = new Map<string, unknown>();
  const adapter = {
    storage: {
      get: async <T>(key: string) => (data.get(key) as T | undefined) ?? null,
      set: async <T>(key: string, value: T) => { data.set(key, value); },
      remove: async (key: string) => { data.delete(key); },
    },
    exclusive: <T>(work: () => Promise<T>) => work(),
  };
  const repositories = [new RogueSaveRepository(adapter), new RogueSaveRepository(r47PlaytestStorage(adapter, true)),
    new RogueSaveRepository(r48PlaytestStorage(adapter)),
    new RogueSaveRepository(r48PlaytestStorage(adapter, R48R_RULESET))];
  const rulesets = [ROGUE_RULESET, R47C_RULESET, R48_RULESET, R48R_RULESET];
  for (const [index, repository] of repositories.entries()) {
    assert.equal(await repository.load(), null);
    const { session } = fixture(rulesets[index]);
    const save = session.capture();
    assert.equal(validateRogueSave(save).status, 'valid');
    await repository.write(save);
  }
  assert.equal(data.size, 4);
  for (const [index, repository] of repositories.entries()) assert.equal((await repository.load() as { ruleset: string }).ruleset, rulesets[index]);
});

test('R4.8B-R separates initial hints, storage capacity and the actual T5 gain', () => {
  const { config } = rulesContract(R48R_RULESET);
  assert.equal(playtestRuleset('r4.8b-r'), R48R_RULESET);
  assert.equal(playtestRuleset('r4.8b'), R48_RULESET);
  assert.equal(playtestRuleset(undefined), undefined);
  assert.equal(config.hints, 3);
  assert.equal(hintCapacity(config), 5);
  for (const hints of [0, 1, 2, 3, 4, 5]) {
    const resources = { hints, lives: 3, effects: [] };
    const gain = Math.min(2, 5 - hints);
    assert.equal(hintGain(config, hints), gain);
    if (!gain) {
      assert.deepEqual(eligibility('T5', resources, config), ['hints-full']);
      continue;
    }
    const result = acquire('T5', resources, config);
    assert.equal(result.hints, hints + gain);
    assert.equal(result.effects[0].remaining, 2);
    const card = presentCard('T5', 1, undefined, gain);
    assert.equal(card.advantage, gain === 1 ? '+1 indice immédiatement' : '+2 indices immédiatement');
    assert.equal(card.drawback, '−10 s sur 2 tentatives');
  }
  const generator = new CatalogueGenerator(() => 0, R48_CATALOGUE);
  const run = fixture(R48R_RULESET).session.game.run;
  for (const hints of [3, 4, 5]) {
    const offers = Array.from({ length: 32 }, (_, seed) => draft({ ...run, hints, seed }, false, generator).offers);
    const t5 = offers.flat().find(({ card }) => card === 'T5');
    if (hints === 5) {
      assert.equal(t5, undefined);
    } else {
      assert.equal(t5?.hintGain, 5 - hints);
      assert.equal(applyOffer({ ...run, hints }, t5!).hints, 5);
    }
  }
  for (const index of [1, 2, 3]) {
    const base = puzzleScore(config, [], 3, 0, 1);
    assert.equal(puzzleScore(config, [], 3, index, 1), Math.round(base * (1 - 0.15 * index)));
  }
});

test('both revisions replay paid hints, refused fourth hints and boss recharge independently', () => {
  for (const ruleset of [R48_RULESET, R48R_RULESET]) {
    const { session, env } = fixture(ruleset);
    const revised = ruleset === R48R_RULESET;
    for (let stage = 0; stage < 16; stage++) {
      if (session.game.screen === 'build-choice') {
        const save = session.capture();
        assert.deepEqual(DurableSession.restore(save, env, () => {}).checkpoint(), save.checkpoint);
        session.command(`batir ${session.game.run.buildOffers![0].id}`);
      }
      session.command('demarrer');
      if (stage === 5 && revised) {
        for (let i = 0; i < 3; i++) session.command('indice');
        const before = session.checkpoint();
        assert.equal(before.hints, 2);
        assert.equal(before.revealedHints!.length, 3);
        session.command('indice');
        assert.equal(session.game.run.hints, 2);
        assert.deepEqual(session.checkpoint().revealedHints, before.revealedHints);
        assert.deepEqual(DurableSession.restore(session.capture(), env, () => {}).checkpoint(), session.checkpoint());
      }
      session.command(`soumettre ${session.game.run.current!.expression}`);
      session.command('suivant');
      if (session.game.screen === 'reward') session.command('choisir 0');
    }
    const charges = session.game.run.events.filter(e => e.type === 'boss-defeated')
      .map(e => (e.detail as { hintRecharge: number }).hintRecharge);
    assert.deepEqual(charges, revised ? [2, 2, 1] : [0, 0, 0]);
    const save = session.capture();
    assert.equal(validateRogueSave(save).status, 'valid');
    assert.deepEqual(DurableSession.restore(save, env, () => {}).checkpoint(), save.checkpoint);
    assert.equal(validateRogueSave({ ...save, ruleset: revised ? R48_RULESET : R48R_RULESET }).status, 'invalid');
  }
});

test('bounds, last operator and cyclic alternation preserve the accepted language', () => {
  type Clauses = Parameters<typeof effectiveConstraints>[0];
  const clauses: Clauses = [
    { source: 'build', rule: { type: 'count', symbol: '-', min: 1 } },
    { source: 'boss', rule: { type: 'count', symbol: '-', min: 2 } },
    { source: 'encounter', rule: { type: 'count', symbol: '-', min: 2 } },
    { source: 'boss', rule: { type: 'last-operator', operator: '-' } },
    { source: 'build', rule: { type: 'operator-cycle', pattern: ['+', '-'] } },
    { source: 'encounter', rule: { type: 'no-adjacent-equal-operators' } },
  ];
  const cases: Clauses[] = [clauses, clauses.slice(3).concat(clauses[0]), [
    clauses[3], clauses[5],
    { source: 'build', rule: { type: 'operator-cycle', pattern: ['-', '+', '-'] } },
  ]];
  for (const [index, input] of cases.entries()) {
    const effective = effectiveConstraints(input);
    assert.equal(effective.length, index === 1 ? 2 : 3);
    for (let n = 0; n <= 8; n++) {
      for (let code = 0; code < 3 ** n; code++) {
        const o = Array.from({ length: n }, (_, i) => ['+', '-', '*'][Math.floor(code / 3 ** i) % 3]);
        const expr = { d: Array(n + 1).fill(3), o };
        assert.equal(effective.every(({ rule }) => holds(rule, expr)), input.every(({ rule }) => holds(rule, expr)));
      }
    }
  }
  assert.equal(effectiveConstraints(clauses)[0].origins.length, 3);
});
