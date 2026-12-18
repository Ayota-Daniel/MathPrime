/**
 * R4.7B-R: valid answers longer than the 8-operand proof bound.
 * For every catalogue row, look for a valid expression of 9 or 10 operands (same value, every
 * active constraint, magnitude 500) by appending a short suffix to the certified witness, then
 * replay one through the real transition to show its effect on lives.
 */
import { constraintHolds } from '../../src/math/constraints';
import { evaluateParsed, parseExpression } from '../../src/math/grammar';
import { starsFor } from '../../src/rogue-v1/cards';
import { rulesContract, R47_RULESET } from '../../src/rogue-v1/contracts';
import { DEFAULT_CONFIG, phaseAt } from '../../src/rogue-v1/model';
import type { Puzzle } from '../../src/rogue-v1/model';
import { inspectPuzzleExpression } from '../../src/rogue-v1/r47/answer';
import { CatalogueGenerator } from '../../src/rogue-v1/r47/catalogue';
import { candidateBuild, cataloguePhases } from '../../src/rogue-v1/r47/spec';
import { newRun, transition } from '../../src/rogue-v1/run';

const config = rulesContract(R47_RULESET).config;
const generator = new CatalogueGenerator();
const tokens: string[] = [];
for (const op of ['+', '-', '*']) for (const d of [3, 5, 7]) tokens.push(op + d);
function longer(puzzle: Puzzle, operands: number): string | null {
  const missing = operands - puzzle.operands;
  if (missing < 1 || missing > 3) return null;
  const constraints = puzzle.r47!.constraints.map((c) => c.rule);
  const walk = (suffix: string, left: number): string | null => {
    if (!left) {
      const text = puzzle.expression + suffix;
      const parsed = parseExpression(text)!;
      const v = evaluateParsed(parsed, 500);
      return v.withinMagnitude && v.value === puzzle.target && constraints.every((c) => constraintHolds(c, parsed)) ? text : null;
    }
    for (const t of tokens) { const r = walk(suffix + t, left - 1); if (r) return r; }
    return null;
  };
  return walk('', missing);
}
let rows = 0, withLong = 0, wouldPassStars = 0;
const examples: unknown[] = [];
for (const phase of cataloguePhases()) for (const [d1, d2, t3] of [[0, 0, false], [2, 2, true]] as const) {
  const effects = candidateBuild(d1, d2, t3);
  for (let k = 0; k < 16; k++) {
    const p = generator.generate(config, effects, phase, (k + 0.5) / 16, 0, null).puzzle!;
    rows++;
    const nine = [9, 10].map((n) => longer(p, n)).find(Boolean);
    if (!nine) continue;
    withLong++;
    const operands = (nine.length + 1) / 2;
    const stars = starsFor(operands, p.operands);
    if (stars >= p.minimumStars) wouldPassStars++;
    if (examples.length < 6 && (p.operands >= 7 || examples.length < 2))
      examples.push({ phase: p.r47!.key, optimum: p.operands, witness: p.expression, longer: nine, operands, starsIfAccepted: stars,
        minimumStars: p.minimumStars, accepted: Boolean(inspectPuzzleExpression(nine, p, 500)),
        uncappedValid: Boolean(inspectPuzzleExpression(nine, { ...p, r47: { ...p.r47!, maxOperands: 99 } }, 500)) });
  }
}
// End to end: the first survival encounter of a fresh R4.7 run, answered with a valid 9/10-operand expression.
let run = newRun(123, config);
const forced = { ...run, stage: 16, officialVictory: true, defeatedBosses: [1, 2, 3] };
run = transition(forced, { type: 'start' }, generator);
const p = run.current!;
const answer = longer(p, 9) ?? longer(p, 10);
const before = run.lives;
const after = answer ? transition(run, { type: 'submit', expression: answer }, generator) : run;
console.log(JSON.stringify({ sampledRows: rows, rowsWithValid9or10: withLong, ofWhichStarsWouldSuffice: wouldPassStars, examples,
  endToEnd: { phase: phaseAt(16, DEFAULT_CONFIG), target: p.target, optimum: p.operands, answer, livesBefore: before, livesAfter: after.lives,
    lastEvent: after.events[after.events.length - 1] } }, null, 1));
