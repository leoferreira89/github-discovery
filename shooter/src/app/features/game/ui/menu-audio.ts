import { Service } from '@angular/core';

/** Loops and one-shot sounds of the title screen (spec 0007), from VESPER's menu: piano theme, rain, a shot, a click. */
const SOUNDS = {
  theme: 'audio/menu_theme.ogg',
  rain: 'audio/rain_loop.ogg',
  shot: 'audio/pistol_1.wav',
  tick: 'audio/empty.ogg',
} as const;

/** Volumes (0..1): the VESPER levels (theme −10 dB, rain −19 dB under it). */
const THEME_VOLUME = 0.32;
const RAIN_VOLUME = 0.11;
/** Rain while playing: lower, so gunfire and the street come first. */
const RAIN_IN_GAME = 0.06;

/**
 * Plays the menu music and the rain with plain `HTMLAudioElement`s. Browsers refuse sound before the user has
 * touched the page, so a refused start waits for the first key press or click and tries again.
 */
@Service()
export class MenuAudio {
  private readonly loops = new Map<'theme' | 'rain', HTMLAudioElement>();
  private readonly fades = new Map<HTMLAudioElement, number>();
  private waiting = false;

  /** Title screen: theme and rain, fading in. */
  startMenu(): void {
    this.loop('theme', THEME_VOLUME, 1.2);
    this.loop('rain', RAIN_VOLUME, 1.2);
  }

  /** Fades the theme out (the rain stays, quieter) when a run starts. */
  leaveMenu(seconds = 0.6): void {
    const theme = this.loops.get('theme');
    if (theme) this.fade(theme, 0, seconds, () => theme.pause());
    const rain = this.loops.get('rain');
    if (rain) this.fade(rain, RAIN_IN_GAME, seconds);
  }

  /** The pistol shot when an option is chosen. */
  shot(): void {
    this.oneShot(SOUNDS.shot, 0.45);
  }

  /** Dry click when the focus moves to another option. */
  tick(): void {
    this.oneShot(SOUNDS.tick, 0.18, 1.6);
  }

  stopAll(): void {
    for (const a of this.loops.values()) a.pause();
    this.loops.clear();
  }

  private loop(name: 'theme' | 'rain', volume: number, fadeIn: number): void {
    let a = this.loops.get(name);
    if (!a) {
      a = this.make(SOUNDS[name]) ?? undefined;
      if (!a) return;
      a.loop = true;
      a.volume = 0;
      this.loops.set(name, a);
    }
    if (a.paused) a.currentTime = 0;
    this.start(a);
    this.fade(a, volume, fadeIn);
  }

  private oneShot(src: string, volume: number, rate = 1): void {
    const a = this.make(src);
    if (!a) return;
    a.volume = volume;
    a.playbackRate = rate;
    this.start(a);
  }

  private make(src: string): HTMLAudioElement | null {
    return typeof Audio === 'undefined' ? null : new Audio(src);
  }

  private start(a: HTMLAudioElement): void {
    let result: Promise<void> | undefined;
    try {
      result = a.play();
    } catch {
      return; // no audio here (tests, old browsers)
    }
    result?.catch(() => this.retryOnGesture());
  }

  /** Autoplay was refused: start the loops on the first key press or click. */
  private retryOnGesture(): void {
    if (this.waiting) return;
    this.waiting = true;
    const go = (): void => {
      this.waiting = false;
      window.removeEventListener('pointerdown', go, true);
      window.removeEventListener('keydown', go, true);
      for (const a of this.loops.values()) if (a.paused && a.volume > 0.001) this.start(a);
    };
    window.addEventListener('pointerdown', go, true);
    window.addEventListener('keydown', go, true);
  }

  private fade(a: HTMLAudioElement, to: number, seconds: number, done?: () => void): void {
    cancelAnimationFrame(this.fades.get(a) ?? 0);
    const from = a.volume;
    const t0 = performance.now();
    // The target volume counts as set at once, so a refused start retried later still plays at the right level.
    if (seconds <= 0) {
      a.volume = to;
      done?.();
      return;
    }
    const step = (now: number): void => {
      const k = Math.min(1, (now - t0) / (seconds * 1000));
      a.volume = Math.max(0, Math.min(1, from + (to - from) * k));
      if (k < 1) this.fades.set(a, requestAnimationFrame(step));
      else {
        this.fades.delete(a);
        done?.();
      }
    };
    a.volume = Math.max(a.volume, 0.0011); // marks it as wanted for retryOnGesture
    this.fades.set(a, requestAnimationFrame(step));
  }
}
