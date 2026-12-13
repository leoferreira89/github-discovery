import { describe, expect, it } from 'vitest';
import { Progression, SKILL_MAX_RANK, SLOW_MOTION, SlowMotion, TEST_SKILL_POINTS, TEST_STAT_POINTS } from './progression';

describe('Progression (VESPER attributes and skills, spec 0013)', () => {
  it('starts at level 1 with the test points to spend', () => {
    const p = new Progression();
    expect(p.level).toBe(1);
    expect(p.statPoints).toBe(TEST_STAT_POINTS);
    expect(p.skillPoints).toBe(TEST_SKILL_POINTS);
    expect(p.maxHealth).toBe(100);
    expect(p.has('dive')).toBe(false);
  });

  it('levels up on XP and gives a point of each', () => {
    const p = new Progression();
    expect(p.xpToNext()).toBe(80);
    expect(p.addXp(85)).toBe(1);
    expect(p.level).toBe(2);
    expect(p.xp).toBe(5);
    expect(p.statPoints).toBe(TEST_STAT_POINTS + 1);
    expect(p.skillPoints).toBe(TEST_SKILL_POINTS + 1);
    expect(p.xpToNext()).toBe(Math.round(80 * Math.pow(2, 1.45)));
  });

  it('turns attribute points into stats, with VESPER formulas', () => {
    const p = new Progression();
    p.spendPoint('vitality');
    p.spendPoint('marksmanship');
    p.spendPoint('reflexes');
    p.spendPoint('luck');
    expect(p.maxHealth).toBe(115);
    expect(p.damageMult).toBeCloseTo(1.1);
    expect(p.reloadMult).toBeCloseTo(1 / 1.12);
    expect(p.moveMult).toBeCloseTo(1.03);
    expect(p.critChance).toBeCloseTo(0.08);
    expect(p.statPoints).toBe(TEST_STAT_POINTS - 4);
  });

  it('does not spend points it does not have', () => {
    const p = new Progression();
    p.statPoints = 0;
    p.skillPoints = 0;
    expect(p.spendPoint('luck')).toBe(false);
    expect(p.spendSkillPoint('dive')).toBe(false);
    expect(p.attributes.luck).toBe(0);
  });

  it('unlocks a skill with the first point, then raises its rank up to the max', () => {
    const p = new Progression();
    p.skillPoints = 100;
    expect(p.spendSkillPoint('double_jump')).toBe(true);
    expect(p.has('double_jump')).toBe(true);
    expect(p.rank('double_jump')).toBe(0);
    for (let i = 0; i < SKILL_MAX_RANK + 5; i++) p.spendSkillPoint('double_jump');
    expect(p.rank('double_jump')).toBe(SKILL_MAX_RANK);
    expect(p.skillPoints).toBe(100 - 1 - SKILL_MAX_RANK);
    expect(p.jumpMult).toBeCloseTo(Math.sqrt(1 + 0.02 * SKILL_MAX_RANK));
  });

  it('dives longer and higher with each rank', () => {
    const p = new Progression();
    p.spendSkillPoint('dive');
    const len0 = p.diveSpeedMult * p.diveLiftMult;
    p.spendSkillPoint('dive');
    expect(p.diveLiftMult ** 2).toBeCloseTo(1.2); // height +20%
    expect(p.diveSpeedMult * p.diveLiftMult).toBeCloseTo(len0 * 1.1); // length +10%
  });

  it('resets to a new game', () => {
    const p = new Progression();
    p.addXp(500);
    p.spendPoint('charisma');
    p.spendSkillPoint('slow_motion');
    p.reset();
    expect(p.level).toBe(1);
    expect(p.charisma).toBe(0);
    expect(p.has('slow_motion')).toBe(false);
  });
});

describe('SlowMotion', () => {
  it('drains in real time and runs out', () => {
    const s = new SlowMotion();
    expect(s.toggle()).toBe(true);
    expect(s.timeScale).toBe(SLOW_MOTION.worldScale);
    expect(s.update(SLOW_MOTION.duration / 2, 1)).toBe(false);
    expect(s.energy).toBeCloseTo(0.5);
    expect(s.update(SLOW_MOTION.duration, 1)).toBe(true);
    expect(s.active).toBe(false);
    expect(s.timeScale).toBe(1);
  });

  it('will not start with too little left, and refills', () => {
    const s = new SlowMotion();
    s.energy = 0.1;
    expect(s.toggle()).toBe(false);
    s.update(SLOW_MOTION.recharge, 1);
    expect(s.energy).toBe(1);
  });

  it('lasts longer with the skill rank', () => {
    const s = new SlowMotion();
    s.toggle();
    s.update(SLOW_MOTION.duration, 2);
    expect(s.energy).toBeCloseTo(0.5);
  });
});
