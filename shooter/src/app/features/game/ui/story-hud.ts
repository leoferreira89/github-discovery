import { Component, computed, inject } from '@angular/core';
import { GameStore } from '../state/game-store';

/**
 * Story mode's HUD layer (spec 0011), in the look of an old crime picture: the case's current objective typed on a
 * card, the [E] prompt, subtitles typed out letter by letter, a notice for each new clue, and the Eye's mark when
 * Thomas is being watched (grey), warned (amber) or hunted (red).
 */
@Component({
  selector: 'app-story-hud',
  template: `
    @let o = store.objective();
    @if (o.text) {
      @for (k of [o.id]; track k) {
        <section class="objective" aria-live="polite">
          <span class="tag">THE CASE</span>
          <p>{{ o.text }}</p>
        </section>
      }
    }
    @if (store.tally(); as t) {
      <p class="tally" role="status">{{ t }}</p>
    }

    @if (store.awareness() !== 'hidden') {
      <div class="eye" [class]="'eye ' + store.awareness()" role="status" [attr.aria-label]="awarenessLabel()">
        <svg viewBox="0 0 64 36" aria-hidden="true">
          <path d="M2 18 Q32 -8 62 18 Q32 44 2 18 Z" />
          <circle cx="32" cy="18" r="8" />
        </svg>
        <span>{{ awarenessLabel() }}</span>
      </div>
    }

    @if (store.shadow()) {
      <p class="shadow" role="status">IN SHADOW</p>
    }

    @if (store.gameStatus() !== 'reading' && store.prompt(); as p) {
      <p class="prompt">{{ p }}</p>
    }

    @if (store.subtitle(); as s) {
      @for (k of [s.id]; track k) {
        <div class="subtitle" aria-live="polite">
          <span class="speaker">{{ s.speaker }}</span>
          <p [style.--chars]="s.text.length" [style.--type-s]="typeSeconds(s.text)">{{ s.text }}</p>
        </div>
      }
    }

    @let n = store.notice();
    @if (n.id > 0) {
      @for (k of [n.id]; track k) {
        <div class="notice" aria-live="polite">{{ n.text }}</div>
      }
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      pointer-events: none;
      font-family: 'Courier New', Courier, monospace;
      color: rgb(236 228 210);
    }
    .objective {
      position: absolute;
      top: 1.4rem;
      left: 1.6rem;
      max-width: 22rem;
      padding: 0.55rem 0.8rem 0.6rem;
      background: rgb(226 214 186 / 92%);
      color: rgb(30 26 22);
      box-shadow: 3px 4px 0 rgb(0 0 0 / 55%);
      transform: rotate(-0.6deg);
      animation: card-in 0.6s cubic-bezier(0.2, 0.8, 0.3, 1) both;
    }
    .objective .tag {
      display: block;
      font-size: 0.62rem;
      letter-spacing: 0.3em;
      color: rgb(150 20 18);
      border-bottom: 1px solid rgb(30 26 22 / 40%);
      padding-bottom: 0.2rem;
      margin-bottom: 0.3rem;
    }
    .objective p {
      margin: 0;
      font-size: 0.9rem;
      line-height: 1.3;
    }
    .tally {
      position: absolute;
      top: 6.4rem;
      left: 1.9rem;
      margin: 0;
      padding: 0.18rem 0.55rem;
      font-size: 0.72rem;
      letter-spacing: 0.26em;
      color: rgb(236 228 210);
      background: rgb(0 0 0 / 55%);
      border-left: 2px solid rgb(184 20 20);
    }
    @keyframes card-in {
      from {
        opacity: 0;
        transform: translateX(-1.5rem) rotate(-3deg);
      }
    }
    .eye {
      position: absolute;
      top: 1.5rem;
      left: 50%;
      transform: translateX(-50%);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.15rem;
      font-size: 0.62rem;
      letter-spacing: 0.3em;
    }
    .eye svg {
      width: 3rem;
      fill: none;
      stroke: currentcolor;
      stroke-width: 3;
    }
    .eye circle {
      fill: currentcolor;
    }
    .shadow {
      position: absolute;
      top: 5.4rem;
      left: 50%;
      transform: translateX(-50%);
      margin: 0;
      font-size: 0.58rem;
      letter-spacing: 0.35em;
      color: rgb(150 160 190 / 70%);
      text-shadow: 0 0 6px rgb(0 0 0 / 90%);
    }
    .eye.watched {
      color: rgb(200 196 186 / 75%);
    }
    .eye.warned {
      color: rgb(232 180 90);
      animation: pulse 0.8s ease-in-out infinite alternate;
    }
    .eye.combat {
      color: rgb(214 40 30);
      animation: pulse 0.35s ease-in-out infinite alternate;
    }
    @keyframes pulse {
      to {
        opacity: 0.45;
      }
    }
    .prompt {
      position: absolute;
      left: 50%;
      top: 58%;
      transform: translateX(-50%);
      margin: 0;
      padding: 0.3rem 0.7rem;
      font-size: 0.85rem;
      letter-spacing: 0.18em;
      background: rgb(0 0 0 / 55%);
      border-top: 1px solid rgb(184 20 20);
      white-space: nowrap;
    }
    .subtitle {
      position: absolute;
      left: 50%;
      bottom: 13vh;
      transform: translateX(-50%);
      width: min(46rem, 80vw);
      text-align: center;
      text-shadow: 0 2px 3px #000, 0 0 12px #000;
    }
    .speaker {
      display: block;
      font-size: 0.66rem;
      letter-spacing: 0.32em;
      color: rgb(210 70 60);
      margin-bottom: 0.25rem;
    }
    .subtitle p {
      margin: 0;
      font-size: 1.05rem;
      line-height: 1.45;
      /* Typed out: the text is revealed by a mask that moves at a steady pace. */
      clip-path: inset(0 100% 0 0);
      animation: type calc(var(--type-s) * 1s) steps(40, end) forwards;
    }
    @keyframes type {
      to {
        clip-path: inset(0 0 0 0);
      }
    }
    .notice {
      position: absolute;
      right: 1.6rem;
      top: 1.6rem;
      padding: 0.45rem 0.8rem;
      font-size: 0.78rem;
      letter-spacing: 0.16em;
      background: rgb(16 14 12 / 85%);
      border-left: 3px solid rgb(184 20 20);
      animation: notice 4s ease-in-out forwards;
    }
    @keyframes notice {
      0% {
        opacity: 0;
        transform: translateY(-0.6rem);
      }
      10%,
      80% {
        opacity: 1;
        transform: none;
      }
      100% {
        opacity: 0;
      }
    }
  `,
})
export class StoryHud {
  protected readonly store = inject(GameStore);
  protected readonly awarenessLabel = computed(() => {
    switch (this.store.awareness()) {
      case 'watched':
        return 'WATCHED';
      case 'warned':
        return 'WARNED';
      case 'combat':
        return 'HUNTED';
      default:
        return '';
    }
  });

  protected typeSeconds(text: string): number {
    return Math.min(3, Math.max(0.6, text.length * 0.028));
  }
}
