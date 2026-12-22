import { booleanAttribute, Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { type Action, bindings, codeLabel } from '../engine/bindings';
import { GameStore } from '../state/game-store';
import { BeginPrompt } from './begin-prompt';

/** Paintings it may show: the prologue's own (seen before anything happens), nothing from later in the case. */
export const LOADING_ART: readonly string[] = [
  'cutscenes/intro/03_city.jpg',
  'cutscenes/intro/04_office.jpg',
  'cutscenes/intro/06_hotel.jpg',
  'cutscenes/intro/08_street.jpg',
];

/** Thomas, in the voice of the prologue: what he knows by 23:47 on night one and no more. */
export const LOADING_LINES: readonly string[] = [
  'Hart always shows up. Three nights now, he hasn’t.',
  'The whole city wakes at 11:47 and nobody asks why. I stopped asking a long time ago.',
  'It’s always raining on Delancey. The rain doesn’t care whose case it is.',
  'A girl checked into room three-oh-five. Nobody saw her check out.',
  'Somebody paints an eye on a wall, they want you to know you’re being watched.',
  'Pierce & Hart. We find people who don’t want to be found. Tonight it’s Hart.',
  'The coffee’s cold and the street’s wet. Same as every night in Vesper.',
  'Some nights the rain is the only honest thing on the street.',
  'We’re all in bed again before the sun comes up. Whatever I find, I find it before then.',
];

/** Gameplay tips, with the player's own keys (spec 0024). */
const TIPS: readonly ((key: (a: Action) => string) => string)[] = [
  (k) => `${k('interact')} examines a clue, opens a door, starts a conversation.`,
  (k) => `${k('caseFile')} opens the case file: the notes, the clues, and the points to spend.`,
  (k) => `Out of the lamps’ light the Eye’s men see less. ${k('crouch')} keeps you low.`,
  (k) => `Behind a man who hasn’t seen you, ${k('takedown')} puts him down quietly.`,
  (k) => `Hold ${k('throw')} to aim a rock, let go to throw it: somebody comes to see what it was.`,
  (k) => `Hold ${k('aim')} to aim: the shots go where you look.`,
  (k) => `${k('heal')} heals with what suits the wound. Pick for yourself, or eat, from the case file’s pockets.`,
  () => 'Innocent people can’t be shot: the bullets go straight through them.',
];

/** Seconds each line stays up. */
const LINE_SECONDS = 7;

/**
 * The loading screen, in the title screen's dress: a prologue painting drifting under film grain, LOADING in small
 * caps over the red rule, the bar and its percentage, and a line from Thomas or a tip, changed every few seconds.
 * When the start waits for a click (the arena, a dev map) the bar gives way to CLICK TO BEGIN. As `cover` it hides a
 * room still filling in: no bar (the engine sends none), and no click.
 */
@Component({
  selector: 'app-loading-screen',
  imports: [BeginPrompt],
  template: `
    <div class="bg" aria-hidden="true" [style.background-image]="'url(' + art + ')'"></div>
    <div class="shade" aria-hidden="true"></div>
    <div class="grain" aria-hidden="true"></div>

    <section class="status" aria-live="polite">
      <h1>Loading</h1>
      <div class="rule" aria-hidden="true"></div>
      @if (!cover()) {
        @if (store.loading().ready) {
          <div class="begin"><app-begin-prompt (begin)="begin.emit()" /></div>
        } @else {
          <div class="bar" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="percent()">
            <div class="fill" [style.width.%]="percent()"></div>
          </div>
          <p class="pct">{{ percent() }}%</p>
        }
      }
    </section>

    @for (l of [line()]; track l.key) {
      <p class="line" [class.tip]="l.tip">
        @if (l.tip) {
          <span class="tag">Tip</span>
        }
        {{ l.text }}
      </p>
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      z-index: 20;
      overflow: hidden;
      background: #000;
      color: rgb(247 242 230);
      font-family: Georgia, 'Times New Roman', Times, serif;
      user-select: none;
      animation: appear 0.5s ease both;
    }
    @keyframes appear {
      from {
        opacity: 0;
      }
    }
    .bg {
      position: absolute;
      inset: 0;
      background: center / cover no-repeat;
      filter: grayscale(0.82) sepia(0.28) contrast(1.15) brightness(0.55);
      animation: drift 40s ease-in-out infinite alternate;
    }
    @keyframes drift {
      from {
        transform: scale(1.04) translate(0, 0);
      }
      to {
        transform: scale(1.14) translate(-2%, 1%);
      }
    }
    .shade {
      position: absolute;
      inset: 0;
      background:
        linear-gradient(0deg, rgb(0 0 0 / 85%) 0%, rgb(0 0 0 / 30%) 40%, rgb(0 0 0 / 0%) 70%),
        radial-gradient(ellipse at center, rgb(0 0 0 / 0%) 45%, rgb(0 0 0 / 70%) 100%);
    }
    .grain {
      position: absolute;
      inset: -50%;
      pointer-events: none;
      opacity: 0.1;
      background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>");
      animation: grain 0.6s steps(6) infinite;
    }
    @keyframes grain {
      20% {
        transform: translate(-3%, 2%);
      }
      40% {
        transform: translate(2%, -3%);
      }
      60% {
        transform: translate(-2%, -1%);
      }
      80% {
        transform: translate(3%, 3%);
      }
    }
    .status {
      position: absolute;
      left: 6.25vw;
      bottom: 12vh;
      width: min(30rem, 60vw);
    }
    h1 {
      margin: 0;
      font-size: clamp(0.9rem, 2.2vh, 1.3rem);
      font-weight: 400;
      font-variant: small-caps;
      text-transform: lowercase;
      letter-spacing: 0.4em;
      color: rgb(237 230 214);
      text-shadow: 2px 2px 0 rgb(0 0 0 / 90%);
    }
    .rule {
      width: 100%;
      height: 2px;
      margin: 0.5rem 0 0.9rem;
      background: rgb(184 20 20);
    }
    .bar {
      height: 3px;
      background: rgb(255 255 255 / 12%);
    }
    .fill {
      height: 100%;
      background: rgb(237 230 214);
      transition: width 0.3s ease-out;
    }
    .pct {
      margin: 0.45rem 0 0;
      font-family: 'Courier New', Courier, monospace;
      font-size: 0.75rem;
      letter-spacing: 0.25em;
      color: rgb(160 156 148);
    }
    .begin {
      animation: appear 0.8s ease both;
    }
    .line {
      position: absolute;
      right: 6.25vw;
      bottom: 12vh;
      width: min(34rem, 40vw);
      margin: 0;
      text-align: right;
      font-size: clamp(0.95rem, 2.1vh, 1.2rem);
      font-style: italic;
      line-height: 1.5;
      color: rgb(225 219 204);
      text-shadow: 0 2px 4px #000, 0 0 12px #000;
      animation: line 7s ease both;
    }
    .line.tip {
      font-style: normal;
      font-family: 'Courier New', Courier, monospace;
      font-size: clamp(0.8rem, 1.8vh, 1rem);
    }
    .tag {
      margin-right: 0.6em;
      font-size: 0.75em;
      letter-spacing: 0.3em;
      text-transform: uppercase;
      color: rgb(199 51 51);
    }
    @keyframes line {
      0% {
        opacity: 0;
      }
      10%,
      88% {
        opacity: 1;
      }
      100% {
        opacity: 0;
      }
    }
    @media (max-width: 760px) {
      .line {
        left: 6.25vw;
        right: auto;
        bottom: 30vh;
        width: auto;
        text-align: left;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .bg,
      .grain {
        animation: none;
      }
    }
  `,
})
export class LoadingScreen {
  protected readonly store = inject(GameStore);
  /** A room's short cover rather than the full loading screen. */
  readonly cover = input(false, { transform: booleanAttribute });
  /** The player clicked to begin (the pointer lock may be asked for inside this). */
  readonly begin = output<void>();

  protected readonly art = LOADING_ART[Math.floor(Math.random() * LOADING_ART.length)];
  protected readonly percent = computed(() => Math.round(this.store.loading().progress * 100));
  protected readonly line = signal(this.pick(0));

  constructor() {
    const timer = setInterval(() => this.line.update((l) => this.pick(l.key + 1, l.text)), LINE_SECONDS * 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  /** A line or a tip at random (about two lines to a tip), never the one just shown. */
  private pick(key: number, last?: string): { key: number; text: string; tip: boolean } {
    const keyOf = (a: Action) => codeLabel(bindings()[a]);
    for (;;) {
      const tip = Math.random() < 0.35;
      const text = tip ? TIPS[Math.floor(Math.random() * TIPS.length)](keyOf) : LOADING_LINES[Math.floor(Math.random() * LOADING_LINES.length)];
      if (text !== last) return { key, text, tip };
    }
  }
}
