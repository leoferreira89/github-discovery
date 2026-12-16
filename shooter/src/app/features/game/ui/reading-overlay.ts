import { Component, inject, output } from '@angular/core';
import { GameStore } from '../state/game-store';

/**
 * Status 'reading' (spec 0011): a painted room (VESPER's Pierce & Hart office) with spots to look at, and/or a clue:
 * its painting and what Thomas makes of it, typed on a card. E, Esc or a click puts the clue away; Esc in a room goes
 * back to the street.
 */
@Component({
  selector: 'app-reading-overlay',
  host: { '(window:keydown)': 'onKey($event)' },
  template: `
    @if (store.room(); as room) {
      <section class="room" [attr.aria-label]="room.title">
        <div class="painting">
          <img [src]="room.picture" alt="" />
          @for (h of room.hotspots; track h.id) {
            <button
              type="button"
              class="spot"
              [class.exit]="h.id === 'exit'"
              [style.left.%]="h.x"
              [style.top.%]="h.y"
              [style.width.%]="h.w"
              [style.height.%]="h.h"
              [disabled]="!!store.clue()"
              (click)="hotspot.emit(h.id)"
            >
              <span>{{ h.label }}</span>
            </button>
          }
        </div>
        <h2>{{ room.title }}</h2>
        <p class="hint">Click to look · Tab back to the street</p>
      </section>
    }

    @if (store.clue(); as clue) {
      <div class="clue-backdrop" tabindex="-1" (click)="closeClue.emit(false)" (keydown.enter)="closeClue.emit(false)">
        <article class="clue" [class.text-only]="!clue.picture" role="dialog" aria-modal="true" [attr.aria-label]="clue.title">
          @if (clue.picture) {
            <img [src]="clue.picture" alt="" />
          }
          <div class="card">
            @if (clue.isClue) {
              <span class="stamp">CLUE</span>
            }
            <h3>{{ clue.title }}</h3>
            <p>{{ clue.text }}</p>
            <span class="close">E · Tab · click &nbsp; put it away</span>
          </div>
        </article>
      </div>
    }
  `,
  styles: `
    :host {
      position: absolute;
      inset: 0;
      font-family: 'Courier New', Courier, monospace;
      color: rgb(236 228 210);
    }
    /* Mounted over the talk, the pockets and the counter: with no room or clue open, clicks go through to them. */
    :host(:not(:has(> *))) {
      pointer-events: none;
    }
    .room {
      position: absolute;
      inset: 0;
      background: #050505;
      display: grid;
      place-items: center;
      animation: fade 0.5s ease both;
    }
    .painting {
      position: relative;
      width: min(100vw, calc(100vh * 16 / 9));
      aspect-ratio: 16 / 9;
      filter: sepia(0.25) contrast(1.05);
    }
    .painting img {
      width: 100%;
      height: 100%;
      display: block;
    }
    .spot {
      position: absolute;
      border: 0;
      padding: 0;
      background: transparent;
      cursor: pointer;
      outline: none;
    }
    .spot span {
      position: absolute;
      left: 50%;
      bottom: calc(100% + 0.3rem);
      transform: translateX(-50%);
      white-space: nowrap;
      font: inherit;
      font-size: 0.75rem;
      letter-spacing: 0.18em;
      color: rgb(247 242 230);
      background: rgb(0 0 0 / 70%);
      border-bottom: 2px solid rgb(184 20 20);
      padding: 0.15rem 0.45rem;
      opacity: 0;
      transition: opacity 0.15s;
    }
    .spot:hover,
    .spot:focus-visible {
      box-shadow: inset 0 0 0 1px rgb(247 242 230 / 35%);
      background: rgb(255 240 200 / 7%);
    }
    .spot:hover span,
    .spot:focus-visible span {
      opacity: 1;
    }
    .room h2 {
      position: absolute;
      top: 1.2rem;
      left: 1.6rem;
      margin: 0;
      font-family: Georgia, serif;
      font-size: 1.1rem;
      letter-spacing: 0.2em;
      text-shadow: 2px 2px 0 #000;
    }
    .hint {
      position: absolute;
      bottom: 1rem;
      left: 50%;
      transform: translateX(-50%);
      margin: 0;
      font-size: 0.72rem;
      letter-spacing: 0.2em;
      color: rgb(200 196 186 / 70%);
    }
    .clue-backdrop {
      position: absolute;
      inset: 0;
      background: rgb(0 0 0 / 72%);
      display: grid;
      place-items: center;
      cursor: pointer;
      animation: fade 0.3s ease both;
    }
    .clue {
      display: flex;
      align-items: center;
      gap: 1.6rem;
      max-width: min(70rem, 92vw);
    }
    .clue img {
      width: min(40rem, 52vw);
      aspect-ratio: 3 / 2;
      object-fit: cover;
      box-shadow: 0 0 0 6px rgb(236 228 210), 8px 10px 0 6px rgb(0 0 0 / 60%);
      filter: sepia(0.2);
      transform: rotate(-1.2deg);
    }
    .card {
      position: relative;
      max-width: 24rem;
      padding: 1.1rem 1.2rem 1rem;
      background: rgb(226 214 186);
      color: rgb(30 26 22);
      box-shadow: 4px 5px 0 rgb(0 0 0 / 55%);
      transform: rotate(0.8deg);
    }
    .text-only .card {
      max-width: 30rem;
    }
    .stamp {
      position: absolute;
      top: 0.6rem;
      right: 0.8rem;
      padding: 0.05rem 0.4rem;
      border: 2px solid rgb(160 20 18);
      color: rgb(160 20 18);
      font-weight: 700;
      letter-spacing: 0.2em;
      font-size: 0.7rem;
      transform: rotate(6deg);
    }
    h3 {
      margin: 0 0 0.6rem;
      font-size: 0.82rem;
      letter-spacing: 0.24em;
      border-bottom: 1px solid rgb(30 26 22 / 40%);
      padding-bottom: 0.35rem;
    }
    .card p {
      margin: 0;
      font-size: 0.92rem;
      line-height: 1.45;
    }
    .close {
      display: block;
      margin-top: 0.9rem;
      font-size: 0.65rem;
      letter-spacing: 0.2em;
      color: rgb(30 26 22 / 60%);
    }
    @keyframes fade {
      from {
        opacity: 0;
      }
    }
  `,
})
export class ReadingOverlay {
  protected readonly store = inject(GameStore);
  readonly hotspot = output<string>();
  /** true when closed with Esc: the pointer cannot be locked from that key, so the game pauses instead. */
  readonly closeClue = output<boolean>();
  readonly leaveRoom = output<boolean>();

  protected onKey(e: KeyboardEvent): void {
    if (this.store.gameStatus() !== 'reading' || e.repeat) return;
    if (this.store.clue()) {
      if (['KeyE', 'Escape', 'Enter', 'Space', 'Tab'].includes(e.code)) {
        e.preventDefault();
        this.closeClue.emit(e.code === 'Escape');
      }
    } else if (this.store.room() && (e.code === 'Escape' || e.code === 'Tab')) {
      // Tab: straight back to the street (Esc pauses, as it cannot lock the pointer).
      e.preventDefault();
      this.leaveRoom.emit(e.code === 'Escape');
    }
  }
}
