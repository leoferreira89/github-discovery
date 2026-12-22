/**
 * Looting the dead (spec 0016), after VESPER's Enemy._roll_loot and its loot menu: what a man had on him, and what
 * Thomas carries. Pure: no three.js, no DOM.
 */
import type { WeaponId } from './weapon';

export type LootKind = 'money' | 'ammo' | 'medkit' | 'syringe' | 'clue' | 'gun' | 'rock' | 'bread';

export interface LootItem {
  kind: LootKind;
  amount: number;
  /** Rounds: which gun they fit. A gun: which one. */
  weapon?: WeaponId;
  /** A clue: its id in the chapter's CLUES, and its name on the list ("HART'S MATCHBOOK"). */
  id?: string;
  name?: string;
}

/** Who he was, for what he carries: a tommy man, a pistol man, or a knife man. */
export type LootTable = 'tommy' | 'pistol' | 'knife';

interface TableSpec {
  money: [number, number];
  ammo: { chance: number; weapon: WeaponId; amount: [number, number] };
  medkit: number;
  syringe: number;
}

/**
 * VESPER's money_drop, ammo_drop_chance and medkit_drop_chance, per kind of man. A little more to heal with since their
 * rounds hurt nearly twice as much (2026-12-20; it was 0.07/0.2 and 0.05/0.16).
 */
export const LOOT_TABLES: Readonly<Record<LootTable, TableSpec>> = {
  tommy: { money: [12, 30], ammo: { chance: 0.75, weapon: 'thompson', amount: [20, 40] }, medkit: 0.1, syringe: 0.26 },
  pistol: { money: [5, 20], ammo: { chance: 0.6, weapon: 'silenced', amount: [6, 8] }, medkit: 0.07, syringe: 0.22 },
  knife: { money: [8, 25], ammo: { chance: 0.45, weapon: 'shotgun', amount: [3, 5] }, medkit: 0.07, syringe: 0.22 },
};

/**
 * The two things that heal him (spec 0046; he no longer mends by himself): a syringe is quick and small, a medkit slow
 * and big. `seconds` to use it (he can walk, not run, shoot or dive), `share` of his full health given back at the end.
 */
export type HealKind = 'syringe' | 'medkit' | 'bread';
export const HEALS: Readonly<Record<HealKind, { seconds: number; share: number; name: string }>> = {
  syringe: { seconds: 2, share: 0.2, name: 'SYRINGE' },
  medkit: { seconds: 5.5, share: 0.45, name: 'MEDKIT' },
  // A roll or a cruller from the Linden Diner (the user, 2026-12-21: "1% health, 3 seconds to eat").
  bread: { seconds: 3, share: 0.01, name: 'BREAD' },
};
/**
 * What the healing key uses (the user, 2026-12-22: one button; the rest from the case file): a medkit when he is hurt
 * enough to need all of it, else a syringe, else whichever he has. Bread is never spent this way. Null: he has neither.
 */
export function healWith(inv: Pick<Inventory, 'syringes' | 'medkits'>, health: number, maxHealth: number): HealKind | null {
  if (inv.medkits > 0 && (inv.syringes <= 0 || maxHealth - health >= maxHealth * HEALS.medkit.share)) return 'medkit';
  return inv.syringes > 0 ? 'syringe' : null;
}
/** Rounds Thomas starts with for each gun; a gun not listed never runs out (his own pistol). */
export const START_RESERVE: Readonly<Partial<Record<WeaponId, number>>> = { silenced: 16, shotgun: 12, thompson: 100 };
/**
 * The story (spec 0031): Thomas starts with no gun at all (spec 0037): his .38 is in the nightstand drawer. Morelli has Hart's silenced .32, the back room's rack the
 * trench gun, and a dead tommy man his Thompson. Each comes loaded, with these spare rounds (plus any picked up first).
 */
export const STORY_GUNS: readonly WeaponId[] = [];
export const STORY_RESERVE: Readonly<Partial<Record<WeaponId, number>>> = { silenced: 8, shotgun: 6, thompson: 0 };
/** A quiet takedown leaves his spare rounds all there (VESPER adds 12). */
export const TAKEDOWN_ROUNDS = 1.5;

const between = (r: [number, number], rand: () => number): number => r[0] + Math.floor(rand() * (r[1] - r[0] + 1));

/**
 * What's on him once he's down: cash always (Luck adds 15% a point), sometimes rounds and a medkit, and the clue
 * in his pocket if he has one. A quiet takedown leaves more rounds, and always some. `gun`: his gun is there to take
 * too (spec 0031), and then always rounds for it.
 */
export function rollLoot(
  table: LootTable,
  opts: { luck?: number; takedown?: boolean; clue?: { id: string; name: string }; gun?: WeaponId; rand?: () => number } = {},
): LootItem[] {
  const rand = opts.rand ?? Math.random;
  const t = LOOT_TABLES[table];
  const items: LootItem[] = [];
  if (opts.clue) items.push({ kind: 'clue', amount: 1, id: opts.clue.id, name: opts.clue.name });
  if (opts.gun) items.push({ kind: 'gun', amount: 1, weapon: opts.gun });
  const cash = Math.round(between(t.money, rand) * (1 + 0.15 * (opts.luck ?? 0)));
  if (cash > 0) items.push({ kind: 'money', amount: cash });
  if (opts.takedown || opts.gun || rand() < t.ammo.chance) {
    const n = between(t.ammo.amount, rand);
    items.push({ kind: 'ammo', amount: opts.takedown ? Math.round(n * TAKEDOWN_ROUNDS) : n, weapon: t.ammo.weapon });
  }
  if (rand() < t.syringe) items.push({ kind: 'syringe', amount: 1 });
  if (rand() < t.medkit) items.push({ kind: 'medkit', amount: 1 });
  return items;
}

/** How a line reads on the loot list. */
export function lootLabel(it: LootItem): string {
  switch (it.kind) {
    case 'money':
      return `$${it.amount}  CASH`;
    case 'ammo':
      return `${it.amount} ${it.weapon === 'shotgun' ? 'SHELLS' : it.weapon === 'silenced' ? 'SUB-SONIC ROUNDS' : 'ROUNDS'}  ·  ${AMMO_NAMES[it.weapon ?? 'pistol']}`;
    case 'medkit':
      return it.amount === 1 ? 'MEDKIT' : `${it.amount} MEDKITS`;
    case 'syringe':
      return it.amount === 1 ? 'SYRINGE' : `${it.amount} SYRINGES`;
    case 'clue':
      return it.name ?? 'SOMETHING';
    case 'gun':
      return `HIS GUN  ·  ${AMMO_NAMES[it.weapon ?? 'pistol']}`;
    case 'rock':
      return it.amount === 1 ? 'A ROCK' : `${it.amount} ROCKS`;
    case 'bread':
      return it.name ?? (it.amount === 1 ? 'A ROLL' : `${it.amount} ROLLS`);
  }
}

const AMMO_NAMES: Record<WeaponId, string> = {
  pistol: 'PISTOL',
  silenced: 'SILENCED PISTOL',
  shotgun: 'SHOTGUN',
  thompson: 'THOMPSON',
};

/** Icon on the loot list: VESPER's painted ones in public/ui/loot/. */
export function lootIcon(it: LootItem): string {
  const name = it.kind === 'clue' ? (it.id === 'matchbook' ? 'matchbook' : 'note') : it.kind === 'gun' ? 'ammo' : it.kind === 'syringe' ? 'medkit' : it.kind;
  return `/ui/loot/loot_${name}.png`;
}

/** What Thomas carries besides his guns: cash, syringes and medkits. */
export class Inventory {
  money = 0;
  medkits = 0;
  syringes = 0;
  /** Rolls and crullers from the Linden Diner. */
  bread = 0;
  /** Rocks to throw (picked up from the piles, at most ROCK.max). */
  rocks = 0;
  /** Brass knuckles from Morelli's (spec 0023). */
  knuckles = false;

  reset(): void {
    this.money = 0;
    this.medkits = 0;
    this.syringes = 0;
    this.bread = 0;
    this.rocks = 0;
    this.knuckles = false;
  }

  count(kind: HealKind): number {
    return kind === 'syringe' ? this.syringes : kind === 'bread' ? this.bread : this.medkits;
  }

  /** Takes one out to use, if he has one and is hurt. */
  take(kind: HealKind, health: number, maxHealth: number): boolean {
    if (this.count(kind) <= 0 || health >= maxHealth) return false;
    if (kind === 'syringe') this.syringes--;
    else if (kind === 'bread') this.bread--;
    else this.medkits--;
    return true;
  }
}

/** A searched body's pockets. */
export interface LootView {
  title: string;
  items: { label: string; icon: string; clue: boolean }[];
}

export function lootView(title: string, items: readonly LootItem[]): LootView {
  return { title, items: items.map((it) => ({ label: lootLabel(it), icon: lootIcon(it), clue: it.kind === 'clue' })) };
}
