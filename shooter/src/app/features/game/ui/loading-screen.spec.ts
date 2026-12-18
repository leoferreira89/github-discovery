import { TestBed } from '@angular/core/testing';
import { GameStore } from '../state/game-store';
import { LOADING_ART, LOADING_LINES, LoadingScreen } from './loading-screen';

describe('LoadingScreen', () => {
  it('shows LOADING, the bar and its percentage while loading', async () => {
    const store = TestBed.inject(GameStore);
    store.event({ type: 'loading', progress: 0.42, ready: false });
    const fixture = TestBed.createComponent(LoadingScreen);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Loading');
    expect(el.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('42');
    expect(el.querySelector('.pct')?.textContent).toContain('42%');
    expect(el.querySelector('app-begin-prompt')).toBeNull();
    expect(el.querySelector('.line')?.textContent?.trim()).toBeTruthy();
    expect(LOADING_ART.some((a) => el.querySelector<HTMLElement>('.bg')?.style.backgroundImage.includes(a))).toBe(true);
  });

  it('once ready, the bar gives way to CLICK TO BEGIN, which emits begin (click or Enter)', async () => {
    const store = TestBed.inject(GameStore);
    store.event({ type: 'loading', progress: 1, ready: true });
    const fixture = TestBed.createComponent(LoadingScreen);
    let begun = 0;
    fixture.componentInstance.begin.subscribe(() => begun++);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="progressbar"]')).toBeNull();
    el.querySelector<HTMLButtonElement>('app-begin-prompt button')?.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
    expect(begun).toBe(2);
  });

  it('as a room cover: no bar and no click', async () => {
    TestBed.inject(GameStore).event({ type: 'loading', progress: 1, ready: true });
    const fixture = TestBed.createComponent(LoadingScreen);
    fixture.componentRef.setInput('cover', true);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="progressbar"]')).toBeNull();
    expect(el.querySelector('app-begin-prompt')).toBeNull();
  });

  it('keeps its lines short', () => {
    for (const line of LOADING_LINES) expect(line.length).toBeLessThan(100);
  });
});
