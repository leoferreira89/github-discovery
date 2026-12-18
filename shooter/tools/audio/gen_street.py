"""Voices the passers-by's lines (PED_LINES in src/app/features/game/engine/map/pedestrians.ts, spec 0022) with VESPER's
pipeline (Documents/game 2/tools/aiaudio), as gen_thomas.py does Thomas's: Chatterbox copying a reference voice per
character, several takes per line, and Whisper keeps the take whose words match best. Out:
public/audio/vo/street/<name>_<slug>.ogg (slug = voiceSlug in sound-bank.ts).

    C:\\Users\\leo-msi-a16\\ai_audio\\venv_voice\\Scripts\\python.exe tools/audio/gen_street.py [--redo] [--only name,name]

Resumable: lines that already have a file are skipped (unless --redo).
"""
import os, re, sys, hashlib, argparse

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
VESPER = os.environ.get("VESPER_ROOT", os.path.abspath(os.path.join(SHOOTER, "..", "..", "game 2")))
sys.path.insert(0, os.path.join(VESPER, "tools", "aiaudio"))

import numpy as np, torch  # noqa: E402
import common  # noqa: E402  (VESPER's: AI paths, Whisper, write_ogg)
from gen_voices import trim, score  # noqa: E402

PEDS_TS = os.path.join(SHOOTER, "src", "app", "features", "game", "engine", "map", "pedestrians.ts")
# Old Morelli behind his counter (spec 0023): the same shape, in the shop's file.
SHOP_TS = os.path.join(SHOOTER, "src", "app", "features", "game", "engine", "shop.ts")
OUT = os.path.join(SHOOTER, "public", "audio", "vo", "street")
TAKES = 4

# Who sounds like whom (refs in ai_audio/refs), and how much feeling: (ref, exaggeration, cfg, temperature).
VOICES = {
    "commuter": ("civ_man.wav", 0.45, 0.5, 0.7),
    "secretary": ("civ_woman.wav", 0.5, 0.5, 0.7),
    "gent": ("old_man.wav", 0.45, 0.5, 0.65),
    "cabbie": ("kok_am_fenrir.wav", 0.55, 0.45, 0.75),
    "singer": ("kok_af_bella.wav", 0.6, 0.4, 0.7),
    # Leonard Wilson (1930-2024), LibriVox public domain, read at about 80 (The Spirit of the Border, intro, 138.5-151.7 s):
    # chosen by the user, 2026-12-17. Low cfg for his slow pace, a calm exaggeration for the tiredness.
    "vagrant": ("vagrant_old.wav", 0.4, 0.3, 0.75),
    "morelli": ("kok_am_santa.wav", 0.45, 0.5, 0.65),
    "barman": ("old_man.wav", 0.4, 0.5, 0.6),
    # The Riverside's people (spec 0026).
    "clerk": ("kok_bm_lewis.wav", 0.4, 0.5, 0.6),
    "bellhop": ("kok_am_puck.wav", 0.55, 0.45, 0.75),
    "lady": ("kok_bf_isabella.wav", 0.5, 0.45, 0.7),
    "operator": ("kok_bm_george.wav", 0.4, 0.5, 0.6),
    "maid": ("woman2.wav", 0.55, 0.45, 0.7),
}


def slug(text):
    t = text.lower().replace("'", "").replace("\u2019", "")
    return re.sub(r"[^a-z0-9]+", "_", t).strip("_")


CHAPTER1_TS = os.path.join(SHOOTER, "src", "app", "features", "game", "engine", "story", "chapter1.ts")


def lines():
    out = {}
    for path, start in ((PEDS_TS, "export const PED_LINES"), (SHOP_TS, "export const MORELLI_LINES")):
        out.update(entries(path, start))
    # The man in the doorway's conversation (chapter1 vagrantTalk: he('…')), in his street voice (spec 0024).
    ch = open(CHAPTER1_TS, encoding="utf-8").read()
    # And the Last Call's barman's (barmanTalk), spec 0025.
    # And the Riverside's (spec 0026).
    for who, fn in (("vagrant", "private vagrantTalk"), ("barman", "private barmanTalk"), ("clerk", "private clerkTalk"),
                    ("bellhop", "private bellhopTalk"), ("lady", "private ladyTalk"), ("operator", "private operatorTalk"),
                    ("maid", "private maidTalk")):
        talk = ch[ch.index(fn):]
        talk = talk[: talk.index("\n  }\n")]
        said = [re.sub(r"\\(.)", r"\1", m.group(1)[1:-1]) for m in re.finditer(r"\bhe\(\s*(\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*')", talk)]
        out[who] = out.get(who, []) + said
    # The barman sending him out from behind the counter (BARMAN_SHOO).
    shoo = ch[ch.index("const BARMAN_SHOO = ["):]
    shoo = shoo[: shoo.index("\n];")]
    out["barman"] += [a or b for a, b in re.findall(r"\"([^\"]*)\"|'([^']*)'", shoo)]
    return out


def entries(path, start):
    src = open(path, encoding="utf-8").read().replace("\r\n", "\n")
    block = src[src.index(start):]
    block = block[: block.index("\n}")]
    out = {}
    # Every line of each character: what they answer, what they say to a drawn gun, what they cry out (spec 0023).
    for m in re.finditer(r"^  (\w+): \{\s*who: '[^']*',(.*?)^  \},", block, re.S | re.M):
        out[m.group(1)] = [a or b for a, b in re.findall(r"\"([^\"]*)\"|'([^']*)'", m.group(2))]
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--redo", action="store_true")
    ap.add_argument("--only", default="")
    a = ap.parse_args()
    only = set(filter(None, a.only.split(",")))
    import warnings; warnings.filterwarnings("ignore")
    from chatterbox.tts import ChatterboxTTS
    m = ChatterboxTTS.from_pretrained(device="cuda")
    sr = m.sr
    os.makedirs(OUT, exist_ok=True)
    for name, texts in lines().items():
        if only and name not in only:
            continue
        ref, exaggeration, cfg, temperature = VOICES[name]
        m.prepare_conditionals(os.path.join(common.AI, "refs", ref), exaggeration=exaggeration)
        for text in texts:
            path = os.path.join(OUT, f"{name}_{slug(text)}.ogg")
            if os.path.exists(path) and not a.redo:
                continue
            best = None
            for t in range(TAKES):
                torch.manual_seed(int(hashlib.md5(f"street/{name}/{text}/{t}".encode()).hexdigest()[:8], 16))
                w = trim(m.generate(text, exaggeration=exaggeration, cfg_weight=cfg, temperature=temperature).squeeze(0).cpu().numpy(), sr)
                s = score(w, sr, text)[0]
                if best is None or s > best[0]:
                    best = (s, w, t)
                if s >= 0.92:
                    break
            w = best[1] / (np.max(np.abs(best[1])) + 1e-9) * 0.85
            common.write_ogg(path, w, sr)
            print(f"{name}: take {best[2]} score {best[0]:.2f} {len(w) / sr:.1f}s  {text}", flush=True)
    print("STREET_DONE", flush=True)


if __name__ == "__main__":
    main()
