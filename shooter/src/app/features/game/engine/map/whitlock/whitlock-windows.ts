import * as THREE from 'three';
import { LIFE_KIND, type WindowLife } from '../interiors';
import { WX } from './whitlock-layout';

/**
 * Life in the Whitlock's windows (2026-12-20; the user: "use maybe some gifs to give windows more life, do more than
 * simple shapes"). The facades' builders put fake rooms behind every window (WKit.fakeRoom); this picks, before
 * interiors.ts merges them, what goes on in each, by where it is: interiors.ts draws it from one clock, in the same
 * draw (no textures, no extra draws, nothing per frame).
 *
 * - Lit rooms: somebody crossing, a couple having it out, a man by his radio, a lamp on the blink, a cat on the sill,
 *   a man smoking at his window. Dark ones: now and then a smoker's ember, a cat.
 * - Curtained: a shadow crossing, a couple's shadows, the curtains blowing, the lamp behind them flickering, a cat.
 * - No televisions on Linden Avenue: it is 1946, and the user wants lamps, not sets.
 * - Each part of the map the player looks at windows from (the avenue's two rows, the alley and the fire escape) gets
 *   at least one of every kind, the nearest suitable windows first.
 * - Windows with a figure already standing in them (the fire escape's neighbours) keep only that figure.
 */

type Where = 'north' | 'south' | 'alley' | 'other';

interface Pane {
  mesh: THREE.Mesh;
  where: Where;
  lit: boolean;
  curtained: boolean;
  pick: number;
  y: number;
}

/** A hash of a point, 0..1 (the same windows move the same way every run). */
function hash(x: number, y: number, z: number, k: number): number {
  const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + k * 4.17) * 43758.5453;
  return v - Math.floor(v);
}

/** Where a window is looked at from: the avenue's north row (facing +z), its far side (facing -z), the alley's walls. */
function whereOf(p: THREE.Vector3, n: THREE.Vector3): Where {
  const lx = p.x - WX;
  if (lx < -3 || lx > 92) return 'other';
  if (Math.abs(p.z + 6) < 2.5 && n.z > 0.7) return 'north';
  if (Math.abs(p.z - 6) < 2.5 && n.z < -0.7) return 'south';
  if (p.z < -18.5 && p.z > -26.5 && Math.abs(n.z) > 0.7) return 'alley';
  return 'other';
}

const ROOM_KINDS: readonly WindowLife[] = [LIFE_KIND.couple, LIFE_KIND.radio, LIFE_KIND.lamp, LIFE_KIND.cat, LIFE_KIND.smoker];
const CURTAIN_KINDS: readonly WindowLife[] = [LIFE_KIND.couple, LIFE_KIND.blowing, LIFE_KIND.lamp, LIFE_KIND.cat];

/** Sets each window quad's `life` under `windows` (before applyInteriors). Returns how many of each kind it gave out. */
export function assignWindowLife(windows: THREE.Object3D): Record<number, number> {
  windows.updateMatrixWorld(true);
  const panes: Pane[] = [];
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const n = new THREE.Vector3();
  windows.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.userData['interior']) return;
    const u = m.userData;
    // (Nothing moves behind blinds, or where a neighbour already stands; and no televisions anywhere.)
    if (Number(u['silhouette'] ?? -1) >= 0 || u['blinds']) {
      u['life'] = 0;
      return;
    }
    m.getWorldPosition(p);
    m.getWorldQuaternion(q);
    n.set(0, 0, 1).applyQuaternion(q);
    // (Transoms over doors and shop windows are wide and low: no people in them.)
    const w = Number(u['w'] ?? 1);
    const h = Number(u['h'] ?? 1);
    if (h < 0.9 || w > 2.4) {
      u['life'] = 0;
      return;
    }
    panes.push({ mesh: m, where: whereOf(p, n), lit: Number(u['brightness'] ?? 0) > 0.3, curtained: u['curtain'] !== undefined, pick: hash(p.x, p.y, p.z, 1), y: p.y });
  });
  const counts: Record<number, number> = {};
  const give = (pane: Pane, kind: WindowLife): void => {
    pane.mesh.userData['life'] = kind;
    counts[kind] = (counts[kind] ?? 0) + 1;
  };
  // A first pass by chance: about four in ten lit rooms, three in ten curtains, a few dark windows.
  for (const pane of panes) {
    const k = pane.pick;
    if (pane.curtained) {
      if (!pane.lit) give(pane, k < 0.05 ? LIFE_KIND.cat : 0);
      else give(pane, k < 0.2 ? LIFE_KIND.curtainWalker : k < 0.28 ? LIFE_KIND.couple : k < 0.4 ? LIFE_KIND.blowing : k < 0.46 ? LIFE_KIND.lamp : k < 0.5 ? LIFE_KIND.cat : 0);
    } else if (pane.lit) {
      give(pane, k < 0.12 ? LIFE_KIND.walker : k < 0.18 ? LIFE_KIND.couple : k < 0.24 ? LIFE_KIND.radio : k < 0.3 ? LIFE_KIND.lamp : k < 0.35 ? LIFE_KIND.cat : k < 0.4 ? LIFE_KIND.smoker : 0);
    } else {
      give(pane, k < 0.04 ? LIFE_KIND.smoker : k < 0.06 ? LIFE_KIND.cat : 0);
    }
  }
  // Then every kind at least once where he looks from: the ones still quiet, lowest first (nearest the eye).
  for (const where of ['north', 'south', 'alley'] as const) {
    const here = panes.filter((x) => x.where === where);
    const has = (kind: WindowLife): boolean => here.some((x) => x.mesh.userData['life'] === kind);
    const quiet = here.filter((x) => !x.mesh.userData['life']).sort((a, b) => a.y - b.y);
    for (const kind of ROOM_KINDS) {
      if (has(kind)) continue;
      const pane = quiet.find((x) => !x.curtained && x.lit && !x.mesh.userData['life']) ?? quiet.find((x) => !x.curtained && !x.mesh.userData['life']);
      if (pane) give(pane, kind);
    }
    for (const kind of CURTAIN_KINDS) {
      if (has(kind)) continue;
      const pane = quiet.find((x) => x.curtained && x.lit && !x.mesh.userData['life']);
      if (pane) give(pane, kind);
    }
  }
  return counts;
}
