import assert from "node:assert/strict";
import { test } from "node:test";
import { RogueController } from "../src/rogue-v1/controller";
import type { RogueAction, RogueView } from "../src/rogue-v1/controller";
import {
  PROPOSED_SFX,
  SFX_IDS,
  VALIDATED_SFX,
  keySfx,
  resultSfx,
  isFeedbackSfx,
  rogueSoundCue,
  successSfx,
} from "../src/sound";

function controller() {
  const values = new Map<string, unknown>();
  let tail = Promise.resolve();
  const adapter = {
    exclusive<T>(work: () => Promise<T>) {
      const op = tail.then(work);
      tail = op.then(() => {}, () => {});
      return op;
    },
    storage: {
      async get<T>(key: string) {
        return (values.has(key) ? structuredClone(values.get(key)) : null) as T | null;
      },
      async set<T>(key: string, value: T) {
        values.set(key, structuredClone(value));
      },
      async remove(key: string) {
        values.delete(key);
      },
    },
  };
  let ids = 0;
  const wall = 1_800_000_000_000;
  const create = () =>
    new RogueController(
      { now: () => wall, schedule: () => 0, cancel: () => {} },
      adapter,
      { civilNow: () => wall, newId: () => `id-${++ids}` },
    );
  return { create, values };
}

/** Plays a scripted session and records each cue the apps would play. */
async function cues(actions: RogueAction[], c = controller().create()) {
  await c.hydrate();
  const heard: string[] = [];
  let prev = c.getSnapshot();
  const off = c.subscribe(() => {
    const next = c.getSnapshot();
    const cue = rogueSoundCue(prev, next);
    if (cue) heard.push(cue);
    prev = next;
  });
  for (const action of actions) await c.dispatch(action, c.getSnapshot().revision);
  off();
  return { heard, c };
}

test("sound ids keep the six validated Crayon sounds and add proposals only", () => {
  assert.deepEqual([...VALIDATED_SFX], ["select", "success", "fail", "tick", "timeup", "record"]);
  assert.equal(new Set(SFX_IDS).size, SFX_IDS.length);
  for (const id of PROPOSED_SFX) assert.ok(!VALIDATED_SFX.includes(id as never));
});

test("success sound follows the stars and the keypad sound follows the key", () => {
  assert.equal(successSfx(undefined), "success");
  assert.equal(successSfx(0), "success1");
  assert.equal(successSfx(1), "success1");
  assert.equal(successSfx(2), "success");
  assert.equal(successSfx(3), "success3");
  assert.equal(keySfx("num"), "digit");
  assert.equal(keySfx("op"), "operator");
});

test("a real Rogue session cues hint and failure without touching the run", async () => {
  const { heard, c } = await cues([
    { type: "new", seed: 42 },
    { type: "start" },
    { type: "hint" },
    { type: "submit", expression: "3" },
  ]);
  assert.deepEqual(heard, ["hint", "fail"]);
  const view = c.getSnapshot();
  assert.equal(view.screen, "result");
  assert.equal(view.result?.success, false);
});

test("a resumed save stays silent", async () => {
  const shared = controller();
  const first = shared.create();
  await first.hydrate();
  for (const action of [{ type: "new", seed: 42 }, { type: "start" }, { type: "submit", expression: "3" }] as RogueAction[])
    await first.dispatch(action, first.getSnapshot().revision);
  first.dispose();
  const { heard } = await cues([{ type: "continue" }], shared.create());
  assert.deepEqual(heard, []);
});

function view(patch: Partial<RogueView>): RogueView {
  return {
    history: [], diagnostics: [], revision: 1, hydrated: true, hasSaved: true, savedSummary: null,
    storageError: "", storageNotice: "", screen: "playing", seed: 1, stage: 0, total: 16,
    encountersRemaining: 3, phase: { act: 1, boss: false, index: 0, difficulty: 1, survival: 0 },
    score: 0, lives: 3, hints: 3, effects: [], offers: [], majorReward: false, remaining: 30,
    puzzle: null, result: null, afterResult: null, hintMessages: [], message: "",
    officialVictory: false, defeatedBosses: [], successes: 0, failures: 0, endCause: null, nextSeconds: 0,
    ...patch,
  };
}
const result = (patch: Partial<NonNullable<RogueView["result"]>>) => ({
  diagnostics: [], target: 10, bossReward: null, expression: "3+7", value: 10, stars: 2,
  minimumOperands: 2, points: 10, elapsed: 3, cause: null, success: true, livesLost: 0, expired: false,
  ...patch,
});
const puzzle = (introduction: "boss" | "survival" | "run" | null) =>
  ({ rules: {} as never, seconds: 30, minimumStars: 1, introduction, state: "playing", target: 10 }) as RogueView["puzzle"];

test("Rogue cues for results, boss, survival, cards and the end of a run", () => {
  const playing = view({});
  const at = (patch: Partial<RogueView>) => rogueSoundCue(playing, view(patch));
  assert.equal(at({ screen: "result", result: result({ stars: 3 }) }), "success3");
  assert.equal(at({ screen: "result", result: result({ stars: 2 }) }), "success");
  assert.equal(at({ screen: "result", result: result({ stars: 1 }) }), "success1");
  assert.equal(at({ screen: "result", result: result({ bossReward: 50 }) }), "record");
  assert.equal(at({ screen: "result", result: result({ success: false, cause: "timeout" }) }), "timeup");
  assert.equal(at({ screen: "result", result: result({ success: false, cause: "incorrect-terminal-answer" }) }), "fail");
  assert.equal(at({ screen: "victory" }), "victory");
  assert.equal(at({ screen: "ended", lives: 0 }), "defeat");
  assert.equal(at({ screen: "ended", lives: 2 }), null, "leaving a run by choice is silent");
  assert.equal(at({ screen: "ended", lives: 0, officialVictory: true }), null);

  const prep = view({ screen: "preparation" });
  assert.equal(rogueSoundCue(prep, view({ puzzle: puzzle("boss") })), "boss");
  assert.equal(rogueSoundCue(prep, view({ puzzle: puzzle("survival") })), "boss");
  assert.equal(rogueSoundCue(prep, view({ puzzle: puzzle("run") })), null);

  const reward = view({ screen: "reward", effects: [{ id: "T4", remaining: null, level: 1, shieldUsed: false }] });
  const after = (patch: Partial<RogueView>) => rogueSoundCue(reward, view({ screen: "preparation", ...patch }));
  assert.equal(after({ effects: [{ id: "T4", remaining: null, level: 2, shieldUsed: false }] }), "upgrade");
  assert.equal(after({ effects: [...reward.effects, { id: "D1", remaining: 2, level: 1, shieldUsed: false }] }), "card");
  assert.equal(after({ effects: reward.effects, lives: 4 }), "card");
  assert.equal(after({ effects: reward.effects }), null, "skipping the reward is silent");

  assert.equal(rogueSoundCue(view({ screen: "home" }), view({ screen: "result", result: result({}) })), null);
  assert.equal(rogueSoundCue(view({ hydrated: false }), view({ screen: "result", result: result({}) })), null);
});

test("a record replaces the success cue and gestures remain independent of feedback", () => {
  assert.equal(resultSfx(true, 3, true), "record");
  assert.deepEqual([1, 2, 3].map(stars => resultSfx(true, stars)), ["success1", "success", "success3"]);
  assert.equal(resultSfx(false, 0, false, true), "timeup");
  assert.equal(resultSfx(false), "fail");
  assert.deepEqual(SFX_IDS.filter(sound => !isFeedbackSfx(sound)), ["select", "tick", "digit", "operator", "erase"]);
});
