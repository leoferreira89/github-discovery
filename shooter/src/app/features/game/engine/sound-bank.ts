/**
 * The game's sounds (specs 0011, 0012): voices, foley, gunfire of the Eye's men, and the looping beds under the
 * street. Files are fetched the first time they are asked for (a missing one is remembered and stays silent).
 * Sounds placed in the world are panned and faded from the listener (the camera). Silent without an AudioContext
 * (tests).
 */
export interface Listener {
  x: number;
  z: number;
  /** The camera's right vector on the ground. */
  rightX: number;
  rightZ: number;
}

interface Bed {
  gain: GainNode;
  src: AudioBufferSourceNode | null;
  target: number;
}

export class SoundBank {
  private readonly ctx: AudioContext | null;
  private readonly out: GainNode | null;
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();
  /** One sound per channel: a new line on a voice channel cuts the one before. */
  private readonly channels = new Map<string, AudioBufferSourceNode>();
  private readonly beds = new Map<string, Bed>();
  /** The jukebox's song (spec 0025): one at a time, its level and muffling set every frame by where Thomas is. */
  private songNodes: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private listener: Listener = { x: 0, z: 0, rightX: 1, rightZ: 0 };
  /** Every new sound's speed: slow motion plays them slower and deeper (spec 0013). */
  rate = 1;

  constructor() {
    this.ctx = typeof AudioContext === 'undefined' ? null : new AudioContext();
    this.out = this.ctx ? this.ctx.createGain() : null;
    this.out?.connect((this.ctx as AudioContext).destination);
  }

  resume(): void {
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
  }

  preload(urls: readonly string[]): void {
    for (const u of urls) void this.get(u);
  }

  setListener(l: Listener): void {
    this.listener = l;
  }

  /** Plays `url` at `volume`, panned −1..1, pitched ±`jitter`. On a `channel`, it cuts what that channel was playing. */
  play(url: string, volume = 1, pan = 0, jitter = 0.04, channel?: string, onEnded?: () => void): void {
    const ctx = this.ctx;
    // No sound to wait for: whatever follows it happens now.
    if (!ctx || !this.out || volume <= 0.001) return onEnded?.();
    if (channel) this.stop(channel);
    void this.get(url).then((buffer) => {
      if (!buffer || ctx.state === 'closed') return onEnded?.();
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = (1 + (Math.random() * 2 - 1) * jitter) * this.rate;
      const gain = ctx.createGain();
      gain.gain.value = volume;
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      src.connect(gain).connect(panner).connect(this.out as GainNode);
      if (channel) {
        this.stop(channel);
        this.channels.set(channel, src);
      }
      src.onended = () => {
        if (channel && this.channels.get(channel) === src) this.channels.delete(channel);
        onEnded?.();
      };
      src.start();
    });
  }

  /** Thomas's whistle (spec 0023): two quick rising notes, made on the spot (no file). */
  whistle(volume = 0.32): void {
    const ctx = this.ctx;
    if (!ctx || !this.out) return;
    const t0 = ctx.currentTime + 0.02;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t0);
    // Fweet ... fweeeoo.
    const notes: [number, number, number, number][] = [
      [0, 0.16, 1700, 2500],
      [0.24, 0.5, 1900, 2900],
    ];
    for (const [a, b, f0, f1] of notes) {
      osc.frequency.setValueAtTime(f0, t0 + a);
      osc.frequency.exponentialRampToValueAtTime(f1, t0 + a + (b - a) * 0.55);
      osc.frequency.exponentialRampToValueAtTime(f1 * 0.82, t0 + b);
      gain.gain.setValueAtTime(0, t0 + a);
      gain.gain.linearRampToValueAtTime(volume, t0 + a + 0.03);
      gain.gain.setValueAtTime(volume * 0.9, t0 + b - 0.05);
      gain.gain.linearRampToValueAtTime(0, t0 + b);
    }
    // A little breath and wobble, so it doesn't sound like a tone generator.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 7;
    const depth = ctx.createGain();
    depth.gain.value = 35;
    lfo.connect(depth).connect(osc.frequency);
    osc.connect(gain).connect(this.out);
    osc.start(t0);
    lfo.start(t0);
    osc.stop(t0 + 0.55);
    lfo.stop(t0 + 0.55);
  }

  /** Plays `url` from a point in the world: quieter with distance (silent past `range` metres), panned to its side. */
  playAt(url: string, x: number, z: number, volume = 1, range = 40, jitter = 0.05): void {
    const l = this.listener;
    const dx = x - l.x;
    const dz = z - l.z;
    const d = Math.hypot(dx, dz);
    if (d >= range) return;
    const fall = 1 - d / range;
    const pan = d > 0.5 ? ((dx * l.rightX + dz * l.rightZ) / d) * 0.75 : 0;
    this.play(url, volume * fall * fall, pan, jitter);
  }

  stop(channel: string): void {
    const src = this.channels.get(channel);
    if (!src) return;
    this.channels.delete(channel);
    try {
      src.stop();
    } catch {
      // already ended
    }
  }

  /** Starts a song (cutting the one before); `onEnded` when it has played through. Silent until `songLevel`. */
  song(url: string, onEnded?: () => void): void {
    const ctx = this.ctx;
    this.stopSong();
    if (!ctx || !this.out) return onEnded?.();
    void this.get(url).then((buffer) => {
      if (!buffer || ctx.state === 'closed') return onEnded?.();
      this.stopSong();
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 20000;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.out as GainNode);
      const nodes = { src, gain, filter };
      src.onended = () => {
        if (this.songNodes !== nodes) return;
        this.songNodes = null;
        onEnded?.();
      };
      this.songNodes = nodes;
      src.start();
    });
  }

  /** The song's level, and how muffled it is (a low-pass at `cutoff` Hz: through a wall, a few hundred). */
  songLevel(volume: number, cutoff = 20000): void {
    const n = this.songNodes;
    if (!n || !this.ctx) return;
    n.gain.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.15);
    n.filter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.15);
  }

  stopSong(): void {
    const n = this.songNodes;
    if (!n) return;
    this.songNodes = null;
    try {
      n.src.stop();
    } catch {
      // already ended
    }
  }

  /** A looping bed, faded toward `volume` (0 to silence it; it keeps its place in the loop). */
  bed(url: string, volume: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.out) return;
    let b = this.beds.get(url);
    if (!b) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(this.out);
      const bed: Bed = { gain, src: null, target: volume };
      b = bed;
      this.beds.set(url, bed);
      void this.get(url).then((buffer) => {
        if (!buffer || ctx.state === 'closed') return;
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        src.connect(gain);
        // Start each bed somewhere in its loop, so two of them never line up.
        src.start(0, Math.random() * buffer.duration);
        bed.src = src;
      });
    }
    if (Math.abs(b.target - volume) < 0.002) return;
    b.target = volume;
    b.gain.gain.setTargetAtTime(volume, ctx.currentTime, 0.35);
  }

  dispose(): void {
    void this.ctx?.close();
  }

  private get(url: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(url);
    if (!p) {
      const ctx = this.ctx;
      p = ctx
        ? fetch(url)
            .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
            .then((data) => ctx.decodeAudioData(data))
            .catch(() => null)
        : Promise.resolve(null);
      this.buffers.set(url, p);
    }
    return p;
  }
}

/** A line's file name in VESPER's voice set: `vo_<cast>_<words>`, the words lower-cased, apostrophes dropped. */
export function voiceSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}
