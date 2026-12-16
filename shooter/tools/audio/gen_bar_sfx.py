"""The bar's small sounds (2026-12-16), made with the local EzAudio model (~/ai_audio/EzAudio, s3_xl).

Each sound gets a few takes; CLAP (laion/larger_clap_general) scores each take against its prompt and the best is kept.
One-shots are trimmed to their sound, faded and normalised; loops are cross-faded end to start.
Writes public/audio/sfx/bar_<name>_<n>.ogg and public/audio/amb/bar_<name>.ogg.

usage (from ~/ai_audio/EzAudio):
  HF_HOME=../hf ../venv_sfx/Scripts/python.exe <path>/gen_bar_sfx.py <shooter dir> [name ...]
"""
import os
import sys

import numpy as np
import soundfile as sf
import torch

sys.path.insert(0, os.getcwd())
from api.ezaudio import EzAudio  # noqa: E402

OUT = sys.argv[1]
ONLY = set(sys.argv[2:])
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
}
TAKES = 4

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


def loop(audio, sr):
    x = int(sr * 1.0)
    head, body = audio[:x], audio[x:].copy()
    fade = np.linspace(0, 1, x)
    body[-x:] = body[-x:] * (1 - fade) + head * fade
    return body


def norm(audio, peak=0.7):
    return audio * (peak / max(1e-6, np.abs(audio).max()))


for name, (prompt, secs, kept, is_loop) in SOUNDS.items():
    if ONLY and name not in ONLY:
        continue
    takes = []
    for t in range(TAKES):
        # The model makes 10 s clips well and short ones badly: make 10 s, then cut the sound out of it.
        sr, audio = ez.generate_audio(prompt, length=10, randomize_seed=True)
        audio = np.asarray(audio, dtype=np.float32).reshape(-1)
        if not is_loop:
            audio = window(audio, sr, secs)
        takes.append((score(audio, sr, prompt), audio))
    takes.sort(key=lambda s: -s[0])
    print(f"fx  {name:<10} clap " + ", ".join(f"{s:.2f}" for s, _ in takes), flush=True)
    for i, (_, audio) in enumerate(takes[:kept]):
        if is_loop:
            path = os.path.join(OUT, "public", "audio", "amb", f"bar_{name}.ogg")
            audio = norm(loop(audio, sr), 0.5)
        else:
            stem = name if name.startswith("dog_") else f"bar_{name}"
            path = os.path.join(OUT, "public", "audio", "sfx", f"{stem}_{i + 1}.ogg")
            audio = norm(trim(audio, sr))
        sf.write(path, audio, sr, format="OGG", subtype="VORBIS")
        print("   ", os.path.basename(path), f"{len(audio) / sr:.2f}s", flush=True)
print("done")
