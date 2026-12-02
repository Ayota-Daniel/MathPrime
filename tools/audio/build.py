"""Build MathPrime's sound effects from the Crayon generators in this folder.

Requires Python 3 with numpy, and ffmpeg (loudness measurement and resampling).
Run from the repository root:  python3 tools/audio/build.py [--music DIR]

Writes the same mono 32 kHz 16-bit WAV files for both platforms:
  apps/web/public/sfx/<id>.wav
  apps/mobile/assets/sfx/<id>.wav

The game music is not touched. `--music DIR` renders the long loop proposals
(jeu n° 1 lo-fi long, Rogue n° 1 chiptune long) as MP3 into DIR, for listening only.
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


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--music", help="also render the long music proposals into this folder")
    args = parser.parse_args()
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg is required")
    folders = [os.path.join(ROOT, p) for p in OUTPUTS]
    for folder in folders:
        os.makedirs(folder, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for name, (sig, peak_db) in sounds().items():
            raw = os.path.join(tmp, f"{name}.wav")
            synth.write_wav(raw, crayon.norm(sig, peak_db))
            g = gain_db(raw)
            for folder in folders:
                ffmpeg("-i", raw, "-af", f"volume={g:.2f}dB", "-ac", "1", "-ar", str(SFX_RATE),
                       "-c:a", "pcm_s16le", "-map_metadata", "-1", "-fflags", "+bitexact",
                       os.path.join(folder, f"{name}.wav"))
            print(f"sfx {name:10s} {sig.shape[1] / synth.SR:.2f} s  gain {g:+.1f} dB")
        if args.music:
            os.makedirs(args.music, exist_ok=True)
            synth.rng = np.random.default_rng(7)
            for name, fn in (("jeu-1-lofi-long", tracks.jeu_lofi_long), ("rogue-1-chiptune-long", tracks.rogue_chip_long)):
                raw = os.path.join(tmp, f"{name}.wav")
                synth.write_wav(raw, synth.master(fn()))
                ffmpeg("-i", raw, "-af", f"volume={gain_db(raw):.2f}dB", "-c:a", "libmp3lame", "-b:a", "160k",
                       os.path.join(args.music, f"{name}.mp3"))
                print("music", name)


if __name__ == "__main__":
    main()
