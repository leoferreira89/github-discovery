"""Thomas's non-verbal sounds (2026-12-17/18, spec 0037 QA), in his own voice: the jump's and dive's efforts, his pain
when he is shot or punched, his death. The old ones (VESPER's vo_thomas_effort/pain/death .wav) sat at a pitch of
~300-520 Hz, a squeak, not a man in his forties, and 15 dB over a gunshot.

Chatterbox copies his own reference (refs/thomas_fish.wav, as gen_thomas.py), asked for short breaths, grunts and cries.
Every take is measured, and only the ones that sound like a man's grunt are kept (KINDS: per kind):
  - its length (then cut to its max, faded), one burst (no second syllable after a gap; death may have two);
  - low: median voiced pitch within the kind's range, or unvoiced (a breath, a gasp), and nothing voiced over 250 Hz;
  - no words: what Whisper hears must be nothing or an interjection (GRUNTS; never "ow"/"ouch", cartoonish).
The best are written at one loudness (the kind's LUFS, its loudest 0.4 s); all the takes stay dry in
tools/audio/takes/<kind>/.

    C:\\Users\\leo-msi-a16\\ai_audio\\venv_voice\\Scripts\\python.exe -I tools/audio/gen_efforts.py [--kind effort|pain|death]
        [--keep N] [--takes N] [--pick]
    --pick: no GPU, only re-pick from the takes already made.
"""
import argparse
import glob
import hashlib
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
VESPER = os.environ.get("VESPER_ROOT", os.path.abspath(os.path.join(SHOOTER, "..", "..", "game 2")))
sys.path.insert(0, os.path.join(VESPER, "tools", "aiaudio"))

import librosa  # noqa: E402
import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402

import common  # noqa: E402

REF = os.path.join(common.AI, "refs", "thomas_fish.wav")
OUT = os.path.join(SHOOTER, "public", "audio", "sfx")
# What Whisper may hear in a grunt: interjections only. Anything else ("boom", "more", "yes") is the model saying a word.
GRUNTS = {"ugh", "oof", "ha", "hah", "huh", "uh", "unh", "mm", "oh", "buh", "hup", "oop", "hff", "ah", "hng", "hnh", "ooh", "uff",
          "huff", "agh", "argh", "ahh", "aah", "gah", "augh", "ngh", "hngh", "aagh", "uhh", "ohh", "hmph", "nngh"}
# kind: texts, (exaggeration, cfg, temperature), (min, max s before the cut), cut to s, (pitch range Hz), bursts allowed,
#       fade out s, output name (n: numbered), takes kept, LUFS (loudest 0.4 s).
# Loudness: a pistol shot plays at about -30 LUFS (pistol_*.wav at 0.5); the engine's volumes (EFFORT_LEVEL in sfx.ts)
# put the efforts ~4 dB under it, his pain ~2 dB under it, his death about level with it.
KINDS = {
    # The jump and the dive: the sounds a man makes pushing off or throwing himself down, low and short.
    "effort": (["Hup.", "Hnh.", "Huh.", "Hff.", "Unh.", "Hah.", "Ugh.", "Hm!", "Oof.", "Ugh!", "Hngh.", "Hh!"],
               (0.35, 0.5, 0.8), (0.12, 0.75), 0.45, (70, 170), 1, 0.04, "vo_thomas_effort_{n}", 6, -20.0),
    # Shot or punched: a sharp grunt or a gasp through the teeth, cut short. More acted than the efforts, still low.
    "pain": (["Agh!", "Ugh!", "Ngh!", "Argh.", "Oof!", "Gah!", "Hngh!", "Uhh!", "Augh.", "Ah!"],
             (0.6, 0.45, 0.8), (0.15, 0.9), 0.55, (70, 200), 1, 0.06, "vo_thomas_pain_{n}", 6, -20.0),
    # Down for good: a hit, a last breath going out of him. Longer; may be two bursts (the cry and the breath).
    "death": (["Agh... hhh.", "Ugh... ahh.", "Augh... hhh.", "Nngh... hhh.", "Ahh... uhh."],
              (0.55, 0.4, 0.8), (0.5, 2.2), 1.6, (65, 190), 2, 0.3, "vo_thomas_death", 1, -20.0),
}


def measure(w, sr):
    y, (a, b) = librosa.effects.trim(w, top_db=30, frame_length=512, hop_length=128)
    w = w[max(0, a - int(0.01 * sr)): min(len(w), b + int(0.04 * sr))]
    dur = len(w) / sr
    f0, v, _ = librosa.pyin(w, fmin=60, fmax=500, sr=sr, frame_length=1024)
    f = f0[v] if v.any() else np.array([])
    pitch = float(np.median(f)) if len(f) else 0.0
    # Bursts: 20 ms RMS above -30 dB of the peak; a gap of 80 ms or more between two means two syllables.
    hop = int(0.02 * sr)
    r = np.array([np.sqrt(np.mean(w[i:i + hop] ** 2)) for i in range(0, max(1, len(w) - hop), hop)]) + 1e-9
    on = 20 * np.log10(r / r.max()) > -30
    bursts, off = 0, 99
    for x in on:
        if x:
            bursts += off >= 4
            off = 0
        else:
            off += 1
    # A squeak or whistle (the old files' fault: 500-800 Hz) shows only on a wide search: the share of frames voiced
    # above 250 Hz.
    f2, v2, _ = librosa.pyin(w, fmin=55, fmax=900, sr=sr, frame_length=2048, hop_length=240)
    high = float(np.mean(v2 & (np.nan_to_num(f2) > 250))) if len(v2) else 0.0
    return w, dur, pitch, bursts, float(v.mean()) if len(v) else 0.0, high


def level(w, sr, lufs):
    """To `lufs` over its loudest 0.4 s, so the engine's one volume means the same for every take; never past 0.8 peak."""
    import pyloudnorm as pl

    x = np.pad(w, (0, max(0, int(0.45 * sr) - len(w))))
    st = pl.Meter(sr, block_size=0.4).integrated_loudness(x)
    g = min(10 ** ((lufs - st) / 20), 0.8 / (np.abs(w).max() + 1e-9))
    return w * g


def dry(kind):
    return os.path.join(HERE, "takes", "efforts" if kind == "effort" else kind)


def pick(kind, keep):
    _, _, (lo, hi), max_len, (plo, phi), max_bursts, fade, name, kept, lufs = KINDS[kind]
    keep = keep or kept
    rows = []
    for p in sorted(glob.glob(os.path.join(dry(kind), "cb_*.wav"))):
        w, sr = sf.read(p)
        w, dur, pitch, bursts, voiced, high = measure(w.astype(np.float32), sr)
        heard = common.transcribe(w, sr).strip()
        said = common.norm(heard).split()
        ok = lo <= dur <= hi and 1 <= bursts <= max_bursts and all(x in GRUNTS for x in said) and (pitch == 0 or plo <= pitch <= phi) and high < 0.15
        w = w[: int(max_len * sr)]
        dur = min(dur, max_len)
        # Lower and shorter is better; a little voicing (a grunt, not just air) is better than none.
        cost = (dur if kind == "effort" else 0) + (pitch / 400 if pitch else 0.35) + (0.1 if voiced < 0.15 else 0)
        rows.append((ok, cost, p, w, sr, dur, pitch, voiced, heard))
        print(f"{'OK ' if ok else '-- '}{os.path.basename(p):<28} {dur:.2f}s f0 {pitch:4.0f} voiced {voiced:.2f} high {high:.2f} bursts {bursts} heard {heard!r}", flush=True)
    good = sorted([r for r in rows if r[0]], key=lambda r: r[1])
    # No two from the same text first, so the set varies; then the rest by cost.
    chosen, seen = [], set()
    for r in good:
        t = os.path.basename(r[2]).split("_")[1]
        if t not in seen:
            chosen.append(r)
            seen.add(t)
    chosen += [r for r in good if r not in chosen]
    chosen = chosen[:keep]
    for i, r in enumerate(chosen):
        w, sr = r[3].copy(), r[4]
        w = w - w.mean()
        fo = int(fade * sr)
        w[-fo:] *= np.linspace(1, 0, fo)
        w[: int(0.004 * sr)] *= np.linspace(0, 1, int(0.004 * sr))
        w = level(w, sr, lufs)
        path = os.path.join(OUT, name.format(n=i + 1) + ".ogg")
        common.write_ogg(path, w, sr)
        print(f"-> {os.path.basename(path)} from {os.path.basename(r[2])} {r[5]:.2f}s f0 {r[6]:.0f}", flush=True)
    return len(chosen)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--kind", default="effort", choices=list(KINDS))
    ap.add_argument("--keep", type=int, default=0)
    ap.add_argument("--takes", type=int, default=4)
    ap.add_argument("--pick", action="store_true")
    a = ap.parse_args()
    texts, (ex, cfg, temp) = KINDS[a.kind][:2]
    d = dry(a.kind)
    os.makedirs(d, exist_ok=True)
    if not a.pick:
        import warnings

        warnings.filterwarnings("ignore")
        import torch
        from chatterbox.tts import ChatterboxTTS

        m = ChatterboxTTS.from_pretrained(device="cuda")
        m.prepare_conditionals(REF, exaggeration=ex)
        tags = []
        for text in texts:
            tag = common.norm(text).replace(" ", "") or "x"
            tag += str(tags.count(tag) + 1) if tag in tags else ""  # "Ugh." is ugh, "Ugh!" ugh2
            tags.append(common.norm(text).replace(" ", "") or "x")
            for t in range(a.takes):
                if os.path.exists(os.path.join(d, f"cb_{tag}_{t}.wav")):
                    continue  # made already (same seed): resumable
                torch.manual_seed(int(hashlib.md5(f"{a.kind}/{text}/{t}".encode()).hexdigest()[:8], 16))
                w = m.generate(text, exaggeration=ex, cfg_weight=cfg, temperature=temp).squeeze(0).cpu().numpy()
                sf.write(os.path.join(d, f"cb_{tag}_{t}.wav"), w, m.sr)
        del m
    n = pick(a.kind, a.keep)
    print(f"{n} kept", flush=True)


if __name__ == "__main__":
    main()
