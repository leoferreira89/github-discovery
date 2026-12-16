/**
 * The highlighted line of a list of choices (a conversation's answers), shared by the keyboard and the mouse: hover
 * moves it, the arrows move it, Enter says it. `-1` is nothing highlighted yet, so mashing Enter or Space through an
 * answer never says the first choice by accident. Pure: no DOM.
 */

/** No choice highlighted. */
export const NO_CHOICE = -1;

/** One step up (-1) or down (+1), wrapping; from nothing, down lands on the first and up on the last. */
export function stepChoice(selected: number, delta: -1 | 1, count: number): number {
  if (count <= 0) return NO_CHOICE;
  if (selected < 0 || selected >= count) return delta > 0 ? 0 : count - 1;
  return (selected + delta + count) % count;
}

/** What a key does to the choices: the new highlight, and the choice said (or null). Null: not a choice key. */
export interface ChoiceKeyResult {
  selected: number;
  pick: number | null;
}

const UP = ['ArrowUp', 'KeyW'];
const DOWN = ['ArrowDown', 'KeyS'];
const SAY = ['Enter', 'NumpadEnter', 'Space'];

export function choiceKey(code: string, selected: number, count: number): ChoiceKeyResult | null {
  if (count <= 0) return null;
  if (UP.includes(code)) return { selected: stepChoice(selected, -1, count), pick: null };
  if (DOWN.includes(code)) return { selected: stepChoice(selected, 1, count), pick: null };
  if (SAY.includes(code)) return selected >= 0 && selected < count ? { selected, pick: selected } : null;
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(code);
  if (digit) {
    const i = Number(digit[1]) - 1;
    return i < count ? { selected: i, pick: i } : null;
  }
  return null;
}
