import { Component, signal } from '@angular/core';
import { type Action, ACTIONS, bind, bindings, canonical, codeLabel, RESERVED, resetBindings } from '../engine/bindings';

/**
 * The controls, and changing them (spec 0024): click an action, then press the key or mouse button for it. Esc
 * cancels. A key already in use swaps with the old one. Shown on the title screen and the pause screen.
 */
@Component({
  selector: 'app-controls-list',
  host: {
    // On the document: it hears the key before the screen around it (window) and can keep it from it.
    '(document:keydown)': 'onKey($event)',
    '(document:mousedown)': 'onMouse($event)',
    '(contextmenu)': '$event.preventDefault()',
  },
  template: `
    <dl>
      @for (a of actions; track a.id) {
        <div>
          <dt>{{ a.label }}</dt>
          <dd>
            <button
              type="button"
              class="key"
              [class.waiting]="waiting() === a.id"
              [attr.aria-label]="'Change the key for ' + a.label"
              (click)="listen(a.id, $event)"
            >
              {{ waiting() === a.id ? 'press a key…' : label(a.id) }}
            </button>
          </dd>
        </div>
      }
      <div class="fixed"><dt>Look</dt><dd>Mouse</dd></div>
      <div class="fixed"><dt>Switch gun · fists</dt><dd>1–5 · Wheel</dd></div>
      <div class="fixed"><dt>Pause</dt><dd>Esc</dd></div>
    </dl>
    <button type="button" class="reset" (click)="reset()">Default keys</button>
  `,
  styles: `
    :host {
      display: block;
    }
    dl {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
      gap: 0.3rem 2rem;
      margin: 0 0 1rem;
      font-size: clamp(0.78rem, 1.75vh, 1.02rem);
    }
    div {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid rgb(255 255 255 / 8%);
      padding-bottom: 0.2rem;
    }
    dt {
      color: rgb(233 233 238);
      letter-spacing: 0.06em;
    }
    dd {
      margin: 0;
      color: rgb(150 152 162);
    }
    .key {
      min-width: 7.5em;
      padding: 0.1rem 0.6rem;
      border: 1px solid rgb(255 255 255 / 18%);
      background: rgb(255 255 255 / 4%);
      color: rgb(233 233 238);
      font: inherit;
      letter-spacing: 0.05em;
      cursor: pointer;
    }
    .key:hover,
    .key:focus-visible {
      border-color: rgb(199 51 51);
      outline: none;
    }
    .key.waiting {
      border-color: rgb(199 51 51);
      color: rgb(199 51 51);
      font-style: italic;
    }
    .reset {
      padding: 0.2rem 0.8rem;
      border: 1px solid rgb(255 255 255 / 18%);
      background: transparent;
      color: rgb(150 152 162);
      font: inherit;
      font-size: 0.8rem;
      letter-spacing: 0.2em;
      text-transform: uppercase;
      cursor: pointer;
    }
    .reset:hover {
      color: rgb(233 233 238);
    }
  `,
})
export class ControlsList {
  protected readonly actions = ACTIONS;
  protected readonly waiting = signal<Action | null>(null);
  private readonly current = signal(bindings());

  /** True while waiting for a key: the screen around it should leave Esc alone. */
  get listening(): boolean {
    return this.waiting() !== null;
  }

  protected label(a: Action): string {
    return codeLabel(this.current()[a]);
  }

  protected listen(a: Action, e: MouseEvent): void {
    e.stopPropagation();
    // The click that opened it is not the new binding.
    setTimeout(() => this.waiting.set(a));
  }

  protected onKey(e: KeyboardEvent): void {
    const a = this.waiting();
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape') return this.waiting.set(null);
    if (RESERVED.test(e.code)) return;
    this.set(a, e.code);
  }

  protected onMouse(e: MouseEvent): void {
    const a = this.waiting();
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    this.set(a, `Mouse${e.button}`);
  }

  protected reset(): void {
    this.current.set(resetBindings());
  }

  private set(a: Action, code: string): void {
    this.current.set(bind(a, canonical(code)));
    this.waiting.set(null);
  }
}
