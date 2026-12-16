import { describe, expect, it } from 'vitest';
import { CapSlot, COMBAT, cullLoops, DUCK, falloff, LOOP_HYSTERESIS, LoopState, MAX_LOOPS, Mix, SoundBank, VoiceCap } from './sound-bank';

const loop = (d: number, level = 1, live = false, range = 10): LoopState => ({ d, range, level, live });

describe('the street loops (spec 0033)', () => {
  it('fades like playAt: full at the source, silent at its range', () => {
    expect(falloff(0, 10)).toBe(1);
    expect(falloff(5, 10)).toBeCloseTo(0.25);
    expect(falloff(10, 10)).toBe(0);
  });

  it('keeps only the loudest MAX_LOOPS, and none out of range or turned off', () => {
    const loops = [loop(9), loop(1), loop(3), loop(2), loop(4), loop(5), loop(6), loop(7), loop(20), loop(1, 0)];
    const keep: boolean[] = [];
    cullLoops(loops, MAX_LOOPS, keep);
    expect(keep.filter(Boolean).length).toBe(MAX_LOOPS);
    expect(keep[1] && keep[2] && keep[3]).toBe(true);
    expect(keep[0]).toBe(false); // the quietest in range loses its slot
    expect(keep[8]).toBe(false); // out of range
    expect(keep[9]).toBe(false); // level 0
  });

  it('a live loop holds on a little past its range (hysteresis), a new one does not start there', () => {
    const keep: boolean[] = [];
    cullLoops([loop(10 + LOOP_HYSTERESIS - 1, 1, true), loop(10.5, 1, false)], 6, keep);
    expect(keep).toEqual([true, false]);
    cullLoops([loop(10 + LOOP_HYSTERESIS + 0.1, 1, true)], 6, keep);
    expect(keep).toEqual([false]);
  });

  it('a live loop wins a tie, so two equal ones do not swap', () => {
    const keep: boolean[] = [];
    cullLoops([loop(3), loop(3, 1, true)], 1, keep);
    expect(keep).toEqual([false, true]);
  });
});

describe('the one-shot cap (spec 0033)', () => {
  it('drops new ambience and foley once full, never more than 5 on amb, and makes room as they end', () => {
    const cap = new VoiceCap(14, 5);
    const amb = Array.from({ length: 5 }, () => cap.admit('amb'));
    expect(amb.every(Boolean)).toBe(true);
    expect(cap.admit('amb')).toBeNull();
    for (let i = 0; i < 9; i++) expect(cap.admit('foley')).not.toBeNull();
    expect(cap.admit('foley')).toBeNull();
    cap.release(amb[0] as CapSlot);
    expect(cap.admit('amb')).not.toBeNull();
    expect(cap.total).toBe(14);
  });

  it('never drops a combat sound: it cuts the quietest ambience or foley, or goes over the cap', () => {
    const cap = new VoiceCap(3, 5);
    const loud = cap.admit('amb', 0.4) as CapSlot;
    const quiet = cap.admit('foley', 0.1) as CapSlot;
    let cut = 0;
    quiet.stop = () => cut++;
    cap.admit('sfx', 0.9);
    const shot = cap.admit('sfx', 0.8);
    expect(shot).not.toBeNull();
    expect(quiet.evicted).toBe(true);
    expect(cut).toBe(1);
    expect(loud.evicted).toBe(false);
    expect(cap.total).toBe(3);
    cap.admit('sfx'); // cuts the last ambience
    expect(loud.evicted).toBe(true);
    expect(cap.admit('sfx')).not.toBeNull(); // nothing left to cut: over the cap, never dropped
    expect(cap.total).toBe(4);
    expect(cap.admit('foley')).toBeNull();
  });
});

describe('ducking (spec 0033)', () => {
  it('ducks amb and music under a line, fast down, back up slowly after it', () => {
    const mix = new Mix();
    mix.duck(0, 2);
    const down = mix.next('amb', 0.5);
    expect(down?.gain).toBe(DUCK.amb);
    expect(down?.tau).toBeCloseTo(DUCK.attack / 3);
    expect(mix.next('music', 0.5)?.gain).toBe(DUCK.music);
    expect(mix.next('amb', 1)).toBeNull(); // no change, no new target
    const up = mix.next('amb', 2.1);
    expect(up?.gain).toBe(1);
    expect(up?.tau).toBeCloseTo(DUCK.release / 3);
  });

  it('in combat the lower level wins, and it recovers over 4 s once quiet', () => {
    const mix = new Mix();
    mix.setCombat(true, 0);
    mix.duck(0, 1);
    expect(mix.next('amb', 0.5)?.gain).toBe(Math.min(DUCK.amb, COMBAT.amb));
    mix.setCombat(false, 3);
    const up = mix.next('amb', 3.1);
    expect(up?.gain).toBe(1);
    expect(up?.tau).toBeCloseTo(COMBAT.recover / 3);
  });

  it('stays silent and quiet without an AudioContext', () => {
    const s = new SoundBank();
    const e = s.emitter('x', 'audio/amb/none.ogg', { volume: 0.3, range: 10 });
    expect(s.emitter('x', 'other.ogg', { volume: 1, range: 1 })).toBe(e);
    expect(() => {
      s.setListener({ x: 0, z: 0, rightX: 1, rightZ: 0 });
      s.bed('audio/amb/none.ogg', 0.3);
      s.duck(1);
      s.setIndoor(true);
      s.setCombat(true);
    }).not.toThrow();
  });
});
