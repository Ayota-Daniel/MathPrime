"""Small numpy synthesizer for MathPrime music loops and sound effects."""
import numpy as np
import wave

SR = 44100
rng = np.random.default_rng(7)


def mtof(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def t_axis(dur):
    return np.arange(int(dur * SR)) / SR


def adsr(n, a=0.005, d=0.1, s=0.7, r=0.1, hold=None):
    """Attack/decay/sustain then release, n samples total."""
    env = np.zeros(n)
    A, D, R = int(a * SR), int(d * SR), int(r * SR)
    H = n - R if hold is None else min(n - R, int(hold * SR))
    H = max(H, 1)
    i = 0
    seg = min(A, H)
    env[:seg] = np.linspace(0, 1, seg, endpoint=False)
    i = seg
    seg = min(D, H - i)
    if seg > 0:
        env[i:i + seg] = np.linspace(1, s, seg, endpoint=False)
        i += seg
    if H > i:
        env[i:H] = s
    last = env[H - 1] if H > 0 else s
    env[H:H + R] = np.linspace(last, 0, len(env[H:H + R]))
    return env


def expdec(n, tau, a=0.003):
    t = np.arange(n) / SR
    e = np.exp(-t / tau)
    A = max(1, int(a * SR))
    e[:A] *= np.linspace(0, 1, A)
    return e


def fade_tail(x, ms=8):
    k = min(len(x), int(ms * SR / 1000))
    if k > 0:
        x[-k:] *= np.linspace(1, 0, k)
    return x


# ---------- filters (FFT based, whole-signal) ----------
def spectral(x, curve):
    n = len(x)
    N = 1 << (n - 1).bit_length()
    X = np.fft.rfft(x, N)
    f = np.fft.rfftfreq(N, 1 / SR)
    return np.fft.irfft(X * curve(f), N)[:n]


def lowpass(x, fc, order=2):
    return spectral(x, lambda f: 1 / np.sqrt(1 + (f / fc) ** (2 * order)))


def highpass(x, fc, order=2):
    return spectral(x, lambda f: 1 / np.sqrt(1 + (fc / np.maximum(f, 1e-3)) ** (2 * order)))


def bandpass(x, lo, hi):
    return highpass(lowpass(x, hi), lo)


# ---------- instruments (mono) ----------
def ep(m, dur, vel=1.0):
    f = mtof(m)
    n = int((dur + 0.6) * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for h, amp, tau in [(1, 1, 1.4), (2, 0.32, 0.6), (3, 0.1, 0.3), (4, 0.05, 0.15)]:
        out += amp * np.sin(2 * np.pi * f * h * t) * np.exp(-t / tau)
    out *= 1 + 0.08 * np.sin(2 * np.pi * 4.5 * t)
    out *= adsr(n, 0.004, 0.05, 1, 0.35, hold=dur)
    return out * vel * 0.25


def marimba(m, vel=1.0, tau=0.35):
    f = mtof(m)
    n = int(1.2 * SR)
    t = np.arange(n) / SR
    out = np.sin(2 * np.pi * f * t) * np.exp(-t / tau)
    out += 0.28 * np.sin(2 * np.pi * f * 3.98 * t) * np.exp(-t / 0.06)
    out += 0.06 * np.sin(2 * np.pi * f * 9.9 * t) * np.exp(-t / 0.015)
    out[:40] *= np.linspace(0, 1, 40)
    return fade_tail(out * vel * 0.35)


def bell(m, vel=1.0, tau=1.6, ratio=3.5, index=3.0):
    f = mtof(m)
    n = int(tau * 4 * SR)
    t = np.arange(n) / SR
    idx = index * np.exp(-t / (tau * 0.4))
    out = np.sin(2 * np.pi * f * t + idx * np.sin(2 * np.pi * f * ratio * t))
    out *= expdec(n, tau, 0.002)
    return fade_tail(out * vel * 0.22)


def pluck(m, dur=0.8, vel=1.0, bright=0.5):
    f = mtof(m)
    N = max(2, int(SR / f))
    n = int(dur * SR)
    buf = rng.uniform(-1, 1, N)
    buf = lowpass(buf, 800 + 6000 * bright) if N > 64 else buf
    out = np.empty(n + N)
    out[:N] = buf
    k = N
    prev = buf
    while k < n + N:
        nxt = 0.996 * 0.5 * (prev + np.roll(prev, 1))
        L = min(N, n + N - k)
        out[k:k + L] = nxt[:L]
        prev = nxt
        k += N
    out = out[:n]
    return fade_tail(out * vel * 0.5, 20)


def saw(f, t, detune_cents=0.0):
    ff = f * 2 ** (detune_cents / 1200)
    ph = (ff * t + rng.random()) % 1.0
    return 2 * ph - 1


def pad(notes, dur, vel=1.0, attack=0.9, release=1.2):
    n = int((dur + release) * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for m in notes:
        f = mtof(m)
        for c in (-8, 0, 7):
            out += saw(f, t, c)
    out /= 3 * len(notes)
    out *= adsr(n, attack, 0.5, 0.85, release, hold=dur)
    return out * vel * 0.5


def square(m, dur, vel=1.0, duty=0.5, decay=None):
    f = mtof(m)
    n = int(dur * SR)
    t = np.arange(n) / SR
    out = np.where((f * t) % 1.0 < duty, 1.0, -1.0)
    env = adsr(n, 0.002, 0.04, 0.7, 0.02) if decay is None else expdec(n, decay, 0.002)
    return out * env * vel * 0.12


def triangle(m, dur, vel=1.0):
    f = mtof(m)
    n = int(dur * SR)
    t = np.arange(n) / SR
    out = 2 * np.abs(2 * ((f * t) % 1.0) - 1) - 1
    return out * adsr(n, 0.002, 0.05, 0.9, 0.02) * vel * 0.3


def sine_bass(m, dur, vel=1.0):
    f = mtof(m)
    n = int((dur + 0.05) * SR)
    t = np.arange(n) / SR
    out = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(4 * np.pi * f * t)
    return out * adsr(n, 0.006, 0.2, 0.75, 0.05, hold=dur) * vel * 0.38


def saw_bass(m, dur, vel=1.0, fc=700):
    f = mtof(m)
    n = int((dur + 0.03) * SR)
    t = np.arange(n) / SR
    out = 0.6 * saw(f, t) + 0.4 * saw(f, t, 6) + 0.5 * np.sin(2 * np.pi * f / 2 * t)
    out = lowpass(out, fc, 2)
    return out * adsr(n, 0.004, 0.12, 0.6, 0.03, hold=dur) * vel * 0.32


def kick(vel=1.0, f0=130, f1=45, tau=0.28):
    n = int(0.5 * SR)
    t = np.arange(n) / SR
    freq = f1 + (f0 - f1) * np.exp(-t / 0.04)
    ph = 2 * np.pi * np.cumsum(freq) / SR
    out = np.sin(ph) * np.exp(-t / tau)
    out[:200] += rng.uniform(-0.3, 0.3, 200) * np.linspace(1, 0, 200)
    return fade_tail(out * vel * 0.8)


def snare(vel=1.0, tau=0.13, tone=190):
    n = int(0.45 * SR)
    t = np.arange(n) / SR
    noise = bandpass(rng.uniform(-1, 1, n), 1200, 8000) * np.exp(-t / tau)
    body = np.sin(2 * np.pi * tone * t) * np.exp(-t / 0.05)
    return fade_tail((noise * 0.9 + body * 0.6) * vel * 0.45)


def rim(vel=1.0):
    n = int(0.08 * SR)
    t = np.arange(n) / SR
    out = np.sin(2 * np.pi * 1700 * t) * np.exp(-t / 0.012)
    out += bandpass(rng.uniform(-1, 1, n), 2000, 7000) * np.exp(-t / 0.01) * 0.6
    return fade_tail(out * vel * 0.35)


def hat(vel=1.0, tau=0.035):
    n = int(max(0.08, tau * 6) * SR)
    t = np.arange(n) / SR
    out = highpass(rng.uniform(-1, 1, n), 7000, 3) * np.exp(-t / tau)
    return fade_tail(out * vel * 0.32)


def shaker(vel=1.0):
    n = int(0.09 * SR)
    t = np.arange(n) / SR
    env = np.minimum(t / 0.015, 1) * np.exp(-t / 0.03)
    out = bandpass(rng.uniform(-1, 1, n), 4000, 11000) * env
    return fade_tail(out * vel * 0.3)


def tom(m=45, vel=1.0, tau=0.45):
    n = int(1.0 * SR)
    t = np.arange(n) / SR
    f = mtof(m)
    freq = f * (1 + 0.5 * np.exp(-t / 0.05))
    out = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t / tau)
    out += lowpass(rng.uniform(-1, 1, n), 1500) * np.exp(-t / 0.03) * 0.4
    return fade_tail(out * vel * 0.7)


def noise_chip(dur, vel=1.0, tau=0.05, hp=1500):
    n = int(dur * SR)
    t = np.arange(n) / SR
    step = 4
    raw = np.repeat(rng.choice([-1.0, 1.0], n // step + 1), step)[:n]
    return highpass(raw, hp) * np.exp(-t / tau) * vel * 0.25


# ---------- effects ----------
def reverb_ir(seconds=2.4, tau=0.7, damp=5000, seed=3):
    g = np.random.default_rng(seed)
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = np.stack([g.uniform(-1, 1, n), g.uniform(-1, 1, n)]) * np.exp(-t / tau)
    ir = np.stack([lowpass(ir[0], damp), lowpass(ir[1], damp)])
    ir[:, : int(0.012 * SR)] = 0
    return ir / np.sqrt(np.sum(ir ** 2) / 2) * 0.35


def convolve(x, ir):
    n = len(x) + ir.shape[1] - 1
    N = 1 << (n - 1).bit_length()
    X = np.fft.rfft(x, N)
    return np.stack([np.fft.irfft(X * np.fft.rfft(ir[c], N), N)[: len(x)] for c in range(2)])


class Mix:
    def __init__(self, length, tail=3.5):
        self.L = int(length * SR)
        self.n = self.L + int(tail * SR)
        self.stems = {}

    def add(self, stem, sig, at, pan=0.0, gain=1.0):
        buf = self.stems.setdefault(stem, np.zeros((2, self.n)))
        i = int(at * SR)
        if i >= self.n:
            return
        sig = sig[: self.n - i] * gain
        l = np.cos((pan + 1) * np.pi / 4)
        r = np.sin((pan + 1) * np.pi / 4)
        buf[0, i:i + len(sig)] += sig * l * 1.414
        buf[1, i:i + len(sig)] += sig * r * 1.414

    def render(self, fx=None, ir=None, master_lp=None, loop=True):
        fx = fx or {}
        total = np.zeros((2, self.n))
        verb_bus = np.zeros(self.n)
        for name, buf in self.stems.items():
            o = fx.get(name, {})
            if "lp" in o:
                buf = np.stack([lowpass(buf[0], o["lp"]), lowpass(buf[1], o["lp"])])
            if "hp" in o:
                buf = np.stack([highpass(buf[0], o["hp"]), highpass(buf[1], o["hp"])])
            if "delay" in o:
                d, fb, mixv = o["delay"]
                k = int(d * SR)
                out = buf.copy()
                tap = buf.copy()
                for rep in range(1, 6):
                    shifted = np.zeros_like(buf)
                    shifted[:, k * rep:] = tap[:, : self.n - k * rep]
                    out += shifted * (fb ** rep) * mixv * (np.array([[1], [0.6]]) if rep % 2 else np.array([[0.6], [1]]))
                buf = out
            total += buf * o.get("gain", 1.0)
            verb_bus += (buf[0] + buf[1]) * 0.5 * o.get("verb", 0.0)
        if ir is not None and np.any(verb_bus):
            total += convolve(verb_bus, ir)
        if master_lp:
            total = np.stack([lowpass(total[0], master_lp), lowpass(total[1], master_lp)])
        if loop:
            out = total[:, : self.L].copy()
            tail = total[:, self.L:]
            k = min(tail.shape[1], self.L)
            out[:, :k] += tail[:, :k]
        else:
            out = total
        return out


def master(x, peak_db=-1.0, drive=1.15):
    x = x - x.mean(axis=1, keepdims=True)
    x = x / (np.max(np.abs(x)) + 1e-9)
    x = np.tanh(x * drive) / np.tanh(drive)
    return x * 10 ** (peak_db / 20)


def write_wav(path, x):
    x = np.clip(x, -1, 1)
    if x.ndim == 1:
        x = np.stack([x, x])
    data = (x.T * 32767).astype("<i2").tobytes()
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data)
