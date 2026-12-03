import { expire } from '../src/rogue-v1/cards';
import { compareOptimalSolutions, relaxedRequirements } from '../src/rogue-v1/constraint-impact';
import { expressionShape } from '../src/rogue-v1/difficulty';
import { solveRules } from '../src/rogue-v1/math';
import { DEFAULT_CONFIG, phaseAt } from '../src/rogue-v1/model';
import type { CardId, Effect, Offer, Puzzle, Rules } from '../src/rogue-v1/model';
import { simulate } from '../src/rogue-v1/simulator';
import type { Policy } from '../src/rogue-v1/simulator';

const policyNames: Policy[] = ['prudent', 'equilibre', 'temeraire'];
const seed = 42;
const runs = 100;
const survivalPuzzles = 12;
const family: Record<CardId, string> = {
  D1: 'math', D2: 'math', T3: 'math', D3: 'precision', D4: 'precision',
  T1: 'time-score', T2: 'time-score', T4: 'life', E1: 'life', E2: 'life',
  T5: 'hint', E3: 'hint',
};
const phaseName = (stage: number) => {
  const phase = phaseAt(stage, DEFAULT_CONFIG);
  return phase.act < 4 ? `act${phase.act}` : phase.survival <= 3 ? 'survival1to3' : 'survival4to12';
};
const count = (values: Record<string, number>, key: string) => { values[key] = (values[key] ?? 0) + 1; };
const searchCache = new Map<string, ReturnType<typeof solveRules>>();
function search(rules: Rules) {
  const key = JSON.stringify(rules);
  let result = searchCache.get(key);
  if (!result) {
    result = solveRules(rules, DEFAULT_CONFIG.search);
    searchCache.set(key, result);
  }
  return result;
}

// Enumerate sequences offline, retaining permutations the gameplay solver merges into one state.
type Witness = { digits: Record<number, number>; subtracted: boolean; multiplications: number };
const candidateWitnesses = new Map<string, Witness[]>();
const { search: limits } = DEFAULT_CONFIG;
function enumerate(total: number, term: number, depth: number, witness: Witness) {
  const target = total + term;
  if (target > 0 && target <= limits.maxTarget) {
    const key = `${depth}:${target}`;
    const list = candidateWitnesses.get(key) ?? [];
    list.push(witness);
    candidateWitnesses.set(key, list);
  }
  if (depth === limits.maxOperands) return;
  for (const digit of DEFAULT_CONFIG.rules.numbers) {
    const digits = { ...witness.digits, [digit]: (witness.digits[digit] ?? 0) + 1 };
    for (const op of DEFAULT_CONFIG.rules.operations) {
      const nextTotal = op === '*' ? total : total + term;
      const nextTerm = op === '*' ? term * digit : op === '-' ? -digit : digit;
      if (Math.abs(nextTotal) > limits.magnitude || Math.abs(nextTerm) > limits.magnitude) continue;
      enumerate(nextTotal, nextTerm, depth + 1, {
        digits, subtracted: witness.subtracted || op === '-',
        multiplications: witness.multiplications + Number(op === '*'),
      });
    }
  }
}
for (const digit of DEFAULT_CONFIG.rules.numbers)
  enumerate(0, digit, 1, { digits: { [digit]: 1 }, subtracted: false, multiplications: 0 });

function optimumCount(puzzle: Puzzle) {
  const { rules } = puzzle;
  return candidateWitnesses.get(`${puzzle.operands}:${puzzle.target}`)!.filter(witness =>
    (!rules.requireSubtraction || witness.subtracted) &&
    (rules.maxMultiplications === null || witness.multiplications <= rules.maxMultiplications) &&
    Object.entries(rules.minimumOccurrences).every(([digit, n]) => (witness.digits[Number(digit)] ?? 0) >= n),
  ).length;
}
type ObservedPuzzle = Puzzle & { lives: number; hints: number; effects: Effect[] };
function encounterStats(puzzles: ObservedPuzzle[]) {
  const distribution = (values: number[]) => {
    const sorted = values.slice().sort((a, b) => a - b);
    return {
      mean: Number((values.reduce((sum, n) => sum + n, 0) / values.length).toFixed(2)),
      min: sorted[0], median: sorted[Math.floor(values.length / 2)], max: sorted[sorted.length - 1],
    };
  };
  const restrictionImpact: Record<string, number> = {};
  const obligationCounts = puzzles.map(({ rules, target }) => {
    const obligations = relaxedRequirements(rules);
    for (const { before } of obligations) {
      const status = compareOptimalSolutions(before, rules, target, search).status;
      count(restrictionImpact, status);
    }
    return obligations.length;
  });
  const optima = puzzles.map(optimumCount);
  if (optima.some(n => !n)) throw new Error('Un témoin du générateur manque au recensement des optima');
  return {
    attempts: puzzles.length,
    operands: distribution(puzzles.map(p => p.operands)),
    constraints: distribution(obligationCounts), restrictionImpact,
    witnessShapes: new Set(puzzles.map(p => expressionShape(p.expression))).size,
    optimalSequences: distribution(optima),
    pools: distribution(puzzles.map(p => p.generation?.rawCandidates ?? p.candidateCount)),
    selectedPools: distribution(puzzles.map(p => p.candidateCount)),
    precisionTwoStars: puzzles.filter(p => p.minimumStars >= 2).length,
    seconds: distribution(puzzles.map(p => p.seconds)),
    livesAtStart: distribution(puzzles.map(p => p.lives)),
    hintsAtStart: distribution(puzzles.map(p => p.hints)),
    activeEffects: distribution(puzzles.map(p => p.effects.length)),
  };
}

function offerStats() {
  return {
    drafts: 0, sameCardsAsPrevious: 0, sameFamiliesAsPrevious: 0,
    familiesPerDraft: {} as Record<string, number>, offered: {} as Record<string, number>,
    excluded: {} as Record<string, number>, excludedByCard: {} as Record<string, number>,
    signatures: new Set<string>(), familySignatures: new Set<string>(),
    byAct: {} as Record<string, Record<string, number>>,
    byBuild: {} as Record<string, Record<string, number>>,
  };
}

type HintBudget = { name: string; initial: number; restock: boolean };
const budgets: HintBudget[] = [
  { name: 'current', initial: 3, restock: false },
  { name: 'A', initial: 3, restock: true },
  { name: 'B', initial: 4, restock: false },
];
function budgetResult(budget: HintBudget) {
  return { ...budget, stock: budget.initial, used: 0, missed: 0, recovered: 0, lostAtCap: 0,
    t5Incompatible: 0, e3Incompatible: 0, missedInSurvival: 0, emptyAtSurvival: 0 };
}
const hintTotals = budgets.map(budgetResult);
const phases = new Map<string, ObservedPuzzle[]>();
const draftStats = offerStats();
const results = policyNames.map(policy => {
  const report = simulate({ seed, runs, policy, survivalPuzzles });
  report.runs.forEach((run, i) => {
    const balances = budgets.map(budgetResult);
    let cardsBefore: string | null = null;
    let familiesBefore: string | null = null;
    let activeEffects: Effect[] = [];
    let randomState = (Math.imul(i + 1001, 0x9e3779b9) ^ (policyNames.indexOf(policy) + 1)) >>> 0;
    for (const event of run.events) {
      if (event.type === 'puzzle') {
        const name = phaseName(event.stage);
        const puzzle = event.detail as ObservedPuzzle;
        const puzzles = phases.get(name) ?? [];
        puzzles.push(puzzle);
        phases.set(name, puzzles);
        activeEffects = puzzle.effects;
        // Fixed attempts and drafts. 30% independent probability of one request per puzzle.
        randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
        if (randomState / 2 ** 32 < 0.30) for (const balance of balances) {
          if (balance.stock > 0) { balance.stock--; balance.used++; }
          else {
            balance.missed++;
            if (name.startsWith('survival')) balance.missedInSurvival++;
          }
        }
      }
      if (event.type === 'boss-defeated') for (const balance of balances) {
        if (!balance.restock) continue;
        if (balance.stock === balance.initial) balance.lostAtCap++;
        else { balance.stock++; balance.recovered++; }
      }
      if (event.type === 'continue')
        for (const balance of balances) if (!balance.stock) balance.emptyAtSurvival++;
      if (event.type === 'choice') {
        const { offer } = event.detail as { offer: Offer };
        for (const balance of balances) {
          if (offer.card === 'T5') {
            if (balance.stock < balance.initial) balance.stock++;
            else balance.t5Incompatible++;
          }
          if (offer.card === 'E3') {
            if (balance.stock > 0) balance.stock--;
            else balance.e3Incompatible++;
          }
        }
      }
      if (event.type === 'success') activeEffects = expire(activeEffects, true);
      if (event.type !== 'reward') continue;
      const { offers, rejected } = event.detail as { offers: Offer[]; rejected: { id: string; reasons: string[] }[] };
      // The event records the next stage. Exposures are credited to the act that earned the draft.
      const act = phaseName(event.stage - 1);
      const build = !activeEffects.length ? 'empty' : activeEffects.some(e => family[e.id] === 'math') ? 'math' : 'other';
      const cards = offers.map(offer => offer.card).sort().join('/');
      const families = offers.map(offer => family[offer.card]).sort();
      const signature = families.join('/');
      draftStats.drafts++;
      draftStats.sameCardsAsPrevious += Number(cards === cardsBefore);
      draftStats.sameFamiliesAsPrevious += Number(signature === familiesBefore);
      cardsBefore = cards;
      familiesBefore = signature;
      draftStats.signatures.add(cards);
      draftStats.familySignatures.add(signature);
      count(draftStats.familiesPerDraft, String(new Set(families).size));
      const byAct = draftStats.byAct[act] ??= {};
      const byBuild = draftStats.byBuild[build] ??= {};
      count(byAct, 'drafts');
      count(byBuild, 'drafts');
      for (const offer of offers) {
        for (const counts of [draftStats.offered, byAct, byBuild]) count(counts, offer.card);
      }
      for (const { id, reasons } of rejected) {
        count(draftStats.excludedByCard, id.split(':')[0]);
        for (const reason of new Set(reasons.map(r => r.replace(/^future-stage:\d+$/, 'future-stage'))))
          count(draftStats.excluded, reason);
      }
    }
    balances.forEach((balance, j) => {
      for (const key of ['used', 'missed', 'recovered', 'lostAtCap', 't5Incompatible',
        'e3Incompatible', 'missedInSurvival', 'emptyAtSurvival'] as const) hintTotals[j][key] += balance[key];
    });
  });
  return { policy, summary: report.summary };
});
console.log(JSON.stringify({
  seed, runsPerPolicy: runs, survivalPuzzles, results,
  encounters: Object.fromEntries([...phases].map(([name, puzzles]) => [name, encounterStats(puzzles)])),
  cardFamilies: family,
  offers: { ...draftStats, signatures: draftStats.signatures.size, familySignatures: draftStats.familySignatures.size },
  hintBudgets: hintTotals.map(({ stock: _unused, ...result }) => result),
}, null, 2));
