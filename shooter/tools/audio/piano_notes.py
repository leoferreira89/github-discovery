"""The lobby pianist's hands (2026-12-22): when the piece's notes are struck and about where on the keyboard, read off the
recording, so his hands move with what is heard (map/rooms/pianist.ts).

    python tools/audio/piano_notes.py <take.ogg> [out.ts]

Without `out` it only prints what it found. Low notes (under middle C) go to the left hand, the rest to the right.
"""
import os, sys
import numpy as np, soundfile as sf

x, sr = sf.read(sys.argv[1], dtype="float32")
m = x.mean(1) if x.ndim > 1 else x
k = sr // 12000
m = m[: len(m) // k * k].reshape(-1, k).mean(1)
sr //= k
n, hop = 2048, 256
idx = np.arange(0, len(m) - n, hop)
win = np.hanning(n).astype("f4")
S = np.stack([np.abs(np.fft.rfft(m[i:i + n] * win)) for i in idx])
fq = np.fft.rfftfreq(n, 1 / sr)
t = (idx + n * 0.5) / sr
hands = []
for lo, hi in ((60, 255), (255, 1400)):
    b = (fq >= lo) & (fq < hi)
    L = np.log1p(S[:, b] * 4)
    flux = np.concatenate([[0], np.maximum(0, L[1:] - L[:-1]).sum(1)])
    flux = np.convolve(flux, np.ones(3) / 3, "same")
    out = []
    for i in range(4, len(flux) - 4):
        a = flux[max(0, i - 35): i + 35]
        if flux[i] == flux[i - 4: i + 5].max() and flux[i] > a.mean() + 1.0 * a.std() and (not out or t[i] - out[-1][0] > 0.2):
            rise = np.maximum(0, S[min(i + 4, len(S) - 1)][b] - S[i - 4][b])
            midi = 69 + 12 * np.log2(fq[b][rise.argmax()] / 440)
            out.append((round(float(t[i]), 2), int(round(midi))))
    hands.append(out)
rms = 20 * np.log10(np.sqrt((m ** 2).mean()) + 1e-9)
low = 20 * np.log10(S[:, (fq > 30) & (fq < 120)].mean() / S[:, (fq > 200) & (fq < 1000)].mean())
print(os.path.basename(sys.argv[1]), f"{len(m) / sr:.1f}s rms {rms:.1f} low/mid {low:.1f} dB, left {len(hands[0])}, right {len(hands[1])}", hands[1][:8], flush=True)
if len(sys.argv) > 2:
    row = lambda h: "\n".join("  " + " ".join(f"[{a}, {p}]," for a, p in h[i:i + 10]) for i in range(0, len(h), 10))
    with open(sys.argv[2], "w", encoding="utf-8", newline="\n") as f:
        f.write("/** When each hand strikes, and the key (MIDI), read off hotel_piano.ogg by tools/audio/piano_notes.py. */\n")
        f.write(f"export const PIECE_SECONDS = {len(m) / sr:.2f};\n")
        for name, h in zip(("LEFT_HAND", "RIGHT_HAND"), hands):
            f.write(f"export const {name}: readonly (readonly [number, number])[] = [\n{row(h)}\n];\n")
