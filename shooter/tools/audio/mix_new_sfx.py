"""Layers EzAudio's takes into finished sounds (2026-12-17, spec 0037 QA). No GPU; run after gen_bar_sfx.py.

  office   sfx/office_window_smash.ogg: the thug coming through Thomas's office window (cutscene office_intruder p4),
           from tools/audio/takes/office/: the old sash frame cracking, the big pane going, the body landing on the
           boards, the shards raining down on the sill and out on the alley (the alley's duller and later).
  murmur   amb/bar_murmur.ogg: the bar's room tone, the two murmur loops gen_bar_sfx.py made (amb/bar_murmur_1/_2.ogg)
           layered half a loop apart (a dozen voices), the rumble under 110 Hz cut, at MURMUR_LUFS. Seamless: every
           filter runs round the loop. The two source loops are moved to tools/audio/takes/bar/.
  dive     sfx/dive_whoosh_<n>.ogg levelled to one loudness.
  dive_synth  sfx/dive_whoosh_<n>.ogg made by coat_swish instead (shaped noise, a cloth flutter), levelled the same.

    C:\\Users\\leo-msi-a16\\ai_audio\\venv_sfx\\Scripts\\python.exe -I tools/audio/mix_new_sfx.py [office] [murmur] [dive]
"""
import os
import shutil
import sys

import numpy as np
import pyloudnorm as pl
import soundfile as sf
from scipy import signal

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
SFX = os.path.join(SHOOTER, "public", "audio", "sfx")
AMB = os.path.join(SHOOTER, "public", "audio", "amb")
TAKES = os.path.join(HERE, "takes")
# Loudness, LUFS. The room tone sits with bar_talk.ogg (-23.8) and the beds; the engine's levels place it in the mix.
MURMUR_LUFS = -24.0
# The smash's loudest 0.4 s: a cutscene hit, about Thomas's voice-over peaks (-15).
SMASH_LUFS = -14.0
DIVE_LUFS = -20.0


def load(path, sr=None):
    a, s = sf.read(path, always_2d=True)
    a = a.mean(1).astype(np.float64)
    if sr and s != sr:
        a = signal.resample_poly(a, sr, s)
        s = sr
    return a, s


def write(path, x, sr):
    x = np.asarray(x, dtype=np.float32)
    with sf.SoundFile(path, "w", samplerate=sr, channels=1, format="OGG", subtype="VORBIS") as f:
        for i in range(0, len(x), 4096):
            f.write(x[i : i + 4096])


def short_term(x, sr):
    x = np.pad(x, (0, max(0, int(0.45 * sr) - len(x))))
    m, w = pl.Meter(sr, block_size=0.4), int(0.4 * sr)
    return max(m.integrated_loudness(x[i : i + w]) for i in range(0, max(1, len(x) - w), w // 4))


def report(name, x, sr):
    lufs = pl.Meter(sr).integrated_loudness(np.pad(x, (0, max(0, int(0.45 * sr) - len(x)))))
    print(f"{name:<28} {len(x) / sr:5.2f}s LUFS {lufs:6.1f} max-0.4s {short_term(x, sr):6.1f} peak {np.abs(x).max():.2f}", flush=True)


def soft_limit(x, ceiling=0.9):
    """Peaks over 0.7 of the ceiling are rounded off (tanh) rather than clipped."""
    k = 0.7 * ceiling
    y = x.copy()
    over = np.abs(y) > k
    y[over] = np.sign(y[over]) * (k + (ceiling - k) * np.tanh((np.abs(y[over]) - k) / (ceiling - k)))
    return y


def office():
    d = os.path.join(TAKES, "office")
    sr = sf.info(os.path.join(d, "pane_shatter_1.ogg")).samplerate
    part = lambda n, i=1: load(os.path.join(d, f"{n}_{i}.ogg"), sr)[0]  # noqa: E731
    n = int(sr * 2.45)  # the last shards settle by ~2.3 s
    out = np.zeros(n)

    def put(x, at, gain, lowpass=None, highpass=None, fade=None, skip=0.0):
        x = x[int(sr * skip) :]
        if lowpass:
            x = signal.sosfilt(signal.butter(2, lowpass, "low", fs=sr, output="sos"), x)
        if highpass:  # EzAudio puts a boom under its glass: the body and the frame carry the low end here
            x = signal.sosfilt(signal.butter(2, highpass, "high", fs=sr, output="sos"), x)
        if fade:  # cut the take down to `fade` s, faded out
            x = x[: int(sr * fade)].copy()
            f = int(sr * min(0.3, fade / 3))
            x[-f:] *= np.linspace(1, 0, f)
        a = int(sr * at)
        x = x[: n - a]
        out[a : a + len(x)] += gain * x

    # The takes were picked by measure (CLAP's order, then spectrum): pane_shatter_1/_2 are mostly boom under 150 Hz,
    # so _3 is the pane and _1 only adds grit above 1.5 kHz; shards_1 is all glass (its first 0.55 s is near silence).
    put(part("wood_crack"), 0.0, 0.85, fade=0.6)  # the old sash frame gives
    put(part("pane_shatter", 3), 0.02, 1.0, highpass=250, fade=1.2)  # the big pane
    put(part("pane_shatter", 1), 0.08, 0.45, highpass=1500, fade=0.9)  # the rest of the sash's glass
    # EzAudio's body_land takes were all steady noise, not a hit: the game's own body fall (VESPER's) is the landing.
    put(load(os.path.join(SFX, "body_fall_3.ogg"), sr)[0], 0.42, 0.9, fade=0.6)  # him, on the boards
    put(part("wood_crack", 2), 0.47, 0.35, lowpass=3000, fade=0.4)  # a bit of the frame he brought with him
    put(part("shards"), 0.30, 0.6, skip=0.55, fade=1.9)  # glass raining on the sill and the floor
    put(part("shards", 3), 0.80, 0.35, highpass=300, lowpass=3000, fade=1.5)  # and out on the alley, duller, later
    out = signal.sosfilt(signal.butter(2, 45, "high", fs=sr, output="sos"), out)
    f = int(sr * 0.35)
    out[-f:] *= np.linspace(1, 0, f) ** 2
    out *= 10 ** ((SMASH_LUFS - short_term(out, sr)) / 20)
    out = soft_limit(out, 0.9)
    path = os.path.join(SFX, "office_window_smash.ogg")
    write(path, out, sr)
    report(os.path.basename(path), out, sr)


def circular(sos, x):
    """A filter run round a loop: the loop's tail is fed in first, so the head starts where the tail ends."""
    k = min(len(x), 48000)
    y = signal.sosfilt(sos, np.concatenate([x[-k:], x]))
    return y[k:]


def murmur():
    srcs = [os.path.join(AMB, f"bar_murmur_{i}.ogg") for i in (1, 2)]
    keep = os.path.join(TAKES, "bar")
    os.makedirs(keep, exist_ok=True)
    for s in srcs:
        if os.path.exists(s):
            shutil.move(s, os.path.join(keep, os.path.basename(s)))
    a, sr = load(os.path.join(keep, "bar_murmur_1.ogg"))
    b, _ = load(os.path.join(keep, "bar_murmur_2.ogg"), sr)
    n = min(len(a), len(b))
    if len(a) != len(b):  # both loops, but not the same length: b is stretched to a's (keeps b seamless)
        b = signal.resample(b, n)
        a = a[:n]
    for x in (a, b):
        x /= np.sqrt(np.mean(x**2)) + 1e-9
    x = a + 0.85 * np.roll(b, n // 2)
    x = circular(signal.butter(2, 110, "high", fs=sr, output="sos"), x)
    x = circular(signal.butter(2, 9000, "low", fs=sr, output="sos"), x)
    x *= 10 ** ((MURMUR_LUFS - pl.Meter(sr).integrated_loudness(x)) / 20)
    if np.abs(x).max() > 0.9:
        x = soft_limit(x, 0.95)
    path = os.path.join(AMB, "bar_murmur.ogg")
    write(path, x, sr)
    report(os.path.basename(path), x, sr)


def coat_swish(sr, seed):
    """A heavy coat swung through the air: noise shaped frame by frame (a band that rises and falls with the swing's
    speed), a cloth flutter on its amplitude, a few fabric ticks. For when EzAudio's dive takes are steady noise."""
    rng = np.random.default_rng(seed)
    dur = rng.uniform(0.45, 0.6)
    n = int(sr * dur)
    t = np.arange(n) / sr
    peak = rng.uniform(0.13, 0.2)
    speed = np.where(t < peak, (t / peak) ** 2, np.exp(-(t - peak) / rng.uniform(0.09, 0.14)))
    hop, nfft = 128, 1024
    f, _, Z = signal.stft(rng.standard_normal(n + nfft), fs=sr, nperseg=nfft, noverlap=nfft - hop)
    tt = np.arange(Z.shape[1]) * hop / sr
    sp = np.interp(tt, t, speed)
    fc = rng.uniform(170, 240) + rng.uniform(380, 650) * sp  # faster = brighter
    lf = np.log2(np.maximum(f, 20))[:, None]
    shape = np.exp(-0.5 * ((lf - np.log2(fc)[None, :]) / 1.1) ** 2) / np.maximum(f, 20)[:, None] ** 0.35
    _, y = signal.istft(Z * shape, fs=sr, nperseg=nfft, noverlap=nfft - hop)
    y = y[:n]
    fl = rng.uniform(16, 28)  # the coat's tail flapping
    flutter = 1 + 0.45 * np.abs(np.sin(2 * np.pi * fl * t + rng.uniform(0, 6))) * np.clip(speed * 1.5, 0, 1)
    y = y * speed * flutter
    tick = signal.sosfilt(signal.butter(2, [1800, 5000], "band", fs=sr, output="sos"), rng.standard_normal(n))
    gate = np.zeros(n)
    for c in rng.uniform(0.05, peak + 0.15, 5):
        i = int(c * sr)
        k = int(sr * rng.uniform(0.006, 0.015))
        gate[i : i + k] += np.hanning(k)[: len(gate[i : i + k])]
    y = y / (np.abs(y).max() + 1e-9) + 0.12 * tick * gate / (np.abs(tick).max() + 1e-9)
    fo = int(0.03 * sr)
    y[-fo:] *= np.linspace(1, 0, fo)
    return y


def dive_synth():
    """dive_whoosh_<n>.ogg made by coat_swish (written over EzAudio's takes)."""
    sr = 48000
    for i in range(1, 5):
        x = coat_swish(sr, 1940 + i)
        x *= 10 ** ((DIVE_LUFS - short_term(x, sr)) / 20)
        x = soft_limit(x, 0.9)
        p = os.path.join(SFX, f"dive_whoosh_{i}.ogg")
        write(p, x, sr)
        report(os.path.basename(p), x, sr)


def dive():
    for i in range(1, 9):
        p = os.path.join(SFX, f"dive_whoosh_{i}.ogg")
        if not os.path.exists(p):
            break
        x, sr = load(p)
        x *= 10 ** ((DIVE_LUFS - short_term(x, sr)) / 20)
        x = soft_limit(x, 0.9)
        write(p, x, sr)
        report(os.path.basename(p), x, sr)


if __name__ == "__main__":
    todo = sys.argv[1:] or ["office", "murmur", "dive"]
    for t in todo:
        globals()[t]()
