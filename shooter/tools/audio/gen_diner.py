"""Gus, the Linden Diner's owner (chapter 3, story/linden-diner.ts GUS), voiced with IndexTTS-2.5 (ai_audio/index-tts,
bilibili model licence): a Greek-American New Yorker in his late fifties, warm, gravelly, gossipy.

His voice copies the LibriVox reader David Lawrence (public-domain recording), "The Last of the Hackdrivers" by Damon
Runyon (LibriVox Weekly Poetry, 2020-03-15, https://librivox.org/the-last-of-the-hackdrivers-by-damon-runyon/;
file hackdrivers_runyon_dl_64kb.mp3, kept in ai_audio/dl/librivox_David_Lawrence/). Nobody else in the game uses him.
  ai_audio/refs/diner_gus.wav        51.0-65.8 s  ("You must recall Seattle, and his horses, Tom and Joe...")
  ai_audio/refs/diner_gus_lively.wav 109.0-124.6 s ("So we'll weep for old Seattle...")

The lines are read from linden-diner.ts itself, so the file names (voiceSlug of the text) always match DINER_VO.
Takes go to ai_audio/takes/diner/<slug>_<k>.wav; pick_diner.py (venv_voice: Whisper) keeps the best of each and
writes public/audio/vo/diner/<slug>.ogg. Take the GPU lock (.gpu.lock) around both.

    cd C:\\Users\\leo-msi-a16\\ai_audio\\index-tts
    .venv\\Scripts\\python.exe -I <shooter>\\tools\\audio\\gen_diner.py [--lines id,id] [--redo]
"""
import argparse
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
TS = os.path.join(SHOOTER, "src", "app", "features", "game", "engine", "story", "linden-diner.ts")
REFS = r"C:\Users\leo-msi-a16\ai_audio\refs"
TAKES = r"C:\Users\leo-msi-a16\ai_audio\takes\diner"
N_TAKES = 3


def slug(text):
    """voiceSlug in sound-bank.ts."""
    return re.sub(r"[^a-z0-9]+", "_", text.lower().replace("'", "").replace("\u2019", "")).strip("_")


def gus_lines():
    """{id: text} from `export const GUS = { ... }` in linden-diner.ts (single- or double-quoted, \\' unescaped)."""
    src = open(TS, encoding="utf-8").read()
    body = src[src.index("export const GUS"):]
    body = body[: re.search(r"^\}", body, re.M).start()]
    out = {}
    for m in re.finditer(r"^\s*(\w+):\s*(\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*')", body, re.M):
        out[m.group(1)] = re.sub(r"\\(.)", r"\1", m.group(2)[1:-1])
    return out


#        [happy, angry, sad, afraid, disgusted, melancholic, surprised, calm]
def E(happy=0.0, angry=0.0, sad=0.0, afraid=0.0, disgusted=0.0, melancholic=0.0, surprised=0.0, calm=0.0):
    return [happy, angry, sad, afraid, disgusted, melancholic, surprised, calm]


# Each kind of line: (reference: plain or lively, emotion, emo_alpha, speed: duration_factor).
KIND = {
    # behind his own counter, talking to a customer: warm, easy, conversational
    "warm": ("plain", E(happy=0.35, calm=0.55), 0.7, 1.0),
    # leaning in to tell you something: the gossip, half a smile
    "gossip": ("plain", E(happy=0.25, surprised=0.15, calm=0.5), 0.7, 1.0),
    # he doesn't believe it either: dry, wry
    "wry": ("plain", E(happy=0.2, disgusted=0.2, calm=0.5), 0.7, 1.0),
    # something doesn't add up: puzzled
    "puzzled": ("plain", E(surprised=0.4, calm=0.4, afraid=0.1), 0.7, 1.0),
    # it bothers him: low, uneasy
    "uneasy": ("plain", E(afraid=0.35, surprised=0.2, melancholic=0.15, calm=0.3), 0.75, 1.0),
    # the doctor's dead: a little quieter, a little sad
    "sorry": ("plain", E(sad=0.3, melancholic=0.3, calm=0.4), 0.7, 1.0),
    # exasperated, funny: hands in the air
    "exasperated": ("lively", E(angry=0.3, surprised=0.4, happy=0.3), 0.8, 1.0),
    # selling his bread: a showman, joking
    "sell": ("lively", E(happy=0.55, calm=0.35), 0.7, 1.0),
}

# id -> kind, and the spoken text where the game text reads wrong to the voice.
CAST = {
    "hello": ("warm",),
    "what1": ("sorry",),
    "what2": ("gossip",),
    "what3": ("uneasy",),
    "knew1": ("warm",),
    "knew2": ("gossip",),
    "knew3": ("warm",),
    "odd1": ("gossip",),
    "odd2": ("puzzled",),
    "cops1": ("wry",),
    "cops2": ("wry",),
    "say1": ("gossip",),
    "say2": ("exasperated",),
    "say3": ("gossip", "And Missus Kessler at the Linden Arms says the doctor had a fella. Nobody ever saw him. "
                       "Missus Kessler sees everything."),
    "biz1": ("wry",),
    "biz2": ("wry",),
    "biz3": ("sorry",),
    "rolls": ("sell",),
    # Said alone as its own sentence, "Crullers." was dropped by two takes of three.
    "crullers": ("sell", "Crullers! My wife fries them. Two for a dollar, and don't tell her."),
    "short": ("warm",),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lines", default="", help="only these GUS ids (comma-separated)")
    ap.add_argument("--redo", action="store_true")
    a = ap.parse_args()
    wanted = {x for x in a.lines.split(",") if x}
    lines = gus_lines()
    missing = set(lines) - set(CAST)
    if missing:
        sys.exit(f"no kind for GUS lines: {sorted(missing)}")
    todo = [(i, t) for i, t in lines.items() if not wanted or i in wanted]
    os.makedirs(TAKES, exist_ok=True)
    sys.path.insert(0, os.getcwd())
    from indextts.infer_v2_5 import IndexTTS2
    tts = IndexTTS2(cfg_path="checkpoints/config.yaml", model_dir="checkpoints", use_bf16=True)
    for i, text in todo:
        kind, *spoken = CAST[i]
        ref_kind, emo, alpha, speed = KIND[kind]
        ref = os.path.join(REFS, "diner_gus_lively.wav" if ref_kind == "lively" else "diner_gus.wav")
        for k in range(N_TAKES):
            out = os.path.join(TAKES, f"{slug(text)}_{k}.wav")
            if os.path.exists(out) and not a.redo:
                continue
            tts.infer(spk_audio_prompt=ref, text=spoken[0] if spoken else text, output_path=out, lang="EN",
                      emo_vector=emo, emo_alpha=alpha, duration_factor=speed, do_sample=True,
                      temperature=0.8 + 0.05 * k, top_p=0.85,
                      # Its text normalizer spells contractions out ("you're" -> "you are"): Gus doesn't.
                      text_normalization=False)
        print("DONE", i, slug(text), flush=True)


if __name__ == "__main__":
    main()
