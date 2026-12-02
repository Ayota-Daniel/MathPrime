"""Crayon sound set (wood taps and marimba, notebook paper).

VALIDATED holds the six game sounds Daniel chose on 2026-12-02 ("Bruitages n° 1, Crayon").
PROPOSALS holds the complementary sounds of R4.6.2, built from the same motifs and still to be
validated by ear. Every sound is synthesized here from code: no samples and no third-party audio.
"""
import numpy as np
import synth
from synth import SR, Mix, marimba, bell, bandpass, expdec, t_axis, reverb_ir, spectral


def place(parts, length, verb=0.0, ir_args=(1.2, 0.35, 6000)):
    mx = Mix(length, tail=1.5)
    for sig, at, pan in parts:
        mx.add("s", sig, at, pan)
    out = mx.render(fx={"s": {"verb": verb}}, ir=reverb_ir(*ir_args) if verb else None, loop=False)
    # trim trailing silence
    env = np.max(np.abs(out), axis=0)
    last = np.nonzero(env > 1e-3)[0]
    end = (last[-1] + int(0.02 * SR)) if len(last) else out.shape[1]
    out = out[:, :end]
    k = min(out.shape[1], int(0.015 * SR))
    out[:, -k:] *= np.linspace(1, 0, k)
    return out


def norm(x, peak_db=-3.0):
    return x / (np.max(np.abs(x)) + 1e-9) * 10 ** (peak_db / 20)


def tap(f, v=1.0):
    n = int(0.06 * SR)
    return (np.sin(2 * np.pi * f * t_axis(0.06)) * expdec(n, 0.012, 0.001)
            + bandpass(synth.rng.uniform(-1, 1, n), 1500, 6000) * expdec(n, 0.006, 0.0005) * 0.5) * v


def eraser(dur=0.12, v=1.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    am = 0.5 + 0.5 * np.sin(2 * np.pi * 14 * t) ** 2
    env = np.sin(np.pi * t / dur) ** 0.8
    return bandpass(synth.rng.uniform(-1, 1, n), 500, 2600) * am * env * v * 0.7


def page_flip(dur=0.3, v=1.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    env = (t / dur) ** 0.4 * np.exp(-t / (dur * 0.35))
    sweep = spectral(synth.rng.uniform(-1, 1, n),
                     lambda f: np.exp(-((np.log(np.maximum(f, 1)) - np.log(3500)) ** 2) / 0.8))
    return sweep * env * v * 1.2


def validated():
    """The six chosen sounds, unchanged from the listening page (generator order kept)."""
    return {
        "select": (place([(tap(1100, 0.8), 0, 0)], 0.1), -8),
        "tick": (place([(tap(1700, 0.5), 0, 0.2)], 0.08), -12),
        "success": (place([(marimba(76, 0.9, 0.3), 0, -0.1), (marimba(83, 1.0, 0.45), 0.09, 0.1)], 0.7, 0.25), -4),
        "fail": (place([(marimba(57, 0.9, 0.18), 0, 0), (marimba(56, 0.8, 0.3), 0.12, 0)], 0.6, 0.15), -5),
        "timeup": (place([(marimba(72, 0.9, 0.25), 0, 0), (marimba(67, 0.9, 0.25), 0.14, 0),
                          (marimba(60, 1.0, 0.5), 0.28, 0)], 1.0, 0.25), -4),
        "record": (place([(marimba(m, 0.9, 0.35), i * 0.085, -0.3 + 0.2 * i) for i, m in enumerate([72, 76, 79, 84])]
                         + [(bell(96, 0.35, 1.2, 2.0, 1.0), 0.34, 0.2)], 1.6, 0.4), -3),
    }


def proposals():
    """Complementary sounds, same family: short and soft for frequent actions, fuller for rare ones."""
    up = [72, 76, 79, 84]
    return {
        # keypad: lighter than "select", digit and operator told apart by pitch and wood
        "digit": (place([(tap(1300, 0.6), 0, 0)], 0.08), -12),
        "operator": (place([(tap(850, 0.6), 0, 0), (marimba(84, 0.25, 0.04), 0.004, 0)], 0.1), -12),
        "erase": (place([(eraser(0.11, 0.9), 0, 0)], 0.14), -13),
        # one, three stars: the validated two-note success with one note less or more
        "success1": (place([(marimba(76, 0.9, 0.4), 0, 0)], 0.6, 0.25), -5),
        "success3": (place([(marimba(76, 0.9, 0.3), 0, -0.2), (marimba(83, 1.0, 0.3), 0.09, 0),
                            (marimba(88, 1.0, 0.5), 0.18, 0.2)], 0.9, 0.3), -4),
        "hint": (place([(marimba(81, 0.7, 0.3), 0, -0.1), (marimba(86, 0.55, 0.45), 0.11, 0.1)], 0.7, 0.35), -7),
        "card": (place([(page_flip(0.28, 0.8), 0, 0.2)]
                       + [(marimba(m, 0.85, 0.3), 0.08 + i * 0.07, -0.2 + 0.2 * i) for i, m in enumerate([72, 76, 79])],
                       0.9, 0.3), -4),
        "upgrade": (place([(page_flip(0.28, 0.8), 0, 0.2)]
                          + [(marimba(m, 0.85, 0.3), 0.08 + i * 0.07, -0.2 + 0.2 * i) for i, m in enumerate([72, 76, 79])]
                          + [(bell(91, 0.4, 1.0, 2.0, 1.0), 0.3, 0.2)], 1.4, 0.35), -4),
        "boss": (place([(marimba(45, 1.0, 0.8), 0, -0.1), (marimba(52, 0.8, 0.8), 0.01, 0.1),
                        (marimba(51, 0.75, 0.7), 0.3, 0)], 1.6, 0.4), -4),
        "victory": (place([(marimba(m, 0.9, 0.35), i * 0.085, -0.3 + 0.2 * i) for i, m in enumerate(up)]
                          + [(marimba(m + 4, 0.9, 0.4), 0.42 + i * 0.085, 0.3 - 0.2 * i) for i, m in enumerate(up)]
                          + [(bell(96, 0.4, 1.4, 2.0, 1.0), 0.78, -0.2), (bell(100, 0.35, 1.6, 2.0, 1.0), 0.86, 0.2)],
                          2.4, 0.45), -3),
        "defeat": (place([(marimba(m, 0.85, 0.35), i * 0.2, 0) for i, m in enumerate([67, 63, 60])]
                         + [(marimba(55, 0.9, 0.7), 0.6, 0), (marimba(43, 0.6, 0.8), 0.6, 0)], 2.0, 0.35), -5),
    }
