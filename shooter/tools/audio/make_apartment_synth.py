"""The apartment's sounds that are better made than generated (spec 0037 §5), into public/audio/sfx/apartment/:

  machine_beep.ogg  the answering machine's tone: 1 kHz, 0.45 s, through its little speaker
  ring.ogg          the ringing heard in the receiver (the North American ringback, 440 + 480 Hz): 2 s on, 2 s off
  tape_hiss.ogg     the machine's tape running under the messages: hiss, a faint motor hum (loops seamlessly)
  radio_loop.ogg    a neighbour's radio through the wall: a jukebox song (music/juke_*.ogg) through a radio's band,
                    then the wall (loops seamlessly)
  steps_rain.ogg    over the fade to Delancey: a man walking, wet steps (sfx/street_wet_step_*) on the street's rain
  tv_on.ogg         a 1949 television switched on (spec 0037 §1b): the knob's clunk, the tube warming (a rising whine
                    and the mains hum coming up), about 1.5 s
  tv_hum.ogg        the set left on: its hum, the line whistle, a breath of static (loops seamlessly, quiet)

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


def write(name, x, sr=SR):
    os.makedirs(OUT, exist_ok=True)
    x = np.asarray(x, dtype=np.float32)
    # In small blocks: libsndfile crashes writing a long Vorbis clip in one go (VESPER's common.write_ogg).
    with sf.SoundFile(os.path.join(OUT, name), "w", samplerate=sr, channels=1, format="OGG", subtype="VORBIS") as f:
        for i in range(0, len(x), 4096):
            f.write(x[i : i + 4096])
    print(f"{name}: {len(x) / sr:.2f}s rms {20 * np.log10(np.sqrt(np.mean(x**2)) + 1e-9):.1f} dB", flush=True)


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


TV_SR = 44100  # for the tube's line whistle (15.75 kHz), above what 24 kHz can hold


def tv_tone(n, sr, rng, warm):
    """The set's own sound: mains hum (60 Hz and its odd harmonics), the 15,750 Hz line whistle, a little static.
    `warm` (0..1 per sample) brings it up as the tube warms."""
    t = np.arange(n) / sr
    hum = np.sin(2 * np.pi * 60 * t) + 0.5 * np.sin(2 * np.pi * 180 * t) + 0.25 * np.sin(2 * np.pi * 300 * t)
    whistle = np.sin(2 * np.pi * 15750 * t)
    static = signal.sosfilt(signal.butter(2, [2000, 9000], btype="bandpass", fs=sr, output="sos"), rng.standard_normal(n))
    static = static / (np.sqrt(np.mean(static**2)) + 1e-9)
    return warm * (0.05 * hum + 0.012 * whistle + 0.012 * static)


def tv_on():
    sr = TV_SR
    rng = np.random.default_rng(21)
    n = int(sr * 1.6)
    t = np.arange(n) / sr
    x = np.zeros(n)
    # The knob: a heavy click, a low thump of the chassis.
    k = int(sr * 0.06)
    click = rng.standard_normal(k) * np.exp(-np.linspace(0, 9, k))
    click = signal.sosfilt(signal.butter(2, [700, 5000], btype="bandpass", fs=sr, output="sos"), click)
    thump = np.sin(2 * np.pi * 85 * t[:k]) * np.exp(-np.linspace(0, 6, k))
    x[:k] += 0.5 * click / (np.max(np.abs(click)) + 1e-9) + 0.35 * thump
    # The tube warming: a faint whine sliding up, the hum and whistle rising to their running level.
    warm = np.clip((t - 0.08) / 1.1, 0, 1) ** 1.5
    f = 300 + 900 * np.clip((t - 0.08) / 1.2, 0, 1)
    whine = np.sin(2 * np.pi * np.cumsum(f) / sr) * 0.015 * np.sin(np.pi * np.clip((t - 0.08) / 1.4, 0, 1))
    x += tv_tone(n, sr, rng, warm) + whine
    x[-int(sr * 0.1):] *= np.linspace(1, 0.8, int(sr * 0.1))  # it runs on into tv_hum
    return rms_to(x, -26, 0.8)


def tv_hum():
    sr = TV_SR
    rng = np.random.default_rng(22)
    n = int(sr * 7.0)
    x = tv_tone(n, sr, rng, np.ones(n))
    # Loop: an equal-power cross-fade of tail into head (the 60 Hz parts line up at whole seconds anyway).
    m = sr
    head, body = x[:m], x[m:].copy()
    tt = np.linspace(0, np.pi / 2, m)
    body[-m:] = body[-m:] * np.cos(tt) + head * np.sin(tt)
    # As loud as tv_on.ogg ends, so at the same volume the one runs on into the other.
    return rms_to(body, -26.5, 0.9)


if __name__ == "__main__":
    write("machine_beep.ogg", beep())
    write("ring.ogg", ring())
    write("tape_hiss.ogg", tape_hiss())
    write("radio_loop.ogg", radio_loop())
    write("steps_rain.ogg", steps_rain())
    write("tv_on.ogg", tv_on(), TV_SR)
    write("tv_hum.ogg", tv_hum(), TV_SR)
