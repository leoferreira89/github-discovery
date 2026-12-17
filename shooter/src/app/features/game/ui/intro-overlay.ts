import { Component, inject } from '@angular/core';
import { GameStore } from '../state/game-store';

/** Opening shot dressing (spec 0007): letterbox bars, the place's name in serif, and how to skip. */
@Component({
  selector: 'app-intro-overlay',
  template: `
    <div class="bar top"></div>
    <div class="bar bottom"></div>
    <div class="caption">
      <h2>{{ store.introCaption().title }}</h2>
      <div class="rule"></div>
      <p>{{ store.introCaption().subtitle }}</p>
    </div>
    @if (store.subtitle(); as s) {
      @for (k of [s.id]; track k) {
        <p class="line" aria-live="polite"><span>{{ s.speaker }}</span> {{ s.text }}</p>
      }
    }
    <p class="skip">Enter · Space · Click &nbsp; skip</p>
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      pointer-events: none;
      font-family: Georgia, 'Times New Roman', Times, serif;
      color: rgb(237 230 214);
    }
    .bar {
      position: absolute;
      left: 0;
      right: 0;
      height: 11vh;
      background: #000;
      animation: bar-in 0.9s cubic-bezier(0.2, 0.8, 0.3, 1) both;
    }
    .top {
      top: 0;
      --from: -100%;
    }
    .bottom {
      bottom: 0;
      --from: 100%;
    }
    @keyframes bar-in {
      from {
        transform: translateY(var(--from));
      }
    }
    .caption {
      position: absolute;
      left: 6.25vw;
      bottom: 16vh;
      opacity: 0;
      animation: caption 7.5s ease-in-out 1.2s forwards;
    }
    h2 {
      margin: 0;
      font-size: clamp(1.6rem, 5vh, 3.4rem);
      font-weight: 700;
      letter-spacing: 0.12em;
      text-shadow: 2px 2px 0 rgb(0 0 0 / 85%);
    }
    .rule {
      width: 12rem;
      height: 2px;
      margin: 0.45rem 0 0.4rem 0.2rem;
      background: rgb(184 20 20);
    }
    p {
      margin: 0 0 0 0.2rem;
      font-size: clamp(0.65rem, 1.6vh, 0.95rem);
      letter-spacing: 0.32em;
      color: rgb(210 70 70);
    }
    @keyframes caption {
      0% {
        opacity: 0;
        transform: translateY(0.6rem);
      }
      18%,
      78% {
        opacity: 1;
        transform: none;
      }
      100% {
        opacity: 0;
      }
    }
    /* What is said under the flight (spec 0037: Thomas, coming onto Delancey), in the bottom bar. */
    .line {
      position: absolute;
      left: 50%;
      bottom: 3.2vh;
      width: min(40rem, 56vw);
      margin: 0;
      transform: translateX(-50%);
      text-align: center;
      font-family: 'Courier New', Courier, monospace;
      font-size: clamp(0.7rem, 1.7vh, 0.95rem);
      line-height: 1.4;
    }
    .line span {
      color: rgb(210 70 70);
      letter-spacing: 0.2em;
      font-size: 0.8em;
    }
    .skip {
      position: absolute;
      right: 3vw;
      bottom: 3.6vh;
      margin: 0;
      font-family: Arial, Helvetica, sans-serif;
      font-size: clamp(0.58rem, 1.3vh, 0.75rem);
      letter-spacing: 0.2em;
      text-transform: uppercase;
      color: rgb(160 165 180);
    }
    @media (prefers-reduced-motion: reduce) {
      .bar,
      .caption {
        animation: none;
        opacity: 1;
      }
    }
  `,
})
export class IntroOverlay {
  protected readonly store = inject(GameStore);
}
