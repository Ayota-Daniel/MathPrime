import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rulesContract } from '../src/rogue-v1/contracts';
import { CatalogueGenerator } from '../src/rogue-v1/r47/catalogue';
import { constraintStatus, inspectPuzzleExpression } from '../src/rogue-v1/r47/answer';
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
    new RogueSaveRepository(r48PlaytestStorage(adapter))];
  const rulesets = [ROGUE_RULESET, R47C_RULESET, R48_RULESET];
  for (const [index, repository] of repositories.entries()) {
    assert.equal(await repository.load(), null);
    const { session } = fixture(rulesets[index]);
    const save = session.capture();
    assert.equal(validateRogueSave(save).status, 'valid');
    await repository.write(save);
  }
  assert.equal(data.size, 3);
  for (const [index, repository] of repositories.entries()) assert.equal((await repository.load() as { ruleset: string }).ruleset, rulesets[index]);
});
