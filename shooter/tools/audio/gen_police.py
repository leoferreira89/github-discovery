"""The police in chapter 3, "The Whitlock" (story/chapter3.ts): the officer on Eleanor's door and Mulligan in the alley
share one voice, a plain, middle-aged, tired beat cop. Chatterbox (as gen_enforcer.py: VESPER's pipeline) copying
ai_audio/refs/thugcand_Mark_Nelson.wav, the LibriVox reader Mark Nelson (public-domain recording; one of the thug
auditions' cuts already in refs, the source reading isn't recorded locally). Not used by anyone else: the guards'
IndexTTS refs (thug_guard1..5, none of which is Nelson by speaker embedding, ~0.70 similarity), the old Chatterbox
guards (Hutchisson, Rusty Pistols, Tharp, Fullen, Mokurai), Hart (Denis Gagne), the Enforcer (Winston Tharp),
Thomas (thomas_fish), Eleanor (aud_eleanor_*), and Ben Tucker (rejected by the user).

WALKED_BACK.text and OFFICER_LINES are said calm and firm; POLICE_SAYS (a cop hearing or seeing Pierce) startled and
shouted. Whisper keeps the take whose words match best. Out: public/audio/vo/police/<slug>.ogg, the slug being
voiceSlug in sound-bank.ts, so the game finds them by their text.

    C:\\Users\\leo-msi-a16\\ai_audio\\venv_voice\\Scripts\\python.exe tools/audio/gen_police.py [--only slug] [--redo] [--salt N]
"""
import os, re, sys, hashlib, argparse

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
VESPER = os.environ.get("VESPER_ROOT", os.path.abspath(os.path.join(SHOOTER, "..", "..", "game 2")))
sys.path.insert(0, os.path.join(VESPER, "tools", "aiaudio"))

import numpy as np, torch  # noqa: E402
import common  # noqa: E402
from gen_voices import trim, score  # noqa: E402

OUT = os.path.join(SHOOTER, "public", "audio", "vo", "police")
REF = os.path.join(common.AI, "refs", "thugcand_Mark_Nelson.wav")
TAKES = 6

# How he says it: (exaggeration, cfg, temperature). Calm: low exaggeration, a slower cfg. Shout: pushed, quicker.
CALM = (0.4, 0.4, 0.7)
SHOUT = (0.85, 0.5, 0.8)
STARTLED = (0.7, 0.5, 0.8)

# (the game's text, how he says it, and how to spell it for the voice if that differs)
LINES = [
    ("All right, mister, that's far enough. This is a crime scene. Back to the corner, and stay there.", CALM),
    ("A lady on the top floor. Fell asleep with the gas on, they're saying.", CALM),
    ("The day crew. Nobody goes up until they have been. Captain's orders.", CALM),
    ("Then do yourself a favour, mister, and remember her some other way. And the alley's no better: Mulligan walks it.",
     CALM, "Then do yourself a favor, mister, and remember her some other way. And the alley's no better. Mulligan walks it."),
    ("Who's there?", STARTLED),
    ("Hey! You! Stop right there!", SHOUT),
]


def slug(text):
    """voiceSlug in sound-bank.ts."""
    return re.sub(r"[^a-z0-9]+", "_", text.lower().replace("'", "").replace("\u2019", "")).strip("_")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    ap.add_argument("--redo", action="store_true")
    ap.add_argument("--salt", type=int, default=0, help="a fresh set of takes")
    a = ap.parse_args()
    only = set(filter(None, a.only.split(",")))
    todo = [ln for ln in LINES if (not only or slug(ln[0]) in only)
            and (a.redo or only or not os.path.exists(os.path.join(OUT, f"{slug(ln[0])}.ogg")))]
    if not todo:
        print("nothing to do", flush=True)
        return
    import warnings; warnings.filterwarnings("ignore")
    from chatterbox.tts import ChatterboxTTS
    m = ChatterboxTTS.from_pretrained(device="cuda")
    sr = m.sr
    os.makedirs(OUT, exist_ok=True)
    for text, (ex, cfg, temp), *spoken in todo:
        name, said = slug(text), (spoken[0] if spoken else text)
        m.prepare_conditionals(REF, exaggeration=ex)
        best = None
        for t in range(TAKES):
            seed = f"police/{name}/{t}" + (f"/s{a.salt}" if a.salt else "")
            torch.manual_seed(int(hashlib.md5(seed.encode()).hexdigest()[:8], 16))
            w = trim(m.generate(said, exaggeration=ex, cfg_weight=cfg, temperature=temp).squeeze(0).cpu().numpy(), sr)
            s, _, heard, _ = score(w, sr, said)
            print(f"  take {t}: {s:.2f} {len(w) / sr:.1f}s {heard!r}", flush=True)
            if best is None or s > best[0]:
                best = (s, w, t)
            if s >= 0.95:
                break
        w = best[1] / (np.max(np.abs(best[1])) + 1e-9) * 0.9
        common.write_ogg(os.path.join(OUT, f"{name}.ogg"), w, sr)
        print(f"POLICE {name}: take {best[2]} score {best[0]:.2f} {len(w) / sr:.1f}s", flush=True)


if __name__ == "__main__":
    main()
