import { atLeast, atMost, compare, exactly } from '../../math/constraints';
import type { Constraint } from '../../math/constraints';

export const R48_RULESET = 'rogue-v1-r4.8-1';
export const R48R_RULESET = 'rogue-v1-r4.8-2';
export const isMathRuleset = (value: unknown) => value === R48_RULESET || value === R48R_RULESET;
export const R48_CATALOGUE = 'r4.7a-exact/builds-1';
export const R48_BUILD_REGISTRY = 'mathematical-builds-1';

export interface MathBuild {
  id: string;
  name: string;
  family: string;
  level: 1 | 2 | 3;
  clauses: Constraint[];
  evolvesTo: string[];
  example: string;
  exampleTarget: number;
}

// Examples teach the build. They are never used as the current encounter.
export const MATH_BUILDS: readonly MathBuild[] = [
  { id: 'CH1', name: 'Double trois', family: 'Chiffres', level: 1,
    clauses: [atLeast(3, 2)], evolvesTo: ['CH6'], example: '3+5+7*7-3', exampleTarget: 54 },
  { id: 'CH2', name: 'Double cinq', family: 'Chiffres', level: 1,
    clauses: [atLeast(5, 2)], evolvesTo: ['CH6'], example: '5+7*7-5', exampleTarget: 49 },
  { id: 'CH3', name: 'Double sept', family: 'Chiffres', level: 1,
    clauses: [atLeast(7, 2)], evolvesTo: ['CH4'], example: '7*7-3-5', exampleTarget: 41 },
  { id: 'CH4', name: 'Deux sept et un trois', family: 'Chiffres', level: 2,
    clauses: [exactly(7, 2), atLeast(3, 1)], evolvesTo: [], example: '3*5*7-3-5-7', exampleTarget: 90 },
  { id: 'CH5', name: 'Les cinq en tête', family: 'Chiffres', level: 3,
    clauses: [atMost(3, 1), atLeast(5, 2), atLeast(7, 1)], evolvesTo: [], example: '3*5*7-5-7', exampleTarget: 93 },
  { id: 'CH6', name: 'Deux trois, deux cinq', family: 'Chiffres', level: 3,
    clauses: [exactly(3, 2), exactly(5, 2)], evolvesTo: [], example: '3*3*7+5*5-7', exampleTarget: 81 },
  { id: 'O2', name: 'Multiplication unique', family: 'Opérateurs', level: 1,
    clauses: [exactly('*', 1)], evolvesTo: ['O5'], example: '3+3*3+7', exampleTarget: 19 },
  { id: 'O3', name: 'Addition unique', family: 'Opérateurs', level: 1,
    clauses: [exactly('+', 1), atLeast('-', 1)], evolvesTo: ['O4', 'O7', 'O8'], example: '5+5*7-3', exampleTarget: 37 },
  { id: 'O4', name: 'Plan de soustraction', family: 'Opérateurs', level: 2,
    clauses: [atLeast('-', 2), atMost('+', 1)], evolvesTo: [], example: '3*5*7-3-3*5', exampleTarget: 87 },
  { id: 'O5', name: 'Double multiplication', family: 'Opérateurs', level: 3,
    clauses: [exactly('*', 2), atMost('+', 1)], evolvesTo: [], example: '3*5*5+7-3-3', exampleTarget: 76 },
  { id: 'O7', name: 'Soustraction unique, budgets doubles', family: 'Opérateurs', level: 2,
    clauses: [atMost('+', 2), exactly('-', 1), atMost('*', 2)], evolvesTo: [], example: '3+5*7+7*7-3', exampleTarget: 84 },
  { id: 'O8', name: 'Multiplications sous contrôle', family: 'Opérateurs', level: 2,
    clauses: [atMost('*', 3), atMost('+', 1), atLeast('-', 1)], evolvesTo: [], example: '3*5*7-7-7', exampleTarget: 91 },
  { id: 'Q1', name: 'Les trois au moins autant', family: 'Comparaisons', level: 1,
    clauses: [compare(3, '>=', 7), atLeast(7, 1)], evolvesTo: ['Q5'], example: '3+5+7*7-3', exampleTarget: 54 },
  { id: 'Q2', name: 'Les cinq majoritaires', family: 'Comparaisons', level: 1,
    clauses: [compare(5, '>', 7)], evolvesTo: [], example: '3+3+3*3*5', exampleTarget: 51 },
  { id: 'Q3', name: 'Priorité aux soustractions', family: 'Comparaisons', level: 2,
    clauses: [compare('+', '<', '-')], evolvesTo: ['Q6'], example: '3*5*7-5-7', exampleTarget: 93 },
  { id: 'Q5', name: 'Équilibre des trois et sept', family: 'Comparaisons', level: 3,
    clauses: [compare(3, '=', 7), atLeast(7, 1)], evolvesTo: [], example: '3*5*7-3-5-7', exampleTarget: 90 },
  { id: 'Q6', name: 'Équilibre des signes', family: 'Comparaisons', level: 3,
    clauses: [compare('+', '=', '-'), atLeast('-', 1)], evolvesTo: [], example: '7*7+7*7-7', exampleTarget: 91 },
  { id: 'P1', name: 'Ouverture au trois', family: 'Positions', level: 1,
    clauses: [{'type': 'first-digit', 'digit': 3}], evolvesTo: [], example: '3*5*5', exampleTarget: 75 },
  { id: 'P2', name: 'Dernier chiffre cinq', family: 'Positions', level: 1,
    clauses: [{'type': 'last-digit', 'digit': 5}], evolvesTo: [], example: '3+3*5*5-5', exampleTarget: 73 },
  { id: 'P3', name: 'Extrémités jumelles', family: 'Positions', level: 1,
    clauses: [{'type': 'first-last-digit-equal'}], evolvesTo: ['P4'], example: '3+3+3*7*3', exampleTarget: 69 },
  { id: 'P4', name: 'Du sept au trois', family: 'Positions', level: 2,
    clauses: [{'type': 'first-digit', 'digit': 7}, {'type': 'last-digit', 'digit': 3}], evolvesTo: [], example: '7+3*5*7-3-3', exampleTarget: 106 },
  { id: 'P5', name: 'De la multiplication à la soustraction', family: 'Positions', level: 3,
    clauses: [{'type': 'first-operator', 'operator': '*'}, {'type': 'last-operator', 'operator': '-'}], evolvesTo: [], example: '3*5*7+3-5-7', exampleTarget: 96 },
  { id: 'P6', name: 'Signes en miroir', family: 'Positions', level: 2,
    clauses: [{'type': 'first-digit', 'digit': 5}, {'type': 'first-last-operator-equal'}], evolvesTo: [], example: '5*3+7+3*5*5', exampleTarget: 97 },
  { id: 'A1', name: 'Chiffres alternés', family: 'Alternances', level: 1,
    clauses: [{'type': 'no-adjacent-equal-digits'}], evolvesTo: ['A3', 'A4'], example: '3*7*3+7-3', exampleTarget: 67 },
  { id: 'A2', name: 'Opérateurs alternés', family: 'Alternances', level: 1,
    clauses: [{'type': 'no-adjacent-equal-operators'}], evolvesTo: ['A3', 'A5'], example: '3+7*7+7', exampleTarget: 59 },
  { id: 'A3', name: 'Double alternance', family: 'Alternances', level: 2,
    clauses: [{'type': 'no-adjacent-equal-digits'}, {'type': 'no-adjacent-equal-operators'}], evolvesTo: ['A6'], example: '3+5*7+5*7', exampleTarget: 73 },
  { id: 'A4', name: 'Chiffres alternés, addition limitée', family: 'Alternances', level: 2,
    clauses: [{'type': 'no-adjacent-equal-digits'}, atMost('+', 1)], evolvesTo: [], example: '3*5*7-3-7-3', exampleTarget: 92 },
  { id: 'A5', name: 'Deux soustractions séparées', family: 'Alternances', level: 3,
    clauses: [{'type': 'no-adjacent-equal-operators'}, exactly('-', 2)], evolvesTo: [], example: '3+5-3+7*7-3', exampleTarget: 51 },
  { id: 'A6', name: 'Double alternance, fin en moins', family: 'Alternances', level: 3,
    clauses: [{'type': 'no-adjacent-equal-digits'}, {'type': 'no-adjacent-equal-operators'}, {'type': 'last-operator', 'operator': '-'}], evolvesTo: [], example: '5+3*5+7*5+7-3', exampleTarget: 59 },
  { id: 'C1', name: 'Cycle multiplication et addition', family: 'Cycles', level: 1,
    clauses: [{'type': 'operator-cycle', 'pattern': ['*', '+']}], evolvesTo: ['C3', 'C5'], example: '3*3+5*7+7', exampleTarget: 51 },
  { id: 'C3', name: 'Une addition, deux multiplications', family: 'Cycles', level: 2,
    clauses: [{'type': 'operator-cycle', 'pattern': ['+', '*', '*']}], evolvesTo: [], example: '5+3*5*5+5*5', exampleTarget: 105 },
  { id: 'C5', name: 'Cycle à trois opérations', family: 'Cycles', level: 3,
    clauses: [{'type': 'operator-cycle', 'pattern': ['+', '*', '-']}, {'type': 'no-adjacent-equal-digits'}], evolvesTo: [], example: '3+7*3-7+5*7', exampleTarget: 52 },
];

export const mathBuildById = new Map(MATH_BUILDS.map((build) => [build.id, build]));
