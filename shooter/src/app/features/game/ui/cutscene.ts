import { afterNextRender, Component, DestroyRef, inject, output, signal } from '@angular/core';

interface Slide {
  image?: string;
  move?: 'in' | 'out' | 'left' | 'right' | 'up';
  voice?: string;
  text: string;
}

interface Script {
  music: string;
  musicVolume: number;
  slides: Slide[];
}

const BASE = 'cutscenes/intro/';
/** Seconds a slide stays up when its narration cannot play. */
const fallbackSeconds = (text: string) => Math.max(3.2, text.split(/\s+/).length * 0.42 + 1.4);

/**
 * The prologue, "23:47" (spec 0011): VESPER's painted intro, slide by slide, with Thomas's narration and the theme
 * under it. Paintings drift (zoom or pan, as cutscene.json says), the line is typed out beneath, and an old-film
 * grain sits over everything. Click / Enter / Space moves on; Esc skips it. At the end a click begins the chapter
 * (that click is the gesture the pointer lock needs).
 */
@Component({
  selector: 'app-cutscene',
  host: { '(window:keydown)': 'onKey($event)', '(click)': 'next()' },
  template: `
    <div class="stage">
      @for (s of [shown()]; track s.key) {
        @if (s.image) {
          <img class="painting" [class]="'painting ' + s.move" [src]="s.image" alt="" />
        }
      }
    </div>
    <div class="grain" aria-hidden="true"></div>
    <div class="vignette" aria-hidden="true"></div>
    <div class="bar top"></div>
    <div class="bar bottom"></div>
    @if (!ready()) {
      @for (l of [line()]; track l.key) {
        <p class="line" aria-live="polite" [style.--type-s]="l.typeS">{{ l.text }}</p>
      }
      <p class="skip">Click · Enter &nbsp; next &nbsp;&nbsp;&nbsp; Esc &nbsp; skip</p>
    } @else {
      <div class="begin">
        <h2>CHAPTER ONE</h2>
        <div class="rule"></div>
        <p>RAIN ON DELANCEY STREET</p>
        <button type="button" (click)="begin(); $event.stopPropagation()">CLICK TO BEGIN</button>
      </div>
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      background: #000;
      overflow: hidden;
      cursor: pointer;
      font-family: 'Courier New', Courier, monospace;
      color: rgb(236 228 210);
    }
    .stage {
      position: absolute;
      inset: 0;
    }
    .painting {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      filter: grayscale(0.82) sepia(0.28) contrast(1.15) brightness(0.92);
      animation:
        slide-in 1.1s ease both,
        var(--drift) 16s linear both;
    }
    .in {
      --drift: zoom-in;
    }
    .out {
      --drift: zoom-out;
    }
    .left {
      --drift: pan-left;
    }
    .right {
      --drift: pan-right;
    }
    .up {
      --drift: pan-up;
    }
    @keyframes slide-in {
      from {
        opacity: 0;
      }
    }
    @keyframes zoom-in {
      from {
        transform: scale(1.02);
      }
      to {
        transform: scale(1.16);
      }
    }
    @keyframes zoom-out {
      from {
        transform: scale(1.16);
      }
      to {
        transform: scale(1.02);
      }
    }
    @keyframes pan-left {
      from {
        transform: scale(1.14) translateX(3%);
      }
      to {
        transform: scale(1.14) translateX(-3%);
      }
    }
    @keyframes pan-right {
      from {
        transform: scale(1.14) translateX(-3%);
      }
      to {
        transform: scale(1.14) translateX(3%);
      }
    }
    @keyframes pan-up {
      from {
        transform: scale(1.14) translateY(3%);
      }
      to {
        transform: scale(1.14) translateY(-3%);
      }
    }
    .grain {
      position: absolute;
      inset: -50%;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.55'/%3E%3C/svg%3E");
      opacity: 0.16;
      mix-blend-mode: overlay;
      animation: grain 0.5s steps(4) infinite;
      pointer-events: none;
    }
    @keyframes grain {
      25% {
        transform: translate(-4%, 3%);
      }
      50% {
        transform: translate(3%, -2%);
      }
      75% {
        transform: translate(-2%, -4%);
      }
    }
    .vignette {
      position: absolute;
      inset: 0;
      background: radial-gradient(ellipse at center, transparent 45%, rgb(0 0 0 / 78%) 100%);
      pointer-events: none;
    }
    .bar {
      position: absolute;
      left: 0;
      right: 0;
      height: 10vh;
      background: #000;
    }
    .top {
      top: 0;
    }
    .bottom {
      bottom: 0;
    }
    .line {
      position: absolute;
      left: 50%;
      bottom: 13vh;
      transform: translateX(-50%);
      width: min(52rem, 84vw);
      margin: 0;
      text-align: center;
      font-size: clamp(1rem, 2.4vh, 1.35rem);
      line-height: 1.5;
      text-shadow: 0 2px 4px #000, 0 0 14px #000;
      clip-path: inset(0 100% 0 0);
      animation: type calc(var(--type-s) * 1s) steps(48, end) 0.35s forwards;
    }
    @keyframes type {
      to {
        clip-path: inset(0 0 0 0);
      }
    }
    .skip {
      position: absolute;
      right: 1.6rem;
      bottom: 3.4vh;
      margin: 0;
      font-size: 0.68rem;
      letter-spacing: 0.22em;
      color: rgb(200 196 186 / 55%);
    }
    .begin {
      position: absolute;
      left: 6.25vw;
      bottom: 16vh;
      font-family: Georgia, 'Times New Roman', serif;
      animation: slide-in 1.2s ease both;
    }
    .begin h2 {
      margin: 0;
      font-size: clamp(1.6rem, 5vh, 3.4rem);
      letter-spacing: 0.12em;
      text-shadow: 2px 2px 0 rgb(0 0 0 / 85%);
    }
    .begin .rule {
      width: 12rem;
      height: 2px;
      margin: 0.45rem 0 0.4rem 0.2rem;
      background: rgb(184 20 20);
    }
    .begin p {
      margin: 0 0 1.6rem 0.2rem;
      font-size: clamp(0.65rem, 1.6vh, 0.95rem);
      letter-spacing: 0.32em;
      color: rgb(210 70 70);
    }
    .begin button {
      font: inherit;
      font-family: 'Courier New', Courier, monospace;
      font-size: 0.85rem;
      letter-spacing: 0.3em;
      color: rgb(247 242 230);
      background: transparent;
      border: 0;
      border-bottom: 2px solid rgb(184 20 20);
      padding: 0.3rem 0.1rem;
      cursor: pointer;
      animation: blink 1.4s ease-in-out infinite alternate;
    }
    @keyframes blink {
      to {
        opacity: 0.5;
      }
    }
  `,
})
export class Cutscene {
  /** The prologue is over and the player clicked to begin. */
  readonly done = output<void>();

  protected readonly shown = signal<{ key: number; image?: string; move: string }>({ key: 0, move: 'in' });
  protected readonly line = signal({ key: 0, text: '', typeS: 1 });
  protected readonly ready = signal(false);

  private script: Script | null = null;
  private index = -1;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private voice: HTMLAudioElement | null = null;
  private music: HTMLAudioElement | null = null;
  private stopped = false;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => void this.load());
    destroyRef.onDestroy(() => this.stop());
  }

  protected next(): void {
    if (this.ready() || !this.script) return;
    this.advance();
  }

  protected begin(): void {
    this.stop();
    this.done.emit();
  }

  protected onKey(e: KeyboardEvent): void {
    if (e.repeat) return;
    if (this.ready()) {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        this.begin();
      }
      return;
    }
    if (e.code === 'Escape') {
      e.preventDefault();
      this.finish();
    } else if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      this.next();
    }
  }

  private async load(): Promise<void> {
    try {
      const res = await fetch(`${BASE}cutscene.json`);
      this.script = (await res.json()) as Script;
    } catch {
      this.finish();
      return;
    }
    if (this.stopped) return;
    const music = new Audio(BASE + this.script.music);
    music.volume = this.script.musicVolume;
    music.loop = true;
    void music.play().catch(() => undefined);
    this.music = music;
    this.advance();
  }

  private advance(): void {
    const script = this.script;
    if (!script || this.stopped) return;
    clearTimeout(this.timer);
    this.voice?.pause();
    this.index++;
    const slide = script.slides[this.index];
    if (!slide) return this.finish();
    if (slide.image) this.shown.set({ key: this.index, image: BASE + slide.image, move: slide.move ?? 'in' });
    this.line.set({ key: this.index, text: slide.text, typeS: Math.min(3.2, Math.max(0.8, slide.text.length * 0.03)) });
    const fallback = fallbackSeconds(slide.text);
    if (slide.voice) {
      const v = new Audio(BASE + slide.voice);
      v.volume = 0.95;
      this.voice = v;
      // Next slide when the line has been said (and a beat after), or after a while if it cannot play.
      v.addEventListener('ended', () => {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.advance(), 700);
      });
      void v.play().catch(() => undefined);
      this.timer = setTimeout(() => this.advance(), (fallback + 6) * 1000);
    } else {
      this.timer = setTimeout(() => this.advance(), fallback * 1000);
    }
  }

  private finish(): void {
    clearTimeout(this.timer);
    this.voice?.pause();
    this.voice = null;
    this.ready.set(true);
  }

  private stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    this.voice?.pause();
    this.voice = null;
    const m = this.music;
    this.music = null;
    if (!m) return;
    // Fade the theme out under the opening shot.
    const start = m.volume;
    let t = 0;
    const fade = setInterval(() => {
      t += 0.05;
      m.volume = Math.max(0, start * (1 - t / 2));
      if (t >= 2) {
        clearInterval(fade);
        m.pause();
      }
    }, 50);
  }
}
