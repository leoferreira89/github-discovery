"""Jack Hart's voice (spec 0042): Chatterbox copying ai_audio/refs/hart.wav, the LibriVox reader Denis Gagne (public
domain; Red Harvest v2, section 14), chosen by the user for Hart on 2026-12-18. Whisper keeps the take whose words
match best. Out: public/audio/vo/hart/<slug>.ogg, and <slug>_trunk.ogg: the same take heard through the back seat from
the trunk (low-passed, quieter). Dock Seven (spec 0043) lines are heard only through the Marigold's steel hatch: just
<slug>.ogg, muffled more lightly than the trunk so the words stay clear.

    C:\\Users\\leo-msi-a16\\ai_audio\\venv_voice\\Scripts\\python.exe tools/audio/gen_hart.py [--only slug,slug] [--redo]

Lines whose file already exists are skipped unless --redo (with --only, only those are touched).
"""
import os, sys, hashlib, argparse

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
VESPER = os.environ.get("VESPER_ROOT", os.path.abspath(os.path.join(SHOOTER, "..", "..", "game 2")))
sys.path.insert(0, os.path.join(VESPER, "tools", "aiaudio"))

import numpy as np, torch  # noqa: E402
from scipy import signal  # noqa: E402
import common  # noqa: E402
from gen_voices import trim, score  # noqa: E402

OUT = os.path.join(SHOOTER, "public", "audio", "vo", "hart")
REF = os.path.join(common.AI, "refs", "hart.wav")
# (file, the words, exaggeration, cfg, temperature, how it is heard): hoarse, afraid, three nights in their hands.
# "trunk": the clean take plus <file>_trunk.ogg. "hatch": only the take through the ship's steel hatch, as <file>.ogg.
LINES = [
    ("which_one_are_you", "Tom? ... Which one are you?", 0.6, 0.35, 0.8, "trunk"),
    # Weak, hoarse, hopeful: the first voice he has heard in three days that might be Tom.
    ("dock_is_that_you", "Tom? ... Tom, is that you?", 0.6, 0.35, 0.8, "hatch"),
    # Flat, tired, afraid: the hope gone.
    ("dock_the_other_one", "That's what the other one said.", 0.4, 0.4, 0.7, "hatch"),
]
TAKES = 10


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    ap.add_argument("--redo", action="store_true")
    a = ap.parse_args()
    only = set(filter(None, a.only.split(",")))
    todo = [ln for ln in LINES if (not only or ln[0] in only)
            and (a.redo or not os.path.exists(os.path.join(OUT, f"{ln[0]}.ogg")))]
    if not todo:
        print("nothing to do", flush=True)
        return
    import warnings; warnings.filterwarnings("ignore")
    from chatterbox.tts import ChatterboxTTS
    m = ChatterboxTTS.from_pretrained(device="cuda")
    sr = m.sr
    os.makedirs(OUT, exist_ok=True)
    for name, text, ex, cfg, temp, heard_as in todo:
        m.prepare_conditionals(REF, exaggeration=ex)
        best = None
        for t in range(TAKES):
            torch.manual_seed(int(hashlib.md5(f"hart/{name}/{t}".encode()).hexdigest()[:8], 16))
            w = trim(m.generate(text, exaggeration=ex, cfg_weight=cfg, temperature=temp).squeeze(0).cpu().numpy(), sr)
            s, _, heard, _ = score(w, sr, text)
            print(f"  take {t}: {s:.2f} {len(w) / sr:.1f}s {heard!r}", flush=True)
            if best is None or s > best[0]:
                best = (s, w, t)
        w = best[1] / (np.max(np.abs(best[1])) + 1e-9) * 0.9
        if heard_as == "hatch":
            # Through steel: a gentler low-pass than the trunk's (1.6 kHz, 2nd order, against 700 Hz, 4th) and a
            # smaller level drop (0.75 peak, against 0.6), so the consonants still carry.
            muffled = signal.sosfilt(signal.butter(2, 1600, "lowpass", fs=sr, output="sos"), w)
            common.write_ogg(os.path.join(OUT, f"{name}.ogg"), muffled / (np.max(np.abs(muffled)) + 1e-9) * 0.75, sr)
        else:
            common.write_ogg(os.path.join(OUT, f"{name}.ogg"), w, sr)
            muffled = signal.sosfilt(signal.butter(4, 700, "lowpass", fs=sr, output="sos"), w)
            common.write_ogg(os.path.join(OUT, f"{name}_trunk.ogg"), muffled / (np.max(np.abs(muffled)) + 1e-9) * 0.6, sr)
        print(f"HART {name}: take {best[2]} score {best[0]:.2f}", flush=True)


if __name__ == "__main__":
    main()
