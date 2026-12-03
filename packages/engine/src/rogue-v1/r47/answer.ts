import { constraintHolds } from '../../math/constraints';
import { evaluateParsed, parseExpression } from '../../math/grammar';
import { expressionValue, inspectExpression } from '../math';
import type { Puzzle, Solution } from '../model';
import type { EncounterConstraint } from './spec';
import type { Constraint } from '../../math/constraints';

const displaySymbol = (symbol: string | number) => symbol === '*' ? '×' : symbol === '-' ? '−' : String(symbol);
export function describeConstraint(rule: Constraint): string {
  switch (rule.type) {
    case 'count': {
      const symbol = displaySymbol(rule.symbol);
      if (rule.min === rule.max) return `${symbol} : exactement ${rule.min}`;
      if (rule.min !== undefined && rule.max !== undefined) return `${symbol} : ${rule.min} à ${rule.max}`;
      return rule.min !== undefined ? `${symbol} : au moins ${rule.min}` : `${symbol} : au plus ${rule.max}`;
    }
    case 'compare': return `Nombre de ${displaySymbol(rule.left)} ${rule.relation} nombre de ${displaySymbol(rule.right)}`;
    case 'first-digit': return `Premier chiffre : ${rule.digit}`;
    case 'last-digit': return `Dernier chiffre : ${rule.digit}`;
    case 'first-operator': return `Première opération : ${displaySymbol(rule.operator)}`;
    case 'last-operator': return `Dernière opération : ${displaySymbol(rule.operator)}`;
    case 'first-last-digit-equal': return 'Premier et dernier chiffres identiques';
    case 'first-last-operator-equal': return 'Première et dernière opérations identiques';
    case 'no-adjacent-equal-digits': return 'Chiffres voisins différents';
    case 'no-adjacent-equal-operators': return 'Opérations voisines différentes';
    case 'operator-cycle': return `Cycle des opérations : ${rule.pattern.map(displaySymbol).join(' → ')}`;
  }
}

export function constraintStatus(expression: string, constraints: EncounterConstraint[]) {
  const parsed = parseExpression(expression);
  return constraints.map((constraint) => ({
    label: `${constraint.card ?? (constraint.source === 'boss' ? 'Boss' : 'Rencontre')} · ${describeConstraint(constraint.rule)}`,
    satisfied: parsed ? constraintHolds(constraint.rule, parsed) : null,
  }));
}

export function inspectPuzzleExpression(expression: string, puzzle: Puzzle, legacyMagnitude: number): Solution | null {
  const proof = puzzle.r47;
  if (!proof) return inspectExpression(expression, puzzle.rules, legacyMagnitude);
  const parsed = parseExpression(expression);
  if (!parsed || parsed.digits.length > proof.maxOperands ||
    !parsed.digits.every((digit) => puzzle.rules.numbers.includes(digit)) ||
    !parsed.operators.every((op) => puzzle.rules.operations.includes(op)) ||
    !evaluateParsed(parsed, proof.magnitude).withinMagnitude ||
    !proof.constraints.every(({ rule }) => constraintHolds(rule, parsed))) return null;
  return { expression, operands: parsed.digits.length, multiplications: parsed.operators.filter((op) => op === '*').length };
}
export function puzzleValue(expression: string, puzzle: Puzzle): number | null {
  if (!puzzle.r47) return expressionValue(expression);
  const parsed = parseExpression(expression);
  return parsed ? evaluateParsed(parsed, puzzle.r47.magnitude).value : null;
}
