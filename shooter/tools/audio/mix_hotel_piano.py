"""Settles the lobby piano's take into the room (2026-12-22): less boom under 130 Hz, the top rolled off, level brought down.

    python tools/audio/mix_hotel_piano.py [take.ogg]      -> public/audio/music/hotel_piano.ogg
"""
import os, sys
import numpy as np, soundfile as sf

HERE = os.path.dirname(os.path.abspath(__file__))
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "takes", "jukebox", "hotel_piano_1.ogg")
out = os.path.join(HERE, "..", "..", "public", "audio", "music", "hotel_piano.ogg")
x, sr = sf.read(src, dtype="float32", always_2d=True)
n = 1 << int(np.ceil(np.log2(len(x))))
X = np.fft.rfft(x, n, axis=0)
f = np.fft.rfftfreq(n, 1 / sr)[:, None]
db = -8 / (1 + (f / 130) ** 2) - 10 * np.log10(1 + (f / 4500) ** 4)
y = np.fft.irfft(X * 10 ** (db / 20), n, axis=0)[: len(x)].astype("float32")
y *= 10 ** (-23 / 20) / np.sqrt((y ** 2).mean())
y = np.tanh(y / 0.8) * 0.8
with sf.SoundFile(out, "w", sr, y.shape[1], format="OGG", subtype="VORBIS", compression_level=0.6) as w:
    for i in range(0, len(y), 48000):
        w.write(y[i:i + 48000])
print("hotel_piano.ogg", f"{len(y) / sr:.1f} s", os.path.getsize(out) // 1024, "KB, peak", abs(y).max())
