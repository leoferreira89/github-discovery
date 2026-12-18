"""The bar's small sounds (2026-12-16) and the street's (spec 0033), made with the local EzAudio model
(~/ai_audio/EzAudio, s3_xl).

Each sound gets a few takes; CLAP (laion/larger_clap_general) scores each take against its prompt and the best are kept.
One-shots are trimmed to their sound, faded and peak-normalised. Loops are cross-faded tail into head (equal power) and
loudness-normalised to an RMS level matched to the existing beds (see LOOP_RMS_DB).

Output names (out_path):
  bar sounds      sfx/bar_<name>_<n>.ogg          loops amb/bar_<name>.ogg
  dog_* sounds    sfx/<name>_<n>.ogg
  street_* sounds sfx/<name>_<n>.ogg              loops amb/<name>.ogg
  apartment/<x>   sfx/apartment/<x>.ogg           loops too (apartment/breath: tools/audio/takes/opening, dry)
A loop that keeps more than one take gets _<n> too, so takes never overwrite each other.

usage (from ~/ai_audio/EzAudio):
  HF_HOME=../hf ../venv_sfx/Scripts/python.exe <path>/gen_bar_sfx.py <shooter dir> [name ...]
      [--street] [--keep N] [--first N] [--takes N] [--extend S] [--flatten] [--redo]
  --street    only the street_* sounds (spec 0033)
  --apartment only the apartment/* sounds (spec 0037)
  --keep N    keep N takes per sound (overrides the table)
  --first N   number the kept takes from N (e.g. --first 2 --keep 3 adds _2.._4 beside an existing _1)
  --takes N   takes generated per sound (default 4)
  --extend S  loops: outpaint S more seconds past the 10 s the model makes, so the loop is longer (default 0; in steps
              of 8 s past 8)
  takes/<dir>/<x>  dry sources: tools/audio/takes/<dir>/<x>_<n>.ogg (layered or picked afterwards)
  --flatten   loops: even out the loudness envelope (no swells), keeping the loop seamless
  --redo      remake sounds whose files already exist (otherwise they are skipped, so a run can be resumed)
"""
import argparse
import os
import sys
import tempfile

import numpy as np
import soundfile as sf
import torch

sys.path.insert(0, os.getcwd())
from api.ezaudio import EzAudio  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("out")
ap.add_argument("names", nargs="*")
ap.add_argument("--street", action="store_true")
ap.add_argument("--apartment", action="store_true")
ap.add_argument("--keep", type=int, default=0)
ap.add_argument("--first", type=int, default=1)
ap.add_argument("--flatten", action="store_true")
ap.add_argument("--takes", type=int, default=4)
ap.add_argument("--extend", type=float, default=0.0)
ap.add_argument("--redo", action="store_true")
ARGS = ap.parse_args()
OUT = ARGS.out
ONLY = set(ARGS.names)
# Loops' loudness (RMS, dBFS). The existing outdoor beds sit at about -28 (amb_city -28.0, rain_loop -29.2): the
# street's beds match them, so the engine's bed volumes mean the same. Point sources (a gutter, a griddle, a sign) are
# made a little hotter, as they are heard up close at their spot over the rain bed.
LOOP_RMS_DB = {"street_rain_pavement": -29.0, "street_city_hum": -28.0}
LOOP_RMS_DEFAULT = -22.0
# name: (prompt, seconds, kept, loop)
SOUNDS = {
    "clink": ("a beer glass set down on a wooden bar counter, a single soft clink, quiet room", 2, 3, False),
    "cough": ("a man coughs twice, a smoker's cough, indoors", 2, 2, False),
    "laugh": ("a man laughs briefly and quietly, a short chuckle, indoors", 3, 2, False),
    "cards": ("playing cards being shuffled and dealt onto a wooden table", 3, 2, False),
    "chips": ("a few poker chips dropped and clinking on a table", 2, 2, False),
    "register": ("an old mechanical cash register, keys pressed, a bell ding and the drawer opening", 3, 1, False),
    "wipe": ("a cloth rubbing and wiping a wooden counter top", 3, 1, False),
    "hiccup": ("a drunk man hiccups once", 1.5, 2, False),
    "talk": ("two men talking quietly in a bar, indistinct murmuring speech, no music", 10, 1, True),
    # The street dogs (2026-12-16): one bark each, a few takes so a run of barks varies. Written as dog_<name>_<n>.ogg.
    "dog_jack_bark": ("a small jack russell terrier dog barks once, a sharp high pitched yap, outdoors", 0.7, 3, False),
    "dog_podengo_bark": ("a medium sized hunting dog barks once, a loud bark, outdoors at night", 0.8, 3, False),
    # The street (spec 0033 §4). Best take only. Loops first (they must loop seamlessly), then one-shots.
    "street_rain_pavement": ("steady heavy rain falling on a wet city street and pavement at night, no thunder, no traffic, no music", 10, 1, True),
    "street_city_hum": ("a distant 1940s city at night, low rumble of far away traffic, no car horns, no music, no voices", 10, 1, True),
    "street_gutter": ("rainwater pouring from a metal drainpipe and gurgling into a street gutter drain, close up", 10, 1, True),
    "street_neon_buzz": ("the electric buzz and hum of a neon sign, steady buzzing with soft crackles, close up, no rain", 10, 1, True),
    "street_sizzle": ("sausages sizzling on a hot griddle at a street food cart, steady sizzle and crackle, no voices", 10, 1, True),
    "street_subway_rumble": ("low rumble and hum of an underground subway station heard from the top of the stairs, distant train, echo", 10, 1, True),
    "street_umbrella_rain": ("rain drumming on an open fabric umbrella, close up, steady", 10, 1, True),
    "street_car_hiss": ("an old car driving slowly on a wet road, tires hissing on water, low engine hum, steady", 10, 1, True),
    "street_wet_step": ("a single footstep of a leather shoe on wet pavement, a soft wet slap", 0.5, 1, False),
    "street_splash": ("a foot stepping into a shallow puddle, a small water splash", 0.7, 1, False),
    "street_tyre_splash": ("a car drives through a puddle on a wet street, a whoosh of spraying water", 2.5, 1, False),
    "street_horn": ("an old 1940s car horn honks once, short, on a city street", 1.2, 1, False),
    "street_brakes": ("a short squeal of car brakes, tires screeching to a stop", 1.5, 1, False),
    "street_drip": ("big water drops dripping from a gutter onto a metal trash can lid", 2, 1, False),
    "street_foghorn": ("a distant ship foghorn blows once, long and low, across a river at night", 6, 1, False),
    # The apartment (spec 0037 §5): written as sfx/apartment/<name>.ogg, one take, loop or not (out_path).
    "apartment/alarm": ("an old wind-up alarm clock ringing, a loud continuous metal bell, close up in a quiet bedroom", 10, 1, True),
    "apartment/tap": ("water running from an old bathroom tap into a porcelain sink, close up, steady", 3, 1, False),
    "apartment/drain": ("water draining down a bathroom sink plughole, gurgling, then a last slurp", 4, 1, False),
    "apartment/machine_click": ("the clunk of a cassette tape recorder button being pressed, a single mechanical click", 0.6, 1, False),
    "apartment/machine_rewind": ("a small cassette tape machine rewinding fast, a high whirring tape sound, then a click", 3, 1, False),
    "apartment/dial": ("a rotary telephone being dialed, the dial spins back with a fast run of loud clicks, again and again", 5, 1, False),
    "apartment/pickup": ("a telephone receiver lifted off its cradle, a plastic click and rattle", 0.8, 1, False),
    "apartment/chain": ("a door security chain being slid along its track and unhooked, a metal rattle", 1.5, 1, False),
    "apartment/lock": ("a key turning in an old door lock, a heavy metal click", 1.2, 1, False),
    "apartment/coat_on": ("someone putting on a heavy leather jacket, clothes rustling and leather creaking, close up, indoors", 2, 1, False),
    # Message 3's caller: dry, for gen_opening.py to put through the machine's tape (it writes sfx/apartment/breath.ogg).
    "apartment/breath": ("a person breathing slowly and heavily into a telephone receiver, close up, quiet room", 4, 1, False),
    # Eleanor's scared intake of breath between her two phrases (gen_opening.py stitches it in): a dry source.
    "opening/eleanor_gasp": ("a frightened woman takes one short sharp gasp of breath, close up, silence after", 0.6, 1, False),
    # 2026-12-17 (spec 0037 QA). The bar's room tone, remade: the old bar_murmur.wav was all below 500 Hz, a drone like
    # wind in a tunnel. Two takes, each extended and flattened; they are layered into amb/bar_murmur.ogg afterwards
    # (a dozen voices, not six) by tools/audio/mix_new_sfx.py.
    "murmur": ("a crowded 1940s bar room at night, a dozen people talking at once, indistinct conversation and chatter, "
               "glasses clinking, an occasional laugh, a chair scraping on a wooden floor, indoors, no music", 10, 2, True),
    # The thug coming through the office window (cutscene office_intruder p4): the whole thing in one go, and its parts
    # (dry sources in tools/audio/takes/office/, layered into sfx/office_window_smash.ogg by tools/audio/mix_new_sfx.py).
    "takes/office/smash": ("a man crashes through an old wooden window, the wooden frame cracks and splinters, a large pane "
                           "of glass shatters, broken glass rains down, a heavy body lands on the floor", 3, 3, False),
    "takes/office/wood_crack": ("an old wooden window frame snaps and splinters loudly, a sharp crack of breaking wood", 1.0, 3, False),
    "takes/office/pane_shatter": ("a large pane of window glass shatters loudly, a big crash of breaking glass", 1.5, 3, False),
    "takes/office/shards": ("broken glass shards falling and tinkling onto a wooden window sill and the floor, glass debris "
                            "settling, close up", 2.5, 3, False),
    "takes/office/body_land": ("a heavy man falls and lands hard on a wooden floor, a loud body thud", 0.8, 3, False),
    # The dive (game-engine updateFoley): his coat and clothes through the air, not the slow-motion whoosh. 13 takes over
    # two prompts were all steady noise but one, so the game's files are mix_new_sfx.py dive_synth's, written over these.
    "dive_whoosh": ("a single fast swoosh of a heavy wool coat swinging through the air, one short cloth whoosh and flap, "
                    "then silence, close up", 0.6, 4, False),
    # His efforts: a source to compare with Chatterbox's (tools/audio/gen_efforts.py) - dry, in takes/efforts/.
    "takes/efforts/ez": ("a man in his forties grunts once with effort as he jumps, a short low grunt and a sharp exhale, close "
                         "up, dry, quiet room", 0.5, 4, False),
}
TAKES = ARGS.takes


def out_path(name, i, is_loop, kept):
    """Where take `i` (0-based, offset by --first) of `name` goes. Never `bar_` for anything but the bar's own sounds."""
    if name == "apartment/breath":  # a dry source for gen_opening.py, not a game file
        return os.path.join(OUT, "tools", "audio", "takes", "opening", "breath_dry.ogg")
    if name.startswith("opening/"):  # dry sources for gen_opening.py, not game files
        return os.path.join(OUT, "tools", "audio", "takes", "opening", name.split("/", 1)[1] + ".ogg")
    if name.startswith("takes/"):  # dry sources, layered or picked by hand afterwards
        return os.path.join(OUT, "tools", "audio", name + f"_{i + ARGS.first}.ogg")
    if name.startswith("apartment/"):
        return os.path.join(OUT, "public", "audio", "sfx", "apartment", name.split("/", 1)[1] + ".ogg")
    own = name.startswith(("dog_", "street_", "dive_"))
    stem = name if own else f"bar_{name}"
    if is_loop:
        suffix = f"_{i + ARGS.first}" if kept > 1 or ARGS.first > 1 else ""
        return os.path.join(OUT, "public", "audio", "amb", f"{stem}{suffix}.ogg")
    return os.path.join(OUT, "public", "audio", "sfx", f"{stem}_{i + ARGS.first}.ogg")

dev = "cuda" if torch.cuda.is_available() else "cpu"
ez = EzAudio(model_name="s3_xl", device=dev)

from transformers import ClapModel, ClapProcessor  # noqa: E402

clap = ClapModel.from_pretrained("laion/larger_clap_general").to(dev).eval()
proc = ClapProcessor.from_pretrained("laion/larger_clap_general")


def score(audio, sr, text):
    import librosa

    a = librosa.resample(audio.astype(np.float32), orig_sr=sr, target_sr=48000)
    inp = proc(text=[text], audio=[a], sampling_rate=48000, return_tensors="pt", padding=True).to(dev)
    with torch.no_grad():
        out = clap(**inp)
    return float(torch.nn.functional.cosine_similarity(out.audio_embeds, out.text_embeds)[0])


def window(audio, sr, secs):
    """The `secs` around the clip's loudest moment, starting a little before it."""
    w = int(sr * 0.02)
    env = np.convolve(audio ** 2, np.ones(w) / w, mode="same")
    peak = int(np.argmax(env))
    n = int(sr * secs)
    a = max(0, min(len(audio) - n, peak - int(n * 0.25)))
    return audio[a : a + n]


def trim(audio, sr):
    """From just before the sound starts to just after it dies, with a short fade at each end."""
    env = np.abs(audio)
    win = int(sr * 0.01)
    env = np.convolve(env, np.ones(win) / win, mode="same")
    th = env.max() * 0.12
    on = np.where(env > th)[0]
    a = max(0, on[0] - int(sr * 0.03))
    b = min(len(audio), on[-1] + int(sr * 0.15))
    audio = audio[a:b].copy()
    fi, fo = int(sr * 0.005), int(sr * 0.08)
    audio[:fi] *= np.linspace(0, 1, fi)
    audio[-fo:] *= np.linspace(1, 0, fo)
    return audio


def loop(audio, sr, xfade=1.0):
    """Seamless: the last `xfade` s are cross-faded (equal power, for noisy uncorrelated beds) into the head, and the head
    is dropped, so the end runs straight on into the start."""
    x = int(sr * xfade)
    head, body = audio[:x], audio[x:].copy()
    t = np.linspace(0, np.pi / 2, x)
    body[-x:] = body[-x:] * np.cos(t) + head * np.sin(t)
    return body


def norm(audio, peak=0.7):
    return audio * (peak / max(1e-6, np.abs(audio).max()))


def norm_rms(audio, db, ceiling=0.95):
    """To `db` dBFS RMS, but never past `ceiling` peak (then it comes out quieter: reported)."""
    audio = audio - audio.mean()
    rms = np.sqrt(np.mean(audio**2)) + 1e-9
    g = min(10 ** (db / 20) / rms, ceiling / max(1e-6, np.abs(audio).max()))
    return audio * g


def extend(audio, sr, prompt, secs):
    """Outpaints `secs` more seconds past the clip's end (EzAudio's editing mode), joined back on with a short blend.
    More than 8 s goes in steps of 8 (the model's window is 10 s: 2 s of context and 8 new)."""
    while secs > 8:
        audio = extend(audio, sr, prompt, 8)
        secs -= 8
    with tempfile.TemporaryDirectory() as d:
        src = os.path.join(d, "gt.wav")
        sf.write(src, audio, sr)
        n = len(audio)
        sr2, out = ez.editing_audio(prompt, boundary=2, gt_file=src, mask_start=n / sr, mask_length=secs, randomize_seed=True)
    out = np.asarray(out, dtype=np.float32).reshape(-1)
    orig = audio / (np.max(np.abs(audio)) + 1e-9)  # editing_audio peak-normalises what it is given
    a = max(0, n - int(sr * 2))  # where its regenerated chunk starts
    m = min(int(sr * 1.0), n - a)
    f = np.linspace(0, 1, m)
    out[a : a + m] = orig[a : a + m] * (1 - f) + out[a : a + m] * f
    return out


def flatten(audio, sr, win=1.5, depth=0.85):
    """Evens out slow swells: divides by a smoothed RMS envelope (taken round the loop, so the seam stays seamless).
    `depth` 1 = fully flat; a little less keeps some life in it."""
    w = int(sr * win)
    p = np.concatenate([audio[-w:], audio, audio[:w]]) ** 2
    env = np.sqrt(np.convolve(p, np.ones(w) / w, mode="same")[w:-w]) + 1e-6
    env = env / np.sqrt(np.mean(audio**2) + 1e-12)
    return audio / env**depth


def impulsive(audio, sr):
    """A hit, not a hiss: its loudest 25 ms is well over its median level."""
    w = max(1, int(sr * 0.025))
    r = np.array([np.sqrt(np.mean(audio[i : i + w] ** 2)) + 1e-9 for i in range(0, len(audio) - w + 1, w)])
    return len(r) < 3 or 20 * np.log10(r.max() / np.median(r)) > 10


def write_ogg(path, audio, sr):
    """In blocks: libsndfile crashes (the process just dies) writing a long Vorbis clip in one call. A wav copy first,
    so a crash never loses a take."""
    sf.write(os.path.splitext(path)[0] + ".tmp.wav", audio, sr)
    with sf.SoundFile(path, "w", samplerate=sr, channels=1, format="OGG", subtype="VORBIS") as f:
        for i in range(0, len(audio), 4096):
            f.write(audio[i : i + 4096])
    os.remove(os.path.splitext(path)[0] + ".tmp.wav")


def lufs_ish(audio):
    return 20 * np.log10(np.sqrt(np.mean(audio**2)) + 1e-9)


for name, (prompt, secs, kept, is_loop) in SOUNDS.items():
    if ONLY and name not in ONLY:
        continue
    if ARGS.street and not name.startswith("street_"):
        continue
    if ARGS.apartment and not name.startswith("apartment/"):
        continue
    if ARGS.keep:
        kept = ARGS.keep
    if not ARGS.redo and all(os.path.exists(out_path(name, i, is_loop, kept)) for i in range(kept)):
        print(f"fx  {name:<22} exists, skipped", flush=True)
        continue
    takes = []
    for t in range(TAKES):
        # The model makes 10 s clips well and short ones badly: make 10 s, then cut the sound out of it.
        sr, audio = ez.generate_audio(prompt, length=10, randomize_seed=True)
        audio = np.asarray(audio, dtype=np.float32).reshape(-1)
        if not is_loop:
            audio = window(audio, sr, secs)
        sc = score(audio, sr, prompt)
        if not is_loop and secs <= 1 and not impulsive(trim(audio.copy(), sr), sr):
            sc -= 1  # a short one-shot that is steady noise (EzAudio does this for steps and splashes): last resort only
        takes.append((sc, audio))
    takes.sort(key=lambda s: -s[0])
    print(f"fx  {name:<22} clap " + ", ".join(f"{s:.2f}" for s, _ in takes), flush=True)
    for i, (_, audio) in enumerate(takes[:kept]):
        path = out_path(name, i, is_loop, kept)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        if is_loop:
            audio = audio[int(sr * 0.25) :]  # the model's first moments are often a fade-in
            if ARGS.extend > 0:
                audio = extend(audio, sr, prompt, ARGS.extend)
            audio = loop(audio, sr, 1.5 if name.startswith("street_") else 1.0)
            if ARGS.flatten:
                audio = flatten(audio, sr)
            if name.startswith("street_"):
                audio = norm_rms(audio, LOOP_RMS_DB.get(name, LOOP_RMS_DEFAULT))
            else:
                audio = norm(audio, 0.5)
        else:
            audio = norm(trim(audio, sr))
        write_ogg(path, audio, sr)
        print("   ", os.path.basename(path), f"{len(audio) / sr:.2f}s rms {lufs_ish(audio):.1f} dB peak {np.abs(audio).max():.2f}", flush=True)
print("done")
