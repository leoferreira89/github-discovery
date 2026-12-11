import { TestBed } from '@angular/core/testing';
import { GameStore } from '../state/game-store';
import { GameOverlay } from './game-overlay';

describe('GameOverlay', () => {
  it('shows the start screen and emits play', async () => {
    const fixture = TestBed.createComponent(GameOverlay);
    let played = false;
    fixture.componentInstance.playRequested.subscribe(() => (played = true));
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Arena Ops');
    el.querySelector<HTMLButtonElement>('button.play')?.click();
    expect(played).toBe(true);
  });

  it('hides while playing and shows game over results', async () => {
    const store = TestBed.inject(GameStore);
    const fixture = TestBed.createComponent(GameOverlay);
    store.status('playing');
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="dialog"]')).toBeNull();

    store.status('gameover');
    await fixture.whenStable();
    expect(el.querySelector('h1')?.textContent).toContain('Game Over');
    expect(el.querySelector('button.play')?.textContent).toContain('Play again');
  });
});
