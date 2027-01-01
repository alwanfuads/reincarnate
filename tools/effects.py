"""
Builds every sound effect from noise and sine waves; no recordings are involved.
  python tools/effects.py <ffmpeg>   ->  client/public/voice/effects.mp3, client/src/combat/effects.json
"""
import json, pathlib, subprocess, sys
import numpy as np

root = pathlib.Path(__file__).parent.parent
R = 32000
rng = np.random.default_rng(7)
T = lambda s: np.arange(int(R * s)) / R
noise = lambda s: rng.standard_normal(int(R * s))

def band(x, lo, hi, soft=0.35):
    """Keeps frequencies between two limits, with soft edges."""
    f = np.fft.rfftfreq(len(x), 1 / R) + 1e-3
    g = 1 / (1 + (lo / f) ** (2 / soft)) / (1 + (f / hi) ** (2 / soft))
    return np.fft.irfft(np.fft.rfft(x) * g, len(x))

def sweep(s, f0, f1, width, curve=1.0):
    """Noise whose pitch glides: short overlapping grains, each filtered around its own frequency."""
    n, hop, size = int(R * s), 160, 640
    out, win = np.zeros(n + size), np.hanning(size)
    for i in range(0, n, hop):
        k = (i / n) ** curve
        c = f0 * (f1 / f0) ** k
        out[i:i + size] += band(rng.standard_normal(size), c / width, c * width) * win
    return out[:n]

def room(x, s=0.9, wet=0.3):
    t = T(s)
    tail = band(rng.standard_normal(len(t)), 250, 6500) * np.exp(-t * 6.9 / s)
    n = len(x) + len(t)
    y = np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(tail, n), n)
    return np.concatenate([x, np.zeros(len(t))]) + y / (np.abs(y).max() + 1e-9) * np.abs(x).max() * wet

def ring(s, partials, decay, base):
    t = T(s)
    return sum(a * np.sin(2 * np.pi * base * p * t + i) * np.exp(-t * decay * (1 + i * 0.35)) for i, (p, a) in enumerate(partials))

def pad(*xs):
    n = max(len(x) for x in xs)
    return sum(np.pad(x, (0, n - len(x))) for x in xs)
late = lambda x, s: np.concatenate([np.zeros(int(R * s)), x])
bump = lambda s, peak: np.interp(T(s) / s, [0, peak, 1], [0, 1, 0]) ** 1.6
fall = lambda s, d: np.exp(-T(s) * d)
STEEL = [(1, 1), (2.76, 0.7), (4.1, 0.45), (5.4, 0.5), (8.9, 0.25), (11.3, 0.12)]

def thump(s, f0, f1, d):
    t = T(s)
    return np.sin(2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-t * 28)) / R) * np.exp(-t * d)

def bells(notes, gap, base=523.25):
    return pad(*[late(ring(1.5, [(1, 1), (2.0, 0.35), (3.01, 0.2), (5.2, 0.08)], 3.2, base * 2 ** (n / 12)), i * gap) for i, n in enumerate(notes)])

def creak():
    t = T(0.42)
    clicks = np.zeros(len(t))
    at = 0.0
    while at < 0.4:
        clicks[int(at * R)] = rng.uniform(0.5, 1)
        at += rng.uniform(0.006, 0.02) * (1.3 - at)
    return band(clicks, 500, 2600) * 9 * bump(0.42, 0.7) + sweep(0.42, 300, 700, 1.4) * 0.15 * bump(0.42, 0.8)

def step(lo, hi, body):
    return band(noise(0.13), lo, hi) * bump(0.13, 0.12) + body * thump(0.13, 130, 70, 38)

FX = {
    "whoosh": sweep(0.26, 500, 2600, 1.7, 0.7) * bump(0.26, 0.45),
    "swing": pad(sweep(0.4, 260, 1900, 1.8, 0.8) * bump(0.4, 0.5), thump(0.3, 150, 60, 12) * 0.25),
    "shing": room(pad(ring(1.1, STEEL, 4.2, 1510) * np.minimum(1, T(1.1) * 60), sweep(0.18, 2500, 7500, 1.5) * bump(0.18, 0.7) * 0.9), 0.8, 0.25),
    "hit": room(pad(thump(0.3, 210, 55, 13) * 1.3, band(noise(0.16), 700, 6000) * fall(0.16, 34) * 0.9, ring(0.4, STEEL, 15, 1180) * 0.18), 0.5, 0.2),
    "boom": room(pad(thump(1.1, 130, 34, 3.6) * 1.5, band(noise(0.9), 60, 900) * fall(0.9, 5) * 1.0, band(noise(0.25), 1500, 7000) * fall(0.25, 22) * 0.5), 1.4, 0.4),
    "draw": creak(),
    "release": room(pad(ring(0.5, [(1, 1), (2, 0.6), (3, 0.5), (4, 0.25), (5.02, 0.2)], 11, 176), band(noise(0.06), 900, 6000) * fall(0.06, 70) * 1.2), 0.3, 0.12),
    "arrow": sweep(0.5, 5200, 1500, 1.25, 0.6) * bump(0.5, 0.12),
    "summon": room(pad(bells([0, 4, 7, 11, 14, 19], 0.07, 659.25) * 0.5, sweep(0.9, 700, 6000, 1.6) * bump(0.9, 0.85) * 0.35), 1.4, 0.5),
    "sparkle": room(bells([12, 16, 19, 24], 0.055) * 0.5, 1.0, 0.4),
    "pop": room(ring(0.18, [(1, 1), (2, 0.2)], 24, 640) * 0.8 + ring(0.18, [(1, 1)], 30, 980) * 0.5, 0.35, 0.2),
    "land": pad(thump(0.28, 120, 48, 15) * 1.2, band(noise(0.2), 250, 2400) * fall(0.2, 24) * 0.5),
    "jump": sweep(0.22, 350, 1100, 1.8) * bump(0.22, 0.35),
    "grass": step(1400, 7500, 0.4),
    "stone": step(700, 3600, 0.9),
    "splash": pad(band(noise(0.55), 500, 5500) * bump(0.55, 0.08) * 0.8, band(noise(0.3), 300, 1400) * bump(0.3, 0.2) * 0.5),
    "umbrella": pad(sweep(0.3, 220, 900, 1.9) * bump(0.3, 0.6), late(thump(0.15, 170, 90, 30) * 0.9 + band(noise(0.15), 500, 3000) * fall(0.15, 40) * 0.6, 0.22)),
}
LOUD = {"grass": 0.35, "stone": 0.3, "jump": 0.4, "whoosh": 0.6, "swing": 0.75, "draw": 0.5, "pop": 0.5, "sparkle": 0.5, "land": 0.7, "umbrella": 0.5, "arrow": 0.5, "summon": 0.7, "splash": 0.6}
track, at, cues = [np.zeros(R // 5)], R // 5, {}
for name, x in FX.items():
    x = x / np.abs(x).max() * LOUD.get(name, 0.9)
    edge = min(len(x), R // 60)
    x[-edge:] *= np.linspace(1, 0, edge)
    cues[name] = [round(at / R, 3), round(len(x) / R, 3)]
    gap = np.zeros(R // 5)
    track += [x, gap]
    at += len(x) + len(gap)
pcm = (np.concatenate(track) * 32000).astype(np.int16)
out = root / "client/public/voice/effects.mp3"
out.parent.mkdir(parents=True, exist_ok=True)
subprocess.run([sys.argv[1], "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(R), "-ac", "1", "-i", "-", "-c:a", "libmp3lame", "-b:a", "80k", str(out)], input=pcm.tobytes(), check=True)
(root / "client/src/combat").mkdir(exist_ok=True)
(root / "client/src/combat/effects.json").write_text(json.dumps(cues, indent=1) + "\n")
print(f"{at / R:.1f} s, {out.stat().st_size // 1024} KB", {k: v[1] for k, v in cues.items()})
