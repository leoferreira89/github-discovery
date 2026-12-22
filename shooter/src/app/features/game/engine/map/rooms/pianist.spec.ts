import { describe, expect, it } from 'vitest';
import { handAt, KEYBOARD, keyX } from './pianist';
import { LEFT_HAND, PIECE_SECONDS, RIGHT_HAND } from './pianist-notes';

describe("the Riverside's pianist", () => {
  it('bass to his left, treble to his right, always on the keyboard', () => {
    expect(keyX(21)).toBeCloseTo(-KEYBOARD.half);
    expect(keyX(108)).toBeCloseTo(KEYBOARD.half);
    expect(keyX(60)).toBeGreaterThan(keyX(48));
  });

  it('each hand is down on its key as the note sounds, and off it between notes', () => {
    const notes = [[1, 48], [3, 60]] as const;
    const at = { x: 0, lift: 0, press: 0 };
    handAt(notes, 1, at);
    expect(at).toMatchObject({ lift: 0, press: 1 });
    expect(at.x).toBeCloseTo(keyX(48));
    handAt(notes, 2, at);
    expect(at.lift).toBeGreaterThan(0.9);
    handAt(notes, 2.999, at);
    expect(at.lift).toBeLessThan(0.05);
    expect(at.x).toBeCloseTo(keyX(60));
  });

  it("the notes are in order and within the piece's length", () => {
    for (const hand of [LEFT_HAND, RIGHT_HAND]) {
      hand.forEach(([t], i) => expect(t).toBeGreaterThan(i ? hand[i - 1][0] : 0));
      expect(hand[hand.length - 1][0]).toBeLessThan(PIECE_SECONDS);
    }
  });
});
