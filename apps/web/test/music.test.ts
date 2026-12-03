import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { LOOP_SECONDS, MUSIC_FILES } from "../src/lib/audio";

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
