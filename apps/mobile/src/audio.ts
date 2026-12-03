/** audio.ts (mobile) — expo-audio.
 *  Bruitages Crayon communs au Web et à Android (assets/sfx/<id>.wav, voir tools/audio/build.py)
 *  + 2 musiques de fond validées (assets/music.mp3 « Cahier lo-fi », music-rogue.mp3 « Chiptune »). Un échec audio ne bloque jamais le jeu. */
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { AppState } from 'react-native';
import { isFeedbackSfx } from '@shortest/engine/sound';
import type { Sfx } from '@shortest/engine/sound';
export type { Sfx };
type Track = 'main' | 'rogue';

// Un lecteur par son (créé au premier usage) : un appui répété relance le son au lieu de l'empiler.
const FILES: Record<Sfx, number> = {
  select: require('../assets/sfx/select.wav'),
  success: require('../assets/sfx/success.wav'),
  fail: require('../assets/sfx/fail.wav'),
  tick: require('../assets/sfx/tick.wav'),
  timeup: require('../assets/sfx/timeup.wav'),
  record: require('../assets/sfx/record.wav'),
  digit: require('../assets/sfx/digit.wav'),
  operator: require('../assets/sfx/operator.wav'),
  erase: require('../assets/sfx/erase.wav'),
  success1: require('../assets/sfx/success1.wav'),
  success3: require('../assets/sfx/success3.wav'),
  hint: require('../assets/sfx/hint.wav'),
  card: require('../assets/sfx/card.wav'),
  upgrade: require('../assets/sfx/upgrade.wav'),
  boss: require('../assets/sfx/boss.wav'),
  victory: require('../assets/sfx/victory.wav'),
  defeat: require('../assets/sfx/defeat.wav'),
};
const MUSIC: Record<Track, number> = {
  main: require('../assets/music.mp3'),
  rogue: require('../assets/music-rogue.mp3'),
};

class NativeAudio {
  private effectsEnabled = true;
  musicEnabled = true;
  private requests = new Map<Sfx, symbol>();
  private feedback: Sfx | null = null;
  private players: Partial<Record<Sfx, AudioPlayer>> = {};
  private music: AudioPlayer | null = null;
  private currentTrack: Track | null = null;
  private background = false;

  constructor() {
    // Arrière-plan : musique en pause et bruitages coupés ; reprise au retour.
    AppState.addEventListener('change', (state) => {
      this.background = state !== 'active';
      if (this.background) this.stopEffects();
      try {
        if (this.background) this.music?.pause();
        else if (this.musicEnabled) this.music?.play();
      } catch { /* ignore */ }
    });
  }

  set enabled(value: boolean) {
    this.effectsEnabled = value;
    if (!value) this.stopEffects();
  }

  private stopSound(sound: Sfx) {
    this.requests.delete(sound);
    try { this.players[sound]?.pause(); } catch { /* allow other sounds to stop */ }
  }

  private stopEffects() {
    this.requests.clear();
    this.feedback = null;
    for (const player of Object.values(this.players)) {
      try { player.pause(); } catch { /* allow other sounds to stop */ }
    }
  }

  async play(sound: Sfx) {
    if (!this.effectsEnabled || this.background) return;
    if (isFeedbackSfx(sound)) {
      if (this.feedback && this.feedback !== sound) this.stopSound(this.feedback);
      this.feedback = sound;
    }
    const request = Symbol();
    this.requests.set(sound, request);
    try {
      const player = this.players[sound] ??= createAudioPlayer(FILES[sound]);
      await player.seekTo(0);
      if (this.requests.get(sound) === request) player.play();
    } catch { /* le jeu continue sans son */ }
    finally {
      if (this.requests.get(sound) === request) this.requests.delete(sound);
    }
  }

  /** Change de piste dans un seul appel JS, sans reprise asynchrone d’une demande devenue obsolète. */
  switchMusic(track: Track) {
    if (!this.musicEnabled) { this.currentTrack = track; return; }
    if (this.currentTrack === track && this.music) return;
    this.stopMusic();
    this.currentTrack = track;
    try {
      this.music = createAudioPlayer(MUSIC[track]);
      this.music.loop = true;
      this.music.volume = 0.25;
      if (!this.background) this.music.play();
    } catch { /* ignore */ }
  }

  startMusic() { this.switchMusic(this.currentTrack ?? 'main'); }

  stopMusic() {
    const player = this.music;
    this.music = null;
    try { player?.pause(); } catch { /* release the player anyway */ }
    try { player?.remove(); } catch { /* ignore */ }
  }
}
export const audio = new NativeAudio();
