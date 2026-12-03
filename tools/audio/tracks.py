"""The two chosen music loops (game n° 1 lo-fi, Rogue n° 1 chiptune), long versions."""
import numpy as np
import synth
from synth import SR, Mix, ep, bell, marimba, sine_bass, kick, rim, hat, snare, square, triangle, noise_chip, highpass, lowpass, reverb_ir

# ======================= Jeu n° 1 : Cahier lo-fi, version longue =======================
def jeu_lofi_long():
    bpm = 84
    beat = 60 / bpm
    bar = beat * 4
    swing = 0.14 * beat
    mx = Mix(bar * 24)

    A = [([53, 57, 60, 64], 41), ([52, 55, 59, 62], 40), ([50, 53, 57, 60], 38), ([48, 52, 55, 59], 36)]
    B = [([53, 57, 58, 62], 46), ([52, 55, 57, 60], 45), ([50, 53, 55, 58], 43), ([53, 55, 58, 60], 48)]

    def sw(pos):
        return pos * beat + (swing if (pos * 2) % 2 == 1 else 0)

    def chords(t0, c, stem="ep", hits=((0, 1.6, 0.8), (2.5, 1.2, 0.55)), vel=1.0):
        for pos, dur, v in hits:
            for k, m in enumerate(c):
                mx.add(stem, ep(m, beat * dur, v * vel), t0 + sw(pos) + k * 0.012, pan=-0.3 + 0.2 * k)

    def bass(t0, r, b, vel=1.0):
        mx.add("bass", sine_bass(r, beat * 1.3, vel), t0)
        mx.add("bass", sine_bass(r + (7 if b % 2 else 0), beat * 0.8, 0.8 * vel), t0 + sw(2.5))

    def drums(t0, b, variant=0, kick_on=True):
        if kick_on:
            mx.add("drums", kick(0.9), t0)
            mx.add("drums", kick(0.75), t0 + sw(2.5))
            if b % 2 == 1:
                mx.add("drums", kick(0.5), t0 + sw(3.5))
            if variant == 1:
                mx.add("drums", kick(0.45), t0 + sw(1.5))
        for s in (1, 3):
            mx.add("drums", rim(0.8), t0 + s * beat, pan=0.1)
        for e in range(8):
            mx.add("hats", hat(0.55 if e % 2 else 0.8, 0.03), t0 + sw(e / 2), pan=0.35)

    def fill(t0):
        for i, pos in enumerate((3.0, 3.25, 3.5, 3.75)):
            mx.add("drums", snare(0.25 + 0.08 * i, 0.05, 240), t0 + pos * beat, pan=0.15)

    def bells(t0, notes, gain=0.55, stem="lead"):
        for pos, m in notes:
            mx.add(stem, bell(m, gain, tau=0.9, ratio=2.0, index=1.2), t0 + sw(pos), pan=0.2)

    # --- Intro (bars 0-3): filtered piano, bass enters, hats on the last bar
    for b in range(4):
        c, r = A[(b // 2) % 4]
        t0 = b * bar
        chords(t0, c, stem="ep_intro")
        if b >= 2:
            bass(t0, r, b, 0.7)
        if b == 3:
            for e in range(8):
                mx.add("hats", hat(0.35 if e % 2 else 0.5, 0.03), t0 + sw(e / 2), pan=0.35)
            fill(t0)

    # --- A (bars 4-11): the original groove, melody on the second half
    M1 = [[(0, 76), (1.5, 79), (3, 81)], [(0, 79), (2, 76)], [(0, 74), (1.5, 77), (3, 81)], [(0, 79), (1.5, 76), (2.5, 74)]]
    for i in range(8):
        b = 4 + i
        c, r = A[(i // 2) % 4]
        t0 = b * bar
        chords(t0, c)
        bass(t0, r, i)
        drums(t0, i)
        if i >= 4:
            bells(t0, M1[i - 4])
    fill(11 * bar)

    # --- B (bars 12-19): new chords, an answering melody, a busier kick
    M2 = [[(0, 74), (1, 77), (2.5, 81)], [(0, 79), (2, 77)], [(0, 76), (1.5, 79), (3, 84)], [(0, 81), (2, 79)],
          [(0, 77), (1.5, 74), (2.5, 77)], [(0, 79), (3, 81)], [(0, 77), (1, 76), (2, 74), (3, 72)], [(0, 76), (2.5, 77)]]
    for i in range(8):
        b = 12 + i
        c, r = B[(i // 2) % 4]
        t0 = b * bar
        chords(t0, c, hits=((0, 1.6, 0.8), (1.5, 0.6, 0.4), (2.5, 1.2, 0.55)))
        bass(t0, r, i)
        drums(t0, i, variant=1)
        for pos, m in M2[i]:
            mx.add("lead2", marimba(m, 0.7, 0.45), t0 + sw(pos), pan=-0.2)
            mx.add("lead2", bell(m + 12, 0.18, tau=0.6, ratio=2.0, index=0.8), t0 + sw(pos), pan=0.3)
    fill(19 * bar)

    # --- Breakdown (bars 20-23): no kick, one long chord per bar, echoes of the first melody
    for i in range(4):
        b = 20 + i
        c, r = A[i]
        t0 = b * bar
        chords(t0, c, hits=((0, 3.6, 0.75),))
        mx.add("bass", sine_bass(r, beat * 3.5, 0.6), t0)
        drums(t0, i, kick_on=False)
        bells(t0, M1[i][:2], gain=0.45, stem="echo")

    # light vinyl crackle over everything
    n = mx.L
    crack = np.zeros(n)
    idx = synth.rng.integers(0, n, 420)
    crack[idx] = synth.rng.uniform(-0.5, 0.5, len(idx))
    crack = highpass(crack, 2000) + lowpass(synth.rng.uniform(-1, 1, n), 1200) * 0.01
    mx.add("vinyl", crack * 0.35, 0)

    out = mx.render(
        fx={"ep": {"lp": 3500, "verb": 0.35}, "ep_intro": {"lp": 1500, "verb": 0.45, "gain": 0.95},
            "bass": {"lp": 400}, "drums": {"lp": 6000, "verb": 0.1}, "hats": {"lp": 9000, "gain": 0.6},
            "lead": {"verb": 0.6, "delay": (beat * 0.75, 0.35, 0.5)},
            "lead2": {"verb": 0.45, "delay": (beat * 0.5, 0.3, 0.35), "gain": 0.9},
            "echo": {"verb": 0.9, "delay": (beat * 0.75, 0.55, 0.7), "gain": 0.8},
            "vinyl": {"gain": 0.5}},
        ir=reverb_ir(2.0, 0.6, 4000), master_lp=9000)
    return out


# ======================= Rogue n° 1 : Chiptune, version longue =======================
AMIN = [9, 11, 0, 2, 4, 5, 7]


def third_below(m):
    pcs = sorted(AMIN)
    for down in range(1, 6):
        cand = m - down
        if cand % 12 in pcs:
            steps = 1 if down else 0
            # walk two scale steps down
            k, cur = 0, m
            while k < 2:
                cur -= 1
                if cur % 12 in pcs:
                    k += 1
            return cur
    return m - 3


def rogue_chip_long():
    bpm = 132
    beat = 60 / bpm
    bar = beat * 4
    mx = Mix(bar * 32, tail=1.0)

    PA = [(45, [69, 72, 76]), (41, [65, 69, 72]), (48, [67, 72, 76]), (43, [67, 71, 74])]
    PB = [(41, [65, 69, 72]), (43, [67, 71, 74]), (40, [64, 67, 71]), (45, [69, 72, 76])]
    PC = [(38, [62, 65, 69]), (38, [62, 65, 69]), (40, [64, 68, 71]), (40, [64, 68, 71])]

    def arp(t0, c, duty=0.25, pattern=(0, 1, 2, 3), vel=0.7):
        notes = [c[0], c[1], c[2], c[0] + 12]
        for e in range(16):
            mx.add("arp", square(notes[pattern[e % len(pattern)]], beat / 4 * 0.9, vel, duty), t0 + e * beat / 4, pan=-0.25)

    def bassline(t0, r, mode="eighths"):
        if mode == "eighths":
            for e in range(8):
                mx.add("bass", triangle(r - 12 + (12 if e % 2 else 0), beat / 2 * 0.85), t0 + e * beat / 2)
        else:
            for e in range(4):
                mx.add("bass", triangle(r - 12, beat * 0.9), t0 + e * beat)

    def drums(t0, full=True, half=False):
        if half:
            mx.add("drums", kick(0.9, 160, 50, 0.12), t0)
            mx.add("drums", noise_chip(0.25, 1.0, 0.09, 1000), t0 + 2 * beat)
        else:
            for k in (0, 2, 2.5):
                mx.add("drums", kick(0.9, 160, 50, 0.12), t0 + k * beat)
            for s in (1, 3):
                mx.add("drums", noise_chip(0.2, 1.0, 0.07, 1200), t0 + s * beat)
        for e in range(8):
            mx.add("hats", noise_chip(0.05, 0.6 if e % 2 else 0.4, 0.012, 6000), t0 + e * beat / 2, pan=0.3)

    def roll(t0, start=3.0, crescendo=False):
        steps = int((4 - start) * 4)
        for i in range(steps):
            v = 0.5 + 0.5 * i / max(1, steps - 1) if crescendo else 0.7
            mx.add("drums", noise_chip(0.08, v, 0.03, 1200), t0 + (start + i / 4) * beat)

    def lead(t0, notes, duty=0.5, stem="lead", vel=0.9, harmony=False):
        for pos, m, d in notes:
            mx.add(stem, square(m, beat * d * 0.92, vel, duty), t0 + pos * beat, pan=0.2)
            if harmony:
                mx.add("harm", square(third_below(m), beat * d * 0.92, vel * 0.6, 0.25), t0 + pos * beat, pan=-0.2)

    L1 = [[(0, 81, 1), (1, 84, 0.5), (1.5, 83, 0.5), (2, 81, 1), (3, 76, 1)],
          [(0, 77, 1.5), (1.5, 76, 0.5), (2, 72, 2)],
          [(0, 79, 1), (1, 81, 0.5), (1.5, 79, 0.5), (2, 76, 1), (3, 72, 1)],
          [(0, 74, 1), (1, 76, 1), (2, 79, 1), (3, 83, 1)]]
    L1_end = [(0, 74, 1), (1, 76, 1), (2, 72, 1), (3, 69, 1)]
    L2 = [[77, 76, 77, 81, 79, 77, 76, 74], [74, 76, 79, 83, 81, 79, 76, 74],
          [76, 79, 83, 84, 83, 79, 76, 79], [81, None, 81, 84, 83, 81, 79, 76],
          [77, 81, 84, 81, 77, 81, 84, 86], [86, 84, 83, 79, 83, 84, 86, 88],
          [88, 86, 84, 83, 79, 76, 79, 83], [81, None, None, None, None, None, None, None]]

    # --- Intro (0-3): arpeggio alone, hats then bass, a snare roll into A
    for b in range(4):
        r, c = PA[b % 4]
        t0 = b * bar
        arp(t0, c, vel=0.55 + 0.05 * b)
        if b >= 1:
            for e in range(8):
                mx.add("hats", noise_chip(0.05, 0.5 if e % 2 else 0.3, 0.012, 6000), t0 + e * beat / 2, pan=0.3)
        if b >= 2:
            bassline(t0, r)
        if b == 3:
            mx.add("drums", kick(0.9, 160, 50, 0.12), t0)
            mx.add("drums", kick(0.9, 160, 50, 0.12), t0 + 2 * beat)
            roll(t0, 2.0, crescendo=True)

    # --- A (4-11): the original loop
    for i in range(8):
        r, c = PA[i % 4]
        t0 = (4 + i) * bar
        arp(t0, c)
        bassline(t0, r)
        drums(t0)
        if i >= 4:
            lead(t0, L1[i - 4])
    roll(11 * bar, 3.0)

    # --- B (12-19): new chords and a faster climbing melody
    for i in range(8):
        r, c = PB[i % 4]
        t0 = (12 + i) * bar
        arp(t0, c, duty=0.5, pattern=(0, 1, 2, 3, 2, 1), vel=0.55)
        bassline(t0, r)
        drums(t0)
        for e, m in enumerate(L2[i]):
            if m is not None:
                d = 0.5 if i < 7 else 2.0
                lead(t0, [(e / 2, m, d)], duty=0.25, stem="lead2")
    roll(19 * bar, 3.0)

    # --- C (20-23): half time, thin arpeggio, rising to the return
    for i in range(4):
        r, c = PC[i]
        t0 = (20 + i) * bar
        arp(t0, c, duty=0.125, vel=0.6)
        bassline(t0, r, mode="quarters")
        drums(t0, half=True)
    roll(23 * bar, 1.0, crescendo=True)

    # --- A' (24-31): the theme with a harmony, then a closing phrase back to A minor
    for i in range(8):
        r, c = PA[i % 4]
        t0 = (24 + i) * bar
        arp(t0, c)
        bassline(t0, r)
        drums(t0)
        if i < 4:
            lead(t0, L1[i], harmony=True)
        else:
            lead(t0, L1[i - 4] if i < 7 else L1_end)

    out = mx.render(
        fx={"arp": {"gain": 0.55, "lp": 7000}, "bass": {"gain": 0.9}, "drums": {"gain": 0.9},
            "hats": {"gain": 0.6}, "lead": {"gain": 0.8, "delay": (beat * 0.75, 0.3, 0.3), "lp": 8000},
            "lead2": {"gain": 0.7, "delay": (beat * 0.75, 0.25, 0.25), "lp": 8000},
            "harm": {"gain": 0.55, "lp": 6000}},
        ir=None)
    return out
