"""The thugs' lines re-voiced from real readers (2026-12-18): the IndexTTS takes copied synthetic Kokoro voices and
sounded like machines. Chatterbox (as gen_street.py: VESPER's pipeline) copying five LibriVox readers (public domain
recordings; refs cut by the audition, ai_audio/refs/thugcand_<reader>.wav), acted per kind of moment by exaggeration
and cfg; Whisper keeps the take whose words match best. The lines and their kinds are gen_guards_indextts.py's.
Out: public/audio/vo/vo_guard<n>_<slug>.ogg; the old file is kept once in ai_audio/takes/guards_index/_old_index/.

Not used: Denis Gagne (kept for Jack Hart) and Ben Tucker (the user did not like him).

    C:\\Users\\leo-msi-a16\\ai_audio\\venv_voice\\Scripts\\python.exe tools/audio/gen_guards_chatterbox.py [--only 1,2] [--lines slug,slug]
"""
import os, sys, shutil, hashlib, argparse

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
VESPER = os.environ.get("VESPER_ROOT", os.path.abspath(os.path.join(SHOOTER, "..", "..", "game 2")))
sys.path.insert(0, os.path.join(VESPER, "tools", "aiaudio"))
sys.path.insert(0, HERE)

import numpy as np, torch  # noqa: E402
import common  # noqa: E402
from gen_voices import trim, score  # noqa: E402
from gen_guards_indextts import LINES, AMBUSH, slug  # noqa: E402

OUT = os.path.join(SHOOTER, "public", "audio", "vo")
OLD = os.path.join(common.AI, "takes", "guards_index", "_old_index")
TAKES = 5
# Lowest voice first (median pitch 107-127 Hz).
READER = {1: "James_Hutchisson", 2: "Rusty_Pistols", 3: "Winston_Tharp", 4: "Brian_Fullen", 5: "Mokurai"}
# kind: (exaggeration, cfg_weight, temperature). Low cfg lets the feeling take the pace; high exaggeration shouts.
KIND = {
    "warn": (0.45, 0.5, 0.7),
    "smirk": (0.5, 0.5, 0.75),
    "suspicious": (0.65, 0.4, 0.8),
    "give_up": (0.4, 0.5, 0.7),
    "spotted": (0.9, 0.3, 0.8),
    "lost": (0.75, 0.35, 0.8),
    "body": (0.9, 0.3, 0.8),
    "hurt": (0.95, 0.3, 0.85),
    "ambush": (0.95, 0.3, 0.8),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    ap.add_argument("--lines", default="")
    ap.add_argument("--salt", default="", help="other takes of the same lines")
    ap.add_argument("--takes", type=int, default=TAKES)
    ap.add_argument("--calm", type=float, default=1.0, help="scales exaggeration (a voice that garbles its shouts)")
    a = ap.parse_args()
    only = {int(x) for x in a.only.split(",") if x}
    wanted = {x for x in a.lines.split(",") if x}
    import warnings; warnings.filterwarnings("ignore")
    from chatterbox.tts import ChatterboxTTS
    m = ChatterboxTTS.from_pretrained(device="cuda")
    sr = m.sr
    os.makedirs(OLD, exist_ok=True)
    for g, reader in READER.items():
        if only and g not in only:
            continue
        ref = os.path.join(common.AI, "refs", f"thugcand_{reader}.wav")
        # (The cry vo_guard<n>_aagh.ogg stays as it was: Chatterbox speaks a cry, it does not cry out.)
        todo = [(t, k, (sp[0] if sp else t)) for t, k, *sp in LINES] + [(t, "ambush", t) for ag, t in AMBUSH if ag == g]
        for kind in KIND:
            ex, cfg, temp = KIND[kind]
            ex = max(0.35, ex * a.calm)
            mine = [j for j in todo if j[1] == kind and (not wanted or slug(j[0]) in wanted)]
            if not mine:
                continue
            m.prepare_conditionals(ref, exaggeration=ex)
            for text, _, spoken in mine:
                name = f"vo_guard{g}_{slug(text)}.ogg"
                best = None
                for t in range(a.takes):
                    torch.manual_seed(int(hashlib.md5(f"guardlv/{g}/{text}/{t}{a.salt}".encode()).hexdigest()[:8], 16))
                    w = trim(m.generate(spoken, exaggeration=ex, cfg_weight=cfg, temperature=temp).squeeze(0).cpu().numpy(), sr)
                    s, mt, heard, ratio = score(w, sr, spoken)
                    if best is None or s > best[0]:
                        best = (s, w, t, heard)
                    if s >= 0.95:
                        break
                path = os.path.join(OUT, name)
                if os.path.exists(path) and not os.path.exists(os.path.join(OLD, name)):
                    shutil.copy2(path, os.path.join(OLD, name))
                w = best[1] / (np.max(np.abs(best[1])) + 1e-9) * 0.9
                common.write_ogg(path, w, sr)
                print(f"guard{g} {kind}: take {best[2]} score {best[0]:.2f} {len(w) / sr:.1f}s  {text!r} heard {best[3]!r}", flush=True)
    print("GUARDS_DONE", flush=True)


if __name__ == "__main__":
    main()
