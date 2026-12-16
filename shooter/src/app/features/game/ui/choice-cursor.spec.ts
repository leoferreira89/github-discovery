import { choiceKey, NO_CHOICE, stepChoice } from './choice-cursor';

describe('stepChoice', () => {
  it('starts on the first going down and on the last going up', () => {
    expect(stepChoice(NO_CHOICE, 1, 3)).toBe(0);
    expect(stepChoice(NO_CHOICE, -1, 3)).toBe(2);
  });

  it('moves one line and wraps at both ends', () => {
    expect(stepChoice(0, 1, 3)).toBe(1);
    expect(stepChoice(2, 1, 3)).toBe(0);
    expect(stepChoice(0, -1, 3)).toBe(2);
  });

  it('treats a stale highlight past the end as nothing', () => {
    expect(stepChoice(5, 1, 3)).toBe(0);
  });

  it('has nothing to highlight with no choices', () => {
    expect(stepChoice(0, 1, 0)).toBe(NO_CHOICE);
  });
});

describe('choiceKey', () => {
  it('moves the highlight with the arrows and W/S without saying anything', () => {
    expect(choiceKey('ArrowDown', NO_CHOICE, 3)).toEqual({ selected: 0, pick: null });
    expect(choiceKey('KeyS', 0, 3)).toEqual({ selected: 1, pick: null });
    expect(choiceKey('ArrowUp', 0, 3)).toEqual({ selected: 2, pick: null });
    expect(choiceKey('KeyW', 2, 3)).toEqual({ selected: 1, pick: null });
  });

  it('says the highlighted choice with Enter or Space', () => {
    expect(choiceKey('Enter', 1, 3)).toEqual({ selected: 1, pick: 1 });
    expect(choiceKey('NumpadEnter', 0, 3)).toEqual({ selected: 0, pick: 0 });
    expect(choiceKey('Space', 2, 3)).toEqual({ selected: 2, pick: 2 });
  });

  it('ignores Enter with nothing highlighted (mashing through an answer)', () => {
    expect(choiceKey('Enter', NO_CHOICE, 3)).toBeNull();
    expect(choiceKey('Space', NO_CHOICE, 3)).toBeNull();
  });

  it('says a choice by its number, highlighting it', () => {
    expect(choiceKey('Digit2', NO_CHOICE, 3)).toEqual({ selected: 1, pick: 1 });
    expect(choiceKey('Numpad3', 0, 3)).toEqual({ selected: 2, pick: 2 });
    expect(choiceKey('Digit4', 0, 3)).toBeNull();
  });

  it('leaves other keys alone', () => {
    expect(choiceKey('KeyQ', 0, 3)).toBeNull();
    expect(choiceKey('Digit0', 0, 3)).toBeNull();
    expect(choiceKey('ArrowDown', NO_CHOICE, 0)).toBeNull();
  });
});
