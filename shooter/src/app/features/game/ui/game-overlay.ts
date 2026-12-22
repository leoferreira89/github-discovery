import { afterRenderEffect, Component, computed, effect, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import type { Attribute, Skill } from '../engine/progression';
import { GameStore } from '../state/game-store';
import type { HealKind } from '../engine/loot';
import { CaseFile } from './case-file';
import { ControlsList } from './controls-list';
import { GraphicsSettings } from './graphics-settings';

/** Pause and game-over screens (the title screen is `TitleScreen`). Emits when the user wants to play or go to the menu. */
@Component({
  selector: 'app-game-overlay',
  templateUrl: './game-overlay.html',
  styleUrl: './game-overlay.scss',
  imports: [CaseFile, ControlsList, GraphicsSettings],
  host: { '(document:keydown)': 'onKey($event)' },
})
export class GameOverlay {
  protected readonly store = inject(GameStore);
  readonly playRequested = output<void>();
  readonly menuRequested = output<void>();
  readonly spendAttribute = output<Attribute>();
  readonly spendSkill = output<Skill>();
  readonly useItem = output<HealKind>();
  /** Stat and skill points waiting (spec 0013). */
  protected readonly pointsToSpend = computed(() => {
    const p = this.store.progress();
    return p ? p.statPoints + p.skillPoints : 0;
  });
  private readonly playButton = viewChild<ElementRef<HTMLButtonElement>>('playButton');
  /**
   * Esc on the pause screen closes it, but a browser won't let Esc capture the mouse again: the street waits for a
   * click instead (Esc again brings the screen back).
   */
  protected readonly resumePrompt = signal(false);
  /** When the pause screen came up: the Esc that released the mouse can reach the page too, and must not close it. */
  private pausedAt = 0;

  constructor() {
    effect(() => {
      if (this.store.gameStatus() === 'paused') this.pausedAt = performance.now();
      this.resumePrompt.set(false);
    });
    // Move focus to the primary action whenever an overlay screen appears.
    afterRenderEffect(() => {
      this.store.gameStatus();
      this.store.caseFileOpen();
      this.playButton()?.nativeElement.focus();
    });
  }

  /** Tab opens the case file from play (the engine) and Tab closes it, straight back to the street; Esc closes it to the pause screen. */
  protected onKey(e: KeyboardEvent): void {
    if (this.store.gameStatus() !== 'paused' || e.repeat) return;
    if (!this.store.caseFileOpen()) {
      if (e.code !== 'Escape' || performance.now() - this.pausedAt < 300) return;
      // After the other handlers: the controls list uses Esc to cancel a key change (and prevents the default).
      setTimeout(() => {
        if (!e.defaultPrevented) this.resumePrompt.update((v) => !v);
      });
      return;
    }
    if (e.code === 'Escape') {
      e.preventDefault();
      this.closeCaseFile(true);
    } else if (e.code === 'Tab') {
      e.preventDefault();
      this.store.caseFileOpen.set(false);
      this.playRequested.emit();
    }
  }

  /** A thing from his pockets: back to the street, where he uses it. */
  protected use(kind: HealKind): void {
    this.store.caseFileOpen.set(false);
    this.useItem.emit(kind);
    this.playRequested.emit();
  }

  /**
   * Closing the case file goes back where it was opened from: the pause screen, or play (Tab). From play a click on
   * Close resumes at once; Esc can't capture the mouse again, so it leaves the "click to resume" prompt instead.
   */
  protected closeCaseFile(byEsc: boolean): void {
    this.store.caseFileOpen.set(false);
    if (!this.store.caseFileFromPlay()) return;
    if (byEsc) this.resumePrompt.set(true);
    else this.playRequested.emit();
  }
}
