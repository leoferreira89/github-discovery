import { Component, inject, output } from '@angular/core';
import { GameStore } from '../state/game-store';

/**
 * Searching a body (spec 0016), after VESPER's loot menu: an evidence envelope over the paused street, listing what
 * he had on him, one item per ruled line. Click a line to take it; TAKE ALL (E) takes everything; LEAVE (Esc) closes.
 * Positions are percent of VESPER's painting (ui/loot/menu_loot.webp, 232 × 173 in its own units).
 */
@Component({
  selector: 'app-loot-panel',
  host: { '(window:keydown)': 'onKey($event)' },
  template: `
    @if (store.loot(); as loot) {
      <div class="envelope" role="dialog" aria-modal="true" [attr.aria-label]="loot.title">
        <h2>{{ loot.title }}</h2>
        @for (it of loot.items.slice(0, 6); track $index; let i = $index) {
          <button type="button" class="line" [style.top.%]="29.8 + i * 7.8" (click)="take.emit(i)">
            <img [src]="it.icon" alt="" />
            <span class="label">{{ it.label }}</span>
            @if (it.clue) {
              <span class="stamp">CLUE</span>
            }
          </button>
        } @empty {
          <p class="none">NOTHING ELSE ON HIM.</p>
        }
        <button type="button" class="act take" (click)="takeAll.emit()">TAKE ALL &nbsp;[E]</button>
        <button type="button" class="act leave" (click)="leave.emit(false)">LEAVE &nbsp;[TAB]</button>
      </div>
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      background: rgb(0 0 0 / 0.45);
      animation: fade 0.25s ease both;
    }
    /* Mounted with the other reading panels: no dim and no clicks until it has something to show. */
    :host(:not(:has(> *))) {
      background: none;
      pointer-events: none;
    }
    .envelope {
      position: relative;
      width: min(720px, 82vw, calc(88vh * 696 / 519));
      aspect-ratio: 696 / 519;
      background: url('/ui/loot/menu_loot.webp') center / 100% 100% no-repeat;
      container-type: inline-size;
      filter: drop-shadow(0 18px 30px rgb(0 0 0 / 0.6));
      color: rgb(41 31 23);
      font-family: 'Courier New', Courier, monospace;
    }
    h2 {
      position: absolute;
      left: 5.6%;
      top: 15.6%;
      width: 88.8%;
      height: 11%;
      margin: 0;
      display: grid;
      place-items: center;
      font: 700 3.6cqw Georgia, 'Times New Roman', serif;
      letter-spacing: 0.12em;
      color: rgb(158 26 20);
    }
    .line {
      position: absolute;
      left: 8.6%;
      width: 81.9%;
      height: 6.9%;
      display: flex;
      align-items: flex-end;
      gap: 1.6cqw;
      padding: 0 1cqw 0.4cqw;
      border: 0;
      background: transparent;
      color: inherit;
      font: 700 2.7cqw 'Courier New', Courier, monospace;
      letter-spacing: 0.04em;
      text-align: left;
      cursor: pointer;
    }
    .line:hover,
    .line:focus-visible {
      background: rgb(158 26 20 / 0.1);
      color: rgb(158 26 20);
      outline: none;
    }
    .line img {
      height: 130%;
      align-self: center;
      filter: sepia(0.3);
    }
    .label {
      flex: 1;
    }
    .stamp {
      font: 700 2cqw Georgia, serif;
      letter-spacing: 0.15em;
      color: rgb(158 26 20);
      border: 0.25cqw solid currentColor;
      padding: 0 0.6cqw;
      transform: rotate(-4deg);
    }
    .none {
      position: absolute;
      left: 10%;
      top: 30%;
      margin: 0;
      font: 2.6cqw 'Courier New', Courier, monospace;
      color: rgb(92 74 56);
    }
    .act {
      position: absolute;
      top: 84.7%;
      width: 37.3%;
      height: 10.7%;
      border: 0;
      background: transparent;
      color: rgb(41 31 23);
      font: 700 2.8cqw Georgia, 'Times New Roman', serif;
      letter-spacing: 0.12em;
      cursor: pointer;
    }
    .act:hover,
    .act:focus-visible {
      background: rgb(158 26 20 / 0.1);
      color: rgb(158 26 20);
      outline: none;
    }
    .take {
      left: 9.3%;
    }
    .leave {
      left: 53.2%;
    }
    @keyframes fade {
      from {
        opacity: 0;
      }
    }
  `,
})
export class LootPanel {
  protected readonly store = inject(GameStore);
  readonly take = output<number>();
  readonly takeAll = output<void>();
  /** `true`: closed with Esc (the street comes back paused, as Esc cannot lock the pointer). */
  readonly leave = output<boolean>();

  protected onKey(e: KeyboardEvent): void {
    if (this.store.gameStatus() !== 'reading' || !this.store.loot() || e.repeat) return;
    if (e.code === 'KeyE' || e.code === 'Enter') {
      e.preventDefault();
      this.takeAll.emit();
    } else if (e.code === 'Escape' || e.code === 'Tab') {
      e.preventDefault();
      this.leave.emit(e.code === 'Escape');
    } else if (/^Digit[1-6]$/.test(e.code)) {
      e.preventDefault();
      this.take.emit(Number(e.code.slice(5)) - 1);
    }
  }
}
