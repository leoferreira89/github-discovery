"""Eleanor cut off a beat into the word after "don't": the handset grabbed (a scrape and a knock), a held breath of
line, then the receiver slammed down and the machine stopping. Then the answering machine's tape colour."""
import sys, numpy as np, soundfile as sf
from scipy import signal
sys.path.insert(0, r"C:\Users\leo-msi-a16\Documents\RainFall\shooter\tools\audio")
import gen_opening as g

take, cut_s, out = sys.argv[1], float(sys.argv[2]), sys.argv[3]
x, sr = sf.read(take)
if x.ndim > 1: x = x.mean(1)
x = x / (np.max(np.abs(x)) + 1e-9)
n = int(sr * cut_s)
v = x[:n].copy()
v[-int(sr * 0.006):] *= np.linspace(1, 0, int(sr * 0.006))  # cut, not faded
r = np.random.default_rng(17)

def burst(ms, lo, hi, decay, db):
    m = int(sr * ms / 1000)
    b = r.standard_normal(m) * np.exp(-np.linspace(0, decay, m))
    b = signal.sosfilt(signal.butter(2, [lo, hi], "bandpass", fs=sr, output="sos"), b)
    return b / (np.max(np.abs(b)) + 1e-9) * 10 ** (db / 20)

def thump(ms, f, db):
    m = int(sr * ms / 1000)
    t = np.arange(m) / sr
    return np.sin(2 * np.pi * f * t * (1 - 0.3 * t)) * np.exp(-t * 28) * 10 ** (db / 20)

sil = lambda s: np.zeros(int(sr * s))
grab = burst(220, 250, 2500, 3, -2)            # the handset dragged against a hand, a sleeve
grab[: len(thump(160, 90, 0))] += thump(160, 90, 0)  # knocked against the table
scuffle = np.concatenate([sil(0.05), burst(90, 400, 3000, 5, -12), sil(0.12), burst(60, 300, 2000, 6, -16)])
slam = thump(220, 70, 2) + np.pad(burst(40, 800, 4000, 8, -4), (0, int(sr * 0.18)))[: int(sr * 0.22)]
y = np.concatenate([v, grab, scuffle, sil(0.35), slam, sil(0.35)])
y = g.tape(y, sr, 4242, cut=False)
y[-int(sr * 0.25):] *= 0  # the machine stops: no hiss after its click
c = g.click(sr, 4243)
end = len(y) - int(sr * 0.25)
y[end - len(c): end] += c
g.write_ogg(out, y, sr) if out.endswith(".ogg") else sf.write(out, y, sr)
print("wrote", out, round(len(y) / sr, 2))
