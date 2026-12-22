/**
 * The game's sounds (specs 0011, 0012, 0033): voices, foley, gunfire of the Eye's men, the looping beds under the
 * street, and the street's positional loops (emitters). Files are fetched the first time they are asked for (a
 * missing one is remembered and stays silent). Sounds placed in the world are panned and faded from the listener
 * (the camera). Silent without an AudioContext (tests).
 *
 * The mix (spec 0033 §3): four busses into `out` — amb (beds, emitters, street one-shots), sfx (foley, impacts,
 * dogs), voice (lines) and music (jukebox, jazz, radio). The amb bus has one shared low-pass (indoors, slow motion);
 * far one-shots go through one shared "far" low-pass. amb and music duck under a line and in combat.
 */
export interface Listener {
  x: number;
  z: number;
  /** The camera's right vector on the ground. */
  rightX: number;
  rightZ: number;
}

/** 'foley': Thomas's and the walkers' steps and such, on the sfx bus, but first to go when the cap is full. */
export type Bus = 'amb' | 'sfx' | 'foley' | 'voice' | 'music';

/** At most this many positional loops sound at once (the loudest win). */
export const MAX_LOOPS = 6;
/** At most this many one-shots at once (voice channels don't count), of them at most MAX_AMB_ONESHOTS on amb. */
export const MAX_ONESHOTS = 14;
export const MAX_AMB_ONESHOTS = 5;
/** Metres past its range before a live loop's source is stopped (so it doesn't start and stop at the edge). */
export const LOOP_HYSTERESIS = 4;
/** Under a line, and in combat: amb and music gains, and how fast they move (spec 0033 §3). */
export const DUCK = { amb: 0.55, music: 0.7, attack: 0.12, release: 0.6 } as const;
export const COMBAT = { amb: 0.5, music: 0.6, recover: 4 } as const;
/** The amb bus's low-pass: through the walls, and in slow motion (Hz). */
export const INDOOR_CUTOFF = 700;
export const SLOW_CUTOFF = 1500;
/** Detective mode: lower still. */
export const HUSH_CUTOFF = 700;
const OPEN = 20000;
/** Beds at 0 this long have their source stopped (s). */
const BED_STOP_AFTER = 2;

/** `playAt`'s falloff: full at the source, silent at `range`. */
export function falloff(d: number, range: number): number {
  if (d >= range) return 0;
  const f = 1 - d / range;
  return f * f;
}

/** One positional loop, as the culling sees it. */
export interface LoopState {
  /** Metres from the listener. */
  d: number;
  range: number;
  /** Its level before distance (0 = off). */
  level: number;
  /** It has a source now. */
  live: boolean;
}

/**
 * Which loops get a source (`out[i]`): in range (out to range + LOOP_HYSTERESIS once live), level above 0, and of
 * those the `max` loudest. A live loop wins a tie, so two equal ones don't swap every frame. No allocation.
 */
export function cullLoops(loops: readonly LoopState[], max: number, out: boolean[]): void {
  out.length = loops.length;
  for (let i = 0; i < loops.length; i++) out[i] = false;
  for (let k = 0; k < max; k++) {
    let best = -1;
    let bestA = -1;
    for (let i = 0; i < loops.length; i++) {
      const l = loops[i];
      if (out[i] || l.level <= 0.001 || l.d >= l.range + (l.live ? LOOP_HYSTERESIS : 0)) continue;
      const a = l.level * falloff(l.d, l.range) + (l.live ? 0.002 : 0);
      if (a > bestA) {
        bestA = a;
        best = i;
      }
    }
    if (best < 0) return;
    out[best] = true;
  }
}

/** A one-shot the cap is counting: `evict` is set when the cap takes its place for a sound that matters more. */
export interface CapSlot {
  bus: Bus;
  volume: number;
  /** Ambience or foley: may be dropped, or cut for a combat sound. */
  low: boolean;
  evicted: boolean;
  /** Stops it, once it has started. */
  stop: (() => void) | null;
}

/**
 * The one-shot cap. Ambience (amb) and foley past it are dropped. Every other one-shot (gunshots, impacts, barks:
 * the fight) is never dropped: it takes the place of the quietest ambience or foley playing, or goes over the cap
 * if there is none.
 */
export class VoiceCap {
  private readonly slots = new Set<CapSlot>();
  private ambCount = 0;

  constructor(
    readonly max = MAX_ONESHOTS,
    readonly maxAmb = MAX_AMB_ONESHOTS,
  ) {}

  get total(): number {
    return this.slots.size;
  }

  get amb(): number {
    return this.ambCount;
  }

  /** A slot for a sound on `bus` at `volume`, counted until `release`; or null: drop it. */
  admit(bus: Bus, volume = 1): CapSlot | null {
    const low = bus === 'amb' || bus === 'foley';
    if (low && (this.slots.size >= this.max || (bus === 'amb' && this.ambCount >= this.maxAmb))) return null;
    if (!low && this.slots.size >= this.max) {
      let quiet: CapSlot | null = null;
      for (const s of this.slots) if (s.low && (!quiet || s.volume < quiet.volume)) quiet = s;
      if (quiet) {
        quiet.evicted = true;
        quiet.stop?.();
        this.release(quiet);
      }
    }
    const slot: CapSlot = { bus, volume, low, evicted: false, stop: null };
    this.slots.add(slot);
    if (bus === 'amb') this.ambCount++;
    return slot;
  }

  release(slot: CapSlot): void {
    if (!this.slots.delete(slot)) return;
    if (slot.bus === 'amb') this.ambCount--;
  }
}

/** amb's and music's gains under lines and in combat: the lower of the two wins. */
export class Mix {
  private duckUntil = -Infinity;
  private combat = false;
  private quietAt = -Infinity;
  private readonly last = { amb: 1, music: 1 };

  /** A line is being said, `seconds` long from `now`. */
  duck(now: number, seconds: number): void {
    this.duckUntil = Math.max(this.duckUntil, now + seconds);
  }

  setCombat(on: boolean, now: number): void {
    if (this.combat && !on) this.quietAt = now;
    this.combat = on;
  }

  /** The gain `bus` should go to and the time constant to get there, or null if it is already there. */
  next(bus: 'amb' | 'music', now: number): { gain: number; tau: number } | null {
    const gain = Math.min(now < this.duckUntil ? DUCK[bus] : 1, this.combat ? COMBAT[bus] : 1);
    const was = this.last[bus];
    if (Math.abs(gain - was) < 0.001) return null;
    this.last[bus] = gain;
    // Down fast (the attack); up slowly: over 4 s after a fight, 0.6 s after a line.
    const tau = gain < was ? DUCK.attack / 3 : now - this.quietAt < COMBAT.recover ? COMBAT.recover / 3 : DUCK.release / 3;
    return { gain, tau };
  }
}

interface Bed {
  gain: GainNode;
  src: AudioBufferSourceNode | null;
  target: number;
  rate: number;
  /** When the target last went to 0. */
  zeroAt: number;
  /** The context's time at which its loop would have been at 0. */
  from: number;
}

export interface EmitterOpts {
  volume: number;
  range: number;
  /** Default amb. */
  bus?: Bus;
  rate?: number;
  filter?: { type: BiquadFilterType; freq: number; q?: number };
  /** Instead of one looping file: these, one after another, round and round (the jazz club, the radio). */
  playlist?: readonly string[];
}

/** A positional loop (spec 0033 §2b): moved and turned up or down by its owner; the bank starts and stops it. */
export interface Emitter {
  setPos(x: number, z: number): void;
  /** × its volume; 0 stops it. */
  setLevel(v: number): void;
  setRate(r: number): void;
  setFilter(freq: number): void;
  /** The file it plays now. */
  readonly url: string;
  /** A playlist's next file. */
  next(): void;
}

interface Live {
  src: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
  filter: BiquadFilterNode | null;
  lastGain: number;
  lastPan: number;
}

class Loop implements Emitter, LoopState {
  x = 0;
  z = 0;
  /** Its owner's level (setLevel); `level` is that × its volume, for the culling. */
  user = 1;
  level = 0;
  d = Infinity;
  live = false;
  nodes: Live | null = null;
  rate: number;
  freq: number;
  idx = 0;
  /** A playlist moving on starts its next song from the top. */
  fromStart = false;
  readonly range: number;

  constructor(
    readonly urls: readonly string[],
    readonly opts: EmitterOpts,
  ) {
    this.range = opts.range;
    this.rate = opts.rate ?? 1;
    this.freq = opts.filter?.freq ?? OPEN;
  }

  get url(): string {
    return this.urls[this.idx];
  }

  setPos(x: number, z: number): void {
    this.x = x;
    this.z = z;
  }

  setLevel(v: number): void {
    this.user = v;
  }

  setRate(r: number): void {
    if (Math.abs(r - this.rate) < 0.01) return;
    this.rate = r;
    if (this.nodes) this.nodes.src.playbackRate.value = r;
  }

  setFilter(freq: number): void {
    if (Math.abs(freq - this.freq) < 20) return;
    this.freq = freq;
    if (this.nodes?.filter) this.nodes.filter.frequency.value = freq;
  }

  next(): void {
    this.idx = (this.idx + 1) % this.urls.length;
    this.fromStart = true;
  }
}

/** A placed sound following its source (`SoundBank.playAt`'s `follow`). */
interface Follower {
  gain: GainNode;
  panner: StereoPannerNode;
  at: { readonly x: number; readonly z: number };
  volume: number;
  range: number;
}

export class SoundBank {
  private readonly ctx: AudioContext | null;
  private readonly out: GainNode | null;
  private readonly busses: Record<Bus, GainNode> | null = null;
  /** A quarter second of white noise, made the first time a bullet goes by (whizz). */
  private noise: AudioBuffer | null = null;
  /** The amb bus's one low-pass (indoors, slow motion), and the shared far low-pass into amb. */
  private readonly ambFilter: BiquadFilterNode | null = null;
  private readonly far: BiquadFilterNode | null = null;
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();
  /** What has loaded: a buffer, or null for a file that isn't there. */
  private readonly loaded = new Map<string, AudioBuffer | null>();
  /** One sound per channel: a new line on a voice channel cuts the one before. */
  private readonly channels = new Map<string, AudioBufferSourceNode>();
  private readonly beds = new Map<string, Bed>();
  private readonly loops = new Map<string, Loop>();
  private readonly loopList: Loop[] = [];
  private readonly keep: boolean[] = [];
  private readonly cap = new VoiceCap();
  private readonly mix = new Mix();
  private indoor = false;
  private slow = false;
  private hush = false;
  /** The jukebox's song (spec 0025): one at a time, its level and muffling set every frame by where Thomas is. */
  private songNodes: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private listener: Listener = { x: 0, z: 0, rightX: 1, rightZ: 0 };
  /** Placed sounds that follow a moving source (a passer-by talking as they walk): re-aimed every few frames. */
  private readonly followers = new Set<Follower>();
  private followTick = 0;
  /** Every new sound's speed: slow motion plays them slower and deeper (spec 0013). */
  rate = 1;

  constructor() {
    this.ctx = typeof AudioContext === 'undefined' ? null : new AudioContext();
    const ctx = this.ctx;
    if (!ctx) {
      this.out = null;
      return;
    }
    this.out = ctx.createGain();
    this.out.connect(ctx.destination);
    const bus = () => ctx.createGain();
    const sfx = bus();
    this.busses = { amb: bus(), sfx, foley: sfx, voice: bus(), music: bus() };
    this.ambFilter = ctx.createBiquadFilter();
    this.ambFilter.type = 'lowpass';
    this.ambFilter.frequency.value = OPEN;
    this.busses.amb.connect(this.ambFilter).connect(this.out);
    for (const b of ['sfx', 'voice', 'music'] as const) this.busses[b].connect(this.out);
    this.far = ctx.createBiquadFilter();
    this.far.type = 'lowpass';
    this.far.frequency.value = 2500;
    this.far.connect(this.busses.amb);
  }

  resume(): void {
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
  }

  preload(urls: readonly string[]): void {
    for (const u of urls) void this.get(u);
  }

  /** Sounds asked for, and how many have arrived (or turned out missing): the loading screen waits on them. */
  loadCounts(): { done: number; total: number } {
    return { done: this.loaded.size, total: this.buffers.size };
  }

  /** Has `url` loaded (true), turned out missing (false), or not yet (null)? Asking starts the fetch. */
  available(url: string): boolean | null {
    void this.get(url);
    const b = this.loaded.get(url);
    return b === undefined ? null : !!b;
  }

  /** Once a frame: where the camera is; the loops, their culling and the mix follow it. */
  setListener(l: Listener): void {
    this.listener = l;
    this.updateEmitters();
    // Every 4th frame is plenty: the level and pan glide there (40 ms), so nobody hears the steps.
    if (this.followers.size && ++this.followTick % 4 === 0) this.updateFollowers();
    this.updateMix();
  }

  /** Lines duck amb and music for `seconds` (spec 0033 §3). Voice-bus sounds do this by themselves. */
  duck(seconds: number): void {
    if (this.ctx) this.mix.duck(this.ctx.currentTime, seconds);
  }

  /** Indoors: amb through the walls (a 700 Hz low-pass). */
  setIndoor(on: boolean): void {
    if (on === this.indoor) return;
    this.indoor = on;
    this.setAmbCutoff();
  }

  /** Detective mode (spec 0052): he is listening to his own head; the street drops away. */
  setHush(on: boolean): void {
    if (on === this.hush) return;
    this.hush = on;
    this.setAmbCutoff();
  }

  /** Slow motion: amb dulled to 1.5 kHz. */
  setSlow(on: boolean): void {
    if (on === this.slow) return;
    this.slow = on;
    this.setAmbCutoff();
  }

  /** A fight on (or a shot fired lately): amb and music down, recovering over 4 s after. */
  setCombat(on: boolean): void {
    if (this.ctx) this.mix.setCombat(on, this.ctx.currentTime);
  }

  /**
   * Plays `url` at `volume`, panned −1..1, pitched ±`jitter` (× `pitch`). On a `channel` it cuts what that channel was
   * playing, and goes on the voice bus unless told otherwise; otherwise it counts against the one-shot cap.
   */
  play(
    url: string,
    volume = 1,
    pan = 0,
    jitter = 0.04,
    channel?: string,
    onEnded?: () => void,
    bus?: Bus,
    pitch = 1,
    far = false,
    onStart?: (gain: GainNode, panner: StereoPannerNode, src: AudioBufferSourceNode) => void,
  ): void {
    const ctx = this.ctx;
    // No sound to wait for: whatever follows it happens now.
    if (!ctx || !this.out || !this.busses || volume <= 0.001) return onEnded?.();
    const to: Bus = bus ?? (channel ? 'voice' : 'sfx');
    // Voice channels aren't capped; everything else is (and a fight's sounds always get in).
    const slot = channel ? null : this.cap.admit(to, volume);
    if (!channel && !slot) return onEnded?.();
    if (channel) this.stop(channel);
    void this.get(url).then((buffer) => {
      if (!buffer || ctx.state === 'closed' || slot?.evicted) {
        if (slot) this.cap.release(slot);
        return onEnded?.();
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = (1 + (Math.random() * 2 - 1) * jitter) * this.rate * pitch;
      const gain = ctx.createGain();
      gain.gain.value = volume;
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      const dest = far && this.far && to !== 'voice' && to !== 'music' ? this.far : (this.busses as Record<Bus, GainNode>)[to];
      src.connect(gain).connect(panner).connect(dest);
      if (channel) {
        this.stop(channel);
        this.channels.set(channel, src);
      }
      src.onended = () => {
        if (slot) this.cap.release(slot);
        if (channel && this.channels.get(channel) === src) this.channels.delete(channel);
        onEnded?.();
      };
      src.start();
      onStart?.(gain, panner, src);
      if (slot) {
        // Cut for a fight's sound: a quick fade, not a click.
        slot.stop = () => {
          gain.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
          try {
            src.stop(ctx.currentTime + 0.08);
          } catch {
            // already ended
          }
        };
      }
      if (to === 'voice') this.mix.duck(ctx.currentTime, buffer.duration / src.playbackRate.value);
    });
  }

  /**
   * The city's dawn tone (spec 0043): one long low note from everywhere at once, a fifth laid over it, slow to come and
   * slow to go. Made on the spot (no file), on the ambience bus.
   */
  dawnTone(volume = 0.22, seconds = 9): void {
    const ctx = this.ctx;
    if (!ctx || !this.busses) return;
    const t0 = ctx.currentTime + 0.05;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 1.8);
    gain.gain.setValueAtTime(volume, t0 + seconds - 3);
    gain.gain.linearRampToValueAtTime(0, t0 + seconds);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.connect(gain).connect(this.busses.amb);
    for (const [freq, level, type] of [
      [146.8, 1, 'sawtooth'],
      [220.2, 0.55, 'triangle'],
      [293.2, 0.25, 'sine'],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = level * 0.5;
      osc.connect(g).connect(filter);
      osc.start(t0);
      osc.stop(t0 + seconds + 0.1);
    }
  }

  /**
   * A bullet going past his ear (spec 0044): a short band of noise falling in pitch, made on the spot. `pan` is which
   * side it passed (-1 left .. 1 right).
   */
  whizz(pan = 0, volume = 0.4): void {
    const ctx = this.ctx;
    if (!ctx || !this.busses || volume <= 0) return;
    const seconds = 0.16;
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.25), ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t0 = ctx.currentTime + 0.01;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 5;
    const top = 3600 + Math.random() * 1400;
    band.frequency.setValueAtTime(top, t0);
    band.frequency.exponentialRampToValueAtTime(top * 0.28, t0 + seconds);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + seconds);
    const side = ctx.createStereoPanner();
    side.pan.value = pan;
    src.connect(band).connect(gain).connect(side).connect(this.busses.sfx);
    src.start(t0);
    src.stop(t0 + seconds + 0.02);
  }

  /** Thomas's whistle (spec 0023): two quick rising notes, made on the spot (no file). */
  whistle(volume = 0.32): void {
    const ctx = this.ctx;
    if (!ctx || !this.busses) return;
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
    osc.connect(gain).connect(this.busses.sfx);
    osc.start(t0);
    lfo.start(t0);
    osc.stop(t0 + 0.55);
    lfo.stop(t0 + 0.55);
  }

  /**
   * Plays `url` from a point in the world: quieter with distance (silent past `range` metres), panned to its side.
   * Past half its range it goes through the far low-pass (amb and sfx only). With `follow` (a live position, such as
   * a walker's), the level and pan keep up with it, and with the listener, while it plays.
   */
  playAt(
    url: string,
    x: number,
    z: number,
    volume = 1,
    range = 40,
    jitter = 0.05,
    bus: Bus = 'sfx',
    pitch = 1,
    follow?: { readonly x: number; readonly z: number },
  ): void {
    const { level, pan, d } = this.placed(x, z, volume, range);
    if (d >= range) return;
    const onStart = follow
      ? (gain: GainNode, panner: StereoPannerNode, src: AudioBufferSourceNode) => {
          const f: Follower = { gain, panner, at: follow, volume, range };
          this.followers.add(f);
          src.addEventListener('ended', () => this.followers.delete(f));
        }
      : undefined;
    this.play(url, level, pan, jitter, undefined, undefined, bus, pitch, d > range / 2, onStart);
  }

  /**
   * A line or loop from someone or something in the world that may be on a channel (a guard's bark, the barman, the TV):
   * fades with distance and keeps up with `at`, and with the listener, while it plays. Unlike `playAt` it still plays
   * (silent) out of range, so a channel's `onEnded` always comes.
   */
  playFrom(
    url: string,
    at: { readonly x: number; readonly z: number },
    volume: number,
    range: number,
    channel?: string,
    onEnded?: () => void,
    bus?: Bus,
  ): void {
    const { level, pan, d } = this.placed(at.x, at.z, volume, range);
    const onStart = (gain: GainNode, panner: StereoPannerNode, src: AudioBufferSourceNode) => {
      const f: Follower = { gain, panner, at, volume, range };
      this.followers.add(f);
      src.addEventListener('ended', () => this.followers.delete(f));
    };
    // Silent now, it may not stay so: a floor's worth of gain, and the follower brings it up as he walks back.
    this.play(url, Math.max(level, 0.002), pan, 0, channel, onEnded, bus, 1, d > range / 2, onStart);
  }

  /** A sound at (x, z) from the listener: its level (fading to nothing at `range`), its pan and its distance. */
  private placed(x: number, z: number, volume: number, range: number): { level: number; pan: number; d: number } {
    const l = this.listener;
    const dx = x - l.x;
    const dz = z - l.z;
    const d = Math.hypot(dx, dz);
    const fall = Math.max(0, 1 - d / range);
    const pan = d > 0.5 ? ((dx * l.rightX + dz * l.rightZ) / d) * 0.75 : 0;
    return { level: volume * fall * fall, pan, d };
  }

  private updateFollowers(): void {
    const t = this.ctx?.currentTime ?? 0;
    for (const f of this.followers) {
      const { level, pan } = this.placed(f.at.x, f.at.z, f.volume, f.range);
      f.gain.gain.setTargetAtTime(level, t, 0.04);
      f.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.04);
    }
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
    if (!ctx || !this.busses) return onEnded?.();
    void this.get(url).then((buffer) => {
      if (!buffer || ctx.state === 'closed') return onEnded?.();
      this.stopSong();
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = OPEN;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect((this.busses as Record<Bus, GainNode>).music);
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
  songLevel(volume: number, cutoff = OPEN): void {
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

  /**
   * A looping bed, faded toward `volume`. At 0 for 2 s its source is stopped (no decoding nobody hears); raised
   * again, it starts somewhere new in its loop. `rate`: its playback speed (two rain takes never line up).
   */
  bed(url: string, volume: number, rate = 1, bus: Bus = 'amb'): void {
    const ctx = this.ctx;
    if (!ctx || !this.busses) return;
    const now = ctx.currentTime;
    let b = this.beds.get(url);
    if (!b) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(this.busses[bus]);
      b = { gain, src: null, target: 0, rate, zeroAt: now, from: now };
      this.beds.set(url, b);
      void this.get(url);
    }
    if (Math.abs(b.target - volume) >= 0.002) {
      if (volume < 0.002 && b.target >= 0.002) b.zeroAt = now;
      b.target = volume;
      b.gain.gain.setTargetAtTime(volume, now, 0.35);
    }
    if (b.target >= 0.002) {
      const buffer = this.loaded.get(url);
      if (!b.src && buffer) {
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        src.playbackRate.value = b.rate;
        src.connect(b.gain);
        // Start each bed somewhere in its loop, so two of them never line up.
        const at = Math.random() * buffer.duration;
        src.start(0, at);
        b.from = now - at / b.rate;
        b.src = src;
      }
    } else if (b.src && now - b.zeroAt > BED_STOP_AFTER) {
      try {
        b.src.stop();
      } catch {
        // already ended
      }
      b.src = null;
    }
  }

  /** How far into its loop a bed is as it is heard now (s), or null while it isn't playing. */
  bedAt(url: string): number | null {
    const b = this.beds.get(url);
    if (!this.ctx || !b?.src?.buffer || this.ctx.state !== 'running') return null;
    return ((this.ctx.currentTime - (this.ctx.outputLatency || 0) - b.from) * b.rate) % b.src.buffer.duration;
  }

  /** A positional loop (spec 0033 §2b), made once per `id`; the same handle after that. */
  emitter(id: string, url: string, opts: EmitterOpts): Emitter {
    let e = this.loops.get(id);
    if (!e) {
      e = new Loop(opts.playlist?.length ? opts.playlist : [url], opts);
      this.loops.set(id, e);
      this.loopList.push(e);
    }
    return e;
  }

  dispose(): void {
    void this.ctx?.close();
  }

  // ---------------------------------------------------------------- the loops and the mix, once a frame

  private updateEmitters(): void {
    const ctx = this.ctx;
    if (!ctx || !this.busses || !this.loopList.length) return;
    const l = this.listener;
    const list = this.loopList;
    // Each Loop is its own LoopState.
    for (const e of list) {
      e.d = Math.hypot(e.x - l.x, e.z - l.z);
      e.live = !!e.nodes;
      e.level = e.user * e.opts.volume;
    }
    cullLoops(list, MAX_LOOPS, this.keep);
    const now = ctx.currentTime;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!this.keep[i]) {
        if (e.nodes) this.stopLoop(e, now);
        continue;
      }
      if (!e.nodes && !this.startLoop(e, ctx)) continue;
      const n = e.nodes as Live;
      const dx = e.x - l.x;
      const dz = e.z - l.z;
      const a = e.level * falloff(e.d, e.range);
      if (Math.abs(a - n.lastGain) > 0.01) {
        n.lastGain = a;
        n.gain.gain.setTargetAtTime(a, now, 0.1);
      }
      const pan = e.d > 0.5 ? ((dx * l.rightX + dz * l.rightZ) / e.d) * 0.75 : 0;
      if (Math.abs(pan - n.lastPan) > 0.02) {
        n.lastPan = pan;
        n.pan.pan.setTargetAtTime(pan, now, 0.05);
      }
    }
  }

  /** Returns false while its file is still loading, or if it is missing. */
  private startLoop(e: Loop, ctx: AudioContext): boolean {
    const url = e.url;
    const buffer = this.loaded.get(url);
    if (!buffer) {
      if (buffer === undefined) void this.get(url);
      return false;
    }
    const playlist = !!e.opts.playlist?.length;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = !playlist;
    src.playbackRate.value = e.rate;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    let filter: BiquadFilterNode | null = null;
    if (e.opts.filter) {
      filter = ctx.createBiquadFilter();
      filter.type = e.opts.filter.type;
      filter.frequency.value = e.freq;
      if (e.opts.filter.q) filter.Q.value = e.opts.filter.q;
      src.connect(filter).connect(gain);
    } else src.connect(gain);
    gain.connect(pan).connect((this.busses as Record<Bus, GainNode>)[e.opts.bus ?? 'amb']);
    const nodes: Live = { src, gain, pan, filter, lastGain: -1, lastPan: 9 };
    if (playlist) {
      // The song is over: the next one, from the top, next frame.
      src.onended = () => {
        if (e.nodes !== nodes) return;
        e.nodes = null;
        e.next();
      };
    }
    src.start(0, e.fromStart ? 0 : Math.random() * buffer.duration * (playlist ? 0.8 : 1));
    e.fromStart = false;
    e.nodes = nodes;
    return true;
  }

  private stopLoop(e: Loop, now: number): void {
    const n = e.nodes as Live;
    e.nodes = null;
    n.src.onended = null;
    n.gain.gain.setTargetAtTime(0, now, 0.08);
    try {
      n.src.stop(now + 0.3);
    } catch {
      // already ended
    }
  }

  private updateMix(): void {
    const ctx = this.ctx;
    if (!ctx || !this.busses) return;
    const now = ctx.currentTime;
    for (const bus of ['amb', 'music'] as const) {
      const t = this.mix.next(bus, now);
      if (t) this.busses[bus].gain.setTargetAtTime(t.gain, now, t.tau);
    }
  }

  private setAmbCutoff(): void {
    if (!this.ctx || !this.ambFilter) return;
    const f = Math.min(this.indoor ? INDOOR_CUTOFF : OPEN, this.slow ? SLOW_CUTOFF : OPEN, this.hush ? HUSH_CUTOFF : OPEN);
    this.ambFilter.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.2);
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
      void p.then((b) => this.loaded.set(url, b));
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
