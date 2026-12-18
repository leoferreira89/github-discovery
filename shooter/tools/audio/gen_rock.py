"""
A thrown rock landing (2026-12-18): stone on wet stone, a hard first knock and a bounce or two after it, rolling off.
Synthesised, no model and no download: each knock is a click of filtered noise with two short ringing modes under it.

    python -I tools/audio/gen_rock.py      # writes public/audio/sfx/rock_1..4.ogg
"""
import os
import sys

import numpy as np
import soundfile as sf

SR = 44100
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "audio", "sfx")


def bandpass(x, lo, hi):
    """A brick-wall band in the spectrum: plenty for a click this short."""
    f = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(len(x), 1 / SR)
    f[(freqs < lo) | (freqs > hi)] = 0
    return np.fft.irfft(f, len(x))


def knock(rng, amp, bright):
    n = int(0.12 * SR)
    t = np.arange(n) / SR
    click = bandpass(rng.standard_normal(n), 1800 * bright, 7500) * np.exp(-t * 260)
    modes = sum(
        np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t * d) * a
        for f, d, a in ((rng.uniform(1900, 3100) * bright, 95, 0.35), (rng.uniform(3600, 5200), 140, 0.2))
    )
    thud = np.sin(2 * np.pi * rng.uniform(140, 210) * t) * np.exp(-t * 70) * 0.25
    s = click / (np.abs(click).max() + 1e-9) + modes + thud
    return amp * s


def rock(seed):
    rng = np.random.default_rng(seed)
    out = np.zeros(int(0.9 * SR))
    at, amp, bright = 0.01, 1.0, 1.0
    for _ in range(rng.integers(3, 5)):
        k = knock(rng, amp, bright)
        i = int(at * SR)
        out[i:i + len(k)] += k[: len(out) - i]
        at += rng.uniform(0.07, 0.16) * amp + 0.03
        amp *= rng.uniform(0.35, 0.55)
        bright *= 0.92
    # A little grit as it rolls to a stop.
    n = int(0.25 * SR)
    t = np.arange(n) / SR
    grit = bandpass(rng.standard_normal(n), 2500, 9000) * np.exp(-t * 14) * (rng.random(n) < 0.05) * 0.5
    i = int(at * SR)
    out[i:i + n] += grit[: len(out) - i]
    out /= np.abs(out).max() + 1e-9
    return (out * 0.7).astype(np.float32)


def main():
    os.makedirs(OUT, exist_ok=True)
    for i in range(4):
        path = os.path.join(OUT, f"rock_{i + 1}.ogg")
        sf.write(path, rock(1000 + i * 17), SR, format="OGG", subtype="VORBIS")
        print("wrote", os.path.normpath(path))


if __name__ == "__main__":
    sys.exit(main())
