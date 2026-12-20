/**
 * Thomas's attributes and skills, as in VESPER (scripts/autoload/game_state.gd), spec 0013.
 *
 * XP levels him up; each level gives a stat point (attributes) and a skill point (skills). A skill is first unlocked
 * (1 point), then raised a point a rank up to SKILL_MAX_RANK. For testing (the user, 2026-12-09, in VESPER) a new game
 * starts with 10 of each to spend.
 */

export const ATTRIBUTES = ['vitality', 'marksmanship', 'reflexes', 'luck', 'charisma'] as const;
export type Attribute = (typeof ATTRIBUTES)[number];

/** What one point adds. (VESPER's Luck also adds cash; there is no cash here yet.) */
export const ATTRIBUTE_INFO: Record<Attribute, string> = {
  vitality: '+15 max health',
  marksmanship: '+10% gun damage',
  reflexes: 'Faster reload, +3% speed',
  luck: '+3% critical hits',
  charisma: 'More ways through a talk',
};

export const SKILLS = ['slow_motion', 'double_jump', 'dive', 'disarm', 'read_room'] as const;
export type Skill = (typeof SKILLS)[number];

export const SKILL_INFO: Record<Skill, { name: string; desc: string; perRank: string }> = {
  slow_motion: { name: 'Slow motion', desc: 'Right click slows the world down', perRank: '+10% longer' },
  double_jump: { name: 'Double jump', desc: '[Space] again in mid-air', perRank: '+2% both jumps' },
  dive: { name: 'Dive', desc: '[Q] a shootdodge the way he moves', perRank: '+10% long, +20% high' },
  read_room: { name: 'Read the room', desc: 'Detective mode sees further, and hears', perRank: 'heard men, then paths, then guns' },
  disarm: { name: 'Disarm shot', desc: 'A hit may knock the gun from his hand', perRank: '+5% chance' },
};

export const SKILL_MAX_RANK = 20;
export const TEST_STAT_POINTS = 10;
export const TEST_SKILL_POINTS = 10;

/** XP for things done (VESPER's numbers: enemy.gd xp_reward, TAKEDOWN_XP, interactable clue_xp, chapter awards). */
export const XP = {
  pistolMan: 30,
  tommyMan: 45,
  knifeMan: 35,
  takedownBonus: 15,
  clue: 25,
  award: 50,
  /** Something learned or done by talking (VESPER: 15). */
  talk: 15,
  /** A trace read in detective mode (spec 0052). */
  trace: 10,
  /** A gun shot out of a man's hand (spec 0051). */
  disarm: 20,
} as const;

/** What the HUD and the case file show. */
export interface ProgressView {
  level: number;
  xp: number;
  xpNext: number;
  statPoints: number;
  skillPoints: number;
  attributes: Record<Attribute, number>;
  /** Rank of each unlocked skill (0 = just unlocked); a locked skill is missing. */
  skills: Partial<Record<Skill, number>>;
  maxHealth: number;
  damageMult: number;
  reloadMult: number;
  critChance: number;
}

export class Progression {
  level = 1;
  xp = 0;
  statPoints = TEST_STAT_POINTS;
  skillPoints = TEST_SKILL_POINTS;
  readonly attributes: Record<Attribute, number> = { vitality: 0, marksmanship: 0, reflexes: 0, luck: 0, charisma: 0 };
  /** Unlocked skills and their rank. */
  readonly ranks = new Map<Skill, number>();

  reset(): void {
    this.level = 1;
    this.xp = 0;
    this.statPoints = TEST_STAT_POINTS;
    this.skillPoints = TEST_SKILL_POINTS;
    for (const a of ATTRIBUTES) this.attributes[a] = 0;
    this.ranks.clear();
  }

  // ------------------------------------------------------------ derived stats (VESPER's formulas)

  get maxHealth(): number {
    return 100 + this.attributes.vitality * 15;
  }

  get damageMult(): number {
    return 1 + this.attributes.marksmanship * 0.1;
  }

  /** Reload time is multiplied by this. */
  get reloadMult(): number {
    return 1 / (1 + this.attributes.reflexes * 0.12);
  }

  get moveMult(): number {
    return 1 + this.attributes.reflexes * 0.03;
  }

  get critChance(): number {
    return 0.05 + this.attributes.luck * 0.03;
  }

  get charisma(): number {
    return this.attributes.charisma;
  }

  xpToNext(): number {
    return Math.round(80 * Math.pow(this.level, 1.45));
  }

  has(skill: Skill): boolean {
    return this.ranks.has(skill);
  }

  rank(skill: Skill): number {
    return this.ranks.get(skill) ?? 0;
  }

  /** Slow motion's length against the base (10% a rank). */
  get slowMotionMult(): number {
    return 1 + 0.1 * this.rank('slow_motion');
  }

  /** Both jumps' launch speed (2% higher a rank: height goes with speed squared). */
  get jumpMult(): number {
    return Math.sqrt(1 + 0.02 * this.rank('double_jump'));
  }

  /**
   * The dive's take-off, as VESPER's dive_velocity: its height (lift squared) grows 20% a rank; its length (speed
   * times the time in the air, which grows with the lift) 10% a rank.
   */
  get diveLiftMult(): number {
    return Math.sqrt(1 + 0.2 * this.rank('dive'));
  }

  get diveSpeedMult(): number {
    return (1 + 0.1 * this.rank('dive')) / this.diveLiftMult;
  }

  // ------------------------------------------------------------ spending

  /** Adds XP; returns how many levels he went up. */
  addXp(amount: number): number {
    let levels = 0;
    this.xp += Math.max(0, Math.round(amount));
    while (this.xp >= this.xpToNext()) {
      this.xp -= this.xpToNext();
      this.level++;
      this.statPoints++;
      this.skillPoints++;
      levels++;
    }
    return levels;
  }

  spendPoint(a: Attribute): boolean {
    if (this.statPoints <= 0 || !(a in this.attributes)) return false;
    this.statPoints--;
    this.attributes[a]++;
    return true;
  }

  /** Unlocks a locked skill, else raises its rank. */
  spendSkillPoint(s: Skill): boolean {
    if (this.skillPoints <= 0 || !SKILLS.includes(s)) return false;
    if (this.has(s)) {
      if (this.rank(s) >= SKILL_MAX_RANK) return false;
      this.ranks.set(s, this.rank(s) + 1);
    } else {
      this.ranks.set(s, 0);
    }
    this.skillPoints--;
    return true;
  }

  /** What a skill does at its rank, for the case file. */
  skillEffect(s: Skill): string {
    const r = this.rank(s);
    switch (s) {
      case 'slow_motion':
        return `Lasts ${(SLOW_MOTION.duration * this.slowMotionMult).toFixed(1)} s`;
      case 'double_jump':
        return r === 0 ? 'A small jump' : `Jumps +${r * 2}% higher`;
      case 'dive':
        return r === 0 ? 'A small dive' : `+${r * 10}% long, +${r * 20}% high`;
      case 'read_room':
        return !this.has(s)
          ? 'Men in sight, traces within 12 m'
          : r === 0
            ? '20 m, and men he hears'
            : r === 1
              ? 'And the path a man walked'
              : `And guns, and full pockets${r > 2 ? `, +${r - 2} m` : ''}`;
      case 'disarm':
        return `${Math.round(this.disarmChance * 100)}% of hits`;
    }
  }

  /** The disarm shot (spec 0051, the user 2026-12-19): the odds that a hit on an armed man takes his gun. */
  get disarmChance(): number {
    return Math.min(1, 0.15 + 0.05 * this.rank('disarm'));
  }

  view(): ProgressView {
    return {
      level: this.level,
      xp: this.xp,
      xpNext: this.xpToNext(),
      statPoints: this.statPoints,
      skillPoints: this.skillPoints,
      attributes: { ...this.attributes },
      skills: Object.fromEntries(this.ranks),
      maxHealth: this.maxHealth,
      damageMult: this.damageMult,
      reloadMult: this.reloadMult,
      critChance: this.critChance,
    };
  }
}

/** VESPER's slow motion (scripts/autoload/slow_motion.gd). */
export const SLOW_MOTION = {
  /** Everything runs at this speed, Thomas too. */
  worldScale: 0.2,
  /** Real seconds a full meter lasts (times the skill's rank). */
  duration: 4,
  /** Real seconds to refill an empty meter. */
  recharge: 12,
  /** Meter needed to switch it on. */
  minToStart: 0.25,
  /** Sounds play slower and deeper. */
  audioRate: 0.75,
} as const;

/** The slow-motion meter: switched with L, drains while on, refills while off. */
export class SlowMotion {
  active = false;
  /** 0..1 */
  energy = 1;

  /** Returns false when the meter is too low to start. */
  toggle(): boolean {
    if (this.active) {
      this.active = false;
      return true;
    }
    if (this.energy < SLOW_MOTION.minToStart) return false;
    this.active = true;
    return true;
  }

  /** `real`: real seconds since the last frame. Returns true when it ran out this frame. */
  update(real: number, lengthMult: number): boolean {
    if (this.active) {
      this.energy -= real / (SLOW_MOTION.duration * lengthMult);
      if (this.energy <= 0) {
        this.energy = 0;
        this.active = false;
        return true;
      }
    } else {
      this.energy = Math.min(1, this.energy + real / SLOW_MOTION.recharge);
    }
    return false;
  }

  get timeScale(): number {
    return this.active ? SLOW_MOTION.worldScale : 1;
  }

  reset(): void {
    this.active = false;
    this.energy = 1;
  }
}
