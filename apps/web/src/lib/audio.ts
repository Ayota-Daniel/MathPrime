/** audio.ts — gestionnaire de son web.
 *  Bruitages : fichiers Crayon communs au Web et à Android (public/sfx/<id>.wav, voir tools/audio/build.py),
 *  joués par Web Audio. Tant qu'un fichier n'est pas chargé (ou s'il manque), un bip de secours répond.
 *  Musique : inchangée (/music.wav, /music-rogue.wav). Un échec audio ne bloque jamais le jeu. */
import { SFX_IDS, type Sfx } from '@shortest/engine/sound';

export type { Sfx };

/** Voix simultanées : une touche répétée coupe sa voix la plus ancienne au lieu d'empiler les sons. */
const VOICES_PER_SOUND = 2;
const VOICES_TOTAL = 8;
const SFX_VOLUME = 0.9;

/** Bip de secours (ancienne synthèse) : fréquence, durée, forme, gain, délai en ms. */
type Beep = [number, number, OscillatorType, number?, number?];
const FALLBACK: Record<Sfx, Beep[]> = {
  select: [[520, 0.07, 'triangle']],
  digit: [[560, 0.05, 'triangle', 0.04]],
  operator: [[420, 0.05, 'triangle', 0.04]],
  erase: [[300, 0.06, 'triangle', 0.03]],
  tick: [[900, 0.03, 'square', 0.03]],
  hint: [[990, 0.1, 'sine', 0.04], [1175, 0.14, 'sine', 0.04, 100]],
  success: [[660, 0.1, 'sine'], [880, 0.14, 'sine', 0.06, 90]],
  success1: [[660, 0.14, 'sine']],
  success3: [[660, 0.1, 'sine'], [880, 0.1, 'sine', 0.06, 90], [1046, 0.16, 'sine', 0.06, 180]],
  fail: [[200, 0.18, 'sawtooth', 0.05]],
  timeup: [[300, 0.2, 'sawtooth'], [160, 0.3, 'sawtooth', 0.06, 120]],
  record: [523, 659, 784, 1046].map((f, i): Beep => [f, i === 3 ? 0.22 : 0.1, 'triangle', 0.06, i * 90]),
  card: [[523, 0.1, 'triangle', 0.05], [659, 0.1, 'triangle', 0.05, 70], [784, 0.14, 'triangle', 0.05, 140]],
  upgrade: [[523, 0.1, 'triangle', 0.05], [659, 0.1, 'triangle', 0.05, 70], [784, 0.1, 'triangle', 0.05, 140], [1568, 0.3, 'sine', 0.03, 300]],
  boss: [[110, 0.4, 'triangle', 0.08], [104, 0.5, 'triangle', 0.07, 300]],
  victory: [523, 659, 784, 1046, 659, 831, 988, 1318].map((f, i): Beep => [f, 0.12, 'triangle', 0.06, i * 85 + (i > 3 ? 80 : 0)]),
  defeat: [[392, 0.2, 'triangle', 0.05], [311, 0.2, 'triangle', 0.05, 200], [262, 0.2, 'triangle', 0.05, 400], [196, 0.5, 'triangle', 0.05, 600]],
};

function sfxUrl(id: Sfx): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return `${base.endsWith('/') ? base : `${base}/`}sfx/${id}.wav`;
}

class AudioManager {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private buffers = new Map<Sfx, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private voices: { id: Sfx; node: AudioScheduledSourceNode }[] = [];
  private music: HTMLAudioElement | null = null;
  private hidden = false;
  enabled = true;
  musicEnabled = true;

  constructor() {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => this.visibility(document.visibilityState === 'hidden'));
  }

  private ac(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      // créé à la 1re interaction (politique autoplay des navigateurs)
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor();
      this.out = this.ctx.createGain();
      this.out.gain.value = SFX_VOLUME;
      this.out.connect(this.ctx.destination);
      this.load();
    } catch { this.ctx = null; }
    return this.ctx;
  }

  /** Charge tous les bruitages une fois (≈ 2 Mo en tout), en tâche de fond. */
  private load() {
    if (this.loading || !this.ctx || typeof fetch === 'undefined') return;
    const ctx = this.ctx;
    this.loading = Promise.all(SFX_IDS.map(async (id) => {
      try {
        const res = await fetch(sfxUrl(id));
        if (!res.ok) return;
        this.buffers.set(id, await ctx.decodeAudioData(await res.arrayBuffer()));
      } catch { /* fichier absent ou illisible : le bip de secours reste */ }
    })).then(() => undefined);
  }

  private track(id: Sfx, node: AudioScheduledSourceNode) {
    const same = this.voices.filter((v) => v.id === id);
    const drop = [...(same.length >= VOICES_PER_SOUND ? [same[0]] : []), ...(this.voices.length >= VOICES_TOTAL ? [this.voices[0]] : [])];
    for (const v of drop) { try { v.node.stop(); } catch { /* déjà arrêtée */ } }
    this.voices = [...this.voices.filter((v) => !drop.includes(v)), { id, node }];
    node.onended = () => { this.voices = this.voices.filter((v) => v.node !== node); };
  }

  private beep(id: Sfx, ac: AudioContext, [freq, dur, type, gain = 0.06, delay = 0]: Beep) {
    const at = ac.currentTime + delay / 1000;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g).connect(this.out ?? ac.destination);
    osc.start(at); osc.stop(at + dur);
    this.track(id, osc);
  }

  play(id: Sfx) {
    if (!this.enabled || this.hidden) return;
    try {
      const ac = this.ac();
      if (!ac) return;
      if (ac.state === 'suspended') void ac.resume().catch(() => {});
      // autoplay : une musique refusée avant le premier geste démarre au premier son joué
      if (this.musicEnabled && this.music?.paused) void this.music.play().catch(() => {});
      const buffer = this.buffers.get(id);
      if (!buffer) { FALLBACK[id].forEach((b) => this.beep(id, ac, b)); return; }
      const src = ac.createBufferSource();
      src.buffer = buffer;
      src.connect(this.out ?? ac.destination);
      src.start();
      this.track(id, src);
    } catch { /* le jeu continue sans son */ }
  }

  /** Onglet masqué : coupe les bruitages en cours et met la musique en pause ; reprise au retour. */
  private visibility(hidden: boolean) {
    this.hidden = hidden;
    if (hidden) {
      for (const v of this.voices) { try { v.node.stop(); } catch { /* déjà arrêtée */ } }
      this.voices = [];
      this.music?.pause();
      void this.ctx?.suspend().catch(() => {});
    } else {
      void this.ctx?.resume().catch(() => {});
      if (this.musicEnabled && this.music) void this.music.play().catch(() => {});
    }
  }

  /** 2 musiques : générale (/music.wav) et rogue (/music-rogue.wav). */
  private currentTrack: 'main' | 'rogue' | null = null;
  switchMusic(track: 'main' | 'rogue') {
    if (!this.musicEnabled) { this.currentTrack = track; return; }
    if (this.currentTrack === track && this.music) return;
    this.stopMusic();
    this.currentTrack = track;
    const src = track === 'rogue' ? '/music-rogue.wav' : '/music.wav';
    this.music = Object.assign(new Audio(src), { loop: true, volume: 0.25 });
    if (!this.hidden) void this.music.play().catch(() => {}); // fichier absent ou autoplay refusé -> ignoré
  }
  startMusic() { this.switchMusic(this.currentTrack ?? 'main'); }
  stopMusic() {
    if (this.music) { this.music.pause(); this.music.removeAttribute('src'); this.music.load(); }
    this.music = null;
  }
}

export const audio = new AudioManager();
