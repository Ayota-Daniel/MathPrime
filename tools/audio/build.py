"""Build MathPrime's sound effects from the Crayon generators in this folder.

Requires Python 3 with numpy, and ffmpeg (loudness measurement and resampling).
Run from the repository root:  python3 tools/audio/build.py [sfx] [music]   (default: sfx)

sfx    the same mono 32 kHz 16-bit WAV files for both platforms:
         apps/web/public/sfx/<id>.wav, apps/mobile/assets/sfx/<id>.wav
music  the two background loops Daniel validated on 2026-12-03, as 160 kb/s stereo MP3:
         music.mp3 (jeu n° 1 « Cahier lo-fi », version longue, 69 s)
         music-rogue.mp3 (Rogue n° 1 « Chiptune », version longue, 58 s)
       in apps/web/public/ and apps/mobile/assets/
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

import synth  # noqa: E402
import crayon  # noqa: E402
import tracks  # noqa: E402

TARGET_LUFS = -16.0
SFX_RATE = 32000
OUTPUTS = ("apps/web/public/sfx", "apps/mobile/assets/sfx")
MUSIC_OUTPUTS = ("apps/web/public", "apps/mobile/assets")
MUSIC = (("music", "jeu_lofi_long"), ("music-rogue", "rogue_chip_long"))


def loudness(path):
    out = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    found = re.findall(r"^\s+I:\s+(-?[\d.]+) LUFS", out, re.M)
    return float(found[-1]) if found else None


def gain_db(path):
    level = loudness(path)
    return 0.0 if level is None else min(0.0, TARGET_LUFS - level)


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def sounds():
    # The validated set is rendered first from the same seed as the listening page,
    # so its random noise components stay identical to what was chosen.
    synth.rng = np.random.default_rng(7)
    out = dict(crayon.validated())
    out.update(crayon.proposals())
    return out


def build_sfx(tmp):
    folders = [os.path.join(ROOT, p) for p in OUTPUTS]
    for folder in folders:
        os.makedirs(folder, exist_ok=True)
    for name, (sig, peak_db) in sounds().items():
        raw = os.path.join(tmp, f"{name}.wav")
        synth.write_wav(raw, crayon.norm(sig, peak_db))
        g = gain_db(raw)
        for folder in folders:
            ffmpeg("-i", raw, "-af", f"volume={g:.2f}dB", "-ac", "1", "-ar", str(SFX_RATE),
                   "-c:a", "pcm_s16le", "-map_metadata", "-1", "-fflags", "+bitexact",
                   os.path.join(folder, f"{name}.wav"))
        print(f"sfx {name:10s} {sig.shape[1] / synth.SR:.2f} s  gain {g:+.1f} dB")


def build_music(tmp):
    # Same seed as the listening page renders, so the loops match what was chosen.
    synth.rng = np.random.default_rng(7)
    for name, fn in MUSIC:
        raw = os.path.join(tmp, f"{name}.wav")
        synth.write_wav(raw, synth.master(getattr(tracks, fn)()))
        g = gain_db(raw)
        for folder in MUSIC_OUTPUTS:
            ffmpeg("-i", raw, "-af", f"volume={g:.2f}dB", "-c:a", "libmp3lame", "-b:a", "160k",
                   "-map_metadata", "-1", os.path.join(ROOT, folder, f"{name}.mp3"))
        print(f"music {name} gain {g:+.1f} dB")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("targets", nargs="*", choices=["sfx", "music"], default=["sfx"])
    args = parser.parse_args()
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg is required")
    with tempfile.TemporaryDirectory() as tmp:
        if "sfx" in args.targets:
            build_sfx(tmp)
        if "music" in args.targets:
            build_music(tmp)

if __name__ == "__main__":
    main()
