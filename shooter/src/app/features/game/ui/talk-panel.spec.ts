import { TestBed } from '@angular/core/testing';
import { GameStore } from '../state/game-store';
import { TalkPanel } from './talk-panel';

const VIEW = {
  title: 'LOOKOUT',
  sub: 'HIS BACK TO THE ALLEY DOOR.',
  choices: [
    { label: '"WHERE\'S HART?"', locked: false },
    { label: '"NICE NIGHT."', locked: false },
    { label: 'NEVERMIND', locked: false },
  ],
  line: null,
};

async function open() {
  const store = TestBed.inject(GameStore);
  const fixture = TestBed.createComponent(TalkPanel);
  const picked: number[] = [];
  fixture.componentInstance.choose.subscribe((i) => picked.push(i));
  store.status('reading');
  store.talk.set(VIEW);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const buttons = () => Array.from(el.querySelectorAll<HTMLButtonElement>('.choices button'));
  const selected = () => buttons().findIndex((b) => b.classList.contains('selected'));
  const key = async (code: string) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code }));
    await fixture.whenStable();
  };
  return { fixture, picked, buttons, selected, key };
}

describe('TalkPanel choices', () => {
  it('opens with nothing highlighted', async () => {
    const t = await open();
    expect(t.selected()).toBe(-1);
  });

  it('highlights on hover, and the arrows go on from there', async () => {
    const t = await open();
    t.buttons()[1].dispatchEvent(new MouseEvent('mouseenter'));
    await t.fixture.whenStable();
    expect(t.selected()).toBe(1);
    await t.key('ArrowDown');
    expect(t.selected()).toBe(2);
    await t.key('Enter');
    expect(t.picked).toEqual([2]);
  });

  it('says a clicked choice once', async () => {
    const t = await open();
    t.buttons()[0].click();
    expect(t.picked).toEqual([0]);
  });

  it('still says a choice by its number', async () => {
    const t = await open();
    await t.key('Digit2');
    expect(t.picked).toEqual([1]);
  });
});
