"""The opening's voices (spec 0037 §3, §5): Thomas's 16 new lines, and the apartment's other voices (the machine's
messages, Hart's outgoing tape, Mrs. Abernathy through the door of 4D, the Health Board's bulletin on the radio).

Same pipeline as gen_thomas.py / gen_street.py (VESPER's tools/aiaudio: Chatterbox copying a reference voice, several
takes, Whisper keeps the take whose words match best). Thomas: refs/thomas_fish.wav at his usual settings and seeds,
written as public/audio/vo/thomas/<key>.ogg (dry, like the rest of his lines); slide 13 of the prologue also goes to
public/cutscenes/intro/13.ogg.

The others are kept dry in tools/audio/takes/opening/<name>.wav, then processed ("post") into
public/audio/vo/street/<name>_<slug>.ogg (the chapter's streetVoice(name, text) path; the texts are chapter1.ts's
APARTMENT_VOICES, read from there when it has them, else the spec's below):
  tape   the answering machine: band-limited, wow and flutter, saturation, tape hiss under it
  phone  Hart's outgoing tape, heard down the line: tape, then a narrower telephone band
  radio  the Health Board on a 1940s set: band-limited, squashed, a little hum and crackle
  door   through the door of 4D: aged a little (lower), muffled, a small hallway
The caller who only breathes is an EzAudio sound (gen_bar_sfx.py apartment/breath, dry), put through the tape here
and written back as public/audio/sfx/apartment/breath.ogg.

    voices:  C:\\Users\\leo-msi-a16\\ai_audio\\venv_voice\\Scripts\\python.exe tools/audio/gen_opening.py [--redo] [--only a,b]
    post only (no GPU, after changing a filter):  ... gen_opening.py --post

Resumable: lines with a file are skipped unless --redo (or named in --only).
"""
import argparse
import hashlib
import os
import re
import sys

import numpy as np
import soundfile as sf
from scipy import signal

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
VESPER = os.environ.get("VESPER_ROOT", os.path.abspath(os.path.join(SHOOTER, "..", "..", "game 2")))
sys.path.insert(0, os.path.join(VESPER, "tools", "aiaudio"))

THOMAS_OUT = os.path.join(SHOOTER, "public", "audio", "vo", "thomas")
STREET_OUT = os.path.join(SHOOTER, "public", "audio", "vo", "street")
CHAPTER1_TS = os.path.join(SHOOTER, "src", "app", "features", "game", "engine", "story", "chapter1.ts")
DRY = os.path.join(HERE, "takes", "opening")
PROLOGUE_13 = os.path.join(SHOOTER, "public", "cutscenes", "intro", "13.ogg")
BREATH_DRY = os.path.join(DRY, "breath_dry.ogg")
BREATH_OUT = os.path.join(SHOOTER, "public", "audio", "sfx", "apartment", "breath.ogg")
TAKES = 4

# Thomas: his intro voice, as gen_thomas.py (ref, exaggeration, cfg, temperature).
THOMAS_VOICE = ("thomas_fish.wav", 0.5, 0.5, 0.7)
# key: text (the keys in thomas-lines.ts, played as audio/vo/thomas/<key>.ogg). `machine` and `phone` were taken (the
# flat's sewing machine, the bar's pay phone), so the opening's are machineHeard and phoneHart.
THOMAS = {
    "prologue13": "Tonight I woke up with somebody else's blood on my hands.",
    "wake": "Eleven forty-seven. Same as every night. Except for my hands.",
    "sink": "It isn't mine. No cut on me anywhere. The water runs pink, then clear. Then they're just my hands again.",
    "mirror": "Three scratches on my neck. Fresh. The kind fingernails make.",
    "photo": "Me, in a diner booth, smiling at a woman I've never seen in my life. I don't smile like that. I never bought this frame.",
    "gun": "The thirty-eight. Clean, oiled, the clip full. Whatever happened tonight, it didn't happen with this.",
    "coat": "My coat, thrown over the chair. Soaked through, the right cuff stiff and dark. I don't remember going out.",
    "transfer": "A bus transfer. Linden Avenue. I've never set foot on that street in my life.",
    "machineHeard": "I don't know her voice. She knows my number. And somebody took the phone out of her hand.",
    "phoneHart": "Three nights, and still the tape. Hart always shows up. If anybody can tell me whose blood this is, it's Hart.",
    "doorBlood": "Not like this.",
    "doorGun": "Not without the thirty-eight.",
    "delancey": "Two blocks to Delancey. Nobody looks twice at a man in a wet coat. In this city every coat is wet.",
    "lateEdition": "Late edition. A woman found dead on Linden Avenue. Doctor Eleanor Graves. It's her. The woman on my nightstand. "
    "Linden Avenue, like the transfer in my pocket. Police called at eleven forty. Seven minutes before anybody in this city "
    "is awake. So who called them?",
    "lateEditionShort": "Late edition. A woman found dead on Linden Avenue. Doctor Eleanor Graves.",
    "notLinden": "Linden Avenue is crawling with police by now. And I've still got her under my fingernails. Hart first.",
    # The TV bulletin (spec 0037 §1b).
    "tvSawPhoto": "It's her. The woman in the frame by my bed. Dead tonight, on Linden Avenue. And I woke up with somebody's blood on my hands.",
    "tvNoPhoto": "Eleanor Graves. Linden Avenue. I don't know the name. I don't know the face. So why can't I look away?",
    "photoAfterTv": "Me, in a diner booth, smiling at her. The woman from the bulletin. Eleanor Graves. I don't know her. I never bought this frame.",
    "tvDecide": "Anyone who knew her, they said. Her picture by my bed, maybe her blood on my hands, and not one minute of tonight. "
    "The police wouldn't look any further. Hart will know what to do.",
    "doorTv": "Not yet. If something happened tonight, it'll be on the news.",
}

# The others: name: (ref, exaggeration, cfg, temperature, post, text).
# Eleanor's ref is fixed here for Act IV's tapes too (spec 0037): aud_eleanor_sarah (Kokoro af_sarah, from VESPER's
# auditions), which nobody else uses. The singer is kok_af_bella and the lady kok_bf_isabella.
OTHERS = {
    "kowalski": ("kok_am_onyx.wav", 0.55, 0.45, 0.75, "tape", "Pierce. Kowalski. The rent was Friday. I'm not running a charity."),
    # Made in two halves with more feeling (ELEANOR_PARTS below); this row's settings are only the fallback.
    "eleanor": ("aud_eleanor_sarah.wav", 0.65, 0.4, 0.75, "tape_cut", "It's me. Please pick up... Whatever happens, don't be-"),
    "hart": ("kok_am_michael.wav", 0.4, 0.5, 0.6, "phone", "Pierce and Hart. We're out. Leave it after the tone."),
    "abernathy": ("kok_af_heart.wav", 0.5, 0.45, 0.7, "door",
                  "Mister Pierce? You looked straight through me on the stairs the other night, like you'd never seen me before."),
    "announcer": ("kok_am_eric.wav", 0.35, 0.5, 0.6, "radio",
                             "This is the Vesper Health Board with tonight's bulletin. The cordon holds on all bridges and roads. "
                             "If you wake where you don't remember going, stay where you are and ask for a Board officer. "
                             "Day two thousand one hundred and ninety-one. No new cases."),
    # The TV's news anchor (spec 0037 §1b): a late-1940s newsreader, mid-Atlantic, measured and grave. Nobody else uses
    # kok_bm_daniel. The game plays the TV-speaker version; the dry take stays in takes/opening/anchor.wav.
    "anchor": ("kok_bm_daniel.wav", 0.3, 0.4, 0.55, "tv",
               "We interrupt this program for a special bulletin. A woman has been found dead tonight in her apartment at the "
               "Whitlock, on Linden Avenue. Police have named her as Doctor Eleanor Graves, thirty-four. Detectives say she was "
               "attacked, and they are asking anyone who knew Doctor Graves to come forward. The Vesper Health Board reminds "
               "viewers to report the signs. We now return you to our program."),
    # The built radio line, after the bulletin (chapter1 APARTMENT_VOICES.radioTag), in the announcer's voice.
    "radioTag": ("kok_am_eric.wav", 0.4, 0.5, 0.6, "radio",
                 "And remember, folks. The night is for living. The day is for sleeping. Six o'clock is six o'clock."),
}
BREATH = "breath"

# Eleanor's message, re-voiced 2026-12-17 (the user: the first was flat). Same reference (her voice carries to Act IV),
# in two halves, each with its own settings, then stitched with a scared breath between them and cut by the tape:
#   1. the plea, breathy and shaky: "It's me. Please pick up..."
#   2. the panic, rising nearly to a scream: "Whatever happens, don't!" (the tape cuts it inside "don't")
# Chatterbox's exaggeration goes far past its usual 0.5 and cfg goes low (slower, looser, more emotional). Many takes
# of each; Whisper must still hear the words, and among those that pass, FEAR picks the most frightened by measure:
# the plea by its tremor (pitch spread, jitter), the panic by how high it goes and how it climbs.
# (text, exaggeration, cfg, temperature, takes, min Whisper match, what to reward)
ELEANOR_PARTS = [
    ("It's me. Please pick up...", 1.1, 0.3, 0.85, 10, 0.85, "plea"),
    ("Whatever happens, don't!", 1.5, 0.25, 0.9, 10, 0.75, "panic"),
]
ELEANOR_GASP = os.path.join(DRY, "eleanor_gasp.ogg")  # EzAudio, gen_bar_sfx.py opening/eleanor_gasp
# Where the tape cuts her: this far before the last word's voice dies away (inside the vowel of "don't").
# (the post's tape_cut takes another 70 ms off and puts its click there.)
ELEANOR_CUT_BEFORE_END = 0.0
ELEANOR_HALVES = [os.path.join(DRY, f"eleanor_{h}.wav") for h in ("plea", "panic")]  # the chosen takes, dry
# The bulletin's slug would make a path past Windows' 260 characters, so it has a fixed name (the chapter plays it so).
FIXED_NAME = {"announcer": "announcer_bulletin.ogg", "anchor": "anchor_bulletin.ogg"}
# Table keys whose files go under another speaker's name (the radio's sign-off is the announcer's).
PREFIX = {"radioTag": "announcer"}


def slug(text):
    """voiceSlug in sound-bank.ts."""
    t = text.lower().replace("'", "").replace("\u2019", "")
    return re.sub(r"[^a-z0-9]+", "_", t).strip("_")


def chapter_texts():
    """APARTMENT_VOICES in chapter1.ts, by its keys: {key: (name, text)} (name = the file's prefix)."""
    try:
        src = open(CHAPTER1_TS, encoding="utf-8").read()
        block = src[src.index("const APARTMENT_VOICES"):]
        block = block[: block.index("} as const")]
    except (OSError, ValueError):
        return {}
    q = r"(\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*')"
    out = {}
    for m in re.finditer(r"(\w+):\s*\{[^{}]*?name:\s*'(\w+)',\s*text:\s*" + q, block):
        out[m.group(1)] = (m.group(2), re.sub(r"\\(.)", r"\1", m.group(3)[1:-1]))
    return out


LINES_TS = os.path.join(SHOOTER, "src", "app", "features", "game", "engine", "story", "thomas-lines.ts")


def thomas_text(key):
    """His line as thomas-lines.ts has it now (the source of truth), else the text above."""
    try:
        src = open(LINES_TS, encoding="utf-8").read()
    except OSError:
        return THOMAS[key]
    m = re.search(r"\b" + key + r":\s*(?:\n\s*)?(\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*')", src)
    return re.sub(r"\\(.)", r"\1", m.group(1)[1:-1]) if m else THOMAS[key]


def text_of(name):
    return chapter_texts().get(name, (None, OTHERS[name][5]))[1]


def prefix_of(name):
    return chapter_texts().get(name, (PREFIX.get(name, name), ""))[0]


# ----------------------------------------------------------------------------------------------------------- post

def _sos(kind, f, sr, order=4):
    return signal.butter(order, f, btype=kind, fs=sr, output="sos")


def band(x, sr, lo, hi, order=4):
    return signal.sosfilt(_sos("bandpass", [lo, hi], sr, order), x)


def hiss(n, sr, db, seed):
    """Tape hiss: white noise tilted towards the top, at `db` dBFS RMS."""
    r = np.random.default_rng(seed)
    h = signal.sosfilt(_sos("highpass", 1800, sr, 2), r.standard_normal(n))
    return h / (np.sqrt(np.mean(h**2)) + 1e-9) * 10 ** (db / 20)


def wow(x, sr, seed, depth=0.004, flutter=0.0012):
    """Wow (slow pitch drift) and flutter (fast): read the clip back at a wobbling speed."""
    r = np.random.default_rng(seed)
    t = np.arange(len(x)) / sr
    ph1, ph2 = r.uniform(0, 2 * np.pi, 2)
    speed = 1 + depth * np.sin(2 * np.pi * 0.55 * t + ph1) + flutter * np.sin(2 * np.pi * 6.3 * t + ph2)
    pos = np.cumsum(speed) - speed[0]
    pos = pos[pos < len(x) - 1]
    return np.interp(pos, np.arange(len(x)), x)


def sat(x, drive):
    return np.tanh(drive * x) / np.tanh(drive)


def level(x, rms_db=-20.0, peak=0.9):
    x = x - np.mean(x)
    g = min(10 ** (rms_db / 20) / (np.sqrt(np.mean(x**2)) + 1e-9), peak / (np.max(np.abs(x)) + 1e-9))
    return x * g


def pad(x, sr, head, tail):
    return np.concatenate([np.zeros(int(sr * head)), x, np.zeros(int(sr * tail))])


def click(sr, seed, ms=12, db=-14):
    """A small mechanical click: a decaying noise burst through a resonance."""
    r = np.random.default_rng(seed)
    n = int(sr * ms / 1000)
    c = r.standard_normal(n) * np.exp(-np.linspace(0, 7, n))
    c = signal.sosfilt(_sos("bandpass", [900, 4000], sr, 2), c)
    return c / (np.max(np.abs(c)) + 1e-9) * 10 ** (db / 20) * 4


def tape(x, sr, seed, cut=False):
    """The answering machine's little cassette: a 1970s-80s office machine, played back through its own speaker."""
    x = x / (np.max(np.abs(x)) + 1e-9)
    x = pad(x, sr, 0.35, 0.05 if cut else 0.45)
    x = wow(x, sr, seed)
    x = band(x, sr, 300, 3300)
    x = sat(x * 0.9, 2.2)
    x = level(x, -21.0, 0.8)
    x = x + hiss(len(x), sr, -44, seed + 1)
    if cut:
        # The tape cuts her off mid-word: the last 70 ms of her go, the machine's stop click lands on it.
        n = len(x) - int(sr * 0.07)
        x = x[:n]
        c = click(sr, seed + 2)
        x[-len(c):] += c
        x = np.concatenate([x, hiss(int(sr * 0.08), sr, -50, seed + 3)])
    else:
        x[: int(sr * 0.05)] *= np.linspace(0, 1, int(sr * 0.05))
        x[-int(sr * 0.2):] *= np.linspace(1, 0, int(sr * 0.2))
    return level(x, -20.0, 0.9)


def phone(x, sr, seed):
    """Hart's outgoing message, heard in the receiver: his tape, then the line's narrow band."""
    x = tape(x, sr, seed)
    x = band(x, sr, 420, 2900, 6)
    x = sat(x * 1.4, 1.8)
    return level(x, -21.0, 0.85)


def radio(x, sr, seed):
    """A 1940s table radio across the room: a narrow, squashed announcer, a hum, a few crackles."""
    r = np.random.default_rng(seed)
    x = x / (np.max(np.abs(x)) + 1e-9)
    x = pad(x, sr, 0.3, 0.4)
    x = band(x, sr, 200, 4200)
    x = sat(x * 1.6, 2.6)
    x = level(x, -20.0, 0.8)
    t = np.arange(len(x)) / sr
    x = x + 10 ** (-50 / 20) * (np.sin(2 * np.pi * 60 * t) + 0.5 * np.sin(2 * np.pi * 120 * t))
    x = x + hiss(len(x), sr, -46, seed + 1) * (1 + 0.5 * np.sin(2 * np.pi * 0.3 * t))
    for at in r.uniform(0.2, len(x) / sr - 0.2, size=int(len(x) / sr * 0.8)):
        c = click(sr, int(at * 1000), ms=4, db=-30)
        i = int(at * sr)
        x[i : i + len(c)] += c
    x[: int(sr * 0.08)] *= np.linspace(0, 1, int(sr * 0.08))
    x[-int(sr * 0.2):] *= np.linspace(1, 0, int(sr * 0.2))
    return level(x, -20.0, 0.9)


def door(x, sr, seed):
    """Mrs. Abernathy on the landing, through the door of 4D: a little older (lower), muffled, a stairwell."""
    x = x / (np.max(np.abs(x)) + 1e-9)
    # Older: about 1.5 semitones down (read slower; she is slow anyway).
    rate = 2 ** (-1.5 / 12)
    pos = np.arange(0, len(x) - 1, rate)
    x = np.interp(pos, np.arange(len(x)), x)
    x = pad(x, sr, 0.2, 0.6)
    x = signal.sosfilt(_sos("lowpass", 650, sr, 4), x)
    x = signal.sosfilt(_sos("highpass", 90, sr, 2), x)
    # A stairwell: a few early reflections and a short tail.
    r = np.random.default_rng(seed)
    ir = np.zeros(int(sr * 0.5))
    ir[0] = 1
    for ms, g in ((17, 0.35), (29, 0.28), (43, 0.2), (61, 0.15)):
        ir[int(sr * ms / 1000)] += g
    tail = r.standard_normal(len(ir)) * np.exp(-np.linspace(0, 9, len(ir))) * 0.08
    ir = ir + tail
    x = signal.fftconvolve(x, ir)[: len(x)]
    x[-int(sr * 0.3):] *= np.linspace(1, 0, int(sr * 0.3))
    return level(x, -24.0, 0.8)


def tv(x, sr, seed):
    """A 1949 television's little speaker, across the room: a narrow, boxy voice, a faint mains hum under it."""
    x = x / (np.max(np.abs(x)) + 1e-9)
    x = pad(x, sr, 0.25, 0.4)
    x = band(x, sr, 260, 5000)
    # The cabinet: a small box resonance around 900 Hz.
    b, a = signal.iirpeak(900, 2.5, fs=sr)
    x = x + 0.35 * signal.lfilter(b, a, x)
    x = sat(x * 1.2, 1.8)
    x = level(x, -20.0, 0.8)
    t = np.arange(len(x)) / sr
    x = x + 10 ** (-52 / 20) * (np.sin(2 * np.pi * 60 * t) + 0.6 * np.sin(2 * np.pi * 180 * t))
    x = x + hiss(len(x), sr, -54, seed + 1)
    x[: int(sr * 0.05)] *= np.linspace(0, 1, int(sr * 0.05))
    x[-int(sr * 0.2):] *= np.linspace(1, 0, int(sr * 0.2))
    return level(x, -20.0, 0.9)


POST = {"tv": tv, "tape": tape, "tape_cut": lambda x, sr, s: tape(x, sr, s, cut=True), "phone": phone, "radio": radio, "door": door}


def seed_of(name):
    return int(hashlib.md5(f"opening/{name}".encode()).hexdigest()[:8], 16)


def write_ogg(path, x, sr):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    x = np.asarray(x, dtype=np.float32)
    with sf.SoundFile(path, "w", samplerate=sr, channels=1, format="OGG", subtype="VORBIS") as f:
        for i in range(0, len(x), 4096):
            f.write(x[i : i + 4096])


def post_all(only=()):
    for name, (*_, kind, _text) in OTHERS.items():
        if only and name not in only:
            continue
        dry = os.path.join(DRY, f"{name}.wav")
        if name == "eleanor" and all(map(os.path.exists, ELEANOR_HALVES)):
            eleanor_stitch()
        if not os.path.exists(dry):
            print(f"post {name}: no dry take yet", flush=True)
            continue
        x, sr = sf.read(dry)
        y = POST[kind](x, sr, seed_of(name))
        out = os.path.join(STREET_OUT, FIXED_NAME.get(name, f"{prefix_of(name)}_{slug(text_of(name))}.ogg"))
        write_ogg(out, y, sr)
        print(f"post {name}: {kind} {len(y) / sr:.2f}s -> {os.path.basename(out)}", flush=True)
    if only and BREATH not in only:
        return
    if os.path.exists(BREATH_DRY):
        x, sr = sf.read(BREATH_DRY)
        x = x.mean(1) if x.ndim > 1 else x
        y = tape(x, sr, seed_of(BREATH), cut=True)  # the caller hangs up: the click is the line going dead
        write_ogg(BREATH_OUT, level(y, -26.0, 0.8), sr)
        print(f"post {BREATH}: tape {len(y) / sr:.2f}s", flush=True)
    else:
        print(f"post {BREATH}: no dry take ({BREATH_DRY}): run gen_bar_sfx.py apartment/breath first", flush=True)


# ----------------------------------------------------------------------------------------------------------- voices

def fear(w, sr):
    """Measures of a frightened voice (librosa, no GPU): pitch (semitones over 100 Hz), its spread, its frame-to-frame
    wobble (jitter, %), breathiness (spectral flatness in voiced frames), and the climb (pitch and loudness, last third
    against first third)."""
    import librosa

    w = np.asarray(w, dtype=np.float32)
    f0, vf, _ = librosa.pyin(w, fmin=80, fmax=700, sr=sr, frame_length=1024, hop_length=256)
    if vf.sum() < 5:
        return None
    st = 12 * np.log2(f0 / 100.0)
    v = st[vf]
    d = np.abs(np.diff(f0))[vf[1:] & vf[:-1]]
    jitter = float(np.nanmedian(d / f0[1:][vf[1:] & vf[:-1]]) * 100)
    flat = librosa.feature.spectral_flatness(y=w, n_fft=1024, hop_length=256)[0]
    n = min(len(flat), len(vf))
    rms = librosa.feature.rms(y=w, frame_length=1024, hop_length=256)[0][:n]
    idx = np.where(vf[:n])[0]
    third = max(1, len(idx) // 3)
    first, last = idx[:third], idx[-third:]
    return {
        "pitch": float(np.nanmedian(v)),
        "spread": float(np.nanstd(v)),
        "jitter": jitter,
        "breath": float(np.median(flat[:n][vf[:n]])),
        "rise": float(np.nanmedian(st[last]) - np.nanmedian(st[first])),
        "louder": float(20 * np.log10(np.median(rms[last]) + 1e-9) - 20 * np.log10(np.median(rms[first]) + 1e-9)),
    }


FEAR = {
    "plea": {"spread": 1, "jitter": 1},  # breathiness (flatness) read ~0 on every take: measured, not scored
    "panic": {"pitch": 1, "rise": 1, "louder": 1, "spread": 0.5},
}


def pick_fear(takes, want):
    """The most frightened take: the sum of z-scores (across these takes) of the measures that matter for `want`."""
    keys = FEAR[want]
    ms = [t["fear"] for t in takes]
    total = np.zeros(len(takes))
    for k, wt in keys.items():
        col = np.array([m[k] for m in ms])
        total += wt * (col - col.mean()) / (col.std() + 1e-9)
    i = int(np.argmax(total))
    return takes[i], total


def eleanor_dry(m, sr, best_score, trim):
    """Her message from ELEANOR_PARTS: each half's most frightened take, a scared breath, the cut inside "don't"."""
    import torch

    for k, (text, ex, cfg, temp, n, need, want) in enumerate(ELEANOR_PARTS):
        m.prepare_conditionals(os.path.join(_common().AI, "refs", OTHERS["eleanor"][0]), exaggeration=ex)
        takes = []
        for t in range(n):
            torch.manual_seed(int(hashlib.md5(f"opening/eleanor/{k}/{t}".encode()).hexdigest()[:8], 16))
            w = trim(m.generate(text, exaggeration=ex, cfg_weight=cfg, temperature=temp).squeeze(0).cpu().numpy(), sr)
            match = best_score(w, sr, text)
            f = fear(w, sr)
            print(f"  eleanor {want} take {t}: match {match:.2f} {len(w) / sr:.1f}s " + (" ".join(f"{a} {b:.2f}" for a, b in f.items()) if f else "unvoiced"), flush=True)
            if match >= need and f:
                takes.append({"t": t, "w": w, "match": match, "fear": f})
        if not takes:
            raise SystemExit(f"eleanor {want}: no take passed Whisper; raise the takes or lower the exaggeration")
        best, total = pick_fear(takes, want)
        print(f"eleanor {want}: take {best['t']} (fear z {total.max():.2f}, match {best['match']:.2f})", flush=True)
        sf.write(ELEANOR_HALVES[k], best["w"] / (np.max(np.abs(best["w"])) + 1e-9) * 0.9, sr)
    return eleanor_stitch()


def eleanor_stitch():
    """Her message from the two chosen halves (no GPU: --post re-stitches): plea, a scared breath, the panic cut."""
    (plea, sr), (panic, _) = (sf.read(p) for p in ELEANOR_HALVES)
    # The tape cuts her inside "don't": find where her voice dies away, and stop before it.
    hop = int(sr * 0.01)
    env = np.array([np.sqrt(np.mean(panic[i : i + hop] ** 2)) for i in range(0, len(panic) - hop, hop)])
    voiced = np.where(env > env.max() * 0.1)[0]
    end = (voiced[-1] + 1) * hop if len(voiced) else len(panic)
    panic = panic[: max(int(sr * 0.5), end - int(sr * ELEANOR_CUT_BEFORE_END))]
    gap = np.zeros(int(sr * 0.12))
    parts = [plea, gap]
    if os.path.exists(ELEANOR_GASP):
        g, gsr = sf.read(ELEANOR_GASP)
        g = g.mean(1) if g.ndim > 1 else g
        if gsr != sr:
            g = signal.resample_poly(g, sr, gsr)
        g = g / (np.max(np.abs(g)) + 1e-9) * 0.45
        parts += [g, np.zeros(int(sr * 0.04))]
    else:
        print("eleanor: no gasp yet (gen_bar_sfx.py opening/eleanor_gasp): a plain pause instead", flush=True)
        parts += [np.zeros(int(sr * 0.25))]
    parts.append(panic)
    x = np.concatenate(parts)
    sf.write(os.path.join(DRY, "eleanor.wav"), x / (np.max(np.abs(x)) + 1e-9) * 0.9, sr)
    return sr


def _common():
    import common

    return common


def voices(redo, only):
    import torch
    import warnings

    import common  # noqa: F401  (VESPER's: AI paths, Whisper)
    from gen_voices import score, trim

    warnings.filterwarnings("ignore")
    from chatterbox.tts import ChatterboxTTS

    m = ChatterboxTTS.from_pretrained(device="cuda")
    sr = m.sr
    os.makedirs(DRY, exist_ok=True)

    def best_take(seed_key, text, ex, cfg, temp):
        best = None
        for t in range(TAKES):
            torch.manual_seed(int(hashlib.md5(f"{seed_key}/{t}".encode()).hexdigest()[:8], 16))
            w = trim(m.generate(text, exaggeration=ex, cfg_weight=cfg, temperature=temp).squeeze(0).cpu().numpy(), sr)
            s = score(w, sr, text)[0]
            if best is None or s > best[0]:
                best = (s, w, t)
            if s >= 0.92:
                break
        return best

    ref, ex, cfg, temp = THOMAS_VOICE
    m.prepare_conditionals(os.path.join(common.AI, "refs", ref), exaggeration=ex)
    for key, text in THOMAS.items():
        path = os.path.join(THOMAS_OUT, f"{key}.ogg")
        if (only and key not in only) or (os.path.exists(path) and not redo and not only):
            continue
        text = thomas_text(key)
        s, w, t = best_take(f"thomas/{key}", text, ex, cfg, temp)
        w = w / (np.max(np.abs(w)) + 1e-9) * 0.85
        write_ogg(path, w, sr)
        if key == "prologue13":
            write_ogg(PROLOGUE_13, w, sr)
        print(f"thomas {key}: take {t} score {s:.2f} {len(w) / sr:.1f}s", flush=True)

    for name, (ref, ex, cfg, temp, _kind, text) in OTHERS.items():
        dry = os.path.join(DRY, f"{name}.wav")
        if (only and name not in only) or (os.path.exists(dry) and not redo and not only):
            continue
        if name == "eleanor":
            eleanor_dry(m, sr, lambda w, r, tx: score(w, r, tx)[1], trim)
            print(f"voice eleanor: two halves {len(sf.read(dry)[0]) / sr:.1f}s", flush=True)
            continue
        m.prepare_conditionals(os.path.join(common.AI, "refs", ref), exaggeration=ex)
        text = text_of(name).rstrip("-\u2014")  # the cut-off is done in the post, not read out
        s, w, t = best_take(f"opening/{name}", text, ex, cfg, temp)
        sf.write(dry, w / (np.max(np.abs(w)) + 1e-9) * 0.9, sr)
        print(f"voice {name}: take {t} score {s:.2f} {len(w) / sr:.1f}s", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--redo", action="store_true")
    ap.add_argument("--only", default="")
    ap.add_argument("--post", action="store_true", help="only re-run the processing, from the dry takes")
    a = ap.parse_args()
    only = set(filter(None, a.only.split(",")))
    if not a.post:
        voices(a.redo, only)
    # With --only, only those are processed (the rest are not re-encoded for nothing).
    post_all(only)
    print("OPENING_DONE", flush=True)


if __name__ == "__main__":
    main()
