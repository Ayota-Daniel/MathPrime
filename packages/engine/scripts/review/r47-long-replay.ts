/** R4.7B-R: cost of the full-journal replay for long R4.7 survival runs (Node; Hermes will be slower). */
import { R47_RULESET } from '../../src/rogue-v1/contracts';
import { DurableSession, validateRogueSave } from '../../src/rogue-v1/saved-session';

const env = { clock: { now: () => 0, schedule: () => undefined, cancel: () => {} }, civilNow: () => 100, newId: () => 'long-replay' };
const session = new DurableSession(2026, env, () => {}, undefined, R47_RULESET);
const checkpoints = [1_000, 5_000, 10_000, 19_000];
const rows: unknown[] = [];
let encounters = 0;
const journalLength = () => session.capture().journal.length;
while (checkpoints.length) {
  const screen = session.game.screen;
  if (screen === 'preparation') session.command('demarrer');
  else if (screen === 'playing') { session.command(`soumettre ${session.game.run.current!.expression}`); encounters++; }
  else if (screen === 'reward') session.command('choisir 0');
  else if (screen === 'victory') session.command('survie');
  else session.command('suivant');
  if (encounters % 50 === 0 && screen === 'playing') {
    const save = session.capture();
    if (save.journal.length >= checkpoints[0]) {
      checkpoints.shift();
      const bytes = Buffer.byteLength(JSON.stringify(save));
      let t = performance.now();
      const status = validateRogueSave(save).status;
      const validateMs = performance.now() - t;
      t = performance.now();
      const replayed = DurableSession.replay(save, env, () => {});
      const replayMs = performance.now() - t;
      rows.push({ commands: save.journal.length, encounters, stage: replayed.game.run.stage, events: replayed.game.run.events.length,
        saveBytes: bytes, validateMs: Math.round(validateMs), replayMs: Math.round(replayMs), status });
      console.log(JSON.stringify(rows[rows.length - 1]));
    }
  }
}
void journalLength;
