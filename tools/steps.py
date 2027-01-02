"""
Footsteps, water, handiwork and the quiet sounds of fighting, cut and layered from real recordings (all CC0: Kenney, OpenGameArt).
  npm pack game-sound-effects && tar xzf game-sound-effects-*.tgz
  python tools/steps.py <ffmpeg> <unpacked package>/public/sounds   ->  client/public/voice/{steps,effects}.mp3, client/src/combat/{steps,effects}.json
Walking rolls from heel to toe: two soft contacts. Running is one hard blow of the forefoot that scrapes the ground.
"""
import json, pathlib, subprocess, sys, zlib
import numpy as np

root = pathlib.Path(__file__).parent.parent
ff, src = sys.argv[1], pathlib.Path(sys.argv[2])
R = 32000
rng = np.random.default_rng(11)
def fresh(name):
    """Every sound draws its own chance, so changing one leaves the others as they are."""
    global rng
    rng = np.random.default_rng(zlib.crc32(name.encode()))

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
    # Living grass gives way softly: no crackle of dry leaves, only blades that brush the shoe.
    "grass": (kit(*[f"{K}grass_00{i}" for i in range(5)]), lambda s: band(slice_(any_(leaves), s), 500, 2600, 0.8), 0.45, (90, 2000)),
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

FX = {}
def put(name, x, rms): FX[name] = loud(x, rms)
for g in GROUND:
    soft = 0.72 if g == "grass" else 1
    for i in range(4):
        fresh(f"{g}{i}")
        put(f"{g}-walk-{i}", walk(g), 0.16 * soft)
        put(f"{g}-run-{i}", run(g), 0.3 * soft)
for i in range(4):
    fresh(f"wade{i}")
    put(f"wade-walk-{i}", wade(False), 0.15)
    put(f"wade-run-{i}", wade(True), 0.27)
# One arm pulls through the water: a slow swell without a hard edge, and a few drops that run off the arm.
for i, (wave, at) in enumerate([(2, 0.35), (4, 0.4), (3, 0.5), (2, 0.6)]):
    fresh(f"stroke{i}")
    pull = clip(f"{O}ocean_wave-{wave}")[int(at * R):]
    drops = band(slice_(clip(O + "water_flow-1"), 0.5), 500, 3200)
    put(f"stroke-{i}", mix(shape(band(pull, 140, 1700, 0.8), 0.28, 0.12, 0.55), late(shape(drops, 0.12, 0.08, 0.3) * 0.14, 0.38)), 0.12)
fresh("water")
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


# Fighting and the rest. Cloth, air and leather, close and dry: no echo, no synthetic tones, and quieter than a voice.
STEPS, FX = FX, {}
faster = lambda x, k: np.interp(np.arange(0, len(x) - 1, k), np.arange(len(x)), x)
I = "impact-sounds/impact"
air = clip(O + "whoosh-3")
def gust(at, seconds, k, lo, hi):
    """One swell of moving air, played faster: a limb or a blade that passes."""
    x = band(faster(air[int(at * R):int((at + seconds) * R)], k), lo, hi, 0.8)
    n = len(x) / R
    return shape(x, n * 0.42, n * 0.06, n * 0.5)
SWELLS = (0.0, 1.0, 2.25)
for i, at in enumerate(SWELLS):
    fresh(f"air{i}")
    put(f"swing-{i}", mix(gust(at, 0.86, 2.5, 260, 2600), shape(band(any_(kit(P + "cloth2", P + "cloth4")), 200, 1800), 0.03, 0.06, 0.12) * 0.25), 0.12)
    put(f"whoosh-{i}", gust(at, 0.8, 3.4, 400, 3400), 0.085)
    put(f"arrow-{i}", gust(at, 0.8, 4.2, 900, 5200), 0.075)
    put(f"hit-{i}", mix(shape(band(clip(f"{I}Punch_medium_00{i}"), 70, 1800), 0.003, 0.05, 0.14), shape(band(clip(f"{P}cloth{(2, 4, 3)[i]}"), 250, 2400), 0.006, 0.05, 0.1) * 0.35), 0.2)
    put(f"jump-{i}", shape(band(clip(f"{P}cloth{(2, 4, 1)[i]}"), 220, 2200, 0.8), 0.025, 0.08, 0.16), 0.06)
fresh("blades")
for i in (0, 1): put(f"shing-{i}", shape(band(clip(P + ("knifeSlice", "drawKnife2")[i]), 900, 5200, 0.8), 0.02, 0.1, 0.22), 0.065)
put("boom", mix(shape(band(clip(I + "Soft_heavy_000"), 45, 500), 0.004, 0.12, 0.4), shape(band(dig, 200, 1600), 0.02, 0.1, 0.35) * 0.3), 0.22)
put("draw", mix(shape(band(faster(clip(P + "creak1"), 1.3), 300, 2200), 0.03, 0.2, 0.2) * 0.5, shape(band(clip(P + "handleSmallLeather2"), 200, 2600), 0.02, 0.1, 0.1)), 0.06)
put("release", mix(shape(band(clip(I + "Soft_medium_000"), 80, 900), 0.002, 0.03, 0.08), shape(band(clip(P + "cloth4"), 400, 3000), 0.004, 0.03, 0.08) * 0.5, gust(0.0, 0.8, 4, 500, 3600) * 0.5), 0.13)
put("land", mix(shape(band(clip(K + "carpet_000"), 60, 1400), 0.003, 0.04, 0.1), shape(band(clip(P + "cloth3"), 200, 1800), 0.01, 0.08, 0.15) * 0.4), 0.17)
put("pop", shape(band(clip(P + "handleSmallLeather2"), 250, 3000), 0.01, 0.08, 0.12), 0.09)
put("umbrella", mix(shape(band(clip(O + "wing_flap-2"), 150, 2400), 0.02, 0.15, 0.2), shape(band(clip(P + "cloth4"), 250, 2600), 0.01, 0.1, 0.2) * 0.4), 0.13)
put("summon", shape(band(clip(O + "chime-2"), 200, 1900), 0.12, 0.3, 0.8), 0.06)
put("sparkle", shape(band(clip(O + "chime-4"), 400, 2400), 0.04, 0.2, 0.6), 0.055)
put("stone", shape(band(clip(K + "concrete_001"), 120, 3000), 0.002, 0.04, 0.1), 0.16)

def write(sounds, name):
    track, at, cues = [np.zeros(R // 10)], R // 10, {}
    gap = np.zeros(R // 12)
    for key, x in sounds.items():
        edge = min(len(x), R // 100)
        x[-edge:] *= np.linspace(1, 0, edge)
        cues[key] = [round(at / R, 3), round(len(x) / R, 3)]
        track += [x, gap]
        at += len(x) + len(gap)
    pcm = np.clip(np.concatenate(track) * 32000, -32760, 32760).astype(np.int16)
    out = root / f"client/public/voice/{name}.mp3"
    subprocess.run([ff, "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(R), "-ac", "1", "-i", "-", "-c:a", "libmp3lame", "-b:a", "72k", str(out)], input=pcm.tobytes(), check=True)
    (root / f"client/src/combat/{name}.json").write_text("{\n" + ",\n".join(f' "{k}": {json.dumps(v)}' for k, v in cues.items()) + "\n}\n")
    print(f"{name}: {at / R:.1f} s, {out.stat().st_size // 1024} KB")

write(STEPS, "steps")
write(FX, "effects")
