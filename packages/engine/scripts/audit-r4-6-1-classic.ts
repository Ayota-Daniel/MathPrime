import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGameStore, exprTokens } from '../src';
import type { Puzzle, Storage } from '../src';

const table = JSON.parse(readFileSync(new URL('../data/puzzles.base.json', import.meta.url), 'utf8')) as Puzzle[];
function memory(initial?: unknown): Storage {
  const values = new Map<string, unknown>();
  if (initial) values.set('shortest:save:v3', initial);
  return {
    async get<T>(key: string) { return (values.get(key) as T | undefined) ?? null; },
    async set<T>(key: string, value: T) { values.set(key, structuredClone(value)); },
    async remove(key: string) { values.delete(key); },
  };
}

function play(store: ReturnType<typeof createGameStore>, level: number, stars: number) {
  store.getState().start('classic', table, level - 1);
  const { session, hint, press, submit } = store.getState();
  assert.equal(session?.index, level - 1);
  const answer = session!.puzzle.expr;
  const hints = stars === 1 ? exprTokens(answer).length : stars === 2 ? 1 : 0;
  for (let i = 0; i < hints; i++) hint();
  for (const token of answer) press(token);
  submit();
  assert.equal(store.getState().session?.feedback?.stars, stars);
}

function snapshot(store: ReturnType<typeof createGameStore>) {
  const { classicProgress, classicStars, stats } = store.getState();
  const best = Object.values(classicStars);
  return {
    openThrough: classicProgress + 1,
    completed: best.length,
    stars: best.reduce((sum, stars) => sum + stars, 0),
    perfect: best.filter(stars => stars === 3).length,
    stats,
  };
}

type Gate = { after: number; stars?: number; perfect?: number };
const gates: Gate[] = [
  { after: 19, stars: 50 }, { after: 19, stars: 40 }, { after: 19, stars: 40, perfect: 4 },
  { after: 20, stars: 38 }, { after: 20, stars: 42 }, { after: 20, perfect: 5 },
  { after: 20, stars: 42, perfect: 5 }, { after: 20, stars: 45, perfect: 8 },
  { after: 40, stars: 82, perfect: 10 },
];

// Each perfect replay upgrades one distinct level. Taking the largest gains first gives the lowest replay count.
function replays(earned: number[], { after, stars = 0, perfect = 0 }: Gate) {
  if (earned.length < after || stars > 3 * after || perfect > after) return null;
  const best = earned.slice(0, after).sort((a, b) => a - b);
  let total = best.reduce((sum, value) => sum + value, 0);
  let mastered = best.filter(value => value === 3).length;
  let needed = 0;
  while (total < stars || mastered < perfect) {
    total += 3 - best[needed++];
    mastered++;
  }
  return needed;
}

const checkpoints = new Set([19, 20, 21, 39, 40, 41, 100]);
const profiles = {
  one: () => 1,
  two: () => 2,
  three: () => 3,
  mixed: (level: number) => [1, 1, 2, 2, 3][(level - 1) % 5],
};
const campaigns = Object.entries(profiles).map(([name, starsAt]) => {
  const store = createGameStore(memory());
  const states: Record<number, ReturnType<typeof snapshot>> = {};
  const scores = Array.from({ length: 100 }, (_, i) => starsAt(i + 1));
  scores.forEach((stars, index) => {
    const level = index + 1;
    play(store, level, stars);
    if (checkpoints.has(level)) states[level] = snapshot(store);
  });
  return { name, states, minimumPerfectReplays: gates.map(gate => replays(scores, gate)) };
});

const upgraded = createGameStore(memory());
for (let level = 1; level <= 40; level++) play(upgraded, level, 1);
const improvements = [snapshot(upgraded)];
for (const stars of [2, 3]) {
  for (const level of [1, 4, 7, 10, 13]) play(upgraded, level, stars);
  improvements.push(snapshot(upgraded));
}
for (let i = 0; i < 50; i++) for (const level of [1, 4, 7, 10, 13]) play(upgraded, level, 3);
const after250PerfectReplays = snapshot(upgraded);
assert.deepEqual(after250PerfectReplays, improvements[improvements.length - 1]);

const legacy = createGameStore(memory({
  version: 1, classicProgress: 18, classicStars: { 0: 3, 18: 1 }, xp: 240,
}));
const grandfathered = createGameStore(memory({
  version: 3, classicProgress: 40, classicStars: { 0: 1, 19: 1 }, xp: 567,
}));

async function main() {
  await legacy.getState().hydrate();
  await grandfathered.getState().hydrate();
  console.log(JSON.stringify({
    gates, campaigns, improvements, after250PerfectReplays,
    legacy: snapshot(legacy), grandfathered: snapshot(grandfathered),
  }, null, 2));
}
void main();
