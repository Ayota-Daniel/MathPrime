import { canonicalConstraints, constraintHolds } from '../../math/constraints';
import { evaluateParsed, parseExpression } from '../../math/grammar';
import { expressionValue, inspectExpression } from '../math';
import type { Puzzle, Solution } from '../model';
import type { EncounterConstraint } from './spec';
import { R47C_ENGINE } from './spec-c';
import { R48_CATALOGUE } from '../r48/registry';
import type { Constraint } from '../../math/constraints';

const displaySymbol = (symbol: string | number) => symbol === '*' ? '×' : symbol === '-' ? '−' : String(symbol);
// Existing input fields and the durable journal accept 150 characters. An
// alternating expression of 75 operands uses 149 characters.
export const MAX_ROGUE_EXPRESSION_LENGTH = 150;
const MAX_PLAYED_OPERANDS = 75;

export function hasFragmentHints(engine: string | undefined): boolean {
  return engine === R47C_ENGINE || engine === R48_CATALOGUE;
}

export function preservesProofLimit(puzzle: Puzzle): boolean {
  return Boolean(puzzle.r47 && !hasFragmentHints(puzzle.r47.engine));
}

export function exceedsTechnicalLimit(expression: string, puzzle: Puzzle): boolean {
  return hasFragmentHints(puzzle.r47?.engine) && expression.length > MAX_ROGUE_EXPRESSION_LENGTH;
}
export function describeConstraint(rule: Constraint): string {
  switch (rule.type) {
    case 'count': {
      const symbol = displaySymbol(rule.symbol);
      if (rule.min === rule.max) return `${symbol} : exactement ${rule.min}`;
      if (rule.min !== undefined && rule.max !== undefined) return `${symbol} : ${rule.min} à ${rule.max}`;
      return rule.min !== undefined ? `${symbol} : au moins ${rule.min}` : `${symbol} : au plus ${rule.max}`;
    }
    case 'compare': return `Nombre de ${displaySymbol(rule.left)} ${rule.relation.replace('>=', '≥').replace('<=', '≤').replace('!=', '≠')} nombre de ${displaySymbol(rule.right)}`;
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

type RuleGroup = { rule: Constraint; origins: EncounterConstraint[] };
const prepared = new WeakMap<EncounterConstraint[], RuleGroup[]>();

/** Presentation only. Proofs, scoring and replay always use the full original list. */
export function effectiveConstraints(constraints: EncounterConstraint[]): RuleGroup[] {
  const cached = prepared.get(constraints);
  if (cached) return cached;
  const groups = new Map<string, RuleGroup>();
  const required = new Set<string | number>();
  let alternating = false;
  for (const origin of constraints) {
    const { rule } = origin;
    if (rule.type === 'first-digit' || rule.type === 'last-digit') required.add(rule.digit);
    if (rule.type === 'first-operator' || rule.type === 'last-operator') required.add(rule.operator);
    if (rule.type === 'operator-cycle' && rule.pattern.every((op, i, pattern) =>
      op !== pattern[(i + 1) % pattern.length])) alternating = true;

    const key = rule.type === 'count' ? `count:${rule.symbol}` : canonicalConstraints([rule]);
    const group = groups.get(key) ?? { rule, origins: [] };
    group.origins.push(origin);
    if (rule.type === 'count' && group.rule.type === 'count') {
      const min = Math.max(rule.min ?? 0, group.rule.min ?? 0);
      const max = Math.min(rule.max ?? Infinity, group.rule.max ?? Infinity);
      group.rule = { type: 'count', symbol: rule.symbol, ...((min > 0 || max === Infinity) && { min }), ...(max !== Infinity && { max }) };
    }
    groups.set(key, group);
  }
  const effective = [...groups.values()].filter((group) => {
    const { rule } = group;
    if (rule.type === 'no-adjacent-equal-operators' && alternating) return false;
    if (rule.type !== 'count' || !required.has(rule.symbol) || rule.min !== 1) return true;
    if (rule.max === undefined) return false;
    group.rule = { type: 'count', symbol: rule.symbol, max: rule.max };
    return true;
  });
  prepared.set(constraints, effective);
  return effective;
}

function shortLabel(rule: Constraint) {
  switch (rule.type) {
    case 'count': {
      const symbol = displaySymbol(rule.symbol);
      if (rule.min === rule.max) return `Nb ${symbol} = ${rule.min}`;
      if (rule.min !== undefined && rule.max !== undefined) return `${rule.min} ≤ Nb ${symbol} ≤ ${rule.max}`;
      return rule.min !== undefined ? `Nb ${symbol} ≥ ${rule.min}` : `Nb ${symbol} ≤ ${rule.max}`;
    }
    case 'compare': return `Nb ${displaySymbol(rule.left)} ${rule.relation.replace('>=', '≥').replace('<=', '≤').replace('!=', '≠')} Nb ${displaySymbol(rule.right)}`;
    case 'first-digit': return `Début ${rule.digit}`;
    case 'last-digit': return `Fin ${rule.digit}`;
    case 'first-operator': return `1ʳᵉ op. ${displaySymbol(rule.operator)}`;
    case 'last-operator': return `Dernière op. ${displaySymbol(rule.operator)}`;
    case 'first-last-digit-equal': return 'Même chiffre aux extrémités';
    case 'first-last-operator-equal': return 'Même op. aux extrémités';
    case 'no-adjacent-equal-digits': return 'Chiffres voisins distincts';
    case 'no-adjacent-equal-operators': return 'Op. voisines distinctes';
    case 'operator-cycle': return `Cycle ${rule.pattern.map(displaySymbol).join(' → ')}`;
  }
}

export function constraintStatus(expression: string, constraints: EncounterConstraint[], compact = false) {
  const parsed = parseExpression(expression);
  return effectiveConstraints(constraints).map(({ rule, origins }) => {
    const sources = new Set(origins.map(({ source, card }) =>
      card ?? (source === 'build' ? 'Contrat' : source === 'boss' ? 'Boss' : 'Rencontre')));
    return {
      label: compact ? shortLabel(rule) : `${[...sources].join(' + ')} · ${describeConstraint(rule)}`,
      satisfied: parsed ? constraintHolds(rule, parsed) : null,
    };
  });
}

export function inspectPuzzleExpression(expression: string, puzzle: Puzzle, legacyMagnitude: number): Solution | null {
  const proof = puzzle.r47;
  if (!proof) return inspectExpression(expression, puzzle.rules, legacyMagnitude);
  const parsed = parseExpression(expression);
  const maximumOperands = preservesProofLimit(puzzle) ? proof.maxOperands : MAX_PLAYED_OPERANDS;
  if (!parsed || parsed.digits.length > maximumOperands ||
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
