/** audio.ts (mobile) — expo-audio.
 *  Bruitages Crayon communs au Web et à Android (assets/sfx/<id>.wav, voir tools/audio/build.py)
 *  + 2 musiques de fond inchangées (générale / rogue). Un échec audio ne bloque jamais le jeu. */
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { AppState } from 'react-native';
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
  main: require('../assets/music.wav'),
  rogue: require('../assets/music-rogue.wav'),
};

class NativeAudio {
  enabled = true; musicEnabled = true;
  private players: Partial<Record<Sfx, AudioPlayer>> = {};
  private music: AudioPlayer | null = null;
  private currentTrack: Track | null = null;
  private background = false;

  constructor() {
    // Arrière-plan : musique en pause et bruitages coupés ; reprise au retour.
    AppState.addEventListener('change', (state) => {
      this.background = state !== 'active';
      try {
        if (this.background) {
          this.music?.pause();
          for (const p of Object.values(this.players)) p?.pause();
        } else if (this.musicEnabled) this.music?.play();
      } catch { /* ignore */ }
    });
  }

  private player(s: Sfx): AudioPlayer { return (this.players[s] ??= createAudioPlayer(FILES[s])); }
  async play(s: Sfx) {
    if (!this.enabled || this.background) return;
    try { const p = this.player(s); p.seekTo(0); p.play(); } catch { /* ignore */ }
  }

  /** Démarre/inchange la musique selon le contexte (générale vs rogue). */
  async switchMusic(track: Track) {
    if (!this.musicEnabled) { this.currentTrack = track; return; }
    if (this.currentTrack === track && this.music) return;
    await this.stopMusic();
    this.currentTrack = track;
    try {
      this.music = createAudioPlayer(MUSIC[track]); this.music.loop = true; this.music.volume = 0.25;
      if (!this.background) this.music.play();
    } catch { /* ignore */ }
  }
  async startMusic() { await this.switchMusic(this.currentTrack ?? 'main'); }
  async stopMusic() { try { this.music?.pause(); this.music?.remove(); } catch { /* ignore */ } this.music = null; }
}
export const audio = new NativeAudio();
