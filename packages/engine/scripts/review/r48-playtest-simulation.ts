import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { rulesContract } from '../../src/rogue-v1/contracts';
import { operatorShape, parseExpression, structuralForm } from '../../src/math/grammar';
import { PlaytestSession } from '../../src/rogue-v1/playtest/session';
import { mathCataloguePayload } from '../../src/rogue-v1/r48/catalogue-data';
import { mathPoolKey } from '../../src/rogue-v1/r48/catalogue-spec';
import { mathBuildById, R48_RULESET } from '../../src/rogue-v1/r48/registry';
import { certifiedChoices } from '../../src/rogue-v1/r48/choices';
import type { MathBuildOffer } from '../../src/rogue-v1/r48/choices';
import { buildChapter, isBuildMilestone, windows, buildWindow, variantKeys } from '../../src/rogue-v1/r48/windows';
import { phaseAt, random } from '../../src/rogue-v1/model';

const ruleset = process.argv[2] ?? R48_RULESET;
const { config, generation } = rulesContract(ruleset);
const exposure = new Map<string, Record<string, { eligible: number; offered: number; keep: number; evolve: number }>>();
let repeatedReplacements = 0;
let replacements = 0;
const clock = { now: () => 0, schedule: () => undefined, cancel: () => {} };
const policies = ['random', 'keep', 'evolve', 'replace'] as const;
type Policy = typeof policies[number];
const distribution = () => ({ encounters: 0, lengths: {} as Record<number, number>,
  targets: new Set<number>(), shapes: new Set<string>(), forms: new Set<string>() });
const prepMs: number[] = [];
const phases = new Map<string, ReturnType<typeof distribution>>();
const offered: Record<string, number> = {};
const chosen: Record<string, number> = {};
const transitions: Record<string, number> = {};
let peakMemory = 0;
let peakRss = 0;
let repeatedTargets = 0;
let repeatedShapes = 0;
let sameFamilyOffers = 0;
let numberOfOffers = 0;
let blocking = 0;
const longRotation = { minBuilds: Infinity, minEncounterVariants: Infinity };
const stats = Object.fromEntries(policies.map((policy) => [policy, {
  campaigns: 0, victories: 0, longSurvivals: 0, buildChanges: 0, encounterVariants: new Set<string>(),
}]));

function choose(offers: MathBuildOffer[], policy: Policy, draw: number) {
  const priority = policy === 'random' ? [] : offers.filter(({ transition }) => transition === policy);
  const options = priority.length ? priority : offers;
  return options[Math.floor(draw * options.length)];
}

for (let index = 0; index < 1100; index++) {
  const policy = policies[index % policies.length];
  const counts = stats[policy];
  const long = index >= 1000;
  const end = long ? 116 : 16;
  counts.campaigns++;
  const seed = Math.imul(index + 11, 0x9e3779b9) >>> 0;
  let choiceSeed = seed ^ 0x517cc1b7;
  let lastBuild: string | null = null;
  let previousOffers: string[] = [];
  const recent: number[] = [];
  const recentShapes: string[] = [];
  const survivalBuilds = new Set<string>();
  const survivalVariants = new Set<string>();
  const session = new PlaytestSession('full', seed, clock, () => {}, generation, config, () => performance.now());
  const command = (text: string) => {
    const before = performance.now();
    session.command(text);
    if (session.screen === 'preparation') prepMs.push(performance.now() - before);
  };
  while (session.run.stage < end) {
    const { run } = session;
    if (session.screen === 'build-choice') {
      const options = run.buildOffers!;
      assert.equal(options.length, 3);
      assert.ok(isBuildMilestone(phaseAt(run.stage, config)));
      const families = new Set(options.map(({ id }) => mathBuildById.get(id)!.family));
      assert.ok(families.size >= 2);
      const [draw, next] = random(choiceSeed >>> 0);
      choiceSeed = next;
      const phase = phaseAt(run.stage, config);
      const window = buildWindow(phase);
      const rotation = policy !== 'keep' && long && phase.survival >= 4 ? options.filter(({ id }) =>
        id !== lastBuild && variantKeys(window).slice(1).some((variant) => mathCataloguePayload[mathPoolKey(id, window, variant)])) : [];
      const chapter = buildChapter(phase);
      const table = exposure.get(chapter) ?? {};
      exposure.set(chapter, table);
      for (const { id } of certifiedChoices(chapter, lastBuild)) {
        const row = table[id] ??= { eligible: 0, offered: 0, keep: 0, evolve: 0 };
        row.eligible++;
        const offer = options.find((option) => option.id === id);
        if (!offer) continue;
        row.offered++;
        if (offer.transition === 'keep') row.keep++;
        if (offer.transition === 'evolve') row.evolve++;
        if (offer.transition === 'replace') {
          replacements++;
          if (previousOffers.includes(id)) repeatedReplacements++;
        }
      }
      previousOffers = options.map(({ id }) => id);
      const pick = choose(rotation.length ? rotation : options, policy, draw);
      numberOfOffers++;
      // Same-family pairs are meaningful for keep/evolve, but are flagged for playtest review.
      if (families.size < options.length) sameFamilyOffers++;
      for (const { id } of options) offered[id] = (offered[id] ?? 0) + 1;
      chosen[pick.id] = (chosen[pick.id] ?? 0) + 1;
      transitions[pick.transition] = (transitions[pick.transition] ?? 0) + 1;
      if (lastBuild && lastBuild !== pick.id) counts.buildChanges++;
      lastBuild = pick.id;
      command(`batir ${pick.id}`);
    } else if (session.screen === 'preparation') {
      const puzzle = run.current!;
      const phase = phaseAt(run.stage, config);
      const [min, max] = windows[buildWindow(phase)];
      assert.ok(puzzle.operands >= min && puzzle.operands <= max);
      const key = buildChapter(phase);
      const summary = phases.get(key) ?? distribution();
      phases.set(key, summary);
      const parsed = parseExpression(puzzle.expression)!;
      const shape = operatorShape(parsed);
      if (recent.includes(puzzle.target)) repeatedTargets++;
      if (recentShapes.includes(shape)) repeatedShapes++;
      recent.push(puzzle.target);
      recentShapes.push(shape);
      if (recent.length > 6) { recent.shift(); recentShapes.shift(); }
      summary.encounters++;
      summary.lengths[puzzle.operands] = (summary.lengths[puzzle.operands] ?? 0) + 1;
      summary.targets.add(puzzle.target);
      summary.shapes.add(shape);
      summary.forms.add(structuralForm(parsed));
      if (phase.survival) {
        counts.encounterVariants.add(puzzle.variant);
        survivalBuilds.add(lastBuild!);
        survivalVariants.add(puzzle.variant);
      }
      command('demarrer');
      if (run.stage % 5 === 0 && session.run.hints > 0) command('indice');
      command(`soumettre ${puzzle.expression}`);
      assert.equal(session.attempts[session.attempts.length - 1].outcome, 'success');
    } else if (session.screen === 'result') command('suivant');
    else if (session.screen === 'reward') command(run.offers.length && index % 2 ? 'choisir 1' : 'choisir 0');
    else if (session.screen === 'victory') command('survie');
    else {
      blocking++;
      break;
    }
  }
  if (session.run.officialVictory) counts.victories++;
  if (long && session.run.stage === end) {
    counts.longSurvivals++;
    longRotation.minBuilds = Math.min(longRotation.minBuilds, survivalBuilds.size);
    longRotation.minEncounterVariants = Math.min(longRotation.minEncounterVariants, survivalVariants.size);
  }
  peakMemory = Math.max(peakMemory, session.diagnostics()?.peakEstimatedBytes ?? 0);
  peakRss = Math.max(peakRss, process.memoryUsage.rss());
}

prepMs.sort((a, b) => a - b);
const percentile = (fraction: number) => prepMs[Math.ceil(fraction * prepMs.length) - 1];
console.log(JSON.stringify({
  campaigns: 1000, longSurvivalCampaigns: 100, survivalEncountersRequired: 100, blocking,
  policies: Object.fromEntries(policies.map((p) => [p, { ...stats[p], encounterVariants: [...stats[p].encounterVariants].sort() }])),
  phases: Object.fromEntries([...phases].map(([key, value]) => [key, { ...value,
    targets: value.targets.size, shapes: value.shapes.size, forms: value.forms.size }])),
  ruleset, exposure: Object.fromEntries(exposure), replacements, repeatedReplacements,
  offered, chosen, transitions, numberOfOffers, offersWithTwoFromSameFamily: sameFamilyOffers, longRotation,
  repeatedTargetsWithinSix: repeatedTargets, repeatedShapesWithinSix: repeatedShapes,
  peakEstimatedCatalogueBytes: peakMemory, peakNodeProcessRssBytes: peakRss,
  preparation: { count: prepMs.length, p50Ms: percentile(.5), p95Ms: percentile(.95), p99Ms: percentile(.99), maxMs: percentile(1) },
}, null, 2));
assert.equal(blocking, 0);
assert.equal(Object.values(stats).reduce((sum, policy) => sum + policy.longSurvivals, 0), 100);
assert.equal(stats.keep.longSurvivals, 25);
assert.equal(repeatedTargets, 0);
