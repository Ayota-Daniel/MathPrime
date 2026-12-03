/** audio.ts — gestionnaire de son web.
 *  Bruitages : fichiers Crayon communs au Web et à Android (public/sfx/<id>.wav, voir tools/audio/build.py),
 *  joués par Web Audio. Tant qu'un fichier n'est pas chargé (ou s'il manque), un bip de secours répond.
 *  Musique : boucles longues validées (public/music.mp3, music-rogue.mp3, voir tools/audio/build.py).
 *  Un échec audio ne bloque jamais le jeu. */
import { isFeedbackSfx, SFX_IDS, type Sfx } from '@shortest/engine/sound';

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

function publicUrl(path: string): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return `${base.endsWith('/') ? base : `${base}/`}${path}`;
}
const sfxUrl = (id: Sfx) => publicUrl(`sfx/${id}.wav`);

type Track = 'main' | 'rogue';
export const MUSIC_FILES: Record<Track, string> = { main: 'music.mp3', rogue: 'music-rogue.mp3' };
/** Durée exacte de chaque boucle (24 mesures à 84 bpm, 32 mesures à 132 bpm) : borne le raccord si un décodeur garde du remplissage MP3. */
export const LOOP_SECONDS: Record<Track, number> = { main: (24 * 4 * 60) / 84, rogue: (32 * 4 * 60) / 132 };
const MUSIC_VOLUME = 0.25;
const MUSIC_FADE = 0.4;

export class AudioManager {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private buffers = new Map<Sfx, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private voices: { id: Sfx; nodes: AudioScheduledSourceNode[] }[] = [];
  private music: { track: Track; source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private fadingMusic: AudioBufferSourceNode | null = null;
  private musicOut: GainNode | null = null;
  private musicBuffer: { track: Track; buffer: Promise<AudioBuffer | null>; abort: AbortController } | null = null;
  private musicRequest = 0;
  private hidden = false;
  private effectsEnabled = true;
  musicEnabled = true;

  constructor() {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => this.visibility(document.visibilityState === 'hidden'));
    // Politique d'autoplay : le premier geste, quel qu'il soit, laisse partir la musique déjà prête.
    const unlock = () => { if (this.musicEnabled && !this.hidden && this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => {}); };
    for (const type of ['pointerdown', 'keydown'] as const) document.addEventListener(type, unlock, { capture: true, passive: true });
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
      this.musicOut = this.ctx.createGain();
      this.musicOut.gain.value = MUSIC_VOLUME;
      this.musicOut.connect(this.ctx.destination);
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

  set enabled(value: boolean) {
    this.effectsEnabled = value;
    if (!value) this.stopEffects();
  }

  private stopEffects(matches: (id: Sfx) => boolean = () => true) {
    const stopped = this.voices.filter(voice => matches(voice.id));
    this.voices = this.voices.filter(voice => !stopped.includes(voice));
    for (const voice of stopped) this.stopVoice(voice);
  }

  private stopVoice(voice: { nodes: AudioScheduledSourceNode[] }) {
    for (const node of voice.nodes) {
      try { node.stop(); } catch { /* déjà arrêtée */ }
    }
  }

  private track(id: Sfx, nodes: AudioScheduledSourceNode[]) {
    const same = this.voices.filter(voice => voice.id === id);
    const dropped = same.length >= VOICES_PER_SOUND ? same[0]
      : this.voices.length >= VOICES_TOTAL ? this.voices[0] : undefined;
    if (dropped) {
      this.voices = this.voices.filter(voice => voice !== dropped);
      this.stopVoice(dropped);
    }
    const voice = { id, nodes };
    this.voices.push(voice);
    for (const node of nodes) {
      node.onended = () => {
        voice.nodes = voice.nodes.filter(remaining => remaining !== node);
        if (!voice.nodes.length) this.voices = this.voices.filter(active => active !== voice);
      };
    }
  }

  private beep(ac: AudioContext, [freq, dur, type, gain = 0.06, delay = 0]: Beep) {
    const at = ac.currentTime + delay / 1000;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g).connect(this.out ?? ac.destination);
    osc.start(at); osc.stop(at + dur);
    return osc;
  }

  play(id: Sfx) {
    if (this.hidden) return;
    try {
      // Un geste peut autoriser la musique même si les bruitages sont désactivés.
      if (this.musicEnabled && this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => {});
      if (!this.effectsEnabled) return;
      const ac = this.ac();
      if (!ac) return;
      if (ac.state === 'suspended') void ac.resume().catch(() => {});
      if (isFeedbackSfx(id)) this.stopEffects(isFeedbackSfx);
      const buffer = this.buffers.get(id);
      if (!buffer) { this.track(id, FALLBACK[id].map(beep => this.beep(ac, beep))); return; }
      const src = ac.createBufferSource();
      src.buffer = buffer;
      src.connect(this.out ?? ac.destination);
      src.start();
      this.track(id, [src]);
    } catch { /* le jeu continue sans son */ }
  }

  /** Onglet masqué : coupe les bruitages en cours et suspend le contexte, donc la musique ; reprise au même endroit. */
  private visibility(hidden: boolean) {
    this.hidden = hidden;
    if (hidden) {
      this.stopEffects();
      void this.ctx?.suspend().catch(() => {});
    } else {
      void this.ctx?.resume().catch(() => {});
    }
  }

  /**
   * 2 musiques : générale (« Cahier lo-fi ») et Rogue (« Chiptune »). Lues par Web Audio en boucle
   * à l'échantillon près (un élément <audio> en boucle laisse un trou de 7 à 33 ms au raccord),
   * avec un fondu court au changement de mode. Le contexte attend le premier geste pour sonner.
   */
  private currentTrack: Track | null = null;
  switchMusic(track: Track) {
    const changed = this.currentTrack !== track;
    this.currentTrack = track;
    if (!this.musicEnabled) return;
    if (this.music?.track === track) {
      if (changed) {
        this.musicRequest++;
        this.cancelMusicLoad();
      }
      return;
    }

    const request = ++this.musicRequest;
    void this.loadMusic(track).then((buffer) => {
      if (request !== this.musicRequest || !this.musicEnabled) return;
      this.fadeOutMusic();
      if (buffer) this.startLoop(track, buffer);
    });
  }

  stopMusic() {
    this.musicRequest++;
    this.cancelMusicLoad();
    this.stopFadingMusic();
    const playing = this.music;
    this.music = null;
    if (playing) this.stopSource(playing.source);
  }

  private cancelMusicLoad() {
    this.musicBuffer?.abort.abort();
    this.musicBuffer = null;
  }

  /** Garder un seul chargement cible. La piste jouée conserve son propre tampon jusqu’à son arrêt. */
  private loadMusic(track: Track): Promise<AudioBuffer | null> {
    if (this.musicBuffer?.track === track) return this.musicBuffer.buffer;
    this.cancelMusicLoad();
    const ac = this.ac();
    if (!ac || typeof fetch === 'undefined') return Promise.resolve(null);
    const abort = new AbortController();
    const buffer = fetch(publicUrl(MUSIC_FILES[track]), { signal: abort.signal })
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(String(res.status)))))
      .then((data) => abort.signal.aborted ? null : ac.decodeAudioData(data))
      .catch(() => null);
    this.musicBuffer = { track, buffer, abort };
    return buffer;
  }

  private startLoop(track: Track, buffer: AudioBuffer) {
    const ac = this.ctx;
    if (!ac) return;
    try {
      const source = ac.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = 0;
      source.loopEnd = Math.min(buffer.duration, LOOP_SECONDS[track]);
      const gain = ac.createGain();
      gain.gain.setValueAtTime(0, ac.currentTime);
      gain.gain.linearRampToValueAtTime(1, ac.currentTime + MUSIC_FADE);
      source.connect(gain).connect(this.musicOut ?? ac.destination);
      source.start();
      this.music = { track, source, gain };
    } catch { this.music = null; }
  }

  private stopSource(source: AudioBufferSourceNode) {
    try { source.stop(); } catch { /* déjà arrêtée */ }
  }

  private stopFadingMusic() {
    const source = this.fadingMusic;
    this.fadingMusic = null;
    if (source) this.stopSource(source);
  }

  private fadeOutMusic() {
    this.stopFadingMusic();
    const playing = this.music;
    this.music = null;
    if (!playing || !this.ctx) return;
    const { source, gain } = playing;
    this.fadingMusic = source;
    source.onended = () => {
      if (this.fadingMusic === source) this.fadingMusic = null;
    };
    try {
      const now = this.ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + MUSIC_FADE);
      source.stop(now + MUSIC_FADE + 0.02);
    } catch { this.stopFadingMusic(); }
  }
}

export const audio = new AudioManager();
