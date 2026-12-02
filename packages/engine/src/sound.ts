/**
 * Sound identity shared by Web and Android (R4.6.2).
 *
 * Both apps play the same WAV files, built by `tools/audio/build.py` into
 * `apps/web/public/sfx/` and `apps/mobile/assets/sfx/`. This module only names
 * the sounds and chooses which one answers an existing transition: it never
 * changes a rule, a timer, a score, a resource or a result.
 */
import type { RogueView } from './rogue-v1/controller';

/** The six Crayon sounds Daniel validated on 2026-12-02. */
export const VALIDATED_SFX = ['select', 'success', 'fail', 'tick', 'timeup', 'record'] as const;
/** Complementary Crayon sounds, integrated as proposals until validated by ear. */
export const PROPOSED_SFX = [
  'digit', 'operator', 'erase', 'success1', 'success3', 'hint',
  'card', 'upgrade', 'boss', 'victory', 'defeat',
] as const;
export const SFX_IDS = [...VALIDATED_SFX, ...PROPOSED_SFX] as const;
export type Sfx = (typeof SFX_IDS)[number];

/** Success sound by stars: one note, the validated two notes, or three notes for the optimum. */
export function successSfx(stars: number | null | undefined): Sfx {
  if (stars == null) return 'success';
  if (stars >= 3) return 'success3';
  return stars <= 1 ? 'success1' : 'success';
}

/** A record is the feedback for that result, so the two musical cues never overlap. */
export function resultSfx(ok: boolean, stars?: number | null, record = false, timeout = false): Sfx {
  if (ok) return record ? 'record' : successSfx(stars);
  return timeout ? 'timeup' : 'fail';
}

/** Keep short gestures responsive while one result or milestone cue is playing. */
export function isFeedbackSfx(sound: Sfx): boolean {
  return sound !== 'select' && sound !== 'digit' && sound !== 'operator' &&
    sound !== 'erase' && sound !== 'tick';
}

/** Keypad sound: digits and operators are told apart by pitch. */
export function keySfx(kind: 'num' | 'op'): Sfx {
  return kind === 'num' ? 'digit' : 'operator';
}

/**
 * Sound for a Rogue view change, derived from two consecutive snapshots.
 * Loading a save (from the home screen or before hydration) stays silent, so a
 * resumed result never replays its sound.
 */
export function rogueSoundCue(prev: RogueView, next: RogueView): Sfx | null {
  if (!prev.hydrated || !next.hydrated || prev.screen === 'home' || next.screen === 'home') return null;
  if (prev.screen !== next.screen) {
    if (next.screen === 'result' && next.result) {
      const r = next.result;
      if (!r.success) return r.cause === 'timeout' ? 'timeup' : 'fail';
      if (r.bossReward !== null) return 'record';
      return successSfx(r.stars);
    }
    if (next.screen === 'victory') return 'victory';
    if (next.screen === 'ended') return next.lives <= 0 && !next.officialVictory ? 'defeat' : null;
    if (next.screen === 'playing') {
      const intro = next.puzzle?.introduction;
      return intro === 'boss' || intro === 'survival' ? 'boss' : null;
    }
    if (prev.screen === 'reward') return rewardCue(prev, next);
    return null;
  }
  if (next.screen === 'playing' && next.puzzle && prev.puzzle && next.hintMessages.length > prev.hintMessages.length) return 'hint';
  return null;
}

function rewardCue(prev: RogueView, next: RogueView): Sfx | null {
  const before = new Map(prev.effects.map((e) => [e.id, e.level]));
  if (next.effects.some((e) => before.has(e.id) && e.level > before.get(e.id)!)) return 'upgrade';
  if (next.effects.some((e) => !before.has(e.id)) || next.lives > prev.lives || next.hints > prev.hints) return 'card';
  return null;
}
