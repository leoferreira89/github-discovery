/**
 * Morelli & Sons, gunsmiths (spec 0023): old Morelli sells Thomas rounds, medkits and a pair of brass knuckles across
 * the counter, for the money he takes off the Eye's men. Pure: no three.js, no DOM.
 */
import type { WeaponId } from './weapon';

export type ShopGoods =
  | { kind: 'ammo'; weapon: WeaponId; amount: number }
  | { kind: 'medkit' }
  /** Bare hands hit harder (once bought, for good). */
  | { kind: 'knuckles' };

export interface ShopItem {
  id: string;
  label: string;
  /** One line under it on the ticket. */
  note: string;
  price: number;
  goods: ShopGoods;
}

export const SHOP_ITEMS: readonly ShopItem[] = [
  { id: 'silenced', label: '.32 ROUNDS × 8', note: 'For the quiet pistol.', price: 6, goods: { kind: 'ammo', weapon: 'silenced', amount: 8 } },
  { id: 'shotgun', label: 'BUCKSHOT × 5', note: 'Twelve gauge.', price: 8, goods: { kind: 'ammo', weapon: 'shotgun', amount: 5 } },
  { id: 'thompson', label: 'DRUM, .45 × 30', note: 'For the Thompson.', price: 15, goods: { kind: 'ammo', weapon: 'thompson', amount: 30 } },
  { id: 'medkit', label: 'FIELD DRESSING', note: 'Gauze, iodine, a shot of rye.', price: 10, goods: { kind: 'medkit' } },
  { id: 'knuckles', label: 'BRASS KNUCKLES', note: 'Your fists hit half again as hard.', price: 20, goods: { kind: 'knuckles' } },
];

/** Bare-handed damage with the knuckles on. */
export const KNUCKLES_MULT = 1.5;
/** What Thomas has on him when the night starts (enough for a dollar to a man in a doorway, and a box of shells). */
export const START_MONEY = 20;

/**
 * What Morelli says: hello, thanks, short of money, and goodbye. In the shape of PED_LINES (map/pedestrians.ts) so
 * tools/audio/gen_street.py voices them too.
 */
export const MORELLI_LINES = {
  morelli: {
    who: 'MORELLI',
    lines: [
      'Thomas. Late for you. What do you need?',
      "Good choice. Don't tell your mother where you got it.",
      "That's not enough, Thomas. I don't run a charity.",
      'Be careful out there. Those men are not from the neighborhood.',
      "Hart ordered this last week. Paid for. Said you'd be by.",
    ],
  },
} as const;
export const MORELLI = {
  hello: MORELLI_LINES.morelli.lines[0],
  bought: MORELLI_LINES.morelli.lines[1],
  short: MORELLI_LINES.morelli.lines[2],
  bye: MORELLI_LINES.morelli.lines[3],
  /** The story's first visit (spec 0031): Hart's silenced .32 across the counter, free. */
  hartsOrder: MORELLI_LINES.morelli.lines[4],
} as const;

export interface ShopView {
  title: string;
  money: number;
  line: string;
  items: { label: string; note: string; price: number; owned: boolean; affordable: boolean }[];
}

export function shopView(money: number, knuckles: boolean, line: string): ShopView {
  return {
    title: 'MORELLI & SONS',
    money,
    line,
    items: SHOP_ITEMS.map((it) => {
      const owned = it.goods.kind === 'knuckles' && knuckles;
      return { label: it.label, note: it.note, price: it.price, owned, affordable: !owned && money >= it.price };
    }),
  };
}

/** Can Thomas buy item `i` (with `money`, knuckles already owned or not)? */
export function canBuy(i: number, money: number, knuckles: boolean): boolean {
  const it = SHOP_ITEMS[i];
  if (!it) return false;
  if (it.goods.kind === 'knuckles' && knuckles) return false;
  return money >= it.price;
}
