import { operatorShape, parseExpression, structuralForm } from '../../math/grammar';
import { puzzleSeconds } from '../cards';
import type { RecentEncounter } from '../difficulty';
import type { Pool, RogueGenerator } from '../generator';
import type { Config, Effect, Phase, Puzzle, Solution } from '../model';
import { catalogueKeys, cataloguePayload } from './catalogue-data';
import { catalogueIndex, catalogueKeys as keysC, cataloguePayload as payloadC } from './catalogue-data-c';
import { decodedShardBytes, encodedCatalogueBytes, MAX_ESTIMATED_BYTES } from './memory';
import type { Catalogue, CataloguePool, CatalogueRow } from './catalogue-types';
import { buildObligations, catalogueRules, encounterKey, mandatoryBossRules, phaseKey, R47_ENGINE, R47_SEARCH } from './spec';
import { encounterKeyC, R47C_ENGINE } from './spec-c';
import { mathCataloguePayload } from '../r48/catalogue-data';
import { MAX_MATH_CATALOGUE_BYTES } from '../r48/catalogue-spec';
import { mathPoolReference } from '../r48/choices';
import { mathBuildById, R48_BUILD_REGISTRY, R48_CATALOGUE } from '../r48/registry';
import { excludedMathCards } from '../r48/windows';

const MAX_SHARDS = 2;
const encodedBytes = encodedCatalogueBytes(cataloguePayload, catalogueKeys.length) + encodedCatalogueBytes(payloadC, keysC.length);
const mathBytes = encodedCatalogueBytes(mathCataloguePayload, Object.keys(mathCataloguePayload).length);
const keys = new Set(catalogueKeys);
// The decoded catalogue is immutable. Replay and foreground sessions share
// the same cache and memory budget, including during archive replacement.
const shards = new Map<string, { bytes: number; data: unknown }>();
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

  constructor(private readonly now: () => number = Date.now, private readonly engine = R47_ENGINE) {}

  diagnostics() {
    const sorted = [...this.samples].sort((a, b) => a - b);
    const percentile = (fraction: number) => sorted[Math.ceil(sorted.length * fraction) - 1] ?? 0;
    const math = this.engine === R48_CATALOGUE;
    return { engine: this.engine, selections: this.selections, decodes: this.decodeCount, evictions: this.evictions,
      estimatedBytes: retainedBytes + (math ? mathBytes : 0), peakEstimatedBytes: peakBytes + (math ? mathBytes : 0),
      limitBytes: math ? MAX_MATH_CATALOGUE_BYTES : MAX_ESTIMATED_BYTES,
      samples: sorted.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95), p99Ms: percentile(0.99), maxMs: percentile(1) };
  }

  private load(phase: Phase, encounter: string, revisionC: boolean): CataloguePool | undefined {
    const key = revisionC ? catalogueIndex[encounter] : phaseKey(phase);
    const cacheKey = revisionC ? `c:${key}` : key;
    const data = this.decode(cacheKey, (revisionC ? payloadC : cataloguePayload)[key]);
    return revisionC ? data as CataloguePool | undefined : (data as Catalogue | undefined)?.[encounter];
  }

  private decode(cacheKey: string, raw?: string): unknown {
    const existing = shards.get(cacheKey);
    if (existing) {
      shards.delete(cacheKey);
      shards.set(cacheKey, existing);
      return existing.data;
    }
    if (!raw) return;
    const bytes = decodedShardBytes(raw);
    const limit = Math.min(MAX_ESTIMATED_BYTES, MAX_MATH_CATALOGUE_BYTES - mathBytes);
    if (encodedBytes + bytes > limit) return;
    while (shards.size >= MAX_SHARDS || retainedBytes + bytes > limit) {
      const oldest = shards.keys().next().value!;
      retainedBytes -= shards.get(oldest)!.bytes;
      shards.delete(oldest);
      this.evictions++;
    }
    const data: unknown = JSON.parse(raw);
    shards.set(cacheKey, { bytes, data });
    this.decodeCount++;
    retainedBytes += bytes;
    peakBytes = Math.max(peakBytes, retainedBytes);
    return data;
  }

  covers(config: Config, effects: Effect[], phase: Phase): boolean {
    const engine = config.r47?.engine;
    const rules = catalogueRules(config, effects, phase);
    const fixedDomain = config.minimumTargets <= 2 &&
      config.search.maxOperands === R47_SEARCH.maxOperands && config.search.magnitude === R47_SEARCH.magnitude &&
      config.search.maxTarget === R47_SEARCH.maxTarget && config.rules.numbers.join(',') === '3,5,7' &&
      config.rules.operations.join(',') === '+,-,*' &&
      Object.entries(config.rules.minimumOccurrences).every(([digit, count]) => digit === '7' || count === 0);
    if (!fixedDomain) return false;
    if (engine === R48_CATALOGUE) {
      return config.r48?.registry === R48_BUILD_REGISTRY && buildObligations(rules).length === 0 &&
        !effects.some(({ id }) => excludedMathCards.has(id)) && Boolean(mathPoolReference(config, phase));
    }
    return (engine === R47_ENGINE || engine === R47C_ENGINE) &&
      (engine === R47C_ENGINE ? catalogueIndex[encounterKeyC(phase, rules)] !== undefined : keys.has(encounterKey(phase, rules)));
  }

  private findPool(config: Config, effects: Effect[], phase: Phase, rules: Config['rules']) {
    if (!this.covers(config, effects, phase)) return null;
    if (config.r48) {
      const reference = mathPoolReference(config, phase)!;
      const rows = this.decode(`math:${reference.key}`, reference.raw) as CatalogueRow[] | undefined;
      if (!rows) return null;
      const pool: CataloguePool = { rows, family: reference.variant.name, experimental: reference.variant.experimental,
        raw: rows.length, admissible: rows.length, states: 0, rejected: [] };
      return { pool, key: reference.key };
    }
    const revisionC = config.r47?.engine === R47C_ENGINE;
    const key = revisionC ? encounterKeyC(phase, rules) : encounterKey(phase, rules);
    const pool = this.load(phase, key, revisionC);
    return pool ? { pool, key } : null;
  }

  pool(config: Config, effects: Effect[], phase: Phase): Pool {
    const rules = catalogueRules(config, effects, phase);
    const pool = this.findPool(config, effects, phase, rules)?.pool;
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
    const found = this.findPool(config, effects, phase, rules);
    if (!found || !(random >= 0 && random < 1)) return { puzzle: null, diagnostics: ['catalogue-unavailable'] };
    const { pool, key } = found;
    const weighted = config.r47?.engine !== R47_ENGINE;
    const diagnostics = [...pool.rejected];
    const choices = preferVariety(pool.rows, previous, recent, diagnostics, weighted);
    const row = weighted ? weightedChoice(choices, recent, random) : choices[Math.floor(random * choices.length)];
    if (!row) return { puzzle: null, diagnostics: [...diagnostics, 'no-new-target'] };
    const build = config.r48?.buildId ? mathBuildById.get(config.r48.buildId) : undefined;
    const obligations = build ? build.clauses.map((rule) => ({ source: 'build' as const, buildId: build.id, rule })) : buildObligations(rules);
    const constraints = [...obligations, ...mandatoryBossRules(phase).map((rule) => ({ source: 'boss' as const, rule })),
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
      r47: { key: `${key}/${row[0]}`, engine: config.r47!.engine, magnitude: config.search.magnitude, maxOperands: config.search.maxOperands,
        constraints, optimalSequences: row[2], multiplications: [row[3], row[4]] },
    } };
  }
}

function preferVariety(rows: CatalogueRow[], previous: number | null, recent: RecentEncounter[], notes: string[], revisionC: boolean) {
  let choices = rows.filter(([target]) => target !== previous);
  const apply = (preferred: CatalogueRow[], note: string) => {
    if (preferred.length) choices = preferred;
    else if (recent.length) notes.push(note);
  };
  const recentTargets = new Set(recent.map(({ target }) => target));
  apply(choices.filter(([target]) => !recentTargets.has(target)), 'recent-target-preference-relaxed');
  if (revisionC) return choices;
  const parsed = recent.slice(-3).map(({ expression }) => parseExpression(expression)!);
  const forms = new Set(parsed.map(structuralForm));
  const shapes = new Set(parsed.map(operatorShape));
  apply(choices.filter((row) => !forms.has(structuralForm(parseExpression(row[1])!))), 'recent-form-preference-relaxed');
  apply(choices.filter((row) => !shapes.has(operatorShape(parseExpression(row[1])!))), 'recent-shape-preference-relaxed');
  return choices;
}

function weightedChoice(rows: CatalogueRow[], recent: RecentEncounter[], random: number): CatalogueRow | undefined {
  const parsed = recent.slice(-3).map(({ expression }) => parseExpression(expression)!);
  const forms = new Set(parsed.map(structuralForm));
  const shapes = new Set(parsed.map(operatorShape));
  const weights = rows.map((row) => {
    const expression = parseExpression(row[1])!;
    if (forms.has(structuralForm(expression))) return 1;
    return shapes.has(operatorShape(expression)) ? 2 : 4;
  });
  let draw = Math.floor(random * weights.reduce((sum, weight) => sum + weight, 0));
  return rows.find((_, index) => (draw -= weights[index]) < 0);
}
