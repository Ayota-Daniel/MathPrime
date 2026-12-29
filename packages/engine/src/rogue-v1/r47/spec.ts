import { atLeast, atMost, compare } from '../../math/constraints';
import type { Constraint } from '../../math/constraints';
import { legacyConstraints } from '../../math/legacy';
import { buildRules } from '../cards';
import { DEFAULT_CONFIG, phaseAt, totalStages } from '../model';
import type { Config, Effect, Phase, Rules } from '../model';

export const R47_RULESET = 'rogue-v1-r4.7-1';
export const R47_ENGINE = 'r4.7a-exact/catalogue-1';
export const R47_MAX_CANDIDATES = 16;
export const R47_MAX_CATALOGUE_BYTES = 500_000;
export const R47_SEARCH = { maxOperands: 8, maxStates: 400_000, magnitude: 500, maxTarget: 150 };
export type ConstraintSource = 'build' | 'boss' | 'encounter';
export interface EncounterConstraint {
  source: ConstraintSource;
  card?: 'D1' | 'D2' | 'T3';
  buildId?: string;
  rule: Constraint;
}
export interface Family {
  name: string;
  minimum: number;
  maximum: number;
  experimental: Constraint[];
}

const structural: Constraint[] = [
  { type: 'first-last-digit-equal' }, { type: 'last-operator', operator: '-' }, { type: 'no-adjacent-equal-operators' },
];
const multi: Constraint[] = [atLeast(7, 2), atLeast('-', 1), { type: 'no-adjacent-equal-digits' }, atMost('*', 2)];
const comparison: Constraint[] = [compare('*', '>=', '+'), { type: 'no-adjacent-equal-operators' }, { type: 'last-digit', digit: 5 }];
const cycle: Constraint[] = [{ type: 'operator-cycle', pattern: ['*', '-', '+'] }, { type: 'no-adjacent-equal-digits' }];

export function phaseKey(phase: Phase): string {
  if (!phase.survival) return `${phase.act}${phase.boss ? 'b' : 'n'}${phase.index}`;
  const tier = phase.survival <= 3 ? 0 : phase.survival <= 9 ? 1 : 2;
  return `s${tier}${(phase.survival - 1) % 3}`;
}

export function cataloguePhases(): Phase[] {
  const phases = new Map<string, Phase>();
  for (let stage = 0; stage < totalStages(DEFAULT_CONFIG) + 12; stage++) {
    const phase = phaseAt(stage, DEFAULT_CONFIG);
    phases.set(phaseKey(phase), phase);
  }
  return [...phases.values()];
}

export function mandatoryBossRules(phase: Phase): Constraint[] {
  if (!phase.boss) return [];
  if (phase.act === 1) return [atLeast(phase.index === 0 ? 3 : 5, 1)];
  if (phase.act === 2) return phase.index === 0 ? [atLeast('-', 1)] : [atLeast(5, 1), atLeast(7, 1)];
  if (phase.index === 0) return [atLeast(3, 1), atLeast(5, 1)];
  if (phase.index === 1) return [atLeast(3, 1), { type: 'no-adjacent-equal-digits' }];
  return [atLeast(5, 1), { type: 'last-operator', operator: '-' }];
}

export function families(phase: Phase): Family[] {
  const tighter = phase.act === 2 ? phase.index === (phase.boss ? 1 : 2)
    : phase.act === 3 && (phase.boss || phase.index > 0);
  const minimum = phase.survival ? (phase.survival <= 3 ? 6 : 7) : phase.act === 1 ? 3 : tighter ? 6 : 5;
  const maximum = phase.survival ? 8 : phase.act === 1 ? 5 : phase.act === 2 ? 6 : 7;
  const option = (name: string, experimental: Constraint[]): Family => ({ name, minimum, maximum, experimental });
  const window = { ...option('fenêtre compatible', []), minimum: tighter ? 5 : minimum };
  const reserve = { ...window, name: 'secours compatible', minimum: 3, maximum: 8 };
  if (phase.act === 1) return [window, reserve];
  const alternation = option('alternance', [{ type: 'no-adjacent-equal-operators' }]);
  const rotating = [option('structure', structural), option('occurrences combinées', multi),
    option('comparaison', comparison), option('cycle', cycle)];
  const index = phase.survival ? ((phase.survival - 1) % 3 + Number(phase.survival > 9)) % rotating.length
    : (phase.index + Number(phase.boss)) % (phase.act === 2 ? 2 : 3);
  return [rotating[index], alternation, window, reserve];
}

export function catalogueRules(config: Config, effects: Effect[], phase: Phase): Rules {
  return buildRules(config, effects, phase);
}

export function encounterKey(phase: Phase, rules: Rules): string {
  return `${phaseKey(phase)}:${rules.minimumOccurrences[7] ?? 0}:${rules.maxMultiplications ?? 'x'}:${Number(rules.requireSubtraction)}`;
}

export function buildObligations(rules: Rules): EncounterConstraint[] {
  return legacyConstraints(rules).map((rule) => ({
    source: 'build',
    card: rule.type === 'count' && rule.symbol === 7 ? 'D1'
      : rule.type === 'count' && rule.symbol === '*' ? 'D2' : 'T3',
    rule,
  }));
}

export function candidateBuild(d1: number, d2: number, t3: boolean): Effect[] {
  const effect = (id: Effect['id'], level: number, remaining: number | null): Effect => ({ id, level, remaining, shieldUsed: false });
  return [...(d1 ? [effect('D1', d1, null)] : []), ...(d2 ? [effect('D2', d2, null)] : []), ...(t3 ? [effect('T3', 1, 3)] : [])];
}
