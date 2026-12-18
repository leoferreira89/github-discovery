/**
 * Gun sounds (spec 0008), from VESPER (public/audio/guns/). Web Audio, so rapid fire overlaps and every shot is
 * slightly re-pitched. Silent where there is no AudioContext (tests) or before the files arrive.
 */
export class GunAudio {
  private readonly ctx: AudioContext | null;
  private readonly out: GainNode | null;
  private readonly buffers = new Map<string, AudioBuffer>();
  /** Every file has arrived or failed (the loading screen waits on it). */
  readonly ready: Promise<void> = Promise.resolve();

  constructor(
    files: readonly string[],
    private readonly base = 'audio/guns/',
  ) {
    this.ctx = typeof AudioContext === 'undefined' ? null : new AudioContext();
    this.out = this.ctx ? this.ctx.createGain() : null;
    if (!this.ctx || !this.out) return;
    this.out.connect(this.ctx.destination);
    this.ready = Promise.all([...new Set(files)].map((f) => this.load(f))).then(() => undefined);
  }

  /** Browsers start audio suspended until the page is clicked: call on a user gesture (the pointer lock). */
  resume(): void {
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
  }

  /** One of `files` at random, at `volume`, pitched ±`jitter`. */
  /** Slow motion plays the guns slower and deeper (spec 0013). */
  rate = 1;

  play(files: readonly string[], volume: number, jitter = 0.05): void {
    const ctx = this.ctx;
    if (!ctx || !this.out || !files.length) return;
    const buffer = this.buffers.get(files[Math.floor(Math.random() * files.length)]);
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = (1 + (Math.random() * 2 - 1) * jitter) * this.rate;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain).connect(this.out);
    src.start();
  }

  dispose(): void {
    void this.ctx?.close();
  }

  private async load(file: string): Promise<void> {
    try {
      const res = await fetch(this.base + file);
      const data = await res.arrayBuffer();
      if (this.ctx && this.ctx.state !== 'closed') this.buffers.set(file, await this.ctx.decodeAudioData(data));
    } catch (err) {
      console.warn(`Gun sound ${file} failed to load.`, err);
    }
  }
}
