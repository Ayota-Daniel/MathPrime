import { writeFileSync } from 'node:fs';
import { stats } from '../src/math/benchmark';
import { operatorShape, parseExpression, structuralForm } from '../src/math/grammar';
import { solve } from '../src/math/solver';
import { phaseAt } from '../src/rogue-v1/model';
import type { Puzzle, Run } from '../src/rogue-v1/model';
import { rulesContract, R47_RULESET, ROGUE_RULESET } from '../src/rogue-v1/contracts';
import { simulate } from '../src/rogue-v1/simulator';
import { CatalogueGenerator } from '../src/rogue-v1/r47/catalogue';
import { candidateBuild } from '../src/rogue-v1/r47/spec';
import { newRun, transition } from '../src/rogue-v1/run';

const output = process.argv[2];
if (!output) throw new Error('Provide an output JSON filename');
const seed = 42, runs = 100, survivalPuzzles = 24;
const variants = [
  { id: 'A', profile: 'r4.2', recharge: false, progressive: false },
  { id: 'B', profile: 'r4.7', recharge: false, progressive: false },
  { id: 'C', profile: 'r4.7', recharge: true, progressive: false },
  { id: 'D', profile: 'r4.7', recharge: true, progressive: true },
] as const;

function collect(runs: Run[]) {
  const phases = new Map<string, { puzzles: Puzzle[]; shapes: Set<string>; forms: Set<string>; repeats: number;
    provenance: Record<string, number>; families: Record<string, number>; }>();
  const hints = { requested: 0, served: 0, servedSurvival: 0, refills: 0, fullAfterBoss: 0, survivalEntryEmpty: 0 };
  const lifeStocks: number[] = [], hintStocks: number[] = [];
  const refusals: Record<string, number> = {};
  for (const run of runs) {
    const recent: number[] = [];
    let enteredSurvival = false;
    lifeStocks.push(run.lives);
    hintStocks.push(run.hints);
    for (const event of run.events) {
      if (event.type === 'hint-demand') hints.requested += Number(event.detail);
      if (event.type === 'hint') { hints.served++; if (event.stage >= 16) hints.servedSurvival++; }
      if (event.type === 'boss-defeated') {
        const refill = (event.detail as { hintRecharge?: number }).hintRecharge;
        if (refill !== undefined) { hints.refills += refill; if (refill === 0) hints.fullAfterBoss++; }
      }
      if (event.type !== 'puzzle') continue;
      const p = event.detail as Puzzle & { hints: number };
      const phase = phaseAt(event.stage, run.config);
      const name = phase.survival ? (phase.survival <= 3 ? 'survie 1–3' : phase.survival <= 9 ? 'survie 4–9' : 'survie 10+') : `acte ${phase.act}`;
      const data = phases.get(name) ?? { puzzles: [], shapes: new Set<string>(), forms: new Set<string>(), repeats: 0, provenance: {}, families: {} };
      if (phase.survival && !enteredSurvival) {
        enteredSurvival = true;
        if (p.hints === 0) hints.survivalEntryEmpty++;
      }
      const expression = parseExpression(p.expression)!;
      data.puzzles.push(p);
      data.shapes.add(operatorShape(expression));
      data.forms.add(structuralForm(expression));
      data.families[p.variant] = (data.families[p.variant] ?? 0) + 1;
      for (const constraint of p.r47?.constraints ?? []) data.provenance[constraint.source] = (data.provenance[constraint.source] ?? 0) + 1;
      if (recent.includes(p.target)) data.repeats++;
      recent.push(p.target);
      if (recent.length > 6) recent.shift();
      for (const reason of p.generation?.notes ?? []) refusals[reason] = (refusals[reason] ?? 0) + 1;
      phases.set(name, data);
    }
  }
  return { hints, lifeStocks: stats(lifeStocks), hintStocks: stats(hintStocks), relaxations: refusals, phases: [...phases].map(([phase, data]) => ({
    phase, attempts: data.puzzles.length, operands: stats(data.puzzles.map((p) => p.operands)), lengths: Object.fromEntries(
      [3, 4, 5, 6, 7, 8].map((n) => [n, data.puzzles.filter((p) => p.operands === n).length])),
    shapes: data.shapes.size, witnessForms: data.forms.size, targetRepeatsWithin6: data.repeats,
    counts: data.puzzles[0]?.r47 ? stats(data.puzzles.map((p) => Number(p.r47!.optimalSequences))) : null,
    rawPool: stats(data.puzzles.map((p) => p.generation?.rawCandidates ?? p.candidateCount)),
    selectedPool: stats(data.puzzles.map((p) => p.generation?.selectedCandidates ?? p.candidateCount)),
    seconds: stats(data.puzzles.map((p) => p.seconds)), provenance: data.provenance, families: data.families,
  })) };
}

const results = [];
for (const variant of variants) for (const policy of ['prudent', 'equilibre', 'temeraire'] as const) {
  const contract = rulesContract(variant.id === 'A' ? ROGUE_RULESET : R47_RULESET);
  if (contract.config.r47) {
    contract.config.r47.bossHintRecharge = variant.recharge;
    contract.config.r47.progressiveHints = variant.progressive;
  }
  const started = performance.now();
  const result = simulate({ seed, runs, survivalPuzzles, generationProfile: variant.profile, config: contract.config, policy, varyHintDepth: true });
  results.push({ variant, policy, elapsedMs: performance.now() - started, summary: result.summary,
    generation: result.generator, runtime: result.runtime, refusals: result.diagnostics.refusals.length, ...collect(result.runs) });
}
const contract = rulesContract(R47_RULESET);
const corpus = new CatalogueGenerator(() => performance.now());
const profiles = [];
for (const stage of [1, 5, 7, 10, 15, 16, 20, 25, 27]) {
  for (const effects of [[], candidateBuild(2, 2, true)]) {
    const puzzle = corpus.generate(contract.config, effects, phaseAt(stage, contract.config), 0.417, 0, null).puzzle!;
    const proof = puzzle.r47!;
    const search = solve({ digits: puzzle.rules.numbers, operators: puzzle.rules.operations, constraints: proof.constraints.map((c) => c.rule),
      magnitude: proof.magnitude, minTarget: puzzle.target, maxTarget: puzzle.target, maxOperands: proof.maxOperands }, { maxStates: 160_000, maxAutomatonStates: 12_000 });
    const listing = search.optimalSolutions(puzzle.target, 48)!;
    const forms = new Set(listing.expressions.map((s) => structuralForm(parseExpression(s)!)));
    const shapes = new Set(listing.expressions.map((s) => operatorShape(parseExpression(s)!)));
    profiles.push({ stage, build: effects.map(({ id, level }) => [id, level]), puzzle, examined: listing.expressions.length,
      complete: listing.complete, forms: forms.size, shapes: shapes.size,
      additiveOptimum: proof.multiplications[0] === 0, twoTermOptimum: puzzle.operands - proof.multiplications[1] <= 2 });
  }
}
let long = { ...newRun(seed, contract.config), stage: 16, officialVictory: true, effects: candidateBuild(2, 2, true) };
for (let i = 0; i < 1000; i++) {
  long = transition(long, { type: 'start' }, corpus);
  long = { ...transition(long, { type: 'submit', expression: long.current!.expression }, corpus), effects: candidateBuild(2, 2, true) };
}
writeFileSync(output, `${JSON.stringify({ seed, runs, survivalPuzzles, results, profiles,
  adversarial: { encounters: long.stage - 16, lives: long.lives, status: long.status, runtime: corpus.diagnostics() },
  processRssKiB: process.resourceUsage().maxRSS,
}, null, 2)}\n`);
