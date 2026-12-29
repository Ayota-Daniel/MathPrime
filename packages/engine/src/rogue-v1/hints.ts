import type { Config, Puzzle } from './model';

export function hintCapacity(config: Config) {
  return config.hintEconomy?.capacity ?? config.hints;
}

export function hintGain(config: Config, reserve: number) {
  return Math.max(0, Math.min(config.hintEconomy?.recharge ?? 1, hintCapacity(config) - reserve));
}

export function hintGainLabel(gain: number) {
  return `+${gain} indice${gain === 1 ? '' : 's'}`;
}

const readable = (text: string) => text.replace(/\*/g, '×').replace(/-/g, '−');

/** Each paid hint adds tokens to one certified witness. */
export function fragmentHint(puzzle: Puzzle, index: number): string | null {
  const { expression, operands } = puzzle;
  const first = Math.max(2, 2 * Math.ceil(operands / 3) - 1);
  const second = Math.min(expression.length - 2, Math.max(first + 2, Math.floor(expression.length * 2 / 3)));
  const lengths = operands === 1 ? [1] : operands === 2 ? [1, expression.length] : [first, second, expression.length];
  const end = lengths[index];
  if (!end) return null;
  const prefix = readable(expression.slice(0, end));
  return end === expression.length ? `Solution optimale : ${prefix}` : `Début de la solution : ${prefix}…`;
}

/** The universal fact comes from the exact optimum graph. Fragments use one certified witness. */
export function catalogueHint(puzzle: Puzzle, index: number): string | null {
  const proof = puzzle.r47;
  if (!proof || index < 0 || index > 2 || puzzle.operands < 3) return null;
  if (index === 0) {
    const [min, max] = proof.multiplications;
    const visibleMin = Math.max(0, ...proof.constraints.map(({ rule }) => rule.type === 'count' && rule.symbol === '*' ? rule.min ?? 0 : 0));
    const visibleMax = Math.min(Infinity, ...proof.constraints.map(({ rule }) => rule.type === 'count' && rule.symbol === '*' ? rule.max ?? Infinity : Infinity));
    if (min > visibleMin) return `Tout optimum nécessite au moins ${min} multiplication(s).`;
    if (max < visibleMax) return max === 0 ? 'Aucun optimum n’utilise de multiplication.' : `Tout optimum utilise au plus ${max} multiplication(s).`;
    const negative = [...puzzle.expression].filter((token) => token === '-').length;
    const visibleSubtraction = Math.max(0, ...proof.constraints.map(({ rule }) => {
      if (rule.type === 'count' && rule.symbol === '-') return rule.min ?? 0;
      return (rule.type === 'first-operator' || rule.type === 'last-operator') && rule.operator === '-' ? 1 : 0;
    }));
    return negative !== visibleSubtraction
      ? `Un témoin optimal utilise ${negative} soustraction(s).`
      : `Un témoin optimal comporte ${puzzle.operands - puzzle.multiplications} terme(s) séparés par + ou −.`;
  }
  const end = Math.min(puzzle.expression.length - 1, index === 1 ? (puzzle.operands >= 5 ? 3 : 2) : (puzzle.operands >= 5 ? 5 : 4));
  return `${index === 1 ? 'Début du témoin' : 'Même témoin, prolongé'} : ${readable(puzzle.expression.slice(0, end))}…`;
}

/** Facts about a valid constrained witness, never the expression itself. */
export function progressiveHint(puzzle: Puzzle, index: number): string {
  const multiplicationCount = (puzzle.expression.match(/\*/g) ?? []).length;
  const sevenCount = (puzzle.expression.match(/7/g) ?? []).length;
  const subtractionCount = (puzzle.expression.match(/-/g) ?? []).length;
  const hints = [
    `Une solution valide utilise ${multiplicationCount} multiplication(s).`,
    `Une solution valide utilise exactement ${sevenCount} fois le chiffre 7.`,
    `Une solution valide utilise ${subtractionCount} soustraction(s).`,
  ];
  if (!hints[index]) throw new Error('no-more-partial-hints');
  return hints[index];
}
