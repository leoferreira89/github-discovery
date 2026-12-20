"""Keeps the best IndexTTS take of each thug line (gen_guards_indextts.py) and writes it into the game.

Whisper (openai/whisper-small.en, cached in ai_audio/hf) must hear the words; among the takes it hears right, the one
whose length is nearest the takes' median wins (no stutters, no long pauses). The take is trimmed, peaked at 0.9
like the old lines, and written as public/audio/vo/vo_guard<n>_<slug>.ogg. The old file is copied first to
ai_audio/takes/guards_index/_old/ (once).

    venv_voice\\Scripts\\python.exe -I tools/audio/pick_guards.py [--dry]
"""
import argparse
import difflib
import glob
import os
import re
import shutil
import warnings

os.environ.setdefault("HF_HOME", r"C:\Users\leo-msi-a16\ai_audio\hf")
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_VERBOSITY", "error")
warnings.filterwarnings("ignore")

import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402
import librosa  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(SHOOTER, "public", "audio", "vo")
TAKES = r"C:\Users\leo-msi-a16\ai_audio\takes\guards_index"
OLD = os.path.join(TAKES, "_old")

import importlib.util  # noqa: E402
spec = importlib.util.spec_from_file_location("g", os.path.join(HERE, "gen_guards_indextts.py"))
gmod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gmod)


def norm(t):
    t = t.lower().replace("'", "").replace("\u2019", "")
    return " ".join(re.sub(r"[^a-z0-9 ]+", " ", t).split())


def match(heard, want):
    h, w = norm(heard), norm(want)
    h = h.replace("musta", "mustve").replace("must have", "mustve").replace("heart", "hart")
    # Whisper writes numbers and saints its own way (chapter 3's crew lines).
    h = h.replace("417", "four one seven").replace("st lucan", "saint lucan").replace("what are", "whatre")
    if w in ("huh", "aagh", "oh", "argh", "agh"):
        # A cry, not a word: anything short heard will do (nothing heard at all is a silent take).
        return 1.0 if h and len(h.split()) <= 2 else 0.0
    return difflib.SequenceMatcher(None, h.split(), w.split()).ratio()


def trim(x, sr):
    i = librosa.effects.trim(x, top_db=38)[1]
    a, b = max(0, i[0] - int(sr * 0.04)), min(len(x), i[1] + int(sr * 0.08))
    y = x[a:b].copy()
    f = int(sr * 0.01)
    y[:f] *= np.linspace(0, 1, f)
    y[-f:] *= np.linspace(1, 0, f)
    return y


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--lines", default="", help="only these slugs (comma-separated)")
    a = ap.parse_args()
    wanted = {x for x in a.lines.split(",") if x}
    from transformers import pipeline
    asr = pipeline("automatic-speech-recognition", model="openai/whisper-small.en", device=0)
    os.makedirs(OLD, exist_ok=True)
    texts = {gmod.slug(t): t for t, *_ in gmod.LINES}
    texts.update({gmod.slug(t): t for _, t in gmod.AMBUSH})
    report = []
    for gdir in sorted(glob.glob(os.path.join(TAKES, "guard*"))):
        g = os.path.basename(gdir)
        slugs = sorted({re.sub(r"_\d+\.wav$", "", os.path.basename(f)) for f in glob.glob(os.path.join(gdir, "*.wav"))})
        for s in slugs:
            want = texts.get(s)
            if not want or (wanted and s not in wanted):
                continue
            takes = []
            for f in sorted(glob.glob(os.path.join(gdir, f"{s}_*.wav"))):
                x, sr = sf.read(f)
                if x.ndim > 1:
                    x = x.mean(1)
                x = trim(x.astype(np.float32), sr)
                heard = asr({"raw": librosa.resample(x, orig_sr=sr, target_sr=16000), "sampling_rate": 16000})["text"]
                takes.append((match(heard, want), len(x) / sr, f, x, sr, heard.strip()))
            ok = [t for t in takes if t[0] >= 0.75] or sorted(takes, key=lambda t: -t[0])[:1]
            med = float(np.median([t[1] for t in ok]))
            best = min(ok, key=lambda t: abs(t[1] - med))
            sc, dur, f, x, sr, heard = best
            report.append(f"{g} {s}: {sc:.2f} {dur:.2f}s '{heard}' ({os.path.basename(f)}, {len(ok)}/{len(takes)} ok)")
            print(report[-1], flush=True)
            if a.dry:
                continue
            path = os.path.join(OUT, f"vo_{g}_{s}.ogg")
            if os.path.exists(path) and not os.path.exists(os.path.join(OLD, os.path.basename(path))):
                shutil.copy2(path, OLD)
            y = x / (np.max(np.abs(x)) + 1e-9) * 0.9
            with sf.SoundFile(path, "w", samplerate=sr, channels=1, format="OGG", subtype="VORBIS") as o:
                o.write(y.astype(np.float32))
    with open(os.path.join(TAKES, "report.txt"), "w", encoding="utf-8") as r:
        r.write("\n".join(report))


if __name__ == "__main__":
    main()
