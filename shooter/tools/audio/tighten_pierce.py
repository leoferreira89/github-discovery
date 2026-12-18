"""For the guard lines that end on "Pierce" (run after pick_guards.py, which it overrides for these lines): keep the
take with the least dead air before the name, and cut what is left of a long pause down to a beat (IndexTTS stops dead
before a closing name even without the comma).

    venv_voice\\Scripts\\python.exe -I tools/audio/tighten_pierce.py
"""
import os, glob, warnings
os.environ["HF_HOME"] = r"C:\Users\leo-msi-a16\ai_audio\hf"; os.environ["HF_HUB_OFFLINE"] = "1"; warnings.filterwarnings("ignore")
import numpy as np, soundfile as sf, librosa
from transformers import pipeline
asr = pipeline("automatic-speech-recognition", model="openai/whisper-small.en", device=0)
T = r"C:\Users\leo-msi-a16\ai_audio\takes\guards_index"
OUT = r"C:\Users\leo-msi-a16\Documents\RainFall\shooter\public\audio\vo"
LINES = ["harts_not_in_pierce_hasnt_been_all_week", "the_riversides_no_place_for_you_pierce", "bars_next_door_pierce",
         "youre_a_long_way_from_your_desk_pierce"]
BEAT = 0.07


def trim(x, sr):
    i = librosa.effects.trim(x, top_db=38)[1]
    a, b = max(0, i[0] - int(sr * .04)), min(len(x), i[1] + int(sr * .08))
    y = x[a:b].copy(); f = int(sr * .01); y[:f] *= np.linspace(0, 1, f); y[-f:] *= np.linspace(1, 0, f)
    return y


def pause(x, sr, t):
    """The longest quiet run (frames 10 ms below -30 dB of peak) from 0.7 s before to 0.2 s after t: (s, start, end)."""
    hop = int(sr * 0.01)
    e = librosa.feature.rms(y=x, frame_length=hop * 2, hop_length=hop)[0]
    db = 20 * np.log10(e / (e.max() + 1e-9) + 1e-9)
    lo, hi = max(0, int(t / 0.01) - 70), min(len(db), int(t / 0.01) + 20)
    best, st = (0, 0, 0), None
    for k in range(lo, hi + 1):
        q = k < hi and db[k] < -30
        if q and st is None: st = k
        if not q and st is not None:
            if k - st > best[0]: best = (k - st, st, k)
            st = None
    return best[0] * 0.01, best[1] * hop, best[2] * hop


for g in range(1, 6):
    for s in LINES:
        res = []
        for f in sorted(glob.glob(f"{T}/guard{g}/{s}_*.wav")):
            x, sr = sf.read(f); x = trim(x.astype(np.float32), sr)
            r = asr({"raw": librosa.resample(x, orig_sr=sr, target_sr=16000), "sampling_rate": 16000}, return_timestamps="word")
            p = [c for c in r["chunks"] if "pier" in c["text"].lower()]
            if not p: continue
            gap, a, b = pause(x, sr, p[0]["timestamp"][0])
            res.append((gap, a, b, f, x, sr, r["text"].strip()))
        if not res:
            print(f"guard{g} {s}: no take says Pierce, left as is"); continue
        gap, a, b, f, x, sr, txt = min(res, key=lambda t: t[0])
        note = ""
        if gap > 0.12:
            a2, b2 = a + int(sr * BEAT / 2), b - int(sr * BEAT / 2)
            fl = int(sr * 0.01); fade = np.linspace(1, 0, fl)
            x = np.concatenate([x[:a2], x[a2:a2 + fl] * fade + x[b2:b2 + fl] * (1 - fade), x[b2 + fl:]])
            note = f", cut {(b2 - a2) / sr:.2f}s"
        print(f"guard{g} {s}: pause {gap:.2f}s{note} '{txt}' ({os.path.basename(f)})")
        y = x / (np.max(np.abs(x)) + 1e-9) * 0.9
        with sf.SoundFile(os.path.join(OUT, f"vo_guard{g}_{s}.ogg"), "w", samplerate=sr, channels=1, format="OGG", subtype="VORBIS") as o:
            o.write(y.astype(np.float32))
