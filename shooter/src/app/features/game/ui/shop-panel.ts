import { Component, inject, output } from '@angular/core';
import { GameStore } from '../state/game-store';

/**
 * Morelli & Sons' counter (spec 0023): a gunsmith's price ticket over the paused street. Old Morelli's last word at the
 * top, the goods one per line with their price; click a line (or 1–5) to buy it. LEAVE (E or Esc) closes.
 */
@Component({
  selector: 'app-shop-panel',
  host: { '(window:keydown)': 'onKey($event)' },
  template: `
    @if (store.shop(); as shop) {
      <div class="ticket" role="dialog" aria-modal="true" [attr.aria-label]="shop.title">
        <h2>{{ shop.title }}</h2>
        <p class="trade">GUNSMITHS · EST. 1911</p>
        <p class="line">“{{ shop.line }}”</p>
        <ol>
          @for (it of shop.items; track it.label; let i = $index) {
            <li>
              <button type="button" [disabled]="it.owned" [class.dear]="!it.affordable && !it.owned" (click)="buy.emit(i)">
                <kbd>{{ i + 1 }}</kbd>
                <span class="what">
                  <span class="label">{{ it.label }}</span>
                  <span class="note">{{ it.note }}</span>
                </span>
                <span class="price">{{ it.owned ? 'YOURS' : '$' + it.price }}</span>
              </button>
            </li>
          }
        </ol>
        <p class="money">IN YOUR POCKET <strong>\${{ shop.money }}</strong></p>
        <button type="button" class="leave" (click)="leave.emit(false)">LEAVE &nbsp;[TAB]</button>
      </div>
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      background: rgb(0 0 0 / 0.5);
      animation: fade 0.25s ease both;
    }
    /* Mounted with the other reading panels: no dim and no clicks until it has something to show. */
    :host(:not(:has(> *))) {
      background: none;
      pointer-events: none;
    }
    .ticket {
      width: min(560px, 90vw);
      max-height: 92vh;
      overflow: auto;
      padding: 28px 34px 22px;
      background:
        repeating-linear-gradient(0deg, transparent 0 33px, rgb(120 90 60 / 0.12) 33px 34px),
        linear-gradient(180deg, rgb(236 224 196), rgb(220 204 170));
      border: 2px solid rgb(64 44 26);
      box-shadow:
        inset 0 0 0 6px rgb(236 224 196),
        inset 0 0 0 7px rgb(158 26 20 / 0.6),
        0 18px 40px rgb(0 0 0 / 0.65);
      color: rgb(41 31 23);
      font-family: 'Courier New', Courier, monospace;
    }
    h2 {
      margin: 0;
      text-align: center;
      font: 700 30px Georgia, 'Times New Roman', serif;
      letter-spacing: 0.14em;
      color: rgb(158 26 20);
    }
    .trade {
      margin: 2px 0 14px;
      text-align: center;
      font: 700 11px Georgia, serif;
      letter-spacing: 0.32em;
      color: rgb(92 74 56);
    }
    .line {
      margin: 0 0 14px;
      text-align: center;
      font: italic 16px Georgia, serif;
      min-height: 2.6em;
    }
    ol {
      list-style: none;
      margin: 0;
      padding: 0;
      border-top: 1px dashed rgb(64 44 26 / 0.5);
    }
    li {
      border-bottom: 1px dashed rgb(64 44 26 / 0.5);
    }
    li button {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 8px 6px;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    li button:hover:not(:disabled),
    li button:focus-visible {
      background: rgb(158 26 20 / 0.1);
      color: rgb(158 26 20);
      outline: none;
    }
    li button:disabled {
      cursor: default;
      opacity: 0.55;
    }
    li button.dear .price {
      color: rgb(150 120 90);
      text-decoration: line-through;
    }
    kbd {
      font: 700 12px 'Courier New', monospace;
      border: 1px solid currentColor;
      padding: 0 5px;
    }
    .what {
      flex: 1;
      display: grid;
    }
    .label {
      font-weight: 700;
      font-size: 15px;
      letter-spacing: 0.05em;
    }
    .note {
      font-size: 12px;
      color: rgb(92 74 56);
    }
    .price {
      font: 700 18px Georgia, serif;
    }
    .money {
      margin: 14px 0 6px;
      text-align: right;
      font-size: 13px;
      letter-spacing: 0.1em;
    }
    .money strong {
      font: 700 20px Georgia, serif;
      color: rgb(158 26 20);
    }
    .leave {
      display: block;
      margin: 6px auto 0;
      padding: 6px 18px;
      border: 1px solid rgb(64 44 26);
      background: transparent;
      color: inherit;
      font: 700 15px Georgia, serif;
      letter-spacing: 0.14em;
      cursor: pointer;
    }
    .leave:hover,
    .leave:focus-visible {
      background: rgb(158 26 20 / 0.1);
      color: rgb(158 26 20);
      outline: none;
    }
    @keyframes fade {
      from {
        opacity: 0;
      }
    }
  `,
})
export class ShopPanel {
  protected readonly store = inject(GameStore);
  readonly buy = output<number>();
  /** `true`: closed with Esc (the street comes back paused, as Esc cannot lock the pointer). */
  readonly leave = output<boolean>();

  protected onKey(e: KeyboardEvent): void {
    if (this.store.gameStatus() !== 'reading' || !this.store.shop() || e.repeat) return;
    if (e.code === 'KeyE' || e.code === 'Enter' || e.code === 'Tab') {
      e.preventDefault();
      this.leave.emit(false);
    } else if (e.code === 'Escape') {
      e.preventDefault();
      this.leave.emit(true);
    } else if (/^Digit[1-5]$/.test(e.code)) {
      e.preventDefault();
      this.buy.emit(Number(e.code.slice(5)) - 1);
    }
  }
}
