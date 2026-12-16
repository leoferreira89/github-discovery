import { Component, computed, DestroyRef, effect, inject, output, signal } from '@angular/core';
import { GameStore } from '../state/game-store';
import { choiceKey, NO_CHOICE } from './choice-cursor';

/** Characters a second as a line types out. */
const TYPE_SPEED = 55;

/**
 * A conversation (spec 0017), after VESPER's `show_choices` and dialog box: the street darkens; who Thomas is
 * talking to in red, what he sees under it, and what he can say (1–9 or a click; "[CHARISMA n]" lines he hasn't the
 * voice for are greyed but can still be tried). The street lets the pointer go while he talks; the mouse and the
 * arrows share one highlight (hover or ↑/↓ moves it, a click or Enter says it). The answer types out line by line: E,
 * Space or a click to go on. Esc walks off.
 */
@Component({
  selector: 'app-talk-panel',
  host: { '(window:keydown)': 'onKey($event)' },
  template: `
    @if (store.talk(); as talk) {
      <section class="talk" role="dialog" aria-modal="true" [attr.aria-label]="talk.title">
        <h2>{{ talk.title }}</h2>
        <p class="sub">{{ talk.sub }}</p>
        @if (talk.line; as line) {
          <div class="line" tabindex="-1" (click)="advance()" (keydown.enter)="advance()">
            <span class="speaker" [class.thomas]="line.speaker === 'THOMAS'">{{ line.speaker }}</span>
            <p aria-live="polite">{{ typed() }}<span class="rest">{{ rest() }}</span></p>
            <span class="hint">{{ typing() ? '' : 'E · click — go on' }}</span>
          </div>
        } @else if (talk.choices) {
          <ol class="choices" (mouseleave)="selected.set(-1)">
            @for (c of talk.choices; track $index; let i = $index) {
              <li>
                <!-- Not focused by the mouse: Enter then goes through onKey only, never twice. -->
                <button
                  type="button"
                  [class.locked]="c.locked"
                  [class.selected]="selected() === i"
                  [attr.aria-current]="selected() === i ? 'true' : null"
                  (mouseenter)="selected.set(i)"
                  (mousedown)="$event.preventDefault()"
                  (click)="say(i, $event)"
                >
                  <kbd>{{ i + 1 }}</kbd>{{ c.label }}
                </button>
              </li>
            }
          </ol>
          <span class="hint">↑↓ · 1–{{ talk.choices.length }} · click to say it &nbsp;·&nbsp; Tab walk away</span>
        }
      </section>
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      font-family: 'Courier New', Courier, monospace;
      color: rgb(217 209 191);
    }
    /* A light dim, darker only behind the words, so the street stays in view. */
    :host::before {
      content: '';
      position: absolute;
      inset: 0;
      background: radial-gradient(ellipse 60% 55% at center, rgb(3 3 5 / 0.55), rgb(3 3 5 / 0.15));
      animation: fade 0.8s ease both;
      pointer-events: none;
    }
    .talk {
      position: relative;
    }
    /* Mounted with the other reading panels: nothing shown, no dim, no clicks. */
    :host(:not(:has(> *))) {
      pointer-events: none;
    }
    :host(:not(:has(> *)))::before {
      display: none;
    }
    .talk {
      width: min(760px, 86vw);
      display: grid;
      justify-items: center;
      gap: 1rem;
      text-align: center;
    }
    h2 {
      margin: 0;
      font: 700 1.5rem Georgia, 'Times New Roman', serif;
      letter-spacing: 0.25em;
      color: rgb(217 51 51);
    }
    .sub {
      margin: 0 0 0.6rem;
      max-width: 40em;
      font-size: 1rem;
      line-height: 1.5;
      color: rgb(190 182 166);
      font-style: italic;
    }
    .choices {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 0.45rem;
      width: 100%;
      max-width: 36em;
    }
    .choices button {
      width: 100%;
      display: flex;
      gap: 0.8rem;
      align-items: baseline;
      padding: 0.55rem 0.9rem;
      border: 1px solid rgb(217 209 191 / 0.18);
      background: rgb(0 0 0 / 0.35);
      color: inherit;
      font: 1rem 'Courier New', Courier, monospace;
      text-align: left;
      cursor: pointer;
    }
    .choices button.selected,
    .choices button:focus-visible {
      border-color: rgb(217 51 51 / 0.8);
      color: rgb(255 240 220);
      outline: none;
    }
    .choices button.locked {
      color: rgb(150 144 132);
    }
    kbd {
      font: 700 0.8rem 'Courier New', Courier, monospace;
      color: rgb(217 51 51);
    }
    .line {
      width: 100%;
      max-width: 40em;
      min-height: 8.5rem;
      padding: 1rem 1.4rem;
      border-top: 1px solid rgb(217 51 51 / 0.5);
      border-bottom: 1px solid rgb(217 51 51 / 0.5);
      background: rgb(0 0 0 / 0.45);
      cursor: pointer;
      text-align: left;
      outline: none;
    }
    .speaker {
      font: 700 0.8rem Georgia, serif;
      letter-spacing: 0.25em;
      color: rgb(217 51 51);
    }
    .speaker.thomas {
      color: rgb(214 176 106);
    }
    .line p {
      margin: 0.5rem 0;
      font-size: 1.15rem;
      line-height: 1.55;
    }
    .rest {
      visibility: hidden;
    }
    .hint {
      font-size: 0.75rem;
      letter-spacing: 0.12em;
      color: rgb(150 144 132);
      text-transform: uppercase;
    }
    @keyframes fade {
      from {
        opacity: 0;
      }
    }
  `,
})
export class TalkPanel {
  protected readonly store = inject(GameStore);
  readonly choose = output<number>();
  readonly next = output<void>();
  /** `true`: Esc (the street comes back paused, as Esc cannot lock the pointer). */
  readonly leave = output<boolean>();

  private readonly shown = signal(0);
  private readonly text = computed(() => this.store.talk()?.line?.text ?? '');
  protected readonly typed = computed(() => this.text().slice(0, this.shown()));
  /** The rest, laid out but hidden, so the box doesn't grow as it types. */
  protected readonly rest = computed(() => this.text().slice(this.shown()));
  protected readonly typing = computed(() => this.shown() < this.text().length);
  /** The highlighted choice, shared by hover and the arrows (NO_CHOICE: none). */
  protected readonly selected = signal(NO_CHOICE);

  constructor() {
    // Each new line types out from the start.
    effect(() => {
      this.text();
      this.shown.set(0);
    });
    // Back to the choices (or a new talk): nothing highlighted, so Enter mashed through an answer says nothing.
    effect(() => {
      void this.store.talk()?.choices;
      this.selected.set(NO_CHOICE);
    });
    const timer = setInterval(() => {
      if (this.typing()) this.shown.update((n) => n + 1);
    }, 1000 / TYPE_SPEED);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  /** A line still typing shows all of it; a line read goes on. */
  protected advance(): void {
    if (this.typing()) this.shown.set(this.text().length);
    else this.next.emit();
  }

  /** A click on a choice: said once, and the click goes no further (never a shot when the street comes back). */
  protected say(i: number, e: MouseEvent): void {
    e.preventDefault();
    e.stopPropagation();
    this.choose.emit(i);
  }

  protected onKey(e: KeyboardEvent): void {
    const talk = this.store.talk();
    if (this.store.gameStatus() !== 'reading' || !talk || e.repeat) return;
    if (e.code === 'Escape' || e.code === 'Tab') {
      // Tab: straight back to the street (Esc pauses, as it cannot lock the pointer).
      e.preventDefault();
      this.leave.emit(e.code === 'Escape');
    } else if (talk.line && ['KeyE', 'Enter', 'Space'].includes(e.code)) {
      e.preventDefault();
      this.advance();
    } else if (talk.choices) {
      const r = choiceKey(e.code, this.selected(), talk.choices.length);
      if (!r) return;
      e.preventDefault();
      this.selected.set(r.selected);
      if (r.pick !== null) this.choose.emit(r.pick);
    }
  }
}
