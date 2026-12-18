import { atLeast, atMost, canonicalConstraints, compare, exactly } from '../../src/math/constraints';
import type { Constraint } from '../../src/math/constraints';
import { operatorShape, parseExpression, structuralForm } from '../../src/math/grammar';
import { solve } from '../../src/math/solver';
import type { SearchSpec } from '../../src/math/solver';
import { DEFAULT_CONFIG, phaseAt, random } from '../../src/rogue-v1/model';
import { mandatoryBossRules, R47_SEARCH } from '../../src/rogue-v1/r47/spec';
import { familiesC } from '../../src/rogue-v1/r47/spec-c';
import { oracleAccepts } from '../../test/math-oracle';

type Operator = '+' | '-' | '*';
type Build = [id: string, level: number, clauses: Constraint[]];
const first = (digit: number): Constraint => ({ type: 'first-digit', digit });
const last = (digit: number): Constraint => ({ type: 'last-digit', digit });
const firstOp = (operator: Operator): Constraint => ({ type: 'first-operator', operator });
const lastOp = (operator: Operator): Constraint => ({ type: 'last-operator', operator });
const cycle = (...pattern: Operator[]): Constraint => ({ type: 'operator-cycle', pattern });
const digitsDiffer: Constraint = { type: 'no-adjacent-equal-digits' };
const opsDiffer: Constraint = { type: 'no-adjacent-equal-operators' };
const sameEnds: Constraint = { type: 'first-last-digit-equal' };

const builds: Build[] = [
  ['CH1', 1, [atLeast(3, 2)]],
  ['CH2', 1, [atLeast(5, 2)]],
  ['CH3', 1, [atLeast(7, 2)]],
  ['CH4', 2, [exactly(7, 2), atLeast(3, 1)]],
  ['CH5', 3, [atMost(3, 1), atLeast(5, 2), atLeast(7, 1)]],
  ['CH6', 3, [exactly(3, 2), exactly(5, 2)]],

  ['O1', 1, [atLeast('-', 1), atMost('*', 1)]],
  ['O2', 1, [exactly('*', 1)]],
  ['O3', 1, [exactly('+', 1), atLeast('-', 1)]],
  ['O4', 2, [atLeast('-', 2), atMost('+', 1)]],
  ['O5', 3, [exactly('*', 2), atMost('+', 1)]],
  ['O6', 2, [exactly('-', 2), atMost('*', 1)]],
  ['O7', 2, [atMost('+', 2), exactly('-', 1), atMost('*', 2)]],
  ['O8', 2, [atMost('*', 3), atMost('+', 1), atLeast('-', 1)]],

  ['Q1', 1, [compare(3, '>=', 7), atLeast(7, 1)]],
  ['Q2', 1, [compare(5, '>', 7)]],
  ['Q3', 2, [compare('+', '<', '-')]],
  ['Q4', 2, [compare('*', '>=', '+'), atLeast('*', 1)]],
  ['Q5', 3, [compare(3, '=', 7), atLeast(7, 1)]],
  ['Q6', 3, [compare('+', '=', '-'), atLeast('-', 1)]],

  ['P1', 1, [first(3)]],
  ['P2', 1, [last(5)]],
  ['P3', 1, [sameEnds]],
  ['P4', 2, [first(7), last(3)]],
  ['P5', 3, [firstOp('*'), lastOp('-')]],
  ['P6', 2, [first(5), { type: 'first-last-operator-equal' }]],

  ['A1', 1, [digitsDiffer]],
  ['A2', 1, [opsDiffer]],
  ['A3', 2, [digitsDiffer, opsDiffer]],
  ['A4', 2, [digitsDiffer, atMost('+', 1)]],
  ['A5', 3, [opsDiffer, exactly('-', 2)]],
  ['A6', 3, [digitsDiffer, opsDiffer, lastOp('-')]],

  ['C1', 1, [cycle('*', '+')]],
  ['C2', 1, [cycle('*', '-')]],
  ['C3', 2, [cycle('+', '*', '*')]],
  ['C4', 2, [cycle('*', '+', '-')]],
  ['C5', 3, [cycle('+', '*', '-'), digitsDiffer]],
  ['C6', 3, [cycle('*', '-', '*'), atLeast(7, 1)]],
];

const domain: Omit<SearchSpec, 'constraints'> = {
  digits: [3, 5, 7], operators: ['+', '-', '*'], magnitude: R47_SEARCH.magnitude,
  maxOperands: R47_SEARCH.maxOperands, minTarget: 1, maxTarget: R47_SEARCH.maxTarget,
};
const budgets = { maxStates: 400_000, maxAutomatonStates: 12_000 };
const thresholds = { targets: 12, bands: 3, forms: 8, bandSize: 30, recentTargets: 6 };
type Window = [min: number, max: number];
const windows: Record<string, Window> = {
  I: [3, 5], II: [5, 6], III: [5, 7], S: [6, 8], 'S+': [7, 8],
  B1a: [4, 5], B1b: [4, 5], B2a: [6, 6], B2b: [6, 6], B3a: [6, 7], B3b: [6, 7], B3c: [6, 7],
};
const bossStages = { B1a: 3, B1b: 4, B2a: 8, B2b: 9, B3a: 13, B3b: 14, B3c: 15 };
const bossRules = Object.fromEntries(Object.entries(bossStages).map(([id, stage]) =>
  [id, mandatoryBossRules(phaseAt(stage, DEFAULT_CONFIG))]));

type Witness = { target: number; operands: number; optimalCount: string; expression: string };
const searches = new Map<string, { status: string; states: number; arrayBytes: number; rows: Witness[] }>();
function search(clauses: Constraint[]) {
  const key = canonicalConstraints(clauses);
  const cached = searches.get(key);
  if (cached) return cached;
  const spec = { ...domain, constraints: clauses };
  const result = solve(spec, budgets);
  const rows = result.status === 'complete' ? result.solvedTargets().map(({ target }) => {
    const outcome = result.outcome(target);
    if (outcome.kind !== 'solved' || oracleAccepts(outcome.witness, spec) !== target)
      throw new Error(`Invalid witness for ${target} in ${key}`);
    return { target, operands: outcome.operands, optimalCount: String(outcome.optimalSequences), expression: outcome.witness };
  }) : [];
  const summary = { status: result.status, states: result.states, arrayBytes: result.arrayBytes, rows };
  searches.set(key, summary);
  return summary;
}

function isRestrictive(row: Witness, baseline: Map<number, Witness>): boolean {
  const old = baseline.get(row.target);
  return Boolean(old && (row.operands > old.operands ||
    (row.operands === old.operands && BigInt(row.optimalCount) < BigInt(old.optimalCount))));
}

function pool(clauses: Constraint[], reference: Constraint[], window: Window) {
  const result = search(clauses);
  const base = search(reference);
  const baseline = new Map(base.rows.map((row) => [row.target, row]));
  const windowRows = result.rows.filter(({ operands }) => operands >= window[0] && operands <= window[1]);
  const rows = windowRows.filter((row) => isRestrictive(row, baseline));
  const parsed = rows.map(({ expression }) => parseExpression(expression)!);
  const bands = new Set(rows.map(({ target }) => Math.floor((target - 1) / thresholds.bandSize))).size;
  const forms = new Set(parsed.map(structuralForm)).size;
  const shapes = new Set(parsed.map(operatorShape)).size;
  const lengthIncreases = rows.filter((row) => row.operands > baseline.get(row.target)!.operands).length;
  const lengths = rows.map(({ operands }) => operands).sort((a, b) => a - b);
  const counts = rows.map(({ optimalCount }) => BigInt(optimalCount)).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  const midpoint = Math.floor(rows.length / 2);
  const eligible = result.status === 'complete' && base.status === 'complete' &&
    rows.length >= thresholds.targets && bands >= thresholds.bands && forms >= thresholds.forms;
  const metrics = {
    status: result.status, domainTargets: result.rows.length, windowTargets: windowRows.length, restrictiveTargets: rows.length,
    bands, forms, shapes, lengthIncreases, countDropsAtSameLength: rows.length - lengthIncreases,
    medianOperands: lengths[midpoint] ?? null, medianOptima: counts[midpoint]?.toString() ?? null, eligible,
  };
  return { rows, metrics };
}

const overlays = Array.from({ length: 6 }, (_, index) =>
  familiesC(phaseAt(25 + index, DEFAULT_CONFIG))[0]);
const phaseLevel = (phase: string) => phase[0] === 'B' ? Number(phase[1])
  : phase[0] === 'S' ? 3 : phase.length;
const reports = builds.map(([id, level, clauses]) => {
  const phases = Object.fromEntries(Object.entries(windows).map(([phase, window]) => {
    const mandatory = bossRules[phase] ?? [];
    return [phase, pool([...mandatory, ...clauses], mandatory, window)];
  }));
  const stress = overlays.map(({ name, experimental }) => ({
    family: name, ...pool([...clauses, ...experimental], clauses, windows['S+']).metrics,
  }));
  const preferred = Object.entries(phases).filter(([phase, value]) => value.metrics.eligible && phaseLevel(phase) >= level);
  const examplePool = preferred.find(([phase]) => phase[0] !== 'B') ?? preferred[0];
  const example = examplePool ? { phase: examplePool[0], ...examplePool[1].rows[Math.floor(examplePool[1].rows.length / 2)] } : null;
  return { id, level, clauses, example, stress, phases };
});

const gates = [
  { act: 'I', level: 1, keys: ['I', 'B1a', 'B1b'] },
  { act: 'II', level: 2, keys: ['II', 'B2a', 'B2b'] },
  { act: 'III', level: 3, keys: ['III', 'B3a', 'B3b', 'B3c'] },
  { act: 'S', level: 3, keys: ['S'] },
  { act: 'S+', level: 3, keys: ['S+'] },
].map(({ act, level, keys }) => ({
  act, builds: reports.filter((report) => report.level <= level &&
    keys.every((key) => report.phases[key].metrics.eligible)).map((report) => report.id),
}));

const counterexamples: [name: string, mandatory: Constraint[], extra: Constraint[], window: Window][] = [
  ['Budget historique D2 à 1 face à deux × exacts', [atMost('*', 1)], [exactly('*', 2)], [5, 7]],
  ['Dernière phase du boss III face à une fin +', bossRules.B3c, [lastOp('+')], windows.B3c],
  ['5 interdit face à 5 obligatoire au boss I', bossRules.B1b, [atMost(5, 0)], windows.B1b],
  ['− obligatoire face à un cycle ×,+', bossRules.B2a, [cycle('*', '+')], windows.B2a],
  ['Cycle −,×,+ et deux 7 en survie avancée', [], [cycle('-', '*', '+'), atLeast(7, 2)], windows['S+']],
  ['T3 est impliqué par le dernier − du boss III', bossRules.B3c, [atLeast('-', 1)], windows.B3c],
  ['Adjacence des chiffres déjà exigée par le boss III', bossRules.B3b, [digitsDiffer], windows.B3b],
  ['Alternance déjà impliquée par le cycle ×,−', [cycle('*', '-')], [opsDiffer], windows.S],
  ['Tous les 7 interdits face à exactement deux 7', [atMost(7, 0)], [exactly(7, 2)], windows.III],
];
const comparisons = counterexamples.map(([name, mandatory, extra, window]) => ({
  name, mandatory, extra, ...pool([...mandatory, ...extra], mandatory, window).metrics,
}));

const byId = new Map(reports.map((report) => [report.id, report]));
const bossByStage = new Map(Object.entries(bossStages).map(([key, stage]) => [stage, key]));
function campaign(name: string, buildIds: string[], seed: number) {
  const recent: number[] = [];
  const encounters = [];
  for (let stage = 0; stage < 76; stage++) {
    const phase = phaseAt(stage, DEFAULT_CONFIG);
    const gate = phase.survival ? (phase.survival <= 3 ? 3 : 4) : phase.act - 1;
    const chapter = gates[gate];
    const build = buildIds[gate];
    if (!chapter.builds.includes(build)) throw new Error(`Build ${build} cannot enter ${chapter.act}`);
    const key = bossByStage.get(stage) ?? chapter.act;
    const { rows } = byId.get(build)!.phases[key];
    const available = rows.filter(({ target }) => !recent.includes(target));
    const [draw, next] = random(seed);
    seed = next;
    const puzzle = available[Math.floor(draw * available.length)];
    if (!puzzle) throw new Error(`Blocked at stage ${stage + 1} with ${build}`);
    recent.push(puzzle.target);
    if (recent.length > thresholds.recentTargets) recent.shift();
    encounters.push({ stage: stage + 1, phase: key, build, pool: rows.length, afterRecent: available.length, ...puzzle });
  }
  return { name, buildIds, minPool: Math.min(...encounters.map(({ pool }) => pool)),
    minAfterRecent: Math.min(...encounters.map(({ afterRecent }) => afterRecent)),
    survivalTargets: new Set(encounters.slice(16).map(({ target }) => target)).size, encounters };
}
const campaigns = [
  campaign('Comptage puis exactitude', ['CH3', 'CH4', 'CH6', 'CH6', 'CH6'], 3910218239),
  campaign('Position puis alternance', ['P3', 'P4', 'P5', 'P5', 'A6'], 1378057071),
  campaign('Changer de cycle avant le boss II', ['C1', 'O4', 'C5', 'C5', 'C5'], 2781064517),
];

const differentStrategies = [
  ['II', 'CH4', 'O4'], ['III', 'P5', 'A5'], ['S+', 'C5', 'CH6'],
].map(([phase, leftId, rightId]) => {
  const left = byId.get(leftId)!;
  const right = byId.get(rightId)!;
  const rightRows = new Map(right.phases[phase].rows.map((row) => [row.target, row]));
  const pairs = left.phases[phase].rows.flatMap((row) => {
    const other = rightRows.get(row.target);
    if (!other || structuralForm(parseExpression(row.expression)!) === structuralForm(parseExpression(other.expression)!))
      return [];
    if (oracleAccepts(row.expression, { ...domain, constraints: right.clauses }) !== null ||
      oracleAccepts(other.expression, { ...domain, constraints: left.clauses }) !== null) return [];
    return [{ target: row.target, left: row, right: other }];
  });
  const example = pairs[Math.floor(pairs.length / 2)];
  if (!example) return { phase, leftId, rightId, pairs: pairs.length };
  const hint = (row: Witness, clauses: Constraint[]) => {
    const graph = solve({ ...domain, constraints: clauses }, budgets).optimalSolutions(row.target);
    if (!graph?.complete || BigInt(graph.expressions.length) !== BigInt(row.optimalCount))
      throw new Error(`Incomplete optimum graph for ${row.target}`);
    const firstLength = Math.max(2, 2 * Math.ceil(row.operands / 3) - 1);
    const secondLength = Math.min(row.expression.length - 2, Math.max(firstLength + 2, Math.floor(row.expression.length * 2 / 3)));
    const prefixes = [firstLength, secondLength, row.expression.length].map((length) => row.expression.slice(0, length));
    return { prefixes, compatible: prefixes.map((prefix) => graph.expressions.filter((expression) => expression.startsWith(prefix)).length),
      optimumForms: new Set(graph.expressions.map((expression) => structuralForm(parseExpression(expression)!))).size };
  };
  return { phase, leftId, rightId, pairs: pairs.length, ...example,
    leftHints: hint(example.left, left.clauses), rightHints: hint(example.right, right.clauses) };
});

console.log(JSON.stringify({
  domain, budgets, thresholds, windows, gates,
  buildCount: reports.length,
  searchStats: {
    distinct: searches.size, maxStates: Math.max(...[...searches.values()].map(({ states }) => states)),
    maxArrayBytes: Math.max(...[...searches.values()].map(({ arrayBytes }) => arrayBytes)),
  },
  builds: reports.map(({ phases, ...report }) => {
    const gate = gates.find(({ builds }) => builds.includes(report.id));
    const rows = gate ? phases[gate.act].rows : [];
    const example = gate ? { phase: gate.act, ...rows[Math.floor(rows.length / 2)] } : report.example;
    return { ...report, example, phases: Object.fromEntries(Object.entries(phases).map(([key, value]) => [key, value.metrics])) };
  }),
  counterexamples: comparisons, campaigns, differentStrategies,
}, null, 2));
