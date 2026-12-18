import { TestBed } from '@angular/core/testing';
import { MenuAudio } from './menu-audio';
import { TitleScreen } from './title-screen';

describe('TitleScreen (spec 0007)', () => {
  afterEach(() => vi.useRealTimers());

  it('shows the title and the options, NEW GAME first', async () => {
    const fixture = TestBed.createComponent(TitleScreen);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Arena Ops');
    const labels = [...el.querySelectorAll('nav button')].map((b) => b.textContent?.trim());
    // SELECT MAP is the dev map select (isDevMode: tests run in dev mode; production builds leave it out).
    expect(labels).toEqual(['NEW GAME', 'ARENA', 'CONTROLS', 'FULLSCREEN', 'SELECT MAP']);
  });

  it('fires a shot, fades out and then starts on NEW GAME', async () => {
    vi.useFakeTimers();
    const audio = TestBed.inject(MenuAudio);
    const shot = vi.spyOn(audio, 'shot');
    const leave = vi.spyOn(audio, 'leaveMenu');
    const fixture = TestBed.createComponent(TitleScreen);
    let started: string | false = false;
    fixture.componentInstance.start.subscribe((m) => (started = m));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('nav button')?.click();
    fixture.detectChanges();
    expect(shot).toHaveBeenCalled();
    expect(leave).toHaveBeenCalled();
    expect(el.querySelector('.fade')?.classList).toContain('out');
    expect(started).toBe(false);
    vi.advanceTimersByTime(700);
    expect(started).toBe('story');
  });

  it('opens and closes the controls panel', async () => {
    const fixture = TestBed.createComponent(TitleScreen);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    el.querySelectorAll<HTMLButtonElement>('nav button')[2].click();
    await fixture.whenStable();
    expect(el.querySelector('.controls')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('.controls .back')?.click();
    await fixture.whenStable();
    expect(el.querySelector('.controls')).toBeNull();
  });
});
