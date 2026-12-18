import { atLeast, atMost, compare } from '../../math/constraints';
import type { Constraint } from '../../math/constraints';
import { DEFAULT_CONFIG, phaseAt, totalStages } from '../model';
import type { Phase, Rules } from '../model';
import { encounterKey, phaseKey } from './spec';
import type { Family } from './spec';

export const R47C_RULESET = 'rogue-v1-r4.7-2';
export const R47C_ENGINE = 'r4.7a-exact/catalogue-2';
export const R47C_MAX_CANDIDATES = 32;

const alternation: Constraint = { type: 'no-adjacent-equal-operators' };
const differentDigits: Constraint = { type: 'no-adjacent-equal-digits' };
const lastMinus: Constraint = { type: 'last-operator', operator: '-' };
const rotations: { name: string; experimental: Constraint[] }[] = [
  { name: 'soustractions bornées', experimental: [atLeast('-', 2), atMost('+', 1), differentDigits] },
  { name: 'écho des chiffres', experimental: [{ type: 'first-last-digit-equal' }, lastMinus, alternation] },
  { name: 'multiplications mesurées', experimental: [compare('*', '>=', '+'), atMost('*', 2), differentDigits] },
  { name: 'comparaison des signes', experimental: [compare('-', '>', '+'), { type: 'last-digit', digit: 5 }, alternation] },
  { name: 'cycle et occurrences', experimental: [{ type: 'operator-cycle', pattern: ['-', '*', '+'] }, atLeast(7, 2)] },
  { name: 'ordre des opérations', experimental: [{ type: 'first-operator', operator: '+' }, lastMinus, differentDigits] },
];

const survivalWidth = 6;

function phaseKeyC(phase: Phase): string {
  if (!phase.survival) return phaseKey(phase);
  const tier = phase.survival <= 3 ? 0 : phase.survival <= 9 ? 1 : 2;
  return `s${tier}${(phase.survival - 1) % survivalWidth}`;
}

export function encounterKeyC(phase: Phase, rules: Rules): string {
  return phaseKeyC(phase) + encounterKey(phase, rules).slice(phaseKey(phase).length);
}

export function cataloguePhasesC(): Phase[] {
  const phases = new Map<string, Phase>();
  const stageCount = totalStages(DEFAULT_CONFIG) + 9 + survivalWidth;
  for (let stage = 0; stage < stageCount; stage++) {
    const phase = phaseAt(stage, DEFAULT_CONFIG);
    phases.set(phaseKeyC(phase), phase);
  }
  return [...phases.values()];
}

export function familiesC(phase: Phase): Family[] {
  const minimum = phase.survival ? (phase.survival <= 3 ? 6 : 7)
    : phase.act === 1 ? (phase.boss ? 4 : 3) : (phase.boss ? 6 : 5);
  const maximum = phase.survival ? 8 : phase.act === 1 ? 5 : phase.act === 2 ? 6 : 7;
  const window = { name: 'fenêtre compatible', minimum, maximum, experimental: [] };
  const reserve = { ...window, name: 'secours compatible', minimum: 3, maximum: 8 };
  if (phase.act === 1 && !phase.boss && phase.index === 0) return [window, reserve];
  if (phase.act === 1) {
    const experimental = phase.boss ? [atLeast('-', 1), alternation] : [atMost('+', 1)];
    return [{ ...window, name: 'premiers arbitrages', experimental }, window, reserve];
  }
  const rotation = phase.survival
    ? (phase.survival - 1 + Number(phase.survival > 9)) % survivalWidth
    : (phase.index + (phase.act - 2) * 2 + Number(phase.boss) * 3) % rotations.length;
  const primary = { ...window, ...rotations[rotation] };
  const alternative = { ...window, name: 'signes alternés', experimental: [atLeast('-', 1), alternation] };
  return [primary, alternative, window, reserve];
}
