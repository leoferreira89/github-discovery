"""The Enforcer's voice (Dock Seven, spec 0043): a big, calm ex-policeman; low, slow, unhurried, almost kind. Chatterbox
(as gen_hart.py: VESPER's pipeline) copying ai_audio/refs/thugcand_Winston_Tharp.wav, a LibriVox reader (public domain
recording; the gang's men use real readers, chosen by the user). Tharp was the deepest, slowest-paced candidate
(median pitch ~111 Hz, fewest syllable onsets per second, a narrow pitch range). Not used: Denis Gagne / hart.wav
(Jack Hart) and Ben Tucker (the user did not like him). Whisper keeps the take whose words match best.
Out: public/audio/vo/enforcer/<slug>.ogg.

    C:\\Users\\leo-msi-a16\\ai_audio\\venv_voice\\Scripts\\python.exe tools/audio/gen_enforcer.py [--only slug] [--redo] [--salt N]
"""
import os, sys, hashlib, argparse

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
VESPER = os.environ.get("VESPER_ROOT", os.path.abspath(os.path.join(SHOOTER, "..", "..", "game 2")))
sys.path.insert(0, os.path.join(VESPER, "tools", "aiaudio"))

import numpy as np, torch  # noqa: E402
import common  # noqa: E402
from gen_voices import trim, score  # noqa: E402

OUT = os.path.join(SHOOTER, "public", "audio", "vo", "enforcer")
REF = os.path.join(common.AI, "refs", "thugcand_Winston_Tharp.wav")
# (file, the words, exaggeration, cfg, temperature): low exaggeration keeps him calm, low cfg lets him take his time.
LINES = [
    ("go_home_pierce", "Go home, Pierce. It's late.", 0.35, 0.3, 0.7),
    # From the Marigold's rail as she leaves, when Thomas has put the pier's men down (2026-12-20).
    ("cost_me_a_crew", "You cost me a crew tonight, Pierce. Go home, while you still have one.", 0.4, 0.3, 0.7),
]
TAKES = 10


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    ap.add_argument("--redo", action="store_true")
    ap.add_argument("--salt", type=int, default=0, help="a fresh set of takes")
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
    for name, text, ex, cfg, temp in todo:
        m.prepare_conditionals(REF, exaggeration=ex)
        best = None
        for t in range(TAKES):
            seed = f"enforcer/{name}/{t}" + (f"/s{a.salt}" if a.salt else "")
            torch.manual_seed(int(hashlib.md5(seed.encode()).hexdigest()[:8], 16))
            w = trim(m.generate(text, exaggeration=ex, cfg_weight=cfg, temperature=temp).squeeze(0).cpu().numpy(), sr)
            s, _, heard, _ = score(w, sr, text)
            print(f"  take {t}: {s:.2f} {len(w) / sr:.1f}s {heard!r}", flush=True)
            if best is None or s > best[0]:
                best = (s, w, t)
        w = best[1] / (np.max(np.abs(best[1])) + 1e-9) * 0.9
        common.write_ogg(os.path.join(OUT, f"{name}.ogg"), w, sr)
        print(f"ENFORCER {name}: take {best[2]} score {best[0]:.2f} {len(w) / sr:.1f}s", flush=True)


if __name__ == "__main__":
    main()
