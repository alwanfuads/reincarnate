"""
Speaks tools/voices.json with VOICEVOX and writes client/public/voice/<hero>.mp3 (all lines in a
row) and client/src/combat/cues.json (where each line starts, and its translations).

  pip install <voicevox_core wheel> numpy
  python tools/voices.py <folder with onnxruntime .so, open_jtalk dictionary and *.vvm> <ffmpeg> [hero ...]

The voices are synthetic. Each needs the credit given in voices.json (see site/lisensi.html).
"""
import glob, io, json, pathlib, subprocess, sys, wave
import numpy as np
from voicevox_core.blocking import Onnxruntime, OpenJtalk, Synthesizer, VoiceModelFile

root = pathlib.Path(__file__).parent.parent
parts, ffmpeg = pathlib.Path(sys.argv[1]), sys.argv[2]
script = json.loads((root / "tools/voices.json").read_text())
ort = Onnxruntime.load_once(filename=glob.glob(str(parts / "ort/*/lib/*.so.1*"))[0])
synth = Synthesizer(ort, OpenJtalk(glob.glob(str(parts / "dic/open_jtalk*"))[0]))
RATE = 24000
# Livelier than reading aloud: (pitch, intonation, speed)
MOOD = {"strike": (0.05, 1.7, 1.12), "finish": (0.05, 1.6, 1.15), "skill": (0.05, 1.6, 1.12), "leap": (0.05, 1.6, 1.15), "touch": (0.05, 1.5, 1.1),
        "cheer": (0.06, 1.6, 1.1), "taichi": (-0.01, 1.1, 0.88), "pat": (0.02, 1.35, 0.98), "tease": (0.03, 1.5, 1.05)}
made = root / "client/src/combat/cues.json"
cues = json.loads(made.read_text()) if made.exists() else {}
for hero, h in script.items():
    if sys.argv[3:] and hero not in sys.argv[3:]:
        continue
    with VoiceModelFile.open(str(parts / f"{h['model']}.vvm")) as m:
        if not synth.is_loaded_voice_model(m.id):
            synth.load_voice_model(m)
    track, at, out = [np.zeros(RATE // 5)], RATE // 5, []
    for group, style, text, id_, en in h["lines"]:
        q = synth.create_audio_query(text, style)
        pitch, intonation, speed = MOOD.get(group, (0.03, 1.4, 1.05))
        q.pitch_scale, q.intonation_scale, q.speed_scale = pitch, intonation, speed * h.get("speed", 1)
        q.pre_phoneme_length = q.post_phoneme_length = 0.06
        with wave.open(io.BytesIO(synth.synthesis(q, style))) as w:
            a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(float) / 32768
        loud = np.sqrt(np.mean(a[np.abs(a) > 0.02] ** 2))
        # Gentle saturation evens out shouts and whispers.
        a = np.tanh(a * (0.2 if group in ("strike", "finish", "skill", "leap", "cheer") else 0.15) / loud * 1.2) / 1.2
        out.append({"group": group, "at": round(at / RATE, 3), "for": round(len(a) / RATE, 3), "ja": text.replace("\u3000", " "), "id": id_, "en": en})
        gap = np.zeros(int(RATE * 0.25))
        track += [a, gap]
        at += len(a) + len(gap)
    pcm = (np.clip(np.concatenate(track), -1, 1) * 32767).astype(np.int16)
    file = root / f"client/public/voice/{hero}.mp3"
    file.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([ffmpeg, "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-c:a", "libmp3lame", "-b:a", "64k", str(file)], input=pcm.tobytes(), check=True)
    cues[hero] = out
    print(hero, f"{at / RATE:.1f} s, {file.stat().st_size // 1024} KB", [c["for"] for c in out])
made.parent.mkdir(exist_ok=True)
made.write_text(json.dumps(cues, ensure_ascii=False, indent=1) + "\n")
