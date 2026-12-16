"""Voices the black car's men's shouts at the ambush (spec 0031 #11) in VESPER's thug voices, with VESPER's own acting
(Documents/game 2/tools/aiaudio/gen_voices.py: acted(), shouted from each thug's shouting reference, Whisper keeps the
take whose words match best). Out: public/audio/vo/vo_<cast>_<slug>.ogg, the names guardSays() plays.

    C:\\Users\\leo-msi-a16\\ai_audio\\venv_voice\\Scripts\\python.exe tools/audio/gen_guard_barks.py [--redo]
"""
import os, sys, argparse

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
VESPER = os.environ.get("VESPER_ROOT", os.path.abspath(os.path.join(SHOOTER, "..", "..", "game 2")))
sys.path.insert(0, os.path.join(VESPER, "tools", "aiaudio"))

import numpy as np  # noqa: E402
import common, lines  # noqa: E402
from gen_voices import acted, TAKES  # noqa: E402

OUT = os.path.join(SHOOTER, "public", "audio", "vo")
# (cast, text): the voices chapter1's AMBUSH_BARKS men speak in.
BARKS = [("guard1", "Alive, he said! Take him alive!"), ("guard4", "Don't kill him, you idiot!")]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--redo", action="store_true")
    a = ap.parse_args()
    todo = [(c, t) for c, t in BARKS if a.redo or not os.path.exists(os.path.join(OUT, f"vo_{c}_{lines.slug(t)}.ogg"))]
    if not todo:
        print("nothing to do")
        return
    from chatterbox.tts import ChatterboxTTS
    import warnings; warnings.filterwarnings("ignore")
    model = ChatterboxTTS.from_pretrained(device="cuda")
    for cast, text in todo:
        os.makedirs(os.path.join(TAKES, cast), exist_ok=True)
        sl = lines.slug(text)
        s, take, w, _ = acted(model, cast, text, "spotted", text, sl, 3)
        w = np.asarray(w, dtype=np.float32)
        w = w / (np.max(np.abs(w)) + 1e-9) * 0.9
        path = os.path.join(OUT, f"vo_{cast}_{sl}.ogg")
        common.write_ogg(path, w, model.sr)
        print(f"{cast} {sl}: score {s:.2f}, {len(w) / model.sr:.2f}s", flush=True)
    print("done")


if __name__ == "__main__":
    main()
