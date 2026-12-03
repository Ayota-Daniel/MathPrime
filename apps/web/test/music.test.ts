import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { AudioManager, LOOP_SECONDS, MUSIC_FILES } from "../src/lib/audio";

const ROOT = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT));

/** Exact sample count from the LAME "Info" header that gapless decoders use to trim MP3 padding. */
function gaplessSamples(mp3: Buffer) {
  const at = mp3.indexOf("Info") >= 0 ? mp3.indexOf("Info") : mp3.indexOf("Xing");
  assert.ok(at > 0, "LAME header present");
  const frames = mp3.readUInt32BE(at + 8);
  const [a, b, c] = mp3.subarray(at + 141, at + 144);
  const delay = (a << 4) | (b >> 4);
  const padding = ((b & 15) << 8) | c;
  return frames * 1152 - delay - padding;
}

test("Web and Android ship the same validated background loops", () => {
  for (const track of ["main", "rogue"] as const) {
    const web = read(`apps/web/public/${MUSIC_FILES[track]}`);
    const android = read(`apps/mobile/assets/${MUSIC_FILES[track]}`);
    assert.ok(web.equals(android), `${track}: same file on both platforms`);
    const seconds = gaplessSamples(web) / 44100;
    assert.ok(Math.abs(seconds - LOOP_SECONDS[track]) < 0.001, `${track}: ${seconds} s loops on the beat`);
    assert.ok(seconds > 50, `${track}: long version, not the 12 s placeholder`);
  }
  for (const old of ["apps/web/public/music.wav", "apps/mobile/assets/music.wav", "apps/web/public/music-rogue.wav", "apps/mobile/assets/music-rogue.wav"])
    assert.equal(existsSync(new URL(old, ROOT)), false, `${old} placeholder removed`);
});

test("rapid switches keep at most two music sources and mute stops both immediately", async (t) => {
  class Source {
    buffer?: { duration: number };
    stopAt?: number;
    connect() { return this; }
    start() {}
    stop(at = 0) { this.stopAt = at; }
  }

  const sources: Source[] = [];
  const contexts: Context[] = [];
  const listeners = new Map<string, () => void>();
  const document = {
    visibilityState: "visible",
    addEventListener(name: string, handler: () => void) { listeners.set(name, handler); },
  };
  class Context {
    currentTime = 0;
    state = "running";
    destination = {};
    constructor() { contexts.push(this); }
    async suspend() { this.state = "suspended"; }
    async resume() { this.state = "running"; }
    createGain() {
      return {
        gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} },
        connect() { return this; },
      };
    }
    createBufferSource() {
      const source = new Source();
      sources.push(source);
      return source;
    }
    async decodeAudioData() { return { duration: 80 }; }
  }

  Object.defineProperty(globalThis, "window", {
    configurable: true, value: { AudioContext: Context },
  });
  Object.defineProperty(globalThis, "document", { configurable: true, value: document });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  });
  t.mock.method(globalThis, "fetch", async () => new Response(new Uint8Array(1)));
  const audio = new AudioManager();
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const pending = () => sources.filter(source => source.stopAt !== 0);

  for (const track of ["main", "rogue", "main", "rogue", "main"] as const) {
    audio.switchMusic(track);
    await settle();
    assert.ok(pending().length <= 2);
  }
  assert.equal(pending().length, 2);
  audio.switchMusic("rogue");
  audio.switchMusic("main");
  await settle();
  assert.equal(sources.length, 5, "retour immédiat sur la piste déjà en cours");

  document.visibilityState = "hidden";
  listeners.get("visibilitychange")?.();
  assert.equal(contexts[0].state, "suspended");
  document.visibilityState = "visible";
  listeners.get("visibilitychange")?.();
  assert.equal(contexts[0].state, "running");
  assert.equal(sources.length, 5, "la reprise conserve la même lecture");

  audio.musicEnabled = false;
  audio.stopMusic();
  assert.equal(pending().length, 0);
  assert.equal(sources.length, 5);
});
