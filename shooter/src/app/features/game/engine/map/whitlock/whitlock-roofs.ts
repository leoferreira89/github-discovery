import * as THREE from 'three';
import { ladderGeo } from '../dock/dock-yard';
import { PARAPET, ROOF, ROOF2, ROOF3, WHITLOCK_SOLIDS, WHITLOCK_SPOTS, wx, type WhitlockSolid } from './whitlock-layout';
import { drainpipe, front } from './whitlock-facades';
import { Face, P, type WKit } from './whitlock-kit';
import { floors } from './whitlock-street';

/**
 * The roofs: the three he crosses (the Whitlock's at 14 m, the Linden Arms's at 12.3, the Mercantile's at 15.5), tar
 * and gravel inside their parapets, with the water towers, chimneys and pots, skylights, vents, the stairheads, the
 * pigeon coop, washing lines and aerials; the walls that rise between them (the Whitlock's flank over the Linden Arms,
 * the Mercantile's over both its neighbours) and the iron ladder up the Mercantile's; the other roofs round about,
 * seen from up there; and the city beyond, black against the sky with a few lights. World coordinates.
 */

const X = wx;
const TAR = 0x5a5856;
const GRAVEL = 0x8a8478;
const COPE = 0xa49c8c;

export function buildRoofs(w: WKit): void {
  surfaces(w);
  parapets(w);
  flanks(w);
  for (const s of WHITLOCK_SOLIDS) {
    switch (s.kind) {
      case 'tank':
        waterTower(w, s, w.zones.shell);
        break;
      case 'chimney':
        chimney(w, w.zones.shell, X(s.x0), X(s.x1), s.z0, s.z1, s.y0, s.y1, s.x0 < 50 ? 0x7a4234 : 0x9a8466);
        break;
      case 'skylight':
        skylight(w, s);
        break;
      case 'stairhead':
        stairhead(w, s);
        break;
      case 'vent':
        vent(w, s);
        break;
      case 'furniture':
        if (s.tag === 'coop') coop(w, s);
        break;
      case 'slab':
        if (s.tag === 'planks') planks(w, s);
        break;
      default:
        break;
    }
  }
  roofBits(w);
  otherRoofs(w);
  skyline(w);
}

// ---------------------------------------------------------------- the roofs he walks

function surfaces(w: WKit): void {
  const low = w.zones.shell;
  // Walkable: one mesh each (tar on the Whitlock and the Mercantile, gravel on the Linden Arms).
  const whit = floors(w, low, w.m.roof, TAR, [[X(30.3), X(49.7), -19.7, -6.3]], ROOF, 4);
  const lind = floors(w, low, w.m.roof, GRAVEL, [[X(50.5), X(64), -19.7, -6.3]], ROOF2, 3);
  const merc = floors(w, low, w.m.roof, 0x625e5a, [[X(64), X(79.7), -19.7, -6.3]], ROOF3, 4);
  for (const m of [whit, lind, merc]) {
    w.ground.push(m);
    w.keep.push(m);
  }
  // Puddles on the tar where it sags; the flashing's dark strip along each parapet's foot.
  for (const [x, y, z, l, ww] of [
    [41, ROOF, -9.2, 2.4, 1.3],
    [36.2, ROOF, -16.8, 1.6, 0.9],
    [48.4, ROOF, -13.2, 1.2, 0.8],
    [71.5, ROOF3, -14.6, 2.6, 1.4],
    [77.6, ROOF3, -9.0, 1.4, 0.8],
    [58.2, ROOF2, -15.0, 1.4, 0.9],
  ] as const)
    w.puddle(X(x), y + 0.008, z, l, ww, x);
}

/** The parapets' inner faces, copings where the fronts have none, the open edges' sills. */
function parapets(w: WKit): void {
  const g = w.zones.roofLow;
  const inner = (colour: number, x0: number, x1: number, z0: number, z1: number, y: number, h: number, dir: '+z' | '-z' | '+x' | '-x'): void => {
    const alongX = dir === '+z' || dir === '-z';
    const len = alongX ? x1 - x0 : z1 - z0;
    const ry = dir === '+z' ? 0 : dir === '-z' ? Math.PI : dir === '+x' ? Math.PI / 2 : -Math.PI / 2;
    const cx = alongX ? (X(x0) + X(x1)) / 2 : X(dir === '+x' ? x1 : x0);
    const cz = alongX ? (dir === '+z' ? z1 : z0) : (z0 + z1) / 2;
    w.quad(g, w.m.brick, colour, len, h, cx, y + h / 2, cz, ry, 0, 4);
    // Flashing at its foot.
    w.quad(g, w.m.paint, 0x1e1e1e, len, 0.22, cx + (dir === '+x' ? 0.002 : dir === '-x' ? -0.002 : 0), y + 0.11, cz + (dir === '+z' ? 0.002 : dir === '-z' ? -0.002 : 0), ry);
  };
  for (const s of WHITLOCK_SOLIDS) {
    if (s.kind !== 'parapet') continue;
    const h = s.y1 - s.y0;
    const colour = s.x0 < 50 ? 0x6a3c30 : s.x0 < 64 ? 0x9a8466 : 0x7a3e30;
    if (s.x1 - s.x0 > s.z1 - s.z0) {
      // Front (z -6.3..-6): its inner face looks north; back (z -20..-19.7): south.
      const front = s.z0 > -13;
      inner(colour, s.x0 + (s.x0 === 30 ? 0.3 : 0), s.x1 - (s.x1 === 50 || s.x1 === 80 ? 0.3 : 0), s.z0, s.z1, s.y0, h, front ? '-z' : '+z');
    } else {
      const west = s.x0 < 31;
      inner(colour, s.x0, s.x1, s.z0, s.z1, s.y0, h, west ? '+x' : '-x');
      // A coping on the side parapets (the fronts' and backs' have their own).
      w.tbox(w.zones.shell, w.m.stone, COPE, s.x1 - s.x0 + 0.1, 0.08, s.z1 - s.z0 - 0.04, 2, X((s.x0 + s.x1) / 2), s.y1 + 0.04, (s.z0 + s.z1) / 2);
    }
  }
  // The Whitlock's east side where it is open: the jambs of the gap and the wall's top as a sill he drops from.
  for (const z of [-14.4, -11.6]) w.quad(g, w.m.brick, 0x6a3c30, 0.3, PARAPET, X(49.85), ROOF + PARAPET / 2, z, z < -13 ? 0 : Math.PI, 0, 4);
  w.tbox(g, w.m.stone, COPE, 0.34, 0.06, 2.8, 2, X(49.85), ROOF + 0.03, -13);
  // The Mercantile's west edge (open to the Linden Arms below): a coping on its wall.
  w.tbox(w.zones.shell, w.m.stone, COPE, 0.34, 0.08, 13.4, 2, X(64.12), ROOF3 + 0.04, -13);
}

/**
 * The walls that rise from one roof to the next, and the Whitlock's flank on the alley's mouth: brick, a few plain
 * windows, drainpipes; the Mercantile's iron ladder.
 */
function flanks(w: WKit): void {
  const shell = w.zones.shell;
  // The Whitlock's west flank on the alley's mouth (all its height), two windows a floor (the light well's).
  const wf = front(w, shell, {
    dir: '-x',
    a0: -20,
    a1: -6,
    c: X(30),
    top: ROOF + PARAPET,
    brick: 0x7a4436,
    stone: 0xb8b0a0,
    groundH: 3.5,
    sills: [4.3, 7.8],
    bays: [-16.5, -9.5],
    win: [0.8, 1.3],
    plain: true,
    lit: 0.3,
    groundWins: [{ a: -9.5, y: 1.4, w: 0.8, h: 1.1 }],
  });
  w.sign(wf.g, 'poster1', 0.7, 1.05, wf.u(-12.8), 1.6, 0.01, 0, 0, false, 0x9a9488);
  drainpipe(w, wf, wf.u(-6.3), ROOF + 0.6);
  // The Whitlock's east flank over the Linden Arms' roof (12.3 up); its parapet open where he drops.
  const we = new Face(w, shell, '+x', -20, -6, X(50));
  we.wall(w.m.brick, 0x6a3c30, ROOF2 - 0.3, ROOF, 4);
  we.wall(w.m.brick, 0x6a3c30, ROOF, ROOF + PARAPET, 4, 0, we.u(-14.4));
  we.wall(w.m.brick, 0x6a3c30, ROOF, ROOF + PARAPET, 4, we.u(-11.6), we.len);
  w.quad(we.g, w.m.paint, 0x1e1e1e, we.len, 0.22, we.len / 2, ROOF2 + 0.11, 0.004);
  // The Mercantile's west flank over the Linden Arms (12.3 to its roof; its front's and back's parapets' ends), its ladder.
  const mw = new Face(w, shell, '-x', -20, -6, X(64));
  for (const z of [-16.4, -9.6]) mw.window(z, 13.2, 1.0, 1.4, { room: 'hall', bright: 0.06, lintel: 'none', sill: true, stone: 0xc8bea8 });
  mw.wall(w.m.brick, 0x7a3e30, ROOF2 - 0.3, ROOF3, 4);
  mw.wall(w.m.brick, 0x7a3e30, ROOF3, ROOF3 + PARAPET, 4, 0, 0.3);
  mw.wall(w.m.brick, 0x7a3e30, ROOF3, ROOF3 + PARAPET, 4, mw.len - 0.3, mw.len);
  w.quad(mw.g, w.m.paint, 0x1e1e1e, mw.len, 0.22, mw.len / 2, ROOF2 + 0.11, 0.004);
  {
    const l = WHITLOCK_SPOTS.mercLadder;
    const h = ROOF3 + 0.9 - ROOF2;
    w.k.mesh(w.zones.roofLow, ladderGeo(w.k, h, P.iron), w.m.metal, X(63.86), ROOF2, l.z, 1, 1, 1, { ry: Math.PI / 2, shadow: false });
    for (const s of [-1, 1]) {
      w.add(w.zones.roofLow, 'metal', 'bend', P.iron, X(63.86), ROOF2 + h, l.z + s * 0.22, 0.9, 0.9, 0.9, { ry: 0 });
      for (const y of [ROOF2 + 0.9, ROOF2 + 2.4]) w.iron(w.zones.roofLow, X(63.93), y, l.z + s * 0.22, 0.14, 0.04, 0.04);
    }
  }
  // The Mercantile's east flank over the end house (11 m up): offices' windows, a painted sign gone to ghosts.
  const me = new Face(w, shell, '+x', -20, -6, X(80));
  for (const z of [-17, -13, -9]) me.window(z, 12.6, 1.0, 1.8, { room: 'hall', bright: z === -13 ? 0.85 : 0.06, blinds: z === -13 ? 1 : undefined, lintel: 'none', stone: 0xc8bea8 });
  me.wall(w.m.brick, 0x7a3e30, 10.7, ROOF3 + PARAPET, 4);
  w.sign(me.g, 'ghost', 5.6, 1.4, me.u(-13), 15.0, 0.012, 0, 0, false, 0x9a9088);
  w.tbox(me.g, w.m.stone, COPE, me.len, 0.08, 0.36, 2, me.len / 2, ROOF3 + PARAPET + 0.04, -0.15);
  drainpipe(w, me, me.u(-6.4), ROOF3 + 0.6);
}

/** A water tower on its steel legs: a wooden tank with iron hoops, its conical roof, a ladder, the pipe down. */
function waterTower(w: WKit, s: WhitlockSolid, g: THREE.Group): void {
  const cx = X((s.x0 + s.x1) / 2);
  const cz = (s.z0 + s.z1) / 2;
  const D = Math.min(s.x1 - s.x0, s.z1 - s.z0) - 0.1;
  const H = s.y1 - s.y0;
  const legH = H * 0.42;
  const tankH = H * 0.42;
  const y0 = s.y0;
  // Legs (four, braced), the platform of beams.
  const r = D / 2 - 0.15;
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const)
    w.add(g, 'metal', 'box', P.steel, cx + sx * r, y0 + legH / 2, cz + sz * r, 0.14, legH, 0.14, { shadow: true });
  for (const [a, b] of [
    [
      [-1, -1],
      [1, -1],
    ],
    [
      [1, -1],
      [1, 1],
    ],
    [
      [1, 1],
      [-1, 1],
    ],
    [
      [-1, 1],
      [-1, -1],
    ],
  ] as const) {
    w.strut(g, 'metal', P.steel, [cx + a[0] * r, y0 + 0.4, cz + a[1] * r], [cx + b[0] * r, y0 + legH - 0.2, cz + b[1] * r], 0.04);
    w.strut(g, 'metal', P.steel, [cx + a[0] * r, y0 + legH - 0.2, cz + a[1] * r], [cx + b[0] * r, y0 + 0.4, cz + b[1] * r], 0.04);
  }
  w.tbox(g, w.m.wood, 0x4a3a2c, D + 0.2, 0.18, D + 0.2, 2, cx, y0 + legH + 0.09, cz, { shadow: true });
  // The tank: staves (the planks' texture round a cylinder), the hoops, the roof.
  const tank = w.k.mesh(g, staveGeo(w), w.m.wood, cx, y0 + legH + 0.18 + tankH / 2, cz, D, tankH, D, { shadow: true });
  tank.castShadow = true;
  for (let i = 0; i < 4; i++) w.add(g, 'metal', 'hoop', P.iron, cx, y0 + legH + 0.4 + i * (tankH - 0.4) / 3.2, cz, D + 0.04, D + 0.04, 0.12, { rx: Math.PI / 2 });
  w.add(g, 'paint', 'cone', 0x3a3430, cx, y0 + legH + 0.18 + tankH + (H - legH - tankH - 0.18) / 2, cz, D + 0.2, H - legH - tankH - 0.18, D + 0.2, { shadow: true });
  w.add(g, 'metal', 'ball', P.iron, cx, y0 + H, cz, 0.16, 0.16, 0.16);
  w.k.mesh(g, ladderGeo(w.k, tankH + legH, P.iron), w.m.metal, cx, y0, cz + D / 2 + 0.05, 1, 1, 1, { shadow: false });
  w.add(g, 'metal', 'cyl6', P.steel, cx + 0.4, y0 + legH / 2, cz, 0.16, legH, 0.16);
}

const staves = new WeakMap<WKit, THREE.BufferGeometry>();
/** A unit cylinder with its UVs along the planks (staves upright), one per kit (its bag disposes it). */
function staveGeo(w: WKit): THREE.BufferGeometry {
  const hit = staves.get(w);
  if (hit) return hit;
  const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 16, 1, false);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 1.2, uv.getX(i) * 3);
  const col = new Float32Array(uv.count * 3);
  const c = new THREE.Color(0x6a5440);
  for (let i = 0; i < uv.count; i++) c.toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  staves.set(w, w.bag.track(g));
  return g;
}

/** A chimney stack: brick, a stone cap, clay pots, an aerial lashed to the tallest. */
function chimney(w: WKit, g: THREE.Group, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, brick: number): void {
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const L = x1 - x0;
  const D = z1 - z0;
  w.tbox(g, w.m.brick, brick, L, y1 - y0, D, 4, cx, (y0 + y1) / 2, cz, { shadow: true });
  w.tbox(g, w.m.stone, COPE, L + 0.12, 0.1, D + 0.12, 2, cx, y1 + 0.05, cz);
  const n = Math.max(1, Math.round(L / 0.45));
  for (let i = 0; i < n; i++) {
    const px = x0 + (L * (i + 0.5)) / n;
    const h = 0.4 + ((i * 7) % 3) * 0.08;
    w.add(g, 'paint', 'cyl', 0x8a4a32, px, y1 + 0.1 + h / 2, cz, 0.22, h, 0.22);
    w.add(g, 'paint', 'disc', 0x141210, px, y1 + 0.1 + h + 0.005, cz, 0.17, 0.17, 1, { rx: -Math.PI / 2 });
  }
  if (y1 - y0 > 1.8) {
    w.add(g, 'metal', 'cyl6', 0x2a2a2a, x0 + 0.1, y1 + 1.6, z0 - 0.05, 0.03, 3.2, 0.03);
    for (const [y, l] of [
      [y1 + 2.6, 1.6],
      [y1 + 2.2, 1.2],
      [y1 + 1.8, 0.9],
    ] as const)
      w.add(g, 'metal', 'rod', 0x2a2a2a, x0 + 0.1, y, z0 - 0.05, 0.015, 0.015, l, { ry: Math.PI / 2 });
  }
}

/** A hipped skylight on its curb: the glass (grimy, a glint of the room under it), the iron glazing bars. */
function skylight(w: WKit, s: WhitlockSolid): void {
  const g = w.zones.roofLow;
  const cx = X((s.x0 + s.x1) / 2);
  const cz = (s.z0 + s.z1) / 2;
  const L = s.x1 - s.x0;
  const D = s.z1 - s.z0;
  const curb = 0.35;
  w.tbox(g, w.m.wood, 0x4a4038, L, curb, D, 2, cx, s.y0 + curb / 2, cz);
  const rise = s.y1 - s.y0 - curb;
  const slope = Math.atan2(rise, D / 2);
  const len = Math.hypot(rise, D / 2);
  for (const sz of [-1, 1]) {
    w.add(g, 'metal', 'box', 0x1e2a2e, cx, s.y0 + curb + rise / 2, cz + (sz * D) / 4, L - 0.04, 0.015, len, { rx: sz * slope });
    for (let i = 0; i <= 4; i++) w.iron(g, cx - L / 2 + 0.02 + ((L - 0.04) * i) / 4, s.y0 + curb + rise / 2 + 0.012, cz + (sz * D) / 4, 0.03, 0.03, len, { rx: sz * slope });
  }
  w.iron(g, cx, s.y1, cz, L, 0.05, 0.05);
  for (const sx of [-1, 1]) w.add(g, 'metal', 'box', 0x1e2a2e, cx + (sx * L) / 2, s.y0 + curb + rise / 2, cz, 0.015, rise, D * 0.5);
  // A faint light under the Whitlock's (the stairwell below is lit): soft, on the glass.
  if (s.x0 < 50) {
    w.quad(g, w.m.pool, 0x2a2010, L * 0.9, D * 0.8, cx, s.y0 + curb + 0.02, cz, 0, -Math.PI / 2);
  }
}

/** A stairhead: a brick hut with a flat roof, its door (the Mercantile's is the way down: under its lamp). */
function stairhead(w: WKit, s: WhitlockSolid): void {
  const g = w.zones.roofLow;
  const merc = s.tag === 'mercantileStair';
  const brick = merc ? 0x7a3e30 : 0x6a3c30;
  const cx = X((s.x0 + s.x1) / 2);
  const cz = (s.z0 + s.z1) / 2;
  const L = s.x1 - s.x0;
  const D = s.z1 - s.z0;
  const H = s.y1 - s.y0;
  // The door: on the Mercantile's south face (to the stairDoor spot), on the Whitlock's east face.
  const dir = merc ? '+z' : '+x';
  const f = new Face(w, g, dir, merc ? X(s.x0) : s.z0, merc ? X(s.x1) : s.z1, merc ? s.z1 : X(s.x1));
  const da = merc ? WHITLOCK_SPOTS.stairDoor.x : -17.6;
  f.door(da, s.y0 + 0.02, 0.9, 2.05, { depth: 0.12, colour: merc ? 0x2e3430 : 0x3a2a1e });
  w.tbox(f.g, w.m.stone, P.granite, 1.1, 0.12, 0.4, 2, f.u(da), s.y0 + 0.06, 0.2);
  f.wall(w.m.brick, brick, s.y0, s.y1, 4);
  // The other three faces and the roof (a box behind the door face, short of it).
  const inset = 0.02;
  if (merc) w.tbox(g, w.m.brick, brick, L, H, D - inset, 4, cx, s.y0 + H / 2, cz - inset / 2, { shadow: true });
  else w.tbox(g, w.m.brick, brick, L - inset, H, D, 4, cx - inset / 2, s.y0 + H / 2, cz, { shadow: true });
  w.tbox(g, w.m.stone, COPE, L + 0.16, 0.1, D + 0.16, 2, cx, s.y1 + 0.05, cz);
  w.tbox(g, w.m.roof, TAR, L, 0.02, D, 4, cx, s.y1 + 0.11, cz);
  w.add(g, 'metal', 'cyl', P.steel, cx - L / 4, s.y1 + 0.45, cz - D / 4, 0.25, 0.7, 0.25);
  w.add(g, 'metal', 'cone', P.steel, cx - L / 4, s.y1 + 0.9, cz - D / 4, 0.42, 0.2, 0.42);
  if (merc) w.sign(f.g, 'noParking', 0.42, 0.3, f.u(da) + 0.85, s.y0 + 1.5, 0.006, 0, 0, false, 0xb0a890);
}

/** A mushroom vent: its pipe, its cap; a cowl beside the bigger. */
function vent(w: WKit, s: WhitlockSolid): void {
  const g = w.zones.roofLow;
  const cx = X((s.x0 + s.x1) / 2);
  const cz = (s.z0 + s.z1) / 2;
  const D = Math.min(s.x1 - s.x0, s.z1 - s.z0);
  const H = s.y1 - s.y0;
  w.add(g, 'metal', 'cyl', 0x6a6c6a, cx, s.y0 + (H - 0.2) / 2, cz, D * 0.5, H - 0.2, D * 0.5);
  w.add(g, 'metal', 'cyl', 0x5a5c5a, cx, s.y0 + H - 0.28, cz, D * 0.7, 0.12, D * 0.7);
  w.add(g, 'metal', 'cone', 0x6a6c6a, cx, s.y0 + H - 0.1, cz, D * 0.95, 0.2, D * 0.95);
  w.tbox(g, w.m.wood, 0x3a342e, D + 0.1, 0.1, D + 0.1, 2, cx, s.y0 + 0.05, cz);
}

/** The pigeon coop on the Linden Arms: a plank hut on legs, its wire front, a lean-to roof, a few birds. */
function coop(w: WKit, s: WhitlockSolid): void {
  const g = w.zones.roofLow;
  const cx = X((s.x0 + s.x1) / 2);
  const cz = (s.z0 + s.z1) / 2;
  const L = s.x1 - s.x0;
  const D = s.z1 - s.z0;
  const H = s.y1 - s.y0;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) w.box(g, 0x3a3026, cx + sx * (L / 2 - 0.08), s.y0 + 0.25, cz + sz * (D / 2 - 0.08), 0.08, 0.5, 0.08);
  w.tbox(g, w.m.wood, 0x7a6a54, L, H - 0.65, D - 0.1, 2, cx, s.y0 + 0.5 + (H - 0.65) / 2, cz - 0.05, { shadow: true });
  w.quad(g, w.m.bars, 0xffffff, L - 0.3, H - 0.9, cx, s.y0 + 0.5 + (H - 0.65) / 2, s.z1 + 0.005, 0, 0, 0.6);
  w.box(g, 0x1a1612, cx, s.y0 + 0.5 + (H - 0.65) / 2, s.z1 - 0.06, L - 0.3, H - 0.9, 0.02);
  w.box(g, 0x2e2a26, cx, s.y1 - 0.08, cz, L + 0.2, 0.05, D + 0.25, { rx: -0.08 });
  w.tbox(g, w.m.wood, 0x6a5a44, L - 0.4, 0.04, 0.3, 2, cx, s.y0 + 0.52, s.z1 + 0.15);
  for (const [dx, y] of [
    [-0.6, s.y1 - 0.02],
    [0.3, s.y1 + 0.02],
    [0.9, s.y0 + 0.6],
  ] as const) {
    w.add(g, 'paint', 'ball', 0x6a6a70, cx + dx, y + 0.1, s.z1 + (y < s.y1 - 0.5 ? 0.15 : -0.3), 0.14, 0.12, 0.22);
    w.add(g, 'paint', 'ball', 0x5a5a62, cx + dx, y + 0.19, s.z1 + (y < s.y1 - 0.5 ? 0.24 : -0.21), 0.07, 0.07, 0.07);
  }
}

/** The planks across the slot between the Whitlock and the Linden Arms (the slab he crosses), nailed to bearers. */
function planks(w: WKit, s: WhitlockSolid): void {
  const g = w.zones.roofLow;
  const cx = X((s.x0 + s.x1) / 2);
  const n = Math.floor((s.z1 - s.z0) / 0.3);
  const step = (s.z1 - s.z0) / n;
  for (let i = 0; i < n; i++) {
    const z = s.z0 + step * (i + 0.5);
    const m = w.tbox(g, w.m.wood, i % 3 === 1 ? 0x5a4a3a : 0x6a5844, s.x1 - s.x0 + 0.24, 0.04, step - 0.03, 2, cx, s.y1 - 0.02, z);
    if (i % 5 === 0) w.ground.push(m);
  }
  // One walkable plane for the camera along it, under the planks' tops.
  w.floor(g, w.m.wood, 0x3a2e24, X(s.x0), X(s.x1), s.z0, s.z1, s.y1 - 0.045, 2, true);
}

/** Washing lines on the Linden Arms (posts, the line, sheets and shirts), aerials, a ladder's bucket of tar, crates. */
function roofBits(w: WKit): void {
  const g = w.zones.roofLow;
  const rnd = w.k.rnd;
  const lines: [number, number, number, number][] = [
    [55.5, -15.5, 62.8, -15.5],
    [55.5, -11.0, 62.8, -10.4],
  ];
  for (const [x0, z0, x1, z1] of lines) {
    for (const [x, z] of [
      [x0, z0],
      [x1, z1],
    ] as const) {
      w.add(g, 'metal', 'cyl6', 0x4a4a46, X(x), ROOF2 + 1.0, z, 0.05, 2.0, 0.05);
      w.add(g, 'metal', 'rod', 0x4a4a46, X(x), ROOF2 + 1.95, z, 0.03, 0.03, 0.6);
    }
    const a = [X(x0), ROOF2 + 1.95, z0] as const;
    const b = [X(x1), ROOF2 + 1.95, z1] as const;
    w.rope(g, a, b, 0.15, 0.007, 0x9a948a);
    for (let k = 0; k < 6; k++) {
      const t = 0.1 + k * 0.15 + rnd() * 0.04;
      const x = a[0] + (b[0] - a[0]) * t;
      const z = a[2] + (b[2] - a[2]) * t;
      const y = a[1] - 0.15 * 4 * t * (1 - t);
      const sheet = k % 3 === 0;
      const ww = sheet ? 1.2 : 0.55;
      const hh = sheet ? 1.0 : 0.6;
      w.box(g, [0xe0dacc, 0x9aaab8, 0xd8c8b0, 0xb0a090, 0x8a9a8a, 0xe8e4d8][k], x, y - hh / 2, z, ww, hh, 0.01, { ry: Math.atan2(-(z1 - z0), X(x1) - X(x0)), rx: 0.05 });
    }
  }
  // A tar bucket and a brush, crates, a broken chair by the coop; a deck chair on the Mercantile.
  w.add(g, 'metal', 'cyl', 0x1a1a18, X(52.2), ROOF2 + 0.18, -13.6, 0.32, 0.36, 0.32);
  w.tbox(g, w.m.wood, 0x6a5a44, 0.5, 0.36, 0.42, 2, X(55.0), ROOF2 + 0.18, -18.9, { ry: 0.2 });
  w.tbox(g, w.m.wood, 0x5a4a38, 0.5, 0.36, 0.42, 2, X(55.1), ROOF2 + 0.54, -18.85, { ry: -0.1 });
  w.tbox(g, w.m.wood, 0x6a5a44, 0.06, 0.8, 1.4, 2, X(77.2), ROOF3 + 0.35, -12.4, { rz: 0.5 });
  w.tbox(g, w.m.wood, 0x6a5a44, 0.5, 0.05, 1.2, 2, X(76.8), ROOF3 + 0.3, -12.4, { rx: 0.2 });
  // On the Whitlock: an old armchair someone carried up, beer bottles, a coil of hose by the tank.
  w.patternBox(g, 'velvet', 0x4a3a2a, X(41.8), ROOF + 0.3, -17.6, 0.8, 0.5, 0.8);
  w.patternBox(g, 'velvet', 0x4a3a2a, X(41.8), ROOF + 0.7, -17.95, 0.8, 0.6, 0.18, { rx: -0.2 });
  for (let i = 0; i < 3; i++) w.add(g, 'metal', 'cyl6', 0x2a3a20, X(42.6 + i * 0.12), ROOF + 0.12, -17.2 + i * 0.05, 0.06, 0.24, 0.06);
  w.add(g, 'metal', 'hoop', 0x2a2a28, X(43.6), ROOF + 0.04, -16.0, 0.9, 0.9, 0.3, { rx: Math.PI / 2 });
  // Aerials on the Whitlock and the Mercantile, their wires to the parapets.
  for (const [x, z, y] of [
    [36, -18.4, ROOF],
    [77.5, -18.6, ROOF3],
  ] as const) {
    w.add(w.zones.roofHigh, 'metal', 'cyl6', 0x2a2a2a, X(x), y + 2.2, z, 0.035, 4.4, 0.035);
    for (const [h, l] of [
      [3.8, 1.8],
      [3.3, 1.4],
      [2.8, 1.0],
    ] as const)
      w.add(w.zones.roofHigh, 'metal', 'rod', 0x2a2a2a, X(x), y + h, z, 0.015, 0.015, l, { ry: Math.PI / 2 });
    w.rope(w.zones.roofHigh, [X(x), y + 4.2, z], [X(x) + 2.5, y + 0.9, -19.8], 0.05, 0.004, 0x1a1a1a);
  }
  // Pipes along the roofs; the Mercantile's sign frame (its letters long gone) on the front parapet.
  w.add(g, 'metal', 'rod', 0x3a3a38, X(40), ROOF + 0.12, -19.45, 0.08, 0.08, 18, { ry: Math.PI / 2 });
  for (let i = 0; i < 6; i++) w.add(g, 'metal', 'box', 0x2a2a28, X(31.5 + i * 3.4), ROOF + 0.05, -19.45, 0.08, 0.1, 0.16);
  const sx = X(72);
  for (const [dx, h] of [
    [-3, 2.2],
    [3, 2.2],
  ] as const)
    w.iron(w.zones.shell, sx + dx, ROOF3 + PARAPET + h / 2, -6.15, 0.08, h, 0.08);
  w.iron(w.zones.shell, sx, ROOF3 + PARAPET + 2.1, -6.15, 6.1, 0.08, 0.08);
  w.iron(w.zones.shell, sx, ROOF3 + PARAPET + 1.0, -6.15, 6.1, 0.06, 0.06);
  for (let i = 0; i < 4; i++) w.strut(w.zones.shell, 'metal', P.iron, [sx - 3 + i * 2, ROOF3 + PARAPET + 0.1, -6.15], [sx - 2 + i * 2, ROOF3 + PARAPET + 2.0, -6.15], 0.04);
}

// ---------------------------------------------------------------- the roofs round about

function otherRoofs(w: WKit): void {
  const shell = w.zones.shell;
  const high = w.zones.roofHigh;
  // The corner house, the end house, the back row, the far side: tar, their copings at the fronts are the fronts'.
  const roofs: [number, number, number, number, number][] = [
    [-1, 26, -20, -6, 12.45],
    [80, 89, -20, -6, 10.45],
    [-1, 89, -38, -25, 11.45],
    [-1, 22, 6, 18, 12.45],
    [22, 44, 6, 18, 10.45],
    [44, 66, 6, 18, 13.45],
    [66, 89, 6, 18, 11.45],
  ];
  for (const [x0, x1, z0, z1, y] of roofs) floors(w, shell, w.m.roof, 0x4e4c4a, [[X(x0), X(x1), z0, z1]], y, 4);
  // Their inner parapet faces where the roofs are seen from above (the backs' and the far fronts').
  for (const [x0, x1, z, y, top, ry] of [
    [-1, 26, -6.2, 12.45, 13, Math.PI],
    [-1, 26, -19.8, 12.45, 13, 0],
    [-1, 89, -25.2, 11.45, 12, Math.PI],
    [-1, 22, 6.2, 12.45, 13, 0],
    [22, 44, 6.2, 10.45, 11, 0],
    [44, 66, 6.2, 13.45, 14, 0],
    [66, 89, 6.2, 11.45, 12, 0],
  ] as const)
    w.quad(high, w.m.brick, 0x5a3a30, x1 - x0, top - y, (X(x0) + X(x1)) / 2, (y + top) / 2, z, ry, 0, 4);
  // The steps between the far side's rows: the taller one's flank over the lower.
  for (const [x, y0, y1, dir] of [
    [22, 11, 13, 1],
    [44, 11, 14, -1],
    [66, 12, 14, 1],
  ] as const) {
    const f = new Face(w, shell, dir > 0 ? '+x' : '-x', 6, 18, X(x));
    if (y1 - y0 > 2.5) f.window(dir > 0 ? 12 : 12, y0 + 0.6, 0.8, 1.2, { room: 'hall', bright: 0.06, lintel: 'none' });
    f.wall(w.m.brick, 0x6a4a3c, y0 - 0.5, y1, 4);
  }
  // Chimneys and tanks on them (seen from the roofs he crosses).
  for (const [x, z, y, h, c] of [
    [4, -12, 12.45, 1.8, 0x6e4a3c],
    [14, -16, 12.45, 1.4, 0x6e4a3c],
    [22, -9, 12.45, 1.6, 0x6e4a3c],
    [84, -14, 10.45, 1.5, 0x8a4a3a],
    [6, -31, 11.45, 1.6, 0x5a3e34],
    [18, -33, 11.45, 1.3, 0x6e4a3a],
    [30, -30, 11.45, 1.7, 0x5e4438],
    [42, -33, 11.45, 1.5, 0x74503e],
    [52, -29, 11.45, 1.6, 0x5a4034],
    [61, -34, 11.45, 1.4, 0x6a4636],
    [72, -30, 11.45, 1.8, 0x5e4236],
    [83, -32, 11.45, 1.4, 0x6a4a3a],
    [8, 12, 12.45, 1.6, 0x7a4a3a],
    [28, 14, 10.45, 1.4, 0x6a4034],
    [38, 10, 10.45, 1.5, 0x8a5a44],
    [50, 13, 13.45, 1.7, 0xa89070],
    [60, 10, 13.45, 1.5, 0x7a3a30],
    [72, 14, 11.45, 1.6, 0x6e5244],
    [84, 11, 11.45, 1.4, 0x946a52],
  ] as const)
    chimney(w, high, X(x) - 0.6, X(x) + 0.6, z - 0.4, z + 0.4, y, y + h, c);
  waterTower(w, { kind: 'tank', x0: 10.5, x1: 13.3, z0: -32.5, z1: -29.7, y0: 11.45, y1: 16.6 }, high);
  waterTower(w, { kind: 'tank', x0: 56, x1: 58.6, z0: 12, z1: 14.6, y0: 13.45, y1: 18.2 }, high);
  for (const [x, z, y] of [
    [16, -28, 11.45],
    [48, -35, 11.45],
    [78, -28, 11.45],
    [34, 15, 10.45],
  ] as const) {
    w.add(high, 'metal', 'box', 0x4a4038, X(x), y + 0.6, z, 0.9, 1.2, 0.9);
    w.add(high, 'metal', 'box', 0x3a342e, X(x), y + 1.25, z, 1.1, 0.1, 1.1);
  }
}

/** The city past the blocks: black masses against the night (no fog, the dock's way), a few lit windows, a beacon. */
function skyline(w: WKit): void {
  const far = w.zones.far;
  const rnd = w.k.rnd;
  const box = (x: number, z: number, l: number, h: number, d: number, ry = 0): void => {
    w.k.mesh(far, w.k.unit, w.m.far, x, h / 2, z, l, h, d, { ry, shadow: false });
    // A few lit windows on the face towards the avenue (tiny glow boxes: one material, batched).
    const face = z > 0 ? z - d / 2 - 0.05 : z + d / 2 + 0.05;
    const n = Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) {
      const wx2 = x + (rnd() - 0.5) * (l - 2);
      w.add(far, 'glow', 'box', rnd() < 0.75 ? 0xffb060 : 0xd8e0ff, wx2, 3 + rnd() * (h - 5), face, 0.8, 1.1, 0.05, {}, 0.5 + rnd() * 0.5);
    }
  };
  // North, over the back row: tenements, a church's spire, a gasholder; south, over the far side: offices, a tower.
  for (let i = 0; i < 12; i++) {
    const x = X(-40 + i * 14 + rnd() * 6);
    box(x, -62 - rnd() * 30, 12 + rnd() * 8, 16 + rnd() * 14, 14 + rnd() * 6, (rnd() - 0.5) * 0.3);
  }
  for (let i = 0; i < 12; i++) {
    const x = X(-40 + i * 14 + rnd() * 6);
    box(x, 50 + rnd() * 40, 12 + rnd() * 8, 18 + rnd() * 22, 14 + rnd() * 8, (rnd() - 0.5) * 0.3);
  }
  for (let i = 0; i < 6; i++) box(X(-60 - rnd() * 30), -40 + i * 18, 16, 15 + rnd() * 12, 14);
  for (let i = 0; i < 6; i++) box(X(140 + rnd() * 30), -40 + i * 18, 16, 15 + rnd() * 12, 14);
  // The spire, the gasholder, the tower with its red lamp.
  box(X(30), -84, 6, 26, 8);
  w.k.mesh(far, w.k.geo('cone', 0), w.m.far, X(30), 34, -84, 4, 16, 4, { shadow: false });
  w.k.mesh(far, w.k.geo('cyl', 0), w.m.far, X(78), 11, -96, 30, 22, 30, { shadow: false });
  box(X(52), 92, 14, 64, 14);
  box(X(52), 92, 6, 76, 6);
  w.add(far, 'glow', 'ball', 0xff2a1a, X(52), 76.6, 92, 0.9, 0.9, 0.9, {}, 2.5);
}
