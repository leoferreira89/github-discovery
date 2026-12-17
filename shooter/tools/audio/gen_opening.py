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
    "transfer": "A bus transfer. Linden Avenue. I've never been up the hill in my life.",
    "machineHeard": "I don't know her voice. She knows my number.",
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
    "eleanor": ("aud_eleanor_sarah.wav", 0.65, 0.4, 0.75, "tape_cut", "It's me. Please pick up... Whatever happens, don't-"),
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


def post_all():
    for name, (*_, kind, _text) in OTHERS.items():
        dry = os.path.join(DRY, f"{name}.wav")
        if not os.path.exists(dry):
            print(f"post {name}: no dry take yet", flush=True)
            continue
        x, sr = sf.read(dry)
        y = POST[kind](x, sr, seed_of(name))
        out = os.path.join(STREET_OUT, FIXED_NAME.get(name, f"{prefix_of(name)}_{slug(text_of(name))}.ogg"))
        write_ogg(out, y, sr)
        print(f"post {name}: {kind} {len(y) / sr:.2f}s -> {os.path.basename(out)}", flush=True)
    if os.path.exists(BREATH_DRY):
        x, sr = sf.read(BREATH_DRY)
        x = x.mean(1) if x.ndim > 1 else x
        y = tape(x, sr, seed_of(BREATH), cut=True)  # the caller hangs up: the click is the line going dead
        write_ogg(BREATH_OUT, level(y, -26.0, 0.8), sr)
        print(f"post {BREATH}: tape {len(y) / sr:.2f}s", flush=True)
    else:
        print(f"post {BREATH}: no dry take ({BREATH_DRY}): run gen_bar_sfx.py apartment/breath first", flush=True)


# ----------------------------------------------------------------------------------------------------------- voices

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
    if not a.post:
        voices(a.redo, set(filter(None, a.only.split(","))))
    post_all()
    print("OPENING_DONE", flush=True)


if __name__ == "__main__":
    main()
