import * as THREE from 'three';
import { front, type FrontSpec, type ShopSpec } from './whitlock-facades';
import type { WKit } from './whitlock-kit';
import { X } from './whitlock-city-plan';
import type { LetterKey } from './whitlock-textures';

/**
 * What faces Linden Avenue across its two cross streets (2026-12-22; the user: up close at the ends "the detail should
 * be good"). From the roofs the blocks there are boxes with their windows painted on (whitlock-street.ts); from the
 * avenue these fronts stand before them, built as the avenue's own are (whitlock-facades.ts): windows cut in with rooms
 * behind, sills, lintels, cornices, doors in their recesses, and three shops each, one of them open late.
 *
 * Each end is a zone of its own (whitlock.ts shows it from the avenue's near half alone, and only looking its way), with
 * its windows' rooms in a group of its own beside it.
 */
export interface AvenueEnd {
  zone: THREE.Group;
  windows: THREE.Group;
  /** What it fills (world): shown when some of this is in view. */
  box: THREE.Box3;
}

/** The fronts' plane, so far out of the blocks' own wall: room for the windows' depth. */
const OUT = 0.32;

interface House {
  a0: number;
  a1: number;
  top: number;
  brick: number;
  shop?: { key: LetterKey; bright: number; lit?: boolean; frame?: number; awning?: ShopSpec['awning']; room?: ShopSpec['room'] };
  extra?: Partial<FrontSpec>;
}

/** West, facing east: the blocks' heights (12, 14, 11 m) and their parapets over. */
const WEST: readonly House[] = [
  { a0: -31, a1: -18, top: 12.3, brick: 0x8a6a56, extra: { lintel: 'arch', lit: 0.35 } },
  { a0: -18, a1: -5, top: 14.3, brick: 0x7a4638, shop: { key: 'laundry', bright: 0.16, awning: 'awningGreen' }, extra: { lintel1: 'hood' } },
  { a0: -5, a1: 8, top: 14.3, brick: 0x9a8064, shop: { key: 'cafe', bright: 0.8, lit: true, frame: 0x5a1814, room: 'diner', awning: 'awning' }, extra: { lintel: 'key', stone: 0xd0c4ae, lit: 0.4 } },
  { a0: 8, a1: 20, top: 11.3, brick: 0x6a4438, shop: { key: 'liquors', bright: 0.6, frame: 0x16301f }, extra: { lintel: 'arch' } },
  { a0: 20, a1: 32, top: 11.3, brick: 0x8a7258, extra: { lintel1: 'hood' } },
];
/** East, facing west (13, 11, 12 m). */
const EAST: readonly House[] = [
  { a0: -32, a1: -22, top: 13.3, brick: 0x84604a, extra: { lintel1: 'hood' } },
  { a0: -22, a1: -12, top: 13.3, brick: 0x6c4236, shop: { key: 'loans', bright: 0.14, frame: 0x1c2230 }, extra: { lintel: 'arch' } },
  { a0: -12, a1: 1, top: 11.3, brick: 0x9c8468, shop: { key: 'radio', bright: 1.0, lit: true, frame: 0x14323a, awning: 'awningGreen' }, extra: { lintel: 'key', stone: 0xd4c8b0, lit: 0.4 } },
  { a0: 1, a1: 11, top: 11.3, brick: 0x7a4a3a, shop: { key: 'cobbler', bright: 0.12, awning: 'awning' }, extra: { lintel: 'arch' } },
  { a0: 11, a1: 20, top: 11.3, brick: 0x8c7458, extra: { lintel1: 'hood' } },
  { a0: 20, a1: 32, top: 12.3, brick: 0x744c3e, extra: { lintel: 'arch' } },
];

/** Builds the fronts of both ends into their zones. After all the rest (the kit's random numbers are the map's). */
export function buildAvenueEnds(w: WKit): { west: AvenueEnd; east: AvenueEnd } {
  const one = (zone: THREE.Group, houses: readonly House[], dir: '+x' | '-x', c: number): AvenueEnd => {
    const windows = new THREE.Group();
    windows.name = `${zone.name}-windows`;
    const facades = w.windows;
    w.windows = windows;
    const out = dir === '+x' ? 1 : -1;
    for (const h of houses) {
      const len = h.a1 - h.a0;
      const n = Math.max(2, Math.round(len / 2.7));
      const step = len / n;
      const bays = Array.from({ length: n }, (_, i) => h.a0 + step * (i + 0.5));
      const spec: FrontSpec = { dir, a0: h.a0, a1: h.a1, c, top: h.top, brick: h.brick, groundH: 3.5, sills: sills(h.top), bays, win: [1.0, 1.5], panes: 2, cornice: h.top - 0.85, coping: OUT, lit: 0.3, ...h.extra };
      if (h.shop) {
        const s = h.shop;
        // The shop, and at its south end the house's own door.
        spec.shops = [{ a0: h.a0 + 0.8, a1: h.a1 - 2.6, board: s.key, letters: s.key, room: s.room ?? 'store', bright: s.bright, lit: s.lit, frame: s.frame, awning: s.awning, door: out > 0 ? 'left' : 'right' }];
        spec.doors = [{ a: h.a1 - 1.35, w: 1.05, h: 2.5 }];
      } else {
        const mid = Math.floor(n / 2);
        spec.doors = [{ a: bays[mid], w: 1.25, h: 2.6, depth: 1.0 }];
        spec.groundWins = bays.filter((_, i) => i !== mid).map((a) => ({ a, y: 1.05, w: 1.0, h: 1.6 }));
      }
      front(w, zone, spec);
      // Its two sides, where it stands out past its neighbour (the wall behind them is the block's).
      for (const a of [h.a0 + 0.02, h.a1 - 0.02]) w.tbox(zone, w.m.brick, h.brick, OUT + 0.02, h.top, 0.04, 4, c - out * (OUT / 2 + 0.015), h.top / 2, a);
    }
    w.windows = facades;
    const box = new THREE.Box3(new THREE.Vector3(c - 1.6, 0, houses[0].a0), new THREE.Vector3(c + 1.6, 14.4, houses[houses.length - 1].a1));
    return { zone, windows, box };
  };
  return { west: one(w.zones.endW, WEST, '+x', X(-14) + OUT), east: one(w.zones.endE, EAST, '-x', X(102) - OUT) };
}

/** The upper floors' sills, as many as fit under the cornice. */
function sills(top: number): number[] {
  const out: number[] = [];
  for (let y = 4.3; y + 1.75 < top - 1.15; y += 2.9) out.push(y);
  return out;
}
