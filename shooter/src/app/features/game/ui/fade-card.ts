import { Component, inject } from '@angular/core';
import { GameStore } from '../state/game-store';

/**
 * A fade to black (spec 0037): the screen goes dark, a place card in serif over it ("GARNET STREET → DELANCEY"), and
 * whatever is said in the dark as a subtitle (Mrs. Abernathy through her door, Thomas on the way).
 */
@Component({
  selector: 'app-fade-card',
  template: `
    @let card = store.fadeCard();
    @if (card) {
      @for (k of [card]; track k) {
        <h2>{{ card }}</h2>
      }
    }
    @if (store.subtitle(); as s) {
      @for (k of [s.id]; track k) {
        <div class="subtitle" aria-live="polite">
          <span class="speaker">{{ s.speaker }}</span>
          <p>{{ s.text }}</p>
        </div>
      }
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      pointer-events: none;
      background: #000;
      color: rgb(237 230 214);
      animation: black 0.5s ease both;
    }
    @keyframes black {
      from {
        opacity: 0;
      }
    }
    h2 {
      position: absolute;
      top: 42%;
      left: 0;
      right: 0;
      margin: 0;
      text-align: center;
      font-family: Georgia, 'Times New Roman', Times, serif;
      font-size: clamp(1.1rem, 3.4vh, 2.2rem);
      font-weight: 700;
      letter-spacing: 0.22em;
      animation: card 0.9s ease 0.2s both;
    }
    @keyframes card {
      from {
        opacity: 0;
        transform: translateY(0.4rem);
      }
    }
    .subtitle {
      position: absolute;
      left: 50%;
      bottom: 13vh;
      width: min(46rem, 86vw);
      transform: translateX(-50%);
      text-align: center;
      font-family: 'Courier New', Courier, monospace;
      animation: card 0.4s ease both;
    }
    .speaker {
      display: block;
      margin-bottom: 0.3rem;
      font-size: 0.66rem;
      letter-spacing: 0.24em;
      color: rgb(210 70 70);
    }
    .subtitle p {
      margin: 0;
      font-size: 1.05rem;
      line-height: 1.45;
    }
    @media (prefers-reduced-motion: reduce) {
      :host,
      h2,
      .subtitle {
        animation: none;
      }
    }
  `,
})
export class FadeCard {
  protected readonly store = inject(GameStore);
}
