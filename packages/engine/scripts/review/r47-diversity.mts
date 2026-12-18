/**
 * R4.7B-R: inter-run diversity of the R4.7 catalogue runtime.
 * `node --import tsx scripts/review/r47-diversity.ts [--catalogue=generated.ts] [--seeds=hashed|consecutive] [--runs=1000] [--out=file]`
 * --catalogue swaps the embedded shards for another capacity (review only); the runtime code is unchanged.
 */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { operatorShape, parseExpression, structuralForm } from '../../src/math/grammar';
import { rulesContract, R47C_RULESET, R47_RULESET } from '../../src/rogue-v1/contracts';
import { phaseAt, random } from '../../src/rogue-v1/model';
import type { Effect, Puzzle, Run } from '../../src/rogue-v1/model';
import { cataloguePayload } from '../../src/rogue-v1/r47/catalogue-data';
import { catalogueIndex, cataloguePayload as payloadC } from '../../src/rogue-v1/r47/catalogue-data-c';
import { CatalogueGenerator } from '../../src/rogue-v1/r47/catalogue';
import { candidateBuild, phaseKey } from '../../src/rogue-v1/r47/spec';
import { simulate } from '../../src/rogue-v1/simulator';
import type { Policy } from '../../src/rogue-v1/simulator';

const opt = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const revisionC = process.argv.includes('--r4.7c');
const payload = revisionC ? payloadC : cataloguePayload;
const cataloguePath = opt('catalogue', '');
if (cataloguePath) {
  const alternative = await import(pathToFileURL(cataloguePath).href);
  for (const key of Object.keys(payload)) delete payload[key];
  Object.assign(payload, alternative.cataloguePayload);
  if (revisionC) Object.assign(catalogueIndex, alternative.catalogueIndex);
}
const runsPerPolicy = Number(opt('runs', '1000'));
const seeding = opt('seeds', 'hashed');
const embeddedBytes = Object.values(payload).reduce((s, x) => s + Buffer.byteLength(x), 0);
/** Release seeds are uniform 32-bit values; splitmix32 of the index reproduces that independence. */
const hashed = (i: number) => { let z = (i * 0x9e3779b9 + 0x7f4a7c15) >>> 0; z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0; return (z ^ (z >>> 16)) >>> 0; };
const config = rulesContract(revisionC ? R47C_RULESET : R47_RULESET).config;

const entropy = (counts: Map<string | number, number>) => {
  const n = [...counts.values()].reduce((a, b) => a + b, 0);
  const h = [...counts.values()].reduce((s, c) => s - (c / n) * Math.log2(c / n), 0);
  return counts.size > 1 ? Number((h / Math.log2(counts.size)).toFixed(3)) : 0;
};
const top = (counts: Map<string | number, number>) => {
  const n = [...counts.values()].reduce((a, b) => a + b, 0);
  return Number((Math.max(...counts.values()) / n).toFixed(3));
};
const bump = <K>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);

const runs: Run[] = [];
const outcomes = [];
for (const policy of ['prudent', 'equilibre', 'temeraire'] as Policy[]) {
  const subset: Run[] = [];
  for (let i = 0; i < runsPerPolicy; i++) {
    const seed = seeding === 'hashed' ? hashed(i + 1_000_000 * ['prudent', 'equilibre', 'temeraire'].indexOf(policy)) : 42 + i;
    subset.push(...simulate({ seed, runs: 1, policy, survivalPuzzles: 24, varyHintDepth: revisionC, generationProfile: 'r4.7', config }).runs);
  }
  outcomes.push({ policy, victories: subset.filter((run) => run.officialVictory).length,
    blocked: subset.filter((run) => run.status === 'blocked').length,
    hintsUsed: subset.reduce((count, run) => count + run.events.filter((event) => event.type === 'hint').length, 0),
    reachSurvivalCap: subset.filter((run) => run.endCause === 'simulation-survival-limit').length });
  runs.push(...subset);
}

const perPhase = new Map<string, { targets: Map<number, number>; shapes: Map<string, number>; forms: Map<string, number>;
  families: Map<string, number>; lengths: Map<number, number>; effective: number[]; embedded: number[]; admissible: number[];
  raw: number[]; experimental: number[]; mandatory: number[]; optimumCounts: number[]; n: number }>();
const firstTargets = new Map<number, number>(), firstTriples = new Map<string, number>(), rowPosition = new Map<number, number>();
const firstTen: number[][] = [];
for (const run of runs) {
  const puzzles = run.events.filter((e) => e.type === 'puzzle');
  const sequence = puzzles.map((e) => (e.detail as Puzzle).target);
  if (sequence.length) bump(firstTargets, sequence[0]);
  if (sequence.length >= 3) bump(firstTriples, sequence.slice(0, 3).join('-'));
  firstTen.push(sequence.slice(0, 10));
  for (const e of puzzles) {
    const p = e.detail as Puzzle;
    const phase = phaseAt(e.stage, run.config);
    const group = phase.survival ? (phase.survival <= 3 ? 'survie 1–3' : phase.survival <= 9 ? 'survie 4–9' : 'survie 10+') : `acte ${phase.act}`;
    const d = perPhase.get(group) ?? { targets: new Map(), shapes: new Map(), forms: new Map(), families: new Map(), lengths: new Map(),
      effective: [], embedded: [], admissible: [], raw: [], experimental: [], mandatory: [], optimumCounts: [], n: 0 };
    const parsed = parseExpression(p.expression)!;
    bump(d.targets, p.target); bump(d.shapes, operatorShape(parsed)); bump(d.forms, structuralForm(parsed)); bump(d.families, p.variant);
    d.effective.push(p.generation!.selectedCandidates); d.embedded.push(p.candidateCount); d.raw.push(p.generation!.rawCandidates);
    d.admissible.push(Number(p.generation!.notes.find((n) => n.startsWith('admissible:'))!.slice(11)));
    bump(d.lengths, p.operands);
    const experimental = p.r47!.constraints.filter(({ source }) => source === 'encounter').length;
    d.experimental.push(experimental);
    d.mandatory.push(p.r47!.constraints.length - experimental);
    d.optimumCounts.push(Number(p.r47!.optimalSequences));
    d.n++;
    perPhase.set(group, d);
    const key = p.r47!.key.split('/')[0];
    const pool = revisionC ? JSON.parse(payloadC[catalogueIndex[key]]) : JSON.parse(cataloguePayload[phaseKey(phase)])[key];
    bump(rowPosition, Math.floor((16 * pool.rows.findIndex((r: [number]) => r[0] === p.target)) / pool.rows.length));
  }
}
const mean = (xs: number[]) => Number((xs.reduce((a, b) => a + b, 0) / (xs.length || 1)).toFixed(2));
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
let sharedFirst = 0, overlap = 0, pairs = 0;
for (let i = 1; i < firstTen.length; i++) {
  if (!firstTen[i].length || !firstTen[i - 1].length) continue;
  pairs++;
  if (firstTen[i][0] === firstTen[i - 1][0]) sharedFirst++;
  const previous = new Set(firstTen[i - 1]);
  overlap += firstTen[i].filter((t) => previous.has(t)).length / firstTen[i].length;
}

// Long survival: 1 000 consecutive survival encounters with fixed builds, as the runtime selects them.
function longSurvival(effects: Effect[], seed: number) {
  const generator = new CatalogueGenerator();
  const recent: Puzzle[] = [];
  let previous: number | null = null, state = seed;
  const seen = new Map<number, number>(), forms = new Set<string>();
  const checkpoints: Record<number, { distinctTargets: number; distinctForms: number; repeatsWithin6: number; repeatsWithin20: number }> = {};
  const history: number[] = [];
  let within6 = 0, within20 = 0, refused = 0;
  for (let i = 0; i < 1000; i++) {
    const [value, next] = random(state); state = next;
    const result = generator.generate(config, effects, phaseAt(16 + i, config), value, 0, previous, recent);
    if (!result.puzzle) { refused++; continue; }
    const p = result.puzzle;
    if (history.slice(-6).includes(p.target)) within6++;
    if (history.slice(-20).includes(p.target)) within20++;
    history.push(p.target); bump(seen, p.target); forms.add(structuralForm(parseExpression(p.expression)!));
    previous = p.target; recent.push(p); if (recent.length > 6) recent.shift();
    if ([10, 50, 100, 1000].includes(i + 1)) checkpoints[i + 1] = { distinctTargets: seen.size, distinctForms: forms.size, repeatsWithin6: within6, repeatsWithin20: within20 };
  }
  return { refused, checkpoints, mostFrequentShare: top(seen) };
}

const report = {
  schemaVersion: 1, catalogue: cataloguePath ? cataloguePath.split('/').pop() : `embedded (${revisionC ? 32 : 16})`,
  embeddedBytes, seeding, runs: runs.length, outcomes,
  phases: Object.fromEntries([...perPhase].map(([name, d]) => [name, {
    encounters: d.n, distinctTargets: d.targets.size, topTargetShare: top(d.targets), targetEntropy: entropy(d.targets),
    distinctShapes: d.shapes.size, topShapeShare: top(d.shapes), distinctForms: d.forms.size, families: Object.fromEntries(d.families),
    optimumLengths: Object.fromEntries(d.lengths), medianOptimumCount: median(d.optimumCounts),
    meanExperimentalRules: mean(d.experimental), meanMandatoryRules: mean(d.mandatory),
    pool: { rawMedian: median(d.raw), admissibleMedian: median(d.admissible), embeddedMedian: median(d.embedded), effectiveMedian: median(d.effective), effectiveMean: mean(d.effective) },
  }])),
  firstEncounter: { distinctTargets: firstTargets.size, topShare: top(firstTargets), entropy: entropy(firstTargets), distinctFirstTriples: firstTriples.size },
  successiveRuns: { sameFirstTarget: Number((sharedFirst / pairs).toFixed(3)), meanOverlapOfFirstTen: Number((overlap / pairs).toFixed(3)) },
  firstTenDistinctPerRun: mean(firstTen.map((s) => new Set(s).size)),
  rowPositionSixteenths: Object.fromEntries([...rowPosition].sort((a, b) => a[0] - b[0])),
  longSurvival: { noBuild: longSurvival([], 7), d1IId2IIt3: longSurvival(candidateBuild(2, 2, true), 7) },
};
const out = opt('out', '');
if (out) writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 1));
