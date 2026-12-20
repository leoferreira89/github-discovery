"""The thugs' lines re-voiced with IndexTTS-2.5 (ai_audio/index-tts, bilibili model licence), each with an emotion
that fits the moment it is played in (story/guards.ts, chapter1.ts), in each guard's own voice (ai_audio/refs/
thug_guard<n>.wav for the quiet lines, thug_guard<n>_shout.wav for the shouted ones).

Takes go to ai_audio/takes/guards_index/guard<n>/<slug>_<k>.wav; pick_guards.py (venv_voice: Whisper) keeps the
best take of each and writes public/audio/vo/vo_guard<n>_<slug>.ogg; then tighten_pierce.py fixes the "..., Pierce" lines.

    cd C:\\Users\\leo-msi-a16\\ai_audio\\index-tts
    .venv\\Scripts\\python.exe -I <shooter>\\tools\\audio\\gen_guards_indextts.py [--only guard1] [--lines slug,slug]
"""
import argparse
import os
import re
import sys

REFS = r"C:\Users\leo-msi-a16\ai_audio\refs"
TAKES = r"C:\Users\leo-msi-a16\ai_audio\takes\guards_index"
GUARDS = [1, 2, 3, 4, 5]
N_TAKES = 3


def slug(text):
    """voiceSlug in sound-bank.ts."""
    return re.sub(r"[^a-z0-9]+", "_", text.lower().replace("'", "").replace("\u2019", "")).strip("_")


#        [happy, angry, sad, afraid, disgusted, melancholic, surprised, calm]
def E(happy=0.0, angry=0.0, sad=0.0, afraid=0.0, disgusted=0.0, melancholic=0.0, surprised=0.0, calm=0.0):
    return [happy, angry, sad, afraid, disgusted, melancholic, surprised, calm]


# Each kind of moment: (reference: quiet or shout, emotion, emo_alpha, speed: duration_factor).
KIND = {
    # a lookout on his door, telling Pierce to move on: low, flat menace, in no hurry
    "warn": ("quiet", E(angry=0.3, disgusted=0.2, calm=0.5), 0.8, 1.0),
    # he stepped back: a smirk
    "smirk": ("quiet", E(happy=0.25, disgusted=0.2, calm=0.5), 0.8, 1.0),
    # a sound in the dark: startled, a little uneasy
    "suspicious": ("quiet", E(surprised=0.6, afraid=0.25), 0.9, 0.85),
    # gives up looking: shrugs it off
    "give_up": ("quiet", E(calm=0.6, melancholic=0.2, disgusted=0.1), 0.8, 0.95),
    # spots him: a shout to the others
    "spotted": ("shout", E(angry=0.75, surprised=0.25), 1.0, 0.8),
    # lost him: frustrated
    "lost": ("shout", E(angry=0.5, surprised=0.35), 0.9, 0.85),
    # finds a body: alarm
    "body": ("shout", E(afraid=0.5, surprised=0.45, angry=0.2), 1.0, 0.8),
    # shot: pain and fear
    "hurt": ("shout", E(afraid=0.55, sad=0.3, angry=0.3), 1.0, 0.8),
    # the black car's men: furious orders
    "ambush": ("shout", E(angry=0.9, surprised=0.1), 1.0, 0.85),
    # his gun shot out of his hand (spec 0051): a small cry, no word
    "grunt": ("shout", E(surprised=0.6, afraid=0.2, angry=0.2), 1.0, 0.8),
    # disarmed and running: scared, breathless, quick
    "flee": ("shout", E(afraid=0.85, surprised=0.15), 1.0, 0.8),
    # disarmed and going back for it: sore, threatening
    "fetch": ("shout", E(angry=0.8, disgusted=0.2), 1.0, 0.85),
    # chapter 3's day crew talking in her rooms while Pierce hides (CREW_TALK): low, conversational, bored, a bit tense
    "overheard": ("quiet", E(calm=0.6, disgusted=0.15, afraid=0.1), 0.8, 1.0),
}

# The lines the game plays (guards.ts and chapter1.ts), their kind, and how to spell them for the voice if the game's
# text reads wrong to it. The comma before a closing "Pierce" is left out of the spoken text: it makes the voice
# stop dead before the name. The file is named from
# the line's game text (its slug), so "Huh?" and chapter1's 'huh' share vo_guard<n>_huh.ogg.
LINES = [
    ("What was that?", "suspicious"),
    ("Who's there?", "suspicious"),
    ("Hello?", "suspicious"),
    ("Huh?", "suspicious"),
    ("Smart.", "smirk"),
    ("Jumpy tonight.", "smirk"),
    ("Evening, detective.", "smirk"),
    ("Man down!", "body"),
    ("Must've been the rain.", "give_up", "Musta been the rain."),
    ("Nothing.", "give_up"),
    ("Private yard, pal. Turn around.", "warn"),
    ("There he is!", "spotted"),
    ("Get him!", "spotted"),
    ("Where'd he go?", "lost"),
    ("I'm hit!", "hurt"),
    ("Hart's not in, Pierce. Hasn't been all week.", "warn", "Hart's not in Pierce. Hasn't been all week."),
    ("Go home. It's late.", "warn"),
    ("Nice night for a walk. Somewhere else.", "warn"),
    ("Rooms are all taken tonight, detective.", "warn"),
    ("The Riverside's no place for you, Pierce.", "warn", "The Riverside's no place for you Pierce."),
    ("Keep walking.", "warn"),
    ("Bar's next door, Pierce.", "warn", "Bar's next door Pierce."),
    ("This door's taken.", "warn"),
    ("Move along.", "warn"),
    ("Pawn's closed. Everything's closed.", "warn"),
    ("You're a long way from your desk, Pierce.", "warn", "You're a long way from your desk Pierce."),
    ("Nothing down there but the river.", "warn"),
    # Disarmed (spec 0051; story/guards.ts DISARM_LINES, 2026-12-19): the cry as the gun goes...
    ("Oh!", "grunt"),
    ("Argh!", "grunt"),
    ("Agh!", "grunt"),
    # ...running away...
    ("I don't get paid enough for this!", "flee"),
    ("Forget this, I'm out of here!", "flee"),
    ("Shit! I'm out!", "flee"),
    ("Not worth it. Not worth it!", "flee"),
    ("Nobody said nothing about this!", "flee"),
    ("Okay, okay! I'm going!", "flee"),
    ("Don't shoot! I'm leaving!", "flee"),
    ("To hell with this!", "flee"),
    ("You can have the place!", "flee"),
    ("I got kids, mister!", "flee"),
    # ...his back to the wall...
    ("Stay back! Stay back!", "flee"),
    ("Easy, pal. Easy!", "flee"),
    # ...or going back for it, and having it again.
    ("Where's my gun?", "fetch"),
    ("Argh, you're gonna regret this!", "fetch"),
    ("Lucky shot, that was!", "fetch"),
    ("Just let me get my gun and you'll see!", "fetch"),
    ("That was my good piece!", "fetch"),
    ("You got lucky, pal!", "fetch"),
    ("Now you made me mad!", "fetch"),
    ("Hold that thought!", "fetch"),
    ("Now where were we?", "fetch"),
    ("Got it! Now you're dead!", "fetch"),
    # Chapter 3 (story/chapter3.ts CREW_TALK): the two men in her rooms. Only guard4 (who 0) and guard5 (who 1) say
    # these: generate with --only guard4 --lines <who 0's slugs>, then --only guard5 --lines <who 1's>.
    ("Doc's place. Again.", "overheard"),
    ("What're we looking for this time?", "overheard"),
    ("A notebook. Black, about so big. He says she wrote everything down.", "overheard"),
    ("We turned this place over Tuesday.", "overheard"),
    ("Then we turn it over again. Check the wardrobe.", "overheard"),
    ("Mothballs and fur coats. I did it Tuesday.", "overheard"),
    ("And the other one? Four one seven?", "overheard"),
    ("Saint Lucan's problem now, not ours. Come on. The day crew does the rest.", "overheard"),
]
# Only these men shout these (chapter1's AMBUSH_BARKS, gen_guard_barks.py's casts).
AMBUSH = [(1, "Alive, he said! Take him alive!"), (4, "Don't kill him, you idiot!")]


def jobs(only, wanted):
    out = []
    for g in GUARDS:
        if only and g not in only:
            continue
        for text, kind, *spoken in LINES:
            out.append((g, text, kind, spoken[0] if spoken else text))
        for ag, text in AMBUSH:
            if ag == g:
                out.append((g, text, "ambush", text))
    return [j for j in out if not wanted or slug(j[1]) in wanted]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    ap.add_argument("--lines", default="")
    ap.add_argument("--redo", action="store_true")
    ap.add_argument("--normalize", action="store_true", help="let IndexTTS normalize the text (spells out contractions)")
    a = ap.parse_args()
    only = {int(x.replace("guard", "")) for x in a.only.split(",") if x}
    wanted = {x for x in a.lines.split(",") if x}
    todo = jobs(only, wanted)
    sys.path.insert(0, os.getcwd())
    from indextts.infer_v2_5 import IndexTTS2
    tts = IndexTTS2(cfg_path="checkpoints/config.yaml", model_dir="checkpoints", use_bf16=True)
    for g, text, kind, spoken in todo:
        ref_kind, emo, alpha, speed = KIND[kind]
        ref = os.path.join(REFS, f"thug_guard{g}{'_shout' if ref_kind == 'shout' else ''}.wav")
        d = os.path.join(TAKES, f"guard{g}")
        os.makedirs(d, exist_ok=True)
        for k in range(N_TAKES):
            out = os.path.join(d, f"{slug(text)}_{k}.wav")
            if os.path.exists(out) and not a.redo:
                continue
            # The takes differ by sampling (use_random only varies the emotion pick, which we fix here).
            tts.infer(spk_audio_prompt=ref, text=spoken, output_path=out, lang="EN", emo_vector=emo, emo_alpha=alpha,
                      duration_factor=speed, do_sample=True, temperature=0.8 + 0.05 * k, top_p=0.85,
                      # Its text normalizer spells contractions out ("Who's" -> "Who is"): thugs don't.
                      text_normalization=a.normalize)
        print("DONE", g, slug(text), flush=True)


if __name__ == "__main__":
    main()
