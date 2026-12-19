"""Voices Thomas's Chapter 1 lines (src/app/features/game/engine/story/thomas-lines.ts) in his intro voice, with
VESPER's own pipeline (Documents/game 2/tools/aiaudio): Chatterbox copying refs/thomas_fish.wav at the intro's
settings ("fish_intense": exaggeration 0.5, cfg 0.5, temperature 0.7). Several takes per line; Whisper listens and the
take whose words match best is kept, as public/audio/vo/thomas/<key>.ogg.

    C:\\Users\\leo-msi-a16\\ai_audio\\venv_voice\\Scripts\\python.exe tools/audio/gen_thomas.py [--redo] [--only key,key] [--salt N]

Resumable: lines that already have a file are skipped (unless --redo). --salt N draws a fresh set of takes for a redo
(the seeds are otherwise the same every run, so a plain redo hears the same takes).
"""
import os, re, sys, hashlib, argparse

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
VESPER = os.environ.get("VESPER_ROOT", os.path.abspath(os.path.join(SHOOTER, "..", "..", "game 2")))
sys.path.insert(0, os.path.join(VESPER, "tools", "aiaudio"))

import numpy as np, torch  # noqa: E402
import common  # noqa: E402  (VESPER's: AI paths, Whisper, write_ogg)
from gen_voices import trim, score  # noqa: E402

LINES_TS = os.path.join(SHOOTER, "src", "app", "features", "game", "engine", "story", "thomas-lines.ts")
OUT = os.path.join(SHOOTER, "public", "audio", "vo", "thomas")
REF = os.path.join(common.AI, "refs", "thomas_fish.wav")
EXAGGERATION, CFG, TEMPERATURE, TAKES = 0.5, 0.5, 0.7, 4


ENGINE = os.path.join(SHOOTER, "src", "app", "features", "game", "engine")
CHAPTER1_TS = os.path.join(ENGINE, "story", "chapter1.ts")
GAME_ENGINE_TS = os.path.join(ENGINE, "game-engine.ts")
# A JS string literal, either quote, with backslash escapes.
STR = r"(\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*')"


def unquote(lit):
    return re.sub(r"\\(.)", r"\1", lit[1:-1])


def slug(text):
    t = text.lower().replace("'", "").replace("\u2019", "")
    return re.sub(r"[^a-z0-9]+", "_", t).strip("_")


def lines():
    src = open(LINES_TS, encoding="utf-8").read()
    out = {}
    # Either quote, with backslash escapes ('Don\'t'): the old [^']* stopped at the escaped quote and cut lines short.
    for m in re.finditer(r"(\w+):\s*(?:\n\s*)?" + STR, src):
        out[m.group(1)] = unquote(m.group(2))
    out.update(says())
    return out


def says():
    """Everything else he says (spec 0024), keyed say_<slug>: asides me('…') and the quoted questions he picks in
    chapter1, and the edge-of-the-map lines in the engine (thomasSays() in thomas-lines.ts finds the same files)."""
    texts = []
    ch = open(CHAPTER1_TS, encoding="utf-8").read()
    texts += [unquote(m.group(1)) for m in re.finditer(r"\bme\(\s*" + STR + r"\s*[,)]", ch)]
    for m in re.finditer(r"label:\s*" + STR, ch):
        t = unquote(m.group(1))
        if len(t) > 2 and t[0] == '"' and t[-1] == '"':
            texts.append(t[1:-1])
    ge = open(GAME_ENGINE_TS, encoding="utf-8").read()
    for name in ("BOUNDARY_LINES", "SUBWAY_LINES"):
        block = ge[ge.index(f"const {name} = ["):]
        block = block[: block.index("];")]
        texts += [unquote(m.group(1)) for m in re.finditer(STR, block)]
    return {f"say_{slug(t)}": t for t in texts}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--redo", action="store_true")
    ap.add_argument("--only", default="")
    ap.add_argument("--salt", type=int, default=0)
    a = ap.parse_args()
    only = set(filter(None, a.only.split(",")))
    import warnings; warnings.filterwarnings("ignore")
    from chatterbox.tts import ChatterboxTTS
    m = ChatterboxTTS.from_pretrained(device="cuda")
    sr = m.sr
    m.prepare_conditionals(REF, exaggeration=EXAGGERATION)
    os.makedirs(OUT, exist_ok=True)
    todo = lines()
    print(f"{len(todo)} lines", flush=True)
    for key, text in todo.items():
        path = os.path.join(OUT, f"{key}.ogg")
        if only and key not in only:
            continue
        if os.path.exists(path) and not a.redo and not only:
            continue
        best = None
        for t in range(TAKES):
            torch.manual_seed(int(hashlib.md5((f"thomas/{key}/{t}" if not a.salt else f"thomas/{key}/{t}/s{a.salt}").encode()).hexdigest()[:8], 16))
            w = trim(m.generate(text, exaggeration=EXAGGERATION, cfg_weight=CFG, temperature=TEMPERATURE).squeeze(0).cpu().numpy(), sr)
            s = score(w, sr, text)[0]
            if best is None or s > best[0]:
                best = (s, w, t)
            if s >= 0.92:
                break
        w = best[1] / (np.max(np.abs(best[1])) + 1e-9) * 0.85
        common.write_ogg(path, w, sr)
        print(f"{key}: take {best[2]} score {best[0]:.2f} {len(w) / sr:.1f}s", flush=True)


if __name__ == "__main__":
    main()
