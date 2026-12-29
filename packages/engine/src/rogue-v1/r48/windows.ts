import type { Constraint } from '../../math/constraints';
import { DEFAULT_CONFIG, phaseAt } from '../model';
import type { Phase } from '../model';
import { mandatoryBossRules } from '../r47/spec';
import { familiesC } from '../r47/spec-c';

export const windows = {
  I: [3, 5], II: [5, 6], III: [5, 7],
  B1a: [4, 5], B1b: [4, 5], B2a: [6, 6], B2b: [6, 6],
  B3a: [6, 7], B3b: [6, 7], B3c: [6, 7],
  S: [6, 8], 'S+': [7, 8],
} as const;
export type BuildWindow = keyof typeof windows;

export const chapters = {
  I: { level: 1, phases: ['I', 'B1a', 'B1b'] },
  II: { level: 2, phases: ['II', 'B2a', 'B2b'] },
  III: { level: 3, phases: ['III', 'B3a', 'B3b', 'B3c'] },
  S: { level: 3, phases: ['S'] },
  'S+': { level: 3, phases: ['S+'] },
} as const;
export type BuildChapter = keyof typeof chapters;
const acts = ['I', 'II', 'III'] as const;
const phases = [['B1a', 'B1b'], ['B2a', 'B2b'], ['B3a', 'B3b', 'B3c']] as const;

export function buildChapter(phase: Phase): BuildChapter {
  if (phase.survival) return phase.survival <= 3 ? 'S' : 'S+';
  return acts[phase.act - 1];
}

export function buildWindow(phase: Phase): BuildWindow {
  return phase.boss ? phases[phase.act - 1][phase.index] : buildChapter(phase);
}

export function isBuildMilestone(phase: Phase): boolean {
  if (!phase.survival) return !phase.boss && phase.index === 0;
  return phase.survival === 1 || (phase.survival >= 4 && (phase.survival - 4) % 6 === 0);
}

const bossStages = { B1a: 3, B1b: 4, B2a: 8, B2b: 9, B3a: 13, B3b: 14, B3c: 15 };
export function bossClauses(window: BuildWindow): Constraint[] {
  return window in bossStages ? mandatoryBossRules(phaseAt(bossStages[window as keyof typeof bossStages], DEFAULT_CONFIG)) : [];
}

// The order is part of the catalogue contract and determines the rotation at runtime.
export const encounterVariants = [
  { name: 'Contrat et boss', experimental: [] as Constraint[] },
  ...Array.from({ length: 6 }, (_, index) => familiesC(phaseAt(25 + index, DEFAULT_CONFIG))[0]),
];

export function variantKeys(window: BuildWindow): number[] {
  if (window === 'S+' || window === 'S') return [0, 1, 2, 3, 4, 5, 6];
  if (window === 'II' || window === 'III') return [0, 1, 3, 6];
  return [0];
}

export const excludedMathCards = new Set(['D1', 'D2', 'T3']);
