import { atLeast, atMost, compare } from '../../src/math/constraints';
import type { Constraint } from '../../src/math/constraints';
import { solve } from '../../src/math/solver';
import { buildObligations, candidateBuild, catalogueRules, mandatoryBossRules, R47_SEARCH } from '../../src/rogue-v1/r47/spec';
import { DEFAULT_CONFIG, phaseAt } from '../../src/rogue-v1/model';

const alternation: Constraint = { type: 'no-adjacent-equal-operators' };
const cases: { name: string; stage: number; d1: number; d2: number; t3: boolean; clauses: Constraint[] }[] = [
  { name: 'Addition plafonnée et deux soustractions', stage: 5, d1: 0, d2: 0, t3: true, clauses: [atMost('+', 1), atLeast('-', 2)] },
  { name: 'Moins de + que de −, avec alternance', stage: 10, d1: 1, d2: 0, t3: false, clauses: [compare('+', '<', '-'), alternation] },
  { name: 'Dernière opération − et au plus deux multiplications', stage: 18, d1: 2, d2: 2, t3: true,
    clauses: [{ type: 'last-operator', operator: '-' }, atMost('*', 2)] },
  { name: 'Cycle à trois opérations et deux 7', stage: 24, d1: 2, d2: 0, t3: false,
    clauses: [{ type: 'operator-cycle', pattern: ['-', '*', '+'] }, atLeast(7, 2)] },
  { name: 'Trois × face au budget D2', stage: 12, d1: 0, d2: 2, t3: false, clauses: [atLeast('*', 3)] },
  { name: 'Zéro − face au dernier opérateur du boss III', stage: 15, d1: 0, d2: 0, t3: false, clauses: [atMost('-', 0)] },
  { name: 'Zéro 7 face à D1', stage: 10, d1: 1, d2: 0, t3: false, clauses: [atMost(7, 0)] },
];

const reports = cases.map(({ name, stage, d1, d2, t3, clauses }) => {
  const phase = phaseAt(stage, DEFAULT_CONFIG);
  const rules = catalogueRules(DEFAULT_CONFIG, candidateBuild(d1, d2, t3), phase);
  const mandatory = [...buildObligations(rules).map(({ rule }) => rule), ...mandatoryBossRules(phase)];
  const spec = { digits: rules.numbers, operators: rules.operations, maxOperands: R47_SEARCH.maxOperands,
    magnitude: R47_SEARCH.magnitude, minTarget: 1, maxTarget: 150 };
  const bounds = { maxStates: 160_000, maxAutomatonStates: 12_000 };
  const base = solve({ ...spec, constraints: mandatory }, bounds);
  const search = solve({ ...spec, constraints: [...mandatory, ...clauses] }, bounds);
  const describePool = (result: typeof search) => {
    if (result.status !== 'complete') return null;
    const targets = result.solvedTargets();
    const lengths: Record<number, number> = {};
    for (const { operands } of targets) lengths[operands] = (lengths[operands] ?? 0) + 1;
    return { targets: targets.length, lengths };
  };
  const stricter = search.status === 'complete' && base.status === 'complete'
    ? search.solvedTargets().filter(({ target, operands, optimalSequences }) => {
      const before = base.outcome(target);
      return before.kind === 'solved' && (before.operands < operands || BigInt(before.optimalSequences) > BigInt(optimalSequences));
    })
    : [];
  const examples = stricter.slice(-3).map(({ target }) => ({ target, before: base.outcome(target), after: search.outcome(target) }));
  return { name, stage: stage + 1, mandatory, clauses, baseStatus: base.status, status: search.status,
    before: describePool(base), after: describePool(search), restrictiveTargets: stricter.length, examples };
});

console.log(JSON.stringify({ range: [1, 150], maxOperands: 8, magnitude: 500, reports }, null, 2));
