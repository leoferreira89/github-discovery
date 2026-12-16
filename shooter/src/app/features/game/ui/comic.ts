import { Component, computed, DestroyRef, effect, inject, output, signal } from '@angular/core';
import { GameStore } from '../state/game-store';

/** One panel of a page: its painting, where it sits on the page's 6 × 2 grid, and what is lettered on it. */
interface Panel {
  image: string;
  /** The painting's width over its height: a row's panels share its height, each as wide as its painting. */
  aspect: number;
  /** The narration box, top left. */
  caption?: string;
  /** A speech balloon: who speaks is drawn, so only the words; x, y in percent of the panel. */
  balloon?: { text: string; x: number; y: number };
  /** A sound word ("KRSSH!"), x, y in percent of the panel. */
  sfx?: { text: string; x: number; y: number };
  /** A sound played as the panel lands (public path). */
  sound?: string;
  /** Narration (public path); the panel waits for it. */
  voice?: string;
  /** Where the painting's focus is (CSS object-position). */
  focus?: string;
}

/** A page: rows of panels, top to bottom; panels land in reading order. */
interface Page {
  rows: Panel[][];
}

interface Comic {
  pages: Page[];
}

const panelsOf = (page: Page) => page.rows.flat();

/** Seconds a panel stays up on its own when nothing is spoken. */
const readSeconds = (p: Panel) => {
  const words = [p.caption, p.balloon?.text].filter(Boolean).join(' ').split(/\s+/).length;
  return Math.max(2.6, words * 0.38 + 1.6);
};

/**
 * A comic-book cutscene (2026-12-15): pages of painted panels that land one after another, with narration boxes,
 * balloons and sound words lettered over them, over the paused street. Click / Enter / Space: the next panel;
 * Esc: skip to the end. `public/cutscenes/<id>/comic.json` holds the pages.
 */
@Component({
  selector: 'app-comic',
  host: { '(window:keydown)': 'onKey($event)', '(click)': 'next()', '[class.on]': 'id() !== null' },
  template: `
    @if (page(); as pg) {
      @for (p of [pg]; track p.key) {
        <div class="page" [style.width]="p.width">
          @for (row of p.rows; track $index; let r = $index) {
          <div class="row" [style.aspect-ratio]="p.rowAspect[r]">
          @for (panel of row; track $index) {
            <figure class="panel" [class.shown]="p.first[r] + $index <= shownTo()" [style.flex-grow]="panel.aspect">
              <img [src]="base() + panel.image" alt="" [style.object-position]="panel.focus ?? 'center'" />
              @if (panel.caption) {
                <figcaption class="caption">{{ panel.caption }}</figcaption>
              }
              @if (panel.balloon; as b) {
                <p class="balloon" [style.left.%]="b.x" [style.top.%]="b.y">{{ b.text }}</p>
              }
              @if (panel.sfx; as s) {
                <p class="sfx" [style.left.%]="s.x" [style.top.%]="s.y">{{ s.text }}</p>
              }
            </figure>
          }
          </div>
          }
        </div>
      }
      <p class="skip">Click · Enter &nbsp; next &nbsp;&nbsp;&nbsp; Esc &nbsp; skip</p>
    }
  `,
  styles: `
    :host {
      display: none;
      position: absolute;
      inset: 0;
      z-index: 30;
      background: rgb(8 8 10);
      cursor: pointer;
      font-family: 'Courier New', Courier, monospace;
    }
    :host(.on) {
      display: block;
    }
    .page {
      position: absolute;
      left: 50%;
      top: 4vh;
      transform: translateX(-50%);
      display: flex;
      flex-direction: column;
      gap: 1.2vh;
      animation: page-in 0.5s ease both;
    }
    .row {
      display: flex;
      gap: 1.2vh;
    }
    @keyframes page-in {
      from {
        opacity: 0;
      }
    }
    .panel {
      position: relative;
      margin: 0;
      overflow: hidden;
      border: 3px solid rgb(236 230 214);
      box-shadow: 0 0 0 2px #000;
      flex: 1 1 0;
      min-width: 0;
      background: #000;
      opacity: 0;
      transform: scale(0.97);
      transition:
        opacity 0.45s ease,
        transform 0.6s cubic-bezier(0.2, 0.9, 0.3, 1.2);
    }
    .panel.shown {
      opacity: 1;
      transform: none;
    }
    .panel img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      filter: contrast(1.08) saturate(0.85);
    }
    .caption {
      position: absolute;
      left: 0.8rem;
      top: 0.8rem;
      max-width: 58%;
      padding: 0.45rem 0.65rem;
      background: rgb(232 214 160);
      color: rgb(28 22 16);
      border: 2px solid #000;
      box-shadow: 3px 3px 0 #000;
      font-size: clamp(0.72rem, 1.7vh, 1rem);
      line-height: 1.35;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .balloon {
      position: absolute;
      margin: 0;
      max-width: 40%;
      padding: 0.55rem 0.9rem;
      transform: translate(-50%, -50%);
      background: rgb(250 248 240);
      color: #111;
      border: 2px solid #000;
      border-radius: 50%;
      font-size: clamp(0.72rem, 1.7vh, 1rem);
      font-weight: bold;
      text-align: center;
      text-transform: uppercase;
    }
    .sfx {
      position: absolute;
      margin: 0;
      transform: translate(-50%, -50%) rotate(-8deg);
      font-family: Impact, 'Arial Black', sans-serif;
      font-size: clamp(2rem, 7vh, 5rem);
      letter-spacing: 0.04em;
      color: rgb(246 210 90);
      -webkit-text-stroke: 3px #000;
      text-shadow: 5px 5px 0 rgb(150 20 20);
    }
    .skip {
      position: absolute;
      right: 1.6rem;
      bottom: 2.2vh;
      margin: 0;
      font-size: 0.68rem;
      letter-spacing: 0.22em;
      color: rgb(200 196 186 / 55%);
    }
  `,
})
export class ComicCutscene {
  private readonly store = inject(GameStore);
  /** The comic is over (or skipped); `true` when Esc ended it, as for the other panels. */
  readonly done = output<boolean>();

  protected readonly id = this.store.comic;
  protected readonly base = computed(() => `cutscenes/${this.id()}/`);
  private readonly comic = signal<Comic | null>(null);
  private readonly pageIndex = signal(0);
  protected readonly shownTo = signal(-1);
  protected readonly page = computed(() => {
    const c = this.comic();
    const pg = c?.pages[this.pageIndex()];
    if (!pg) return null;
    // Each row as tall as its panels side by side allow; the page as wide as fits the screen's height.
    const rowAspect = pg.rows.map((row) => row.reduce((a, p) => a + p.aspect, 0));
    const tall = rowAspect.reduce((a, r) => a + 1 / r, 0);
    const first = pg.rows.map((_, r) => pg.rows.slice(0, r).reduce((a, row) => a + row.length, 0));
    return { key: this.pageIndex(), rows: pg.rows, rowAspect, first, width: `min(92vw, calc(84vh / ${tall.toFixed(3)}))` };
  });

  private timer: ReturnType<typeof setTimeout> | undefined;
  private voice: HTMLAudioElement | null = null;

  constructor() {
    effect(() => {
      const id = this.id();
      this.reset();
      if (id) void this.load(id);
    });
    inject(DestroyRef).onDestroy(() => this.reset());
  }

  protected next(): void {
    if (this.comic()) this.advance();
  }

  protected onKey(e: KeyboardEvent): void {
    if (!this.id() || e.repeat) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      this.end(true);
    } else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyE') {
      e.preventDefault();
      this.next();
    }
  }

  private async load(id: string): Promise<void> {
    try {
      const res = await fetch(`cutscenes/${id}/comic.json`);
      const comic = (await res.json()) as Comic;
      if (this.id() !== id) return;
      this.comic.set(comic);
      this.advance();
    } catch {
      this.end(false);
    }
  }

  /** The next panel; past the page's last, the next page; past the last page, the end. */
  private advance(): void {
    const comic = this.comic();
    if (!comic) return;
    clearTimeout(this.timer);
    this.voice?.pause();
    let pi = this.pageIndex();
    let ni = this.shownTo() + 1;
    if (ni >= panelsOf(comic.pages[pi]).length) {
      pi++;
      ni = 0;
      if (pi >= comic.pages.length) return this.end(false);
      this.pageIndex.set(pi);
    }
    this.shownTo.set(ni);
    const panel = panelsOf(comic.pages[pi])[ni];
    if (panel.sound) this.play(panel.sound, 0.7);
    const wait = readSeconds(panel);
    if (panel.voice) {
      const v = this.play(panel.voice, 0.95);
      this.voice = v;
      v.addEventListener('ended', () => {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.advance(), 900);
      });
      this.timer = setTimeout(() => this.advance(), (wait + 6) * 1000);
    } else {
      this.timer = setTimeout(() => this.advance(), wait * 1000);
    }
  }

  private play(src: string, volume: number): HTMLAudioElement {
    const a = new Audio(src);
    a.volume = volume;
    void a.play().catch(() => undefined);
    return a;
  }

  private end(skipped: boolean): void {
    this.reset();
    this.done.emit(skipped);
  }

  private reset(): void {
    clearTimeout(this.timer);
    this.voice?.pause();
    this.voice = null;
    this.comic.set(null);
    this.pageIndex.set(0);
    this.shownTo.set(-1);
  }
}
