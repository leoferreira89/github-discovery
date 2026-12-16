import { TestBed } from '@angular/core/testing';
import { GameStore } from '../state/game-store';
import { GameOverlay } from './game-overlay';

describe('GameOverlay', () => {
  it('shows nothing on the title screen, while playing or during the intro', async () => {
    const store = TestBed.inject(GameStore);
    const fixture = TestBed.createComponent(GameOverlay);
    for (const s of ['menu', 'intro', 'playing'] as const) {
      store.status(s);
      await fixture.whenStable();
      expect((fixture.nativeElement as HTMLElement).querySelector('[role="dialog"]')).toBeNull();
    }
  });

  it('pauses with Resume and Main menu', async () => {
    const store = TestBed.inject(GameStore);
    const fixture = TestBed.createComponent(GameOverlay);
    let played = false;
    let menu = false;
    fixture.componentInstance.playRequested.subscribe(() => (played = true));
    fixture.componentInstance.menuRequested.subscribe(() => (menu = true));
    store.status('paused');
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Paused');
    el.querySelector<HTMLButtonElement>('button.play')?.click();
    el.querySelector<HTMLButtonElement>('button.menu')?.click();
    expect(played).toBe(true);
    expect(menu).toBe(true);
  });

  it('shows the game over results', async () => {
    const store = TestBed.inject(GameStore);
    const fixture = TestBed.createComponent(GameOverlay);
    store.mode.set('arena');
    store.status('gameover');
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Game Over');
    expect(el.querySelector('button.play')?.textContent).toContain('Play again');
  });

  it('tells the story its own way when Thomas dies, and keeps the case notes in the pause menu (spec 0011)', async () => {
    const store = TestBed.inject(GameStore);
    const fixture = TestBed.createComponent(GameOverlay);
    store.mode.set('story');
    store.status('gameover');
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Lights Out');
    expect(el.querySelector('button.play')?.textContent).toContain('Try again');
    store.event({ type: 'case-notes', notes: [{ id: 'poster', title: 'WANTED POSTER', text: 'WANTED', picture: null }] });
    store.status('paused');
    await fixture.whenStable();
    expect(el.querySelector('.notes summary')?.textContent).toContain('WANTED POSTER');
  });

  it('tells a capture apart from a death (spec 0031 #11)', async () => {
    const store = TestBed.inject(GameStore);
    const fixture = TestBed.createComponent(GameOverlay);
    store.mode.set('story');
    store.event({ type: 'captured' });
    store.status('gameover');
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Taken Alive');
    store.status('playing');
    expect(store.captured()).toBe(false);
  });
});
