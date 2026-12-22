"""Keeps the best IndexTTS take of each of Gus's lines (gen_diner.py) and writes it into the game.

Whisper (openai/whisper-small.en, cached in ai_audio/hf) must hear the words; among the takes it hears right, the one
whose length is nearest the takes' median wins (no stutters, no long pauses). The take is trimmed, peaked at 0.9 and
written as public/audio/vo/diner/<slug>.ogg (DINER_VO in linden-diner.ts).

    venv_voice\\Scripts\\python.exe -I tools/audio/pick_diner.py [--dry] [--lines id,id]
"""
import argparse
import difflib
import glob
import importlib.util
import os
import re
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
OUT = os.path.join(SHOOTER, "public", "audio", "vo", "diner")

spec = importlib.util.spec_from_file_location("gen_diner", os.path.join(HERE, "gen_diner.py"))
gmod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gmod)

# Whisper writes numbers and titles its own way.
SAY = [("31", "thirty one"), ("12", "twelve"), ("10", "ten"), ("20", "twenty"), ("$1", "a dollar"),
       ("missus", "mrs"), ("mister", "mr"), ("a 1", "a dollar"), ("crawlers", "crullers")]


def norm(t):
    t = t.lower().replace("'", "").replace("\u2019", "")
    for a, b in SAY:
        t = re.sub(rf"(?<![a-z0-9]){re.escape(a)}(?![a-z0-9])", b, t)
    return " ".join(re.sub(r"[^a-z0-9 ]+", " ", t).split())


def match(heard, want):
    return difflib.SequenceMatcher(None, norm(heard).split(), norm(want).split()).ratio()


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
    ap.add_argument("--lines", default="", help="only these GUS ids (comma-separated)")
    a = ap.parse_args()
    wanted = {x for x in a.lines.split(",") if x}
    from transformers import pipeline
    asr = pipeline("automatic-speech-recognition", model="openai/whisper-small.en", device=0)
    os.makedirs(OUT, exist_ok=True)
    report = []
    for i, want in gmod.gus_lines().items():
        if wanted and i not in wanted:
            continue
        s = gmod.slug(want)
        takes = []
        for f in sorted(glob.glob(os.path.join(gmod.TAKES, f"{s}_*.wav"))):
            x, sr = sf.read(f)
            if x.ndim > 1:
                x = x.mean(1)
            x = trim(x.astype(np.float32), sr)
            heard = asr({"raw": librosa.resample(x, orig_sr=sr, target_sr=16000), "sampling_rate": 16000})["text"]
            takes.append((match(heard, want), len(x) / sr, f, x, sr, heard.strip()))
        if not takes:
            report.append(f"{i} {s}: NO TAKES")
            print(report[-1], flush=True)
            continue
        ok = [t for t in takes if t[0] >= 0.8]
        med = float(np.median([t[1] for t in (ok or takes)]))
        best = min(ok, key=lambda t: abs(t[1] - med)) if ok else max(takes, key=lambda t: t[0])
        sc, dur, f, x, sr, heard = best
        report.append(f"{'' if ok else 'FAIL '}{i} {s}: {sc:.2f} {dur:.2f}s '{heard}' "
                      f"({os.path.basename(f)}, {len(ok)}/{len(takes)} ok)")
        print(report[-1], flush=True)
        if a.dry or not ok:
            continue
        y = x / (np.max(np.abs(x)) + 1e-9) * 0.9
        with sf.SoundFile(os.path.join(OUT, f"{s}.ogg"), "w", samplerate=sr, channels=1, format="OGG",
                          subtype="VORBIS") as o:
            o.write(y.astype(np.float32))
    with open(os.path.join(gmod.TAKES, "report.txt"), "w", encoding="utf-8") as r:
        r.write("\n".join(report))


if __name__ == "__main__":
    main()
