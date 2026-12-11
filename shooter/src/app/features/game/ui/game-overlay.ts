import { afterRenderEffect, Component, ElementRef, inject, output, viewChild } from '@angular/core';
import { GameStore } from '../state/game-store';

/** Start / pause / game-over screens. Emits `playRequested` when the user wants to (re)enter the game. */
@Component({
  selector: 'app-game-overlay',
  templateUrl: './game-overlay.html',
  styleUrl: './game-overlay.scss',
})
export class GameOverlay {
  protected readonly store = inject(GameStore);
  readonly playRequested = output<void>();
  private readonly playButton = viewChild<ElementRef<HTMLButtonElement>>('playButton');

  constructor() {
    // Move focus to the primary action whenever an overlay screen appears.
    afterRenderEffect(() => {
      this.store.gameStatus();
      this.playButton()?.nativeElement.focus();
    });
  }
}
