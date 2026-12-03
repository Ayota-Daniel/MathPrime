import { operatorShape, parseExpression, structuralForm } from '../../math/grammar';
import { puzzleSeconds } from '../cards';
import type { RecentEncounter } from '../difficulty';
import type { Pool, RogueGenerator } from '../generator';
import type { Config, Effect, Phase, Puzzle, Solution } from '../model';
import { catalogueKeys, cataloguePayload } from './catalogue-data';
import type { Catalogue, CatalogueRow } from './catalogue-types';
import { buildObligations, catalogueRules, encounterKey, mandatoryBossRules, phaseKey, R47_ENGINE, R47_SEARCH } from './spec';

const MAX_SHARDS = 2;
const MAX_ESTIMATED_BYTES = 1_600_000;
const encodedBytes = Object.values(cataloguePayload).reduce((sum, shard) => sum + shard.length * 2, 0) + catalogueKeys.length * 96;
const keys = new Set(catalogueKeys);
// The decoded catalogue is immutable. Replay and foreground sessions share
// the same cache and memory budget, including during archive replacement.
const shards = new Map<string, { bytes: number; data: Catalogue }>();
let retainedBytes = encodedBytes;
let peakBytes = encodedBytes;

function solution(row: CatalogueRow): Solution {
  const expression = row[1];
  return { expression, operands: (expression.length + 1) / 2, multiplications: [...expression].filter((x) => x === '*').length };
}

/** No search, automaton, graph or RNG is allocated in the playtest runtime. */
export class CatalogueGenerator implements RogueGenerator {
  private decodeCount = 0;
  private evictions = 0;
  private selections = 0;
  private samples: number[] = [];
  private reserved: { key: string; result: ReturnType<RogueGenerator['generate']> } | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  diagnostics() {
    const sorted = [...this.samples].sort((a, b) => a - b);
    const percentile = (fraction: number) => sorted[Math.ceil(sorted.length * fraction) - 1] ?? 0;
    return { engine: R47_ENGINE, selections: this.selections, decodes: this.decodeCount, evictions: this.evictions,
      estimatedBytes: retainedBytes, peakEstimatedBytes: peakBytes, limitBytes: MAX_ESTIMATED_BYTES,
      samples: sorted.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95), p99Ms: percentile(0.99), maxMs: percentile(1) };
  }

  private load(phase: Phase): Catalogue | null {
    const key = phaseKey(phase);
    const existing = shards.get(key);
    if (existing) {
      shards.delete(key);
      shards.set(key, existing);
      return existing.data;
    }
    const raw = cataloguePayload[key];
    if (!raw) return null;
    // Includes string storage plus a conservative multiplier for decoded objects and arrays.
    const bytes = raw.length * 14;
    if (encodedBytes + bytes > MAX_ESTIMATED_BYTES) return null;
    while (shards.size >= MAX_SHARDS || retainedBytes + bytes > MAX_ESTIMATED_BYTES) {
      const oldest = shards.keys().next().value!;
      retainedBytes -= shards.get(oldest)!.bytes;
      shards.delete(oldest);
      this.evictions++;
    }
    const data = JSON.parse(raw) as Catalogue;
    shards.set(key, { bytes, data });
    this.decodeCount++;
    retainedBytes += bytes;
    peakBytes = Math.max(peakBytes, retainedBytes);
    return data;
  }

  covers(config: Config, effects: Effect[], phase: Phase): boolean {
    return config.r47?.engine === R47_ENGINE && config.minimumTargets <= 2 &&
      config.search.maxOperands === R47_SEARCH.maxOperands && config.search.magnitude === R47_SEARCH.magnitude &&
      config.search.maxTarget === R47_SEARCH.maxTarget && config.rules.numbers.join(',') === '3,5,7' &&
      config.rules.operations.join(',') === '+,-,*' &&
      Object.entries(config.rules.minimumOccurrences).every(([digit, count]) => digit === '7' || count === 0) &&
      keys.has(encounterKey(phase, catalogueRules(config, effects, phase)));
  }

  pool(config: Config, effects: Effect[], phase: Phase): Pool {
    const rules = catalogueRules(config, effects, phase);
    const key = encounterKey(phase, rules);
    const pool = this.covers(config, effects, phase) ? this.load(phase)?.[key] : undefined;
    if (!pool) return { candidates: [], rules, states: 0, diagnostics: ['catalogue-unavailable'] };
    return { rules, states: pool.states, rawCandidates: pool.raw, variant: pool.family, diagnostics: [...pool.rejected],
      candidates: pool.rows.map((row) => ({ target: row[0], solution: solution(row) })) };
  }

  private reservationKey(config: Config, effects: Effect[], phase: Phase, random: number, carry: number,
    previous: number | null, recent: RecentEncounter[]): string {
    return JSON.stringify([config.r47, config.search, phase, effects, random, carry, previous, recent.map((r) => [r.target, r.expression])]);
  }

  reserve(config: Config, effects: Effect[], phase: Phase, random: number, carry: number,
    previous: number | null, recent: RecentEncounter[]) {
    this.reserved = null;
    const result = this.generate(config, effects, phase, random, carry, previous, recent);
    if (result.puzzle) this.reserved = { key: this.reservationKey(config, effects, phase, random, carry, previous, recent), result };
  }

  generate(config: Config, effects: Effect[], phase: Phase, random: number, carry: number,
    previous: number | null, recent: RecentEncounter[] = []): { puzzle: Puzzle | null; diagnostics: string[] } {
    const reserved = this.reserved;
    this.reserved = null;
    if (reserved && reserved.key === this.reservationKey(config, effects, phase, random, carry, previous, recent)) return reserved.result;
    const start = this.now();
    const result = this.select(config, effects, phase, random, carry, previous, recent);
    this.samples.push(Math.max(0, this.now() - start));
    if (this.samples.length > 256) this.samples.shift();
    this.selections++;
    return result;
  }

  private select(config: Config, effects: Effect[], phase: Phase, random: number, carry: number,
    previous: number | null, recent: RecentEncounter[]): { puzzle: Puzzle | null; diagnostics: string[] } {
    const rules = catalogueRules(config, effects, phase);
    const key = encounterKey(phase, rules);
    const pool = this.covers(config, effects, phase) ? this.load(phase)?.[key] : undefined;
    if (!pool || !(random >= 0 && random < 1)) return { puzzle: null, diagnostics: ['catalogue-unavailable'] };
    const diagnostics = [...pool.rejected];
    const choices = preferVariety(pool.rows, previous, recent, diagnostics);
    const row = choices[Math.floor(random * choices.length)];
    if (!row) return { puzzle: null, diagnostics: [...diagnostics, 'no-new-target'] };
    const constraints = [...buildObligations(rules), ...mandatoryBossRules(phase).map((rule) => ({ source: 'boss' as const, rule })),
      ...pool.experimental.map((rule) => ({ source: 'encounter' as const, rule }))];
    const seconds = puzzleSeconds(config, effects, phase, carry);
    const witness = solution(row);
    const estimatedCost = 5 * witness.operands + 4 * constraints.length;
    return { diagnostics, puzzle: {
      ...witness, target: row[0], rules, difficulty: phase.difficulty, seconds,
      minimumStars: phase.act === 3 && (phase.boss ? phase.index >= 1 : phase.index === 2) ? 2 : 1,
      candidateCount: pool.rows.length, estimatedCost, warnings: estimatedCost > seconds ? ['heuristic-cost-exceeds-time'] : [],
      obligationDiagnostics: [], variant: pool.family,
      generation: { profile: 'r4.7', rawCandidates: pool.raw, selectedCandidates: choices.length,
        progressionFallback: pool.rejected.length > 0, notes: [`admissible:${pool.admissible}`, ...diagnostics] },
      r47: { key: `${key}/${row[0]}`, engine: R47_ENGINE, magnitude: config.search.magnitude, maxOperands: config.search.maxOperands,
        constraints, optimalSequences: row[2], multiplications: [row[3], row[4]] },
    } };
  }
}

function preferVariety(rows: CatalogueRow[], previous: number | null, recent: RecentEncounter[], notes: string[]) {
  let choices = rows.filter(([target]) => target !== previous);
  const apply = (preferred: CatalogueRow[], note: string) => {
    if (preferred.length) choices = preferred;
    else if (recent.length) notes.push(note);
  };
  const recentTargets = new Set(recent.map(({ target }) => target));
  apply(choices.filter(([target]) => !recentTargets.has(target)), 'recent-target-preference-relaxed');
  const parsed = recent.slice(-3).map(({ expression }) => parseExpression(expression)!);
  const forms = new Set(parsed.map(structuralForm));
  const shapes = new Set(parsed.map(operatorShape));
  apply(choices.filter((row) => !forms.has(structuralForm(parseExpression(row[1])!))), 'recent-form-preference-relaxed');
  apply(choices.filter((row) => !shapes.has(operatorShape(parseExpression(row[1])!))), 'recent-shape-preference-relaxed');
  return choices;
}
