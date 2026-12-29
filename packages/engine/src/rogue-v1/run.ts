import { BALANCE, expire, puzzleScore, starsFor } from './cards';
import { Generator } from './generator';
import type { RogueGenerator } from './generator';
import { RECENT_ENCOUNTERS } from './difficulty';
import { catalogueHint, fragmentHint, progressiveHint, hintGain, hintCapacity } from './hints';
import { exceedsTechnicalLimit, hasFragmentHints, inspectPuzzleExpression, puzzleValue } from './r47/answer';
import { mathBuildOffers } from './r48/choices';
import { buildChapter, isBuildMilestone } from './r48/windows';
import { DEFAULT_CONFIG, phaseAt, random, totalStages } from './model';
import type { Config, Run, Puzzle } from './model';
import { applyOffer, draft } from './rewards';

export type Action =
  | { type: 'start' }
  | { type: 'advance'; seconds: number }
  | { type: 'submit'; expression: string }
  | { type: 'hint' }
  | { type: 'choose'; offer: string | null }
  | { type: 'choose-build'; id: string }
  | { type: 'finish' }
  | { type: 'continue' };

export function newRun(seed = 1, config: Config = DEFAULT_CONFIG): Run {
  if (!Number.isFinite(seed) || config.lives < 1 || config.hints < 0 || config.hints > hintCapacity(config) || config.ordinaryPerAct < 1
    || !Number.isInteger(config.ordinaryPerAct) || config.bossPhases.some(n => !Number.isInteger(n) || n < 1)
    || config.minimumTargets < 2 || config.minimumSeconds <= 0 || config.maximumSeconds < config.minimumSeconds
    || config.seconds.some(n => !Number.isFinite(n) || n <= 0)) throw new Error('invalid-run-config');
  return {
    config: JSON.parse(JSON.stringify(config)), seed: seed >>> 0, stage: 0, status: 'ready', lives: config.lives, hints: config.hints,
    effects: [], score: 0, bestScore: 0, maxProgress: 0, officialVictory: false, defeatedBosses: [], current: null,
    elapsed: 0, hintsUsed: 0, nextSeconds: 0, lastTarget: null, offers: [], purchases: {}, endCause: null, events: [],
  };
}
function event(run: Run, type: string, detail: unknown): void {
  run.events.push({ type, stage: run.stage, detail });
}
function fail(run: Run, cause: string): void {
  const shield = run.effects.find(effect => effect.id === 'T4' && !effect.shieldUsed);
  if (shield) shield.shieldUsed = true;
  else run.lives--;
  event(run, 'failure', { cause, protected: Boolean(shield), lives: run.lives, remainingSeconds: run.current!.seconds - run.elapsed });
  run.effects = expire(run.effects, false);
  run.current = null;
  run.status = run.lives > 0 ? 'ready' : 'ended';
  if (!run.lives) run.endCause = cause;
}
function succeed(run: Run, stars: number, operands: number, generator: RogueGenerator): void {
  const phase = phaseAt(run.stage, run.config);
  const points = puzzleScore(run.config, run.effects, stars, run.hintsUsed, phase.difficulty);
  run.score += points;
  const fragile = run.effects.find(effect => effect.id === 'D4');
  if (fragile) run.nextSeconds += (BALANCE.fragileSeconds + (fragile.level - 1) * BALANCE.fragileUpgrade) * (stars === 3 ? 1 : -1);
  if (phase.boss && phase.act === 1 && phase.index === 0 && stars === 3) run.nextSeconds += BALANCE.rhythmSeconds;
  event(run, 'success', { target: run.current!.target, stars, operands, points, hints: run.hintsUsed, remainingSeconds: run.current!.seconds - run.elapsed });
  run.effects = expire(run.effects, true);
  run.current = null;
  run.stage++;
  run.maxProgress = Math.max(run.maxProgress, run.stage);
  const bossWon = phase.boss && phase.index === run.config.bossPhases[phase.act - 1] - 1;
  if (bossWon && !run.defeatedBosses.includes(phase.act)) {
    run.defeatedBosses.push(phase.act);
    run.score += run.config.bossRewards[phase.act - 1];
    const bossPoints = run.config.bossRewards[phase.act - 1];
    if (run.config.r47?.bossHintRecharge) {
      const restored = hintGain(run.config, run.hints);
      run.hints += restored;
      event(run, 'boss-defeated', { act: phase.act, points: bossPoints, hintRecharge: restored });
    } else event(run, 'boss-defeated', { act: phase.act, points: bossPoints });
  }
  run.bestScore = Math.max(run.bestScore, run.score);
  if (run.stage === totalStages(run.config)) {
    run.officialVictory = true;
    run.status = 'victory';
    event(run, 'official-victory', { score: run.score });
    return;
  }
  const tactical = !phase.boss && phase.survival === 0 && phase.index === Math.min(1, run.config.ordinaryPerAct - 1);
  if ((bossWon && phase.act < 3) || tactical) {
    const reward = draft(run, bossWon, generator);
    run.seed = reward.seed;
    run.offers = reward.offers;
    run.status = 'reward';
    event(run, 'reward', { major: bossWon, offers: reward.offers, rejected: reward.rejected });
  } else run.status = 'ready';
}
/** Pure state transition with an explicit, session-owned solver cache. No real timers. */
export function recentPuzzles(run: Run): Puzzle[] {
  const recent: Puzzle[] = [];
  for (let i = run.events.length - 1; i >= 0 && recent.length < RECENT_ENCOUNTERS; i--)
    if (run.events[i].type === 'puzzle') recent.push(run.events[i].detail as Puzzle);
  return recent.reverse();
}

export function transition(previous: Run, action: Action, generator: RogueGenerator = new Generator()): Run {
  const run: Run = { ...previous, effects: previous.effects.map(effect => ({ ...effect })),
    defeatedBosses: [...previous.defeatedBosses], purchases: { ...previous.purchases }, events: [...previous.events] };
  if (action.type === 'advance') {
    if (!Number.isFinite(action.seconds) || action.seconds < 0) throw new Error('invalid-elapsed-time');
    if (run.status !== 'playing') return run;
    run.elapsed += action.seconds;
    if (run.elapsed >= run.current!.seconds) { run.elapsed = run.current!.seconds; fail(run, 'timeout'); }
    return run;
  }
  if (action.type === 'start' && run.status === 'ready') {
    const phase = phaseAt(run.stage, run.config);
    if (run.config.r48 && isBuildMilestone(phase) && run.config.r48.selectedAt !== run.stage) {
      const { selected, seed } = mathBuildOffers(buildChapter(phase), run.config.r48.buildId, run.seed,
        run.previousBuildOffers);
      if (run.config.rotateBuildOffers) run.previousBuildOffers = selected.map(({ id }) => id);
      run.seed = seed;
      run.buildOffers = selected;
      run.status = 'build-choice';
      event(run, 'build-offered', selected);
      return run;
    }
    const [value, seed] = random(run.seed);
    if (!run.config.r47) run.seed = seed;
    const recent = recentPuzzles(run);
    const result = generator.generate(
      run.config, run.effects, phase,
      value, run.nextSeconds, run.lastTarget, recent,
    );
    if (!result.puzzle) {
      run.status = 'blocked'; run.endCause = 'generation-unavailable';
      event(run, 'generation-refused', result.diagnostics);
      return run;
    }
    run.seed = seed;
    run.current = result.puzzle;
    run.lastTarget = result.puzzle.target;
    run.nextSeconds = 0;
    run.elapsed = 0;
    run.hintsUsed = 0;
    run.status = 'playing';
    event(run, 'puzzle', { ...result.puzzle, effects: run.effects.map(effect => ({ ...effect })), lives: run.lives, hints: run.hints, diagnostics: result.diagnostics });
    return run;
  }
  if (action.type === 'choose-build' && run.status === 'build-choice' && run.config.r48) {
    const choice = run.buildOffers?.find(({ id }) => id === action.id);
    if (!choice) throw new Error('unknown-math-build-offer');
    run.config = { ...run.config, r48: { ...run.config.r48, buildId: choice.id, selectedAt: run.stage } };
    run.buildOffers = [];
    run.status = 'ready';
    event(run, 'build-chosen', choice);
    return run;
  }
  if (action.type === 'hint' && run.status === 'playing') {
    if (run.hints <= 0) throw new Error('no-hints');
    const puzzle = run.current!;
    const information = hasFragmentHints(run.config.r47?.engine) ? fragmentHint(puzzle, run.hintsUsed)
      : run.config.r47?.progressiveHints ? catalogueHint(puzzle, run.hintsUsed) : progressiveHint(puzzle, run.hintsUsed);
    if (!information) return run;
    run.hints--; run.hintsUsed++;
    event(run, 'hint', { information, hints: run.hints });
    return run;
  }
  if (action.type === 'submit' && run.status === 'playing') {
    const puzzle = run.current!;
    if (exceedsTechnicalLimit(action.expression, puzzle)) return run;
    event(run, 'submission', { expression: action.expression });
    const solution = inspectPuzzleExpression(action.expression, puzzle, run.config.search.magnitude);
    const stars = solution ? starsFor(solution.operands, puzzle.operands) : 0;
    if (!solution || puzzleValue(action.expression, puzzle) !== puzzle.target || stars < puzzle.minimumStars) fail(run, 'incorrect-terminal-answer');
    else succeed(run, stars, solution.operands, generator);
    return run;
  }
  if (action.type === 'choose' && run.status === 'reward') {
    if (action.offer !== null) {
      const offer = run.offers.find(offer => offer.id === action.offer);
      if (!offer) throw new Error('unknown-offer');
      Object.assign(run, applyOffer(run, offer));
      run.purchases[offer.card] = (run.purchases[offer.card] ?? 0) + 1;
      event(run, 'choice', { offer, lives: run.lives, hints: run.hints, effects: run.effects });
    } else event(run, 'choice-skipped', null);
    run.offers = [];
    run.status = 'ready';
    return run;
  }
  if (run.status === 'victory' && (action.type === 'finish' || action.type === 'continue')) {
    run.status = action.type === 'finish' ? 'ended' : 'ready';
    run.endCause = action.type === 'finish' ? 'victory-finished' : null;
    event(run, action.type, null);
    return run;
  }
  throw new Error(`invalid-action:${run.status}:${action.type}`);
}
