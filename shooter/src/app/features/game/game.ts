import { afterNextRender, Component, DestroyRef, ElementRef, inject, viewChild } from '@angular/core';
import { GameEngine } from './engine/game-engine';
import { GameStore } from './state/game-store';
import { GameOverlay } from './ui/game-overlay';
import { Hud } from './ui/hud';

/** Hosts the WebGL canvas and wires the engine to the signal store. */
@Component({
  selector: 'app-game',
  imports: [Hud, GameOverlay],
  template: `
    <canvas #canvas aria-label="Game view" role="img"></canvas>
    @if (store.gameStatus() !== 'menu') {
      <app-hud />
    }
    <app-game-overlay (playRequested)="play()" />
  `,
  styles: `
    :host {
      position: fixed;
      inset: 0;
      display: block;
      overflow: hidden;
      background: #0b1018;
    }
    canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
  `,
})
export class Game {
  protected readonly store = inject(GameStore);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private engine?: GameEngine;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.engine = new GameEngine(this.canvas().nativeElement, this.store);
    });
    destroyRef.onDestroy(() => this.engine?.dispose());
  }

  protected play(): void {
    this.engine?.play();
  }
}
