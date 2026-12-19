import { Component, computed, inject, output } from '@angular/core';
import { GameStore } from '../state/game-store';

/** End of a chapter (spec 0011): the outro line typed out, then the case file's tally on a sheet of paper. */
@Component({
  selector: 'app-chapter-results',
  template: `
    @if (store.results(); as r) {
      <div class="grain" aria-hidden="true"></div>
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="results-title">
        <p class="outro">{{ r.outro }}</p>
        <h1 id="results-title">{{ r.chapter }}</h1>
        <h2>{{ r.title }}</h2>
        <div class="rule" aria-hidden="true"></div>
        <dl>
          <div><dt>TIME</dt><dd>{{ time() }}</dd></div>
          <div><dt>CLUES</dt><dd>{{ r.clues }} / {{ r.cluesTotal }}</dd></div>
          <div><dt>MEN DOWN</dt><dd>{{ r.kills }}</dd></div>
          <div><dt>TAKEDOWNS</dt><dd>{{ r.takedowns }}</dd></div>
          <div><dt>SPOTTED</dt><dd>{{ r.spotted }}</dd></div>
          <div><dt>LEFT BY</dt><dd>{{ r.exit }}</dd></div>
          @if (r.extra; as x) {
            <div><dt>{{ x.label }}</dt><dd>{{ x.value }}</dd></div>
          }
        </dl>
        @if (r.bonuses.length) {
          <ul class="bonuses">
            @for (b of r.bonuses; track b) {
              <li>{{ b }}</li>
            }
          </ul>
        }
        <p class="next">{{ r.next ?? (r.exit === 'THE TRUNK' ? 'NEXT: DOCK SEVEN, FROM THE INSIDE' : 'NEXT: DOCK SEVEN') }}</p>
        <div class="actions">
          @if (r.canContinue) {
            <button type="button" class="go" (click)="next.emit()">CONTINUE</button>
          }
          <button type="button" (click)="menu.emit()">MAIN MENU</button>
        </div>
      </section>
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      background: radial-gradient(ellipse at center, rgb(24 22 20) 0%, #000 80%);
      font-family: 'Courier New', Courier, monospace;
      color: rgb(236 228 210);
      animation: fade 1.2s ease both;
    }
    .grain {
      position: absolute;
      inset: 0;
      opacity: 0.12;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
      pointer-events: none;
    }
    .sheet {
      position: relative;
      width: min(34rem, 90vw);
      text-align: center;
    }
    .outro {
      margin: 0 0 2.2rem;
      font-size: 0.95rem;
      line-height: 1.6;
      color: rgb(210 204 190);
    }
    h1 {
      margin: 0;
      font-family: Georgia, serif;
      font-size: 2.4rem;
      letter-spacing: 0.14em;
    }
    h2 {
      margin: 0.2rem 0 0;
      font-size: 0.85rem;
      letter-spacing: 0.34em;
      color: rgb(210 70 70);
    }
    .rule {
      width: 10rem;
      height: 2px;
      margin: 1rem auto 1.2rem;
      background: rgb(184 20 20);
    }
    dl {
      margin: 0 auto;
      width: 18rem;
      display: grid;
      gap: 0.35rem;
    }
    dl div {
      display: flex;
      justify-content: space-between;
      border-bottom: 1px dotted rgb(236 228 210 / 30%);
    }
    dt,
    dd {
      margin: 0;
      letter-spacing: 0.18em;
      font-size: 0.85rem;
    }
    .bonuses {
      list-style: none;
      padding: 0;
      margin: 1.2rem 0 0;
      font-size: 0.75rem;
      letter-spacing: 0.2em;
      color: rgb(232 180 90);
    }
    .bonuses li {
      margin: 0.25rem 0;
    }
    .next {
      margin: 1.8rem 0 1rem;
      font-size: 0.72rem;
      letter-spacing: 0.34em;
      color: rgb(200 196 186 / 70%);
    }
    button {
      font: inherit;
      letter-spacing: 0.3em;
      color: rgb(247 242 230);
      background: transparent;
      border: 0;
      border-bottom: 2px solid rgb(184 20 20);
      padding: 0.3rem 0.1rem;
      cursor: pointer;
    }
    .actions {
      display: flex;
      justify-content: center;
      gap: 2.4rem;
    }
    button.go {
      color: rgb(232 180 90);
    }
    button:focus-visible {
      outline: 1px solid rgb(232 180 90);
      outline-offset: 4px;
    }
    @keyframes fade {
      from {
        opacity: 0;
      }
    }
  `,
})
export class ChapterResultsScreen {
  protected readonly store = inject(GameStore);
  readonly menu = output<void>();
  /** On to the next chapter (spec 0043). */
  readonly next = output<void>();
  protected readonly time = computed(() => {
    const t = Math.round(this.store.results()?.time ?? 0);
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  });
}
