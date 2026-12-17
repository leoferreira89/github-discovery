"""The apartment's sounds that are better made than generated (spec 0037 §5), into public/audio/sfx/apartment/:

  machine_beep.ogg  the answering machine's tone: 1 kHz, 0.45 s, through its little speaker
  ring.ogg          the ringing heard in the receiver (the North American ringback, 440 + 480 Hz): 2 s on, 2 s off
  tape_hiss.ogg     the machine's tape running under the messages: hiss, a faint motor hum (loops seamlessly)
  radio_loop.ogg    a neighbour's radio through the wall: a jukebox song (music/juke_*.ogg) through a radio's band,
                    then the wall (loops seamlessly)
  steps_rain.ogg    over the fade to Delancey: a man walking, wet steps (sfx/street_wet_step_*) on the street's rain

No GPU. Run with any Python that has numpy, scipy and soundfile:
    C:\\Users\\leo-msi-a16\\ai_audio\\venv_sfx\\Scripts\\python.exe tools/audio/make_apartment_synth.py
"""
import os

import numpy as np
import soundfile as sf
from scipy import signal

HERE = os.path.dirname(os.path.abspath(__file__))
PUB = os.path.abspath(os.path.join(HERE, "..", "..", "public", "audio"))
OUT = os.path.join(PUB, "sfx", "apartment")
SR = 24000


def sos(kind, f, order=4):
    return signal.butter(order, f, btype=kind, fs=SR, output="sos")


def fade(x, a=0.005, b=0.02):
    x = x.copy()
    na, nb = int(SR * a), int(SR * b)
    x[:na] *= np.linspace(0, 1, na)
    x[-nb:] *= np.linspace(1, 0, nb)
    return x


def rms_to(x, db, peak=0.9):
    g = min(10 ** (db / 20) / (np.sqrt(np.mean(x**2)) + 1e-9), peak / (np.max(np.abs(x)) + 1e-9))
    return x * g


def load(path):
    x, sr = sf.read(path)
    x = x.mean(1) if x.ndim > 1 else x
    if sr != SR:
        x = signal.resample_poly(x, SR, sr)
    return x


def loop_xfade(x, secs=1.0):
    n = int(SR * secs)
    head, body = x[:n], x[n:].copy()
    t = np.linspace(0, np.pi / 2, n)
    body[-n:] = body[-n:] * np.cos(t) + head * np.sin(t)
    return body


def write(name, x):
    os.makedirs(OUT, exist_ok=True)
    x = np.asarray(x, dtype=np.float32)
    # In small blocks: libsndfile crashes writing a long Vorbis clip in one go (VESPER's common.write_ogg).
    with sf.SoundFile(os.path.join(OUT, name), "w", samplerate=SR, channels=1, format="OGG", subtype="VORBIS") as f:
        for i in range(0, len(x), 4096):
            f.write(x[i : i + 4096])
    print(f"{name}: {len(x) / SR:.2f}s rms {20 * np.log10(np.sqrt(np.mean(x**2)) + 1e-9):.1f} dB", flush=True)


def speaker(x):
    """A small plastic speaker: no lows, no highs, a little edge."""
    x = signal.sosfilt(sos("bandpass", [350, 3500]), x)
    return np.tanh(2.0 * x) / np.tanh(2.0)


def beep():
    t = np.arange(int(SR * 0.45)) / SR
    x = np.sin(2 * np.pi * 1000 * t) + 0.15 * np.sin(2 * np.pi * 2000 * t)
    return rms_to(fade(speaker(x * 0.6), 0.008, 0.03), -16, 0.8)


def ring():
    """Ringback, heard down the line: a far, narrow, slightly unsteady tone."""
    rng = np.random.default_rng(7)
    t = np.arange(int(SR * 2.0)) / SR
    tone = np.sin(2 * np.pi * 440 * t) + np.sin(2 * np.pi * 480 * t)
    tone *= 1 + 0.04 * np.sin(2 * np.pi * 3.1 * t)
    on = fade(tone * 0.4, 0.02, 0.04)
    x = np.concatenate([on, np.zeros(int(SR * 2.0))])
    line = signal.sosfilt(sos("highpass", 300, 2), rng.standard_normal(len(x))) * 0.004
    x = signal.sosfilt(sos("bandpass", [300, 3000], 6), x + line)
    return rms_to(x, -26, 0.6)


def tape_hiss():
    rng = np.random.default_rng(3)
    n = int(SR * 9.0)
    t = np.arange(n) / SR
    h = signal.sosfilt(sos("highpass", 1800, 2), rng.standard_normal(n))
    h = h / np.sqrt(np.mean(h**2)) * 0.1
    motor = 0.02 * np.sin(2 * np.pi * 50 * t) + 0.01 * np.sin(2 * np.pi * 100 * t + 1.0)
    flutter = 1 + 0.08 * np.sin(2 * np.pi * 0.7 * t)
    x = speaker(h * flutter + motor)
    return rms_to(loop_xfade(x, 1.0), -30, 0.5)


def radio_loop():
    """Through the wall: the song through a 1940s set (narrow, squashed), then the wall (only the lows get through)."""
    src = os.path.join(PUB, "music", "juke_neon_and_rain.ogg")
    x = load(src)
    a = int(SR * 30)
    x = x[a : a + int(SR * 25)]
    x = signal.sosfilt(sos("bandpass", [220, 4000]), x)
    x = np.tanh(2.2 * x / (np.max(np.abs(x)) + 1e-9)) / np.tanh(2.2)
    x = signal.sosfilt(sos("lowpass", 480, 4), x)
    return rms_to(loop_xfade(x, 1.5), -28, 0.6)


def steps_rain():
    """About 2.4 s: six wet steps, a little uneven, over the rain, faded in and out."""
    rain = load(os.path.join(PUB, "amb", "street_rain_pavement.ogg"))[: int(SR * 2.4)]
    rain = rms_to(rain, -30)
    steps = [load(os.path.join(PUB, "sfx", f"street_wet_step_{i}.ogg")) for i in range(1, 5)]
    x = rain.copy()
    rng = np.random.default_rng(11)
    at = 0.12
    for k in range(6):
        s = rms_to(steps[k % len(steps)], -22 - rng.uniform(0, 3), 0.8)
        i = int(SR * at)
        n = min(len(s), len(x) - i)
        if n > 0:
            x[i : i + n] += s[:n]
        at += 0.38 + rng.uniform(-0.03, 0.03)
    return rms_to(fade(x, 0.3, 0.5), -22, 0.9)


if __name__ == "__main__":
    write("machine_beep.ogg", beep())
    write("ring.ogg", ring())
    write("tape_hiss.ogg", tape_hiss())
    write("radio_loop.ogg", radio_loop())
    write("steps_rain.ogg", steps_rain())
