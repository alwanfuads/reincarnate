"""
Footsteps, water and handiwork, cut and layered from real recordings (all CC0: Kenney, OpenGameArt).
  npm pack game-sound-effects && tar xzf game-sound-effects-*.tgz
  python tools/steps.py <ffmpeg> <unpacked package>/public/sounds   ->  client/public/voice/steps.mp3, client/src/combat/steps.json
Walking rolls from heel to toe: two soft contacts. Running is one hard blow of the forefoot that scrapes the ground.
"""
import json, pathlib, subprocess, sys
import numpy as np

root = pathlib.Path(__file__).parent.parent
ff, src = sys.argv[1], pathlib.Path(sys.argv[2])
R = 32000
rng = np.random.default_rng(11)

def clip(name):
    raw = subprocess.run([ff, "-loglevel", "error", "-i", str(src / f"{name}.mp3"), "-f", "f32le", "-ac", "1", "-ar", str(R), "-"], check=True, capture_output=True).stdout
    x = np.frombuffer(raw, np.float32).astype(float)
    return x / np.abs(x).max()

def band(x, lo, hi, soft=0.5):
    x = np.pad(x, (0, R // 20))
    f = np.fft.rfftfreq(len(x), 1 / R) + 1e-3
    g = 1 / (1 + (lo / f) ** (2 / soft)) / (1 + (f / hi) ** (2 / soft))
    return np.fft.irfft(np.fft.rfft(x) * g, len(x))

def shape(x, attack, hold, tail):
    """Opens quickly, closes softly."""
    n = int(R * (attack + hold + tail))
    x = x[:n] if len(x) >= n else np.pad(x, (0, n - len(x)))
    t = np.arange(n) / R
    return x * np.minimum(1, t / attack) * np.clip((attack + hold + tail - t) / tail, 0, 1) ** 1.8

def slice_(x, seconds):
    """A lively piece of a longer recording."""
    n = int(R * seconds)
    spots = [int(s) for s in rng.uniform(0, max(1, len(x) - n), 12)]
    at = max(spots, key=lambda s: np.sqrt(np.mean(x[s:s + n] ** 2)) * rng.uniform(0.6, 1))
    y = x[at:at + n]
    return y / (np.abs(y).max() + 1e-9)

late = lambda x, s: np.concatenate([np.zeros(int(R * s)), x])
def mix(*xs):
    n = max(len(x) for x in xs)
    return sum(np.pad(x, (0, n - len(x))) for x in xs)
unit = lambda x: x / (np.abs(x).max() + 1e-9)
def loud(x, rms):
    """Brings the busiest 60 ms to the same strength, with peaks held back gently."""
    k = R * 6 // 100
    power = np.sqrt(np.convolve(x ** 2, np.ones(k) / k, "same").max())
    return np.tanh(x / (power + 1e-9) * rms * 1.1) / 1.1

kit = lambda *names: [clip(n) for n in names]
K, O, P = "impact-sounds/footstep_", "opengameart/", "rpg-audio/"
leaves, dig = kit(*[f"{O}leaves-{i}" for i in (1, 2, 3, 4, 5)]), clip(O + "dig-1")
ice, squish = kit(O + "ice-1", O + "ice-2"), kit(*[f"{O}squish-{i}" for i in (1, 2, 4)])
plash = kit(O + "splash-1", O + "splash-2", O + "splash-4", O + "splash-5")
soil = kit(*[f"{P}footstep0{i}" for i in range(8)])
any_ = lambda xs: xs[rng.integers(len(xs))]

# For every ground: the blow itself, and what the sole rubs against.
GROUND = {
    "grass": (kit(*[f"{K}grass_00{i}" for i in range(5)]), lambda s: band(slice_(any_(leaves), s), 900, 9000), 0.75, (90, 2600)),
    "dirt": (soil, lambda s: band(slice_(dig, s), 500, 5200), 0.3, (80, 4200)),
    "stone": (kit(*[f"{K}concrete_00{i}" for i in range(5)]), lambda s: band(slice_(dig, s), 1800, 9000), 0.16, (140, 7000)),
    "wood": (kit(*[f"{K}wood_00{i}" for i in range(5)]), lambda s: band(slice_(any_(soil), min(s, 0.15)), 500, 4000), 0.14, (70, 5000)),
    "snow": (kit(*[f"{K}snow_00{i}" for i in range(5)]), lambda s: band(slice_(any_(ice + [dig]), s), 1100, 6500), 0.4, (160, 7000)),
    "sand": (kit(*[f"{K}carpet_00{i}" for i in range(5)]), lambda s: band(slice_(dig, s), 1400, 8000), 0.5, (110, 3000)),
}

def walk(ground):
    blows, rub, grit, (lo, hi) = GROUND[ground]
    heel = shape(unit(band(any_(blows), lo, hi * 0.6)), 0.004, 0.03, 0.12)
    toe = shape(unit(band(any_(blows), lo * 1.8, hi)), 0.012, 0.03, 0.1) * 0.42
    return mix(heel, late(toe, rng.uniform(0.085, 0.115)), late(shape(rub(0.24), 0.05, 0.05, 0.14) * grit * 0.55, 0.03))

def run(ground):
    blows, rub, grit, (lo, hi) = GROUND[ground]
    blow = shape(unit(band(any_(blows), lo * 0.7, hi * 1.4)), 0.002, 0.03, 0.11)
    weight = shape(unit(band(any_(soil), 50, 260)), 0.003, 0.03, 0.09) * 0.55
    return mix(blow, weight, late(shape(rub(0.19), 0.008, 0.05, 0.13) * grit, 0.012))

def wade(hard):
    first = shape(slice_(any_(plash), 0.28), 0.006 if hard else 0.03, 0.06, 0.2 if hard else 0.16)
    drops = shape(band(slice_(any_(plash), 0.3), 1800, 9000), 0.05, 0.05, 0.2) * 0.35
    return mix(band(first, 250, 7500 if hard else 4200), shape(band(any_(squish), 150, 2200), 0.01, 0.05, 0.12) * 0.4, late(drops, 0.12))

swim = clip(O + "swim-1")
FX = {}
def put(name, x, rms): FX[name] = loud(x, rms)
for g in GROUND:
    for i in range(4):
        put(f"{g}-walk-{i}", walk(g), 0.16)
        put(f"{g}-run-{i}", run(g), 0.3)
for i in range(4):
    put(f"wade-walk-{i}", wade(False), 0.15)
    put(f"wade-run-{i}", wade(True), 0.27)
# One arm pulls through the water, and a little runs off it again.
for i, part in enumerate([(0.0, 0.5), (0.18, 0.72), (0.42, 0.95)]):
    pull = swim[int(part[0] * R):int(part[1] * R)]
    put(f"stroke-{i}", mix(shape(band(pull, 180, 5200), 0.09, 0.14, 0.27), late(shape(band(slice_(any_(plash), 0.3), 900, 7000), 0.05, 0.04, 0.2) * 0.3, 0.2)), 0.17)
# Falling in: the slap of the surface, the body's hollow below it, and the water that comes down afterwards.
bubbles, big = kit(O + "bubbles-1", O + "bubbles-3"), clip(O + "splash-3")
hollow = lambda s, f0, f1: np.sin(2 * np.pi * np.cumsum(np.linspace(f0, f1, int(R * s))) / R) * np.exp(-np.arange(int(R * s)) / R * 9)
put("plunge", mix(shape(plash[1], 0.002, 0.2, 0.35), hollow(0.5, 120, 46) * 0.9, late(shape(big[int(0.45 * R):], 0.06, 0.5, 1.1) * 0.75, 0.07), late(shape(band(bubbles[0], 120, 1800), 0.1, 0.3, 0.8) * 0.4, 0.3)), 0.42)
put("plop", mix(shape(plash[3], 0.004, 0.14, 0.3), hollow(0.25, 150, 80) * 0.35, late(shape(band(plash[0], 1500, 9000), 0.03, 0.1, 0.4) * 0.35, 0.16)), 0.26)
put("emerge", mix(shape(band(plash[1], 500, 6500), 0.12, 0.16, 0.3), late(shape(band(plash[0], 1800, 9500), 0.05, 0.2, 0.4) * 0.5, 0.25)), 0.2)
# Handiwork.
for i in (0, 1, 2): put(f"chop-{i}", shape(clip(f"{O}wood_chop-{(3, 4, 5)[i]}"), 0.002, 0.16, 0.2), 0.36)
for i in (0, 1): put(f"mine-{i}", mix(shape(clip(f"{O}hammer-{(3, 1)[i]}"), 0.002, 0.1, 0.15), shape(band(dig, 300, 6000), 0.003, 0.06, 0.25) * 0.5), 0.34)
for i in (0, 1): put(f"nail-{i}", shape(clip(f"{O}hammer-{(2, 4)[i]}"), 0.002, 0.12, 0.15), 0.3)
put("rustle", shape(leaves[2], 0.03, 0.3, 0.3), 0.16)
put("eat", shape(clip(O + "eat-1"), 0.02, 0.4, 0.15), 0.18)
put("drink", shape(band(clip(O + "drink-2"), 90, 7000), 0.02, 0.28, 0.15), 0.2)
put("coin", shape(clip(P + "handleCoins"), 0.004, 0.3, 0.3), 0.18)
put("bag", shape(clip(P + "handleSmallLeather"), 0.01, 0.2, 0.2), 0.14)

track, at, cues = [np.zeros(R // 10)], R // 10, {}
gap = np.zeros(R // 12)
for name, x in FX.items():
    edge = min(len(x), R // 100)
    x[-edge:] *= np.linspace(1, 0, edge)
    cues[name] = [round(at / R, 3), round(len(x) / R, 3)]
    track += [x, gap]
    at += len(x) + len(gap)
pcm = np.clip(np.concatenate(track) * 32000, -32760, 32760).astype(np.int16)
out = root / "client/public/voice/steps.mp3"
subprocess.run([ff, "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(R), "-ac", "1", "-i", "-", "-c:a", "libmp3lame", "-b:a", "72k", str(out)], input=pcm.tobytes(), check=True)
(root / "client/src/combat/steps.json").write_text("{\n" + ",\n".join(f' "{k}": {json.dumps(v)}' for k, v in cues.items()) + "\n}\n")
f = np.fft.rfftfreq(8192, 1 / R)
mid = lambda x: int(f[np.searchsorted(np.cumsum(s := np.abs(np.fft.rfft(x, 8192)) ** 2) / s.sum(), 0.5)])
print(f"{at / R:.1f} s, {out.stat().st_size // 1024} KB")
print({k: (round(float(np.sqrt(np.mean(v ** 2))), 2), mid(v)) for k, v in FX.items() if k.endswith(("0", "e", "p"))})
