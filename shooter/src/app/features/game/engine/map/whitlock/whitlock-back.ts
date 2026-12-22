import * as THREE from 'three';
import { ladderGeo } from '../dock/dock-yard';
import { ESCAPE, LANDINGS, ROOF, WHITLOCK_SOLIDS, WHITLOCK_SPOTS, wx, type WhitlockSolid } from './whitlock-layout';
import { drainpipe, front } from './whitlock-facades';
import { Face, HER_WINDOWS, P, type WKit } from './whitlock-kit';
import { floors } from './whitlock-street';

/**
 * The alley behind the Whitlock (z -25..-20, x 20..66) and the yards past its fence and its wall: cobbles, the backs
 * of both rows (soot-dark brick, plain windows, back doors, drainpipes), bins and dumpsters, the chained cellar door,
 * clotheslines across; and the Whitlock's iron fire escape (slatted landings on brackets, the flights' treads on
 * stringers, the railings, the drop ladder, the short ladder to the roof, a flower box). World coordinates.
 */

const X = wx;

export interface Back {
  /** The drop ladder (its foot at the group's origin), the bedroom window's lower sash, the broom. */
  ladder: THREE.Object3D;
  sash: THREE.Object3D;
  broom: THREE.Object3D;
}

const alleyZone = (w: WKit, lx: number): THREE.Group => (lx < 34 ? w.zones.alleyW : w.zones.alleyE);

export function buildBack(w: WKit): Back {
  alleyGround(w);
  backs(w);
  const sash = whitlockBack(w);
  let broom: THREE.Object3D | null = null;
  for (const s of WHITLOCK_SOLIDS) {
    if (s.kind === 'bins') {
      const b = bins(w, s);
      if (b) broom = b;
    } else if (s.kind === 'dumpster') dumpster(w, s);
    else if (s.kind === 'fence' && s.tag === 'boards') boardFence(w, s);
    else if (s.kind === 'fence' && s.tag === 'brick') brickWall(w, s);
  }
  cellarDoor(w);
  alleyBits(w);
  const ladder = escape(w);
  return { ladder, sash, broom: broom ?? new THREE.Group() };
}

// ---------------------------------------------------------------- the ground

function alleyGround(w: WKit): void {
  const g = floors(
    w,
    w.zones.shell,
    w.m.cobbles,
    0x9a948c,
    [
      [X(20), X(66), -25, -20],
      [X(26), X(30), -20, -6],
    ],
    0.002,
    3,
  );
  w.ground.push(g);
  w.keep.push(g);
  // The yards past the fence and the wall: beaten earth and old setts, never walked.
  floors(
    w,
    w.zones.shell,
    w.m.cobbles,
    0x5a5048,
    [
      [X(-1), X(19.6), -25, -20],
      [X(66.4), X(89), -25, -20],
    ],
    0.002,
    3,
  );
  // The drain down the middle; puddles along it and under the escape.
  w.add(w.zones.shell, 'metal', 'box', 0x0a0b0c, X(43), 0.006, -22.6, 46, 0.006, 0.22);
  for (const [x, z, l, ww] of [
    [22.5, -22.6, 2.2, 0.8],
    [28.0, -21.6, 1.6, 0.7],
    [34.5, -22.8, 2.8, 1.0],
    [39.8, -22.4, 2.0, 1.2],
    [44.0, -21.2, 1.4, 0.6],
    [50.5, -22.7, 3.2, 0.9],
    [55.0, -21.5, 1.6, 0.8],
    [61.5, -22.5, 2.4, 0.9],
    [28.0, -12, 1.8, 0.8],
    [27.4, -17.5, 1.2, 0.6],
  ] as const)
    w.puddle(X(x), 0.01, z, l, ww, 0.1 * x);
}

// ---------------------------------------------------------------- the backs

function backs(w: WKit): void {
  const back = (lx0: number, lx1: number, top: number, brick: number, zone: THREE.Group, extra: Partial<Parameters<typeof front>[2]> = {}): ReturnType<typeof front> => {
    const n = Math.max(1, Math.round((lx1 - lx0) / 3.2));
    return front(w, zone, {
      dir: '-z',
      a0: X(lx0),
      a1: X(lx1),
      c: -20,
      top,
      brick,
      groundH: 3.2,
      sills: [4.1, 7.2, 10.2].filter((y) => y + 1.4 < top - 0.6),
      bays: Array.from({ length: n }, (_, i) => X(lx0 + ((lx1 - lx0) * (i + 0.5)) / n)),
      win: [0.95, 1.4],
      plain: true,
      coping: 0.35,
      lit: 0.25,
      stone: 0x8a8478,
      ...extra,
    });
  };
  // The corner house's back: only its east end is in the alley; the rest looks on its yard.
  const cb = back(-1, 26, 13, 0x5e4034, w.zones.alleyW, { doors: [{ a: X(23.8), w: 0.9, h: 2.1, depth: 0.25 }], groundWins: [{ a: X(21.6), y: 1.2, w: 0.8, h: 1.1 }] });
  drainpipe(w, cb, cb.u(X(20.3)), 12.6);
  // The Linden Arms's back: the lamp's door (the caged lamp is the map's), fire-door-less, a kitchen's vent.
  const lb = back(50.5, 64, 13.2, 0x8a7458, w.zones.alleyE, { doors: [{ a: X(53), w: 1.0, h: 2.2, depth: 0.25, colour: 0x2a2a24 }], groundWins: [{ a: X(57.5), y: 1.3, w: 0.9, h: 1.0 }, { a: X(61.5), y: 1.3, w: 0.9, h: 1.0 }] });
  drainpipe(w, lb, lb.u(X(63.6)), 12.9);
  w.add(lb.g, 'metal', 'box', P.steel, lb.u(X(59.5)), 2.5, 0.25, 0.6, 0.6, 0.5);
  w.add(lb.g, 'metal', 'cyl', P.steel, lb.u(X(59.5)), 6.5, 0.32, 0.3, 7.4, 0.3);
  back(64, 80, 16.4, 0x6a382c, w.zones.alleyE, { doors: [{ a: X(65.2), w: 1.6, h: 2.6, double: true, depth: 0.25, colour: 0x26282a }], sills: [5.0, 8.8, 12.6], win: [1.2, 1.8] });
  back(80, 89, 11, 0x7a4234, w.zones.alleyE, { sills: [4.2, 7.2] });
  // The back row (z -25, facing the alley): eight houses' backs, each its own brick; two with fire escapes of their own.
  const houses: [number, number, number][] = [
    [-1, 10, 0x5a3e34],
    [10, 21, 0x6e4a3a],
    [21, 32, 0x5e4438],
    [32, 44, 0x74503e],
    [44, 55, 0x5a4034],
    [55, 66, 0x6a4636],
    [66, 78, 0x5e4236],
    [78, 89, 0x6a4a3a],
  ];
  const doors: Record<number, number> = { 21: 29, 32: 41.5, 55: 61 };
  for (const [x0, x1, brick] of houses) {
    const zone = alleyZone(w, (x0 + x1) / 2);
    const door = doors[x0];
    const f = front(w, zone, {
      dir: '+z',
      a0: X(x0),
      a1: X(x1),
      c: -25,
      top: 12,
      brick,
      groundH: 3.2,
      sills: [4.1, 7.1, 10.0],
      bays: Array.from({ length: 3 }, (_, i) => X(x0 + ((x1 - x0) * (i + 0.5)) / 3)),
      win: [0.95, 1.35],
      plain: true,
      // The back row is a backdrop: no arches over its windows (the triangles go where he looks closely).
      lintel: 'none',
      coping: 0.35,
      lit: 0.28,
      stone: 0x8a8478,
      doors: door !== undefined ? [{ a: X(door), w: 0.95, h: 2.1, depth: 0.25, colour: 0x2a2620 }] : [],
      groundWins: door !== undefined ? [] : [{ a: X((x0 + x1) / 2), y: 1.3, w: 0.9, h: 1.0 }],
    });
    drainpipe(w, f, 0.3, 11.6);
    if (x0 === 21 || x0 === 55) simpleEscape(w, f, f.u(X(x0 + 5.5)), 12);
  }
}

/** A plain fire escape on a back across the alley (no climbing: landings, rails, the stairs between). */
function simpleEscape(w: WKit, f: Face, u: number, top: number): void {
  const g = f.g;
  for (let y = 3.6; y < top - 1; y += 3) {
    w.quad(g, w.m.bars, 0xffffff, 3.0, 1.0, u, y, 0.5, 0, -Math.PI / 2, 0.8);
    w.iron(g, u, y - 0.04, 1.0, 3.0, 0.06, 0.04);
    w.iron(g, u, y + 0.95, 1.0, 3.0, 0.04, 0.04);
    for (const du of [-1.5, 1.5]) w.iron(g, u + du, y + 0.48, 1.0, 0.04, 0.95, 0.04);
    w.quad(g, w.m.bars, 0xffffff, 3.0, 0.85, u, y + 0.48, 1.0, 0, 0, 0.8);
    w.strut(g, 'metal', P.iron, [u - 1.4, y - 0.8, 0.02], [u - 1.4, y - 0.05, 0.95], 0.04);
    w.strut(g, 'metal', P.iron, [u + 1.4, y - 0.8, 0.02], [u + 1.4, y - 0.05, 0.95], 0.04);
    if (y + 3 < top - 1) w.strut(g, 'metal', P.iron, [u + 1.2, y, 0.5], [u - 1.2, y + 3, 0.5], 0.08, 0.04);
  }
}

/**
 * The Whitlock's back (x 30..50 at z -20): soot-dark brick, the back door and its broken lamp, plain windows (two lit by
 * the landings), her floor's three (real openings, their fakes for when her rooms are not drawn); her bedroom window's
 * sashes (the lower one rises: returned). The escape is built on it after.
 */
function whitlockBack(w: WKit): THREE.Object3D {
  const zone = w.zones.alleyE;
  const f = new Face(w, zone, '-z', X(30), X(50), -20);
  const brick = 0x5e3a30;
  const stone = 0x8e877a;
  const plain = { lintel: 'flat', stone, sill: true } as const;
  for (const x of [31.6, 41.0, 45.2]) {
    f.window(X(x), 1.1, 0.9, 1.3, { room: 'kitchen', bright: 0.06, ...plain });
    const u = f.u(X(x));
    for (const du of [-0.25, 0, 0.25]) w.iron(f.g, u + du, 1.75, 0.04, 0.025, 1.35, 0.025);
  }
  const lit = { curtain: 0xc8a070, bright: 1.05 } as const;
  f.window(X(31.6), 4.2, 1.0, 1.6, { room: 'parlour', bright: 0.06, ...plain });
  f.window(X(37.0), 4.2, 1.0, 1.6, { room: 'parlour', ...lit, ...plain });
  f.window(X(40.8), 4.2, 1.0, 1.6, { room: 'bedroom', bright: 0.07, ...plain });
  f.window(X(46.6), 4.2, 1.0, 1.6, { room: 'kitchen', bright: 0.95, blinds: 1, ...plain });
  f.window(X(31.6), 7.7, 1.0, 1.6, { room: 'hall', bright: 0.9, ...plain });
  f.window(X(37.0), 7.7, 1.0, 1.6, { room: 'bedroom', bright: 0.06, ...plain });
  f.window(X(40.8), 7.7, 1.0, 1.6, { room: 'parlour', ...lit, curtain: 0xb89a8a, silhouette: 0.4, ...plain });
  f.window(X(46.6), 7.7, 1.0, 1.6, { room: 'kitchen', bright: 0.06, ...plain });
  // Her floor: the landing's and the kitchen's windows; the bedroom's, its sashes by hand.
  const [landing, bedroom, kitchen] = HER_WINDOWS.back;
  for (const h of [landing, kitchen]) f.window(X(h.x), h.y, h.w, h.h, { room: 'hall', bright: 0.05, depth: 0.3, inner: true, fake: 'her', ...plain });
  const hole = f.opening(X(bedroom.x), bedroom.y, bedroom.w, bedroom.h, 0.3);
  const bu = f.u(X(bedroom.x));
  w.fakeRoom(f.g, bu, bedroom.y + bedroom.h / 2, -0.28, bedroom.w, bedroom.h, { room: 'bedroom', bright: 0.12 }, 0, w.herWindows);
  w.tbox(f.g, w.m.stone, stone, bedroom.w + 0.16, 0.07, 0.39, 2, bu, bedroom.y - 0.03, -0.105);
  w.tbox(f.g, w.m.stone, stone, bedroom.w + 0.26, 0.22, 0.05, 2, bu, bedroom.y + bedroom.h + 0.11, 0.025);
  // The upper sash, fixed (in the outer channel), and the lower, which slides up behind it.
  const sh = bedroom.h / 2 + 0.03;
  sashBox(w, f.g, bu, hole.y1 - sh / 2, -0.17, bedroom.w, sh);
  const lower = new THREE.Group();
  lower.name = 'whitlock-her-sash';
  lower.position.set(bu, hole.y0 + sh / 2, -0.21);
  f.g.add(lower);
  sashBox(w, lower, 0, 0, 0, bedroom.w, sh);
  w.keep.push(lower);
  // The wall itself, the back door and its step, the broken lamp, the drainpipe, the coping.
  f.door(X(34.2), 0.05, 1.0, 2.2, { depth: 0.25, colour: 0x2a2620 });
  w.tbox(f.g, w.m.stone, P.granite, 1.3, 0.15, 0.35, 2, f.u(X(34.2)), 0.075, 0.17);
  f.wall(w.m.brick, brick, 0, 14.9, 4);
  w.tbox(f.g, w.m.stone, stone, 20.06, 0.1, 0.42, 2, 10, 14.95, -0.15);
  for (const y of [3.42, 6.92, 10.42]) w.tbox(f.g, w.m.stone, stone, 20.02, 0.12, 0.06, 2, 10, y, 0.03);
  {
    const u = f.u(X(34.2));
    w.iron(f.g, u, 2.75, 0.02, 0.36, 0.04, 0.24);
    w.add(f.g, 'paint', 'cone', 0x1f2a22, u, 2.62, 0.22, 0.4, 0.13, 0.4);
    for (const ry of [0, Math.PI / 2]) w.add(f.g, 'metal', 'ring', P.iron, u, 2.45, 0.22, 0.24, 0.28, 0.24, { ry });
    w.add(f.g, 'metal', 'ball', 0x1a1a18, u, 2.45, 0.22, 0.12, 0.08, 0.12);
  }
  drainpipe(w, f, f.u(X(49.75)), 14.4);
  drainpipe(w, f, f.u(X(30.3)), 14.4);
  return lower;
}

/** A sash of thin boxes (seen from both sides: from the landing and from her bedroom), `w` × `h`, two panes over two. */
function sashBox(w: WKit, p: THREE.Object3D, x: number, y: number, z: number, sw: number, sh: number): void {
  const t = 0.04;
  const f = 0.05;
  w.box(p, P.sash, x, y + sh / 2 - f / 2, z, sw, f, t);
  w.box(p, P.sash, x, y - sh / 2 + f / 2, z, sw, f, t);
  for (const s of [-1, 1]) w.box(p, P.sash, x + s * (sw / 2 - f / 2), y, z, f, sh, t);
  w.box(p, P.sash, x, y, z, 0.02, sh - f, t * 0.8);
  w.add(p, 'metal', 'box', 0x1a2026, x, y, z, sw - f, sh - f, 0.006);
}

// ---------------------------------------------------------------- the alley's things

/** Galvanised ash cans with their lids; the one in the middle of the broom's has the broom in it. */
function bins(w: WKit, s: WhitlockSolid): THREE.Object3D | null {
  const lx0 = s.x0;
  const lx1 = s.x1;
  const zone = alleyZone(w, (lx0 + lx1) / 2);
  const n = Math.max(1, Math.round((lx1 - lx0) / 0.8));
  const cz = (s.z0 + s.z1) / 2;
  const galv = 0x6a6c6a;
  const rnd = w.k.rnd;
  for (let i = 0; i < n; i++) {
    const x = X(lx0 + ((lx1 - lx0) * (i + 0.5)) / n);
    const z = cz + (rnd() - 0.5) * 0.08;
    w.add(zone, 'metal', 'cyl', galv, x, 0.44, z, 0.62, 0.88, 0.62, { ry: rnd() });
    for (const y of [0.2, 0.68]) w.add(zone, 'metal', 'hoop', galv, x, y, z, 0.62, 0.62, 0.3, { rx: Math.PI / 2 });
    const off = i === 0 && s.tag === 'broom';
    if (off) {
      // Its lid off, leaning against the can.
      w.add(zone, 'metal', 'cyl', galv, x - 0.42, 0.33, z + 0.1, 0.66, 0.05, 0.66, { rz: 1.3 });
    } else {
      w.add(zone, 'metal', 'cyl', galv, x, 0.9, z, 0.66, 0.05, 0.66, { rz: (rnd() - 0.5) * 0.08 });
      w.add(zone, 'metal', 'box', galv, x, 0.95, z, 0.18, 0.04, 0.04);
    }
    w.box(zone, 0x2a2622, x, 0.87, z, 0.5, 0.02, 0.5);
  }
  // Rubbish round them: a crate, newspapers tied up.
  w.tbox(zone, w.m.wood, 0x6a5a44, 0.5, 0.35, 0.4, 2, X(lx1 + 0.35), 0.175, cz + 0.05, { ry: 0.3 });
  w.sign(zone, 'newspaper', 0.4, 0.28, X(lx0 - 0.3), 0.02, cz + 0.25, 0.4, -Math.PI / 2, false, 0x8a8a80);
  if (s.tag !== 'broom') return null;
  // The broom, its head down in the middle can, its handle up and over towards the alley.
  const b = WHITLOCK_SPOTS.broom;
  const broom = new THREE.Group();
  broom.name = 'whitlock-broom';
  broom.position.set(b.x, 0.5, cz);
  broom.rotation.x = 0.42;
  broom.rotation.z = -0.12;
  zone.add(broom);
  w.add(broom, 'paint', 'cyl6', 0x8a6a40, 0, 0.75, 0, 0.032, 1.3, 0.032);
  w.add(broom, 'paint', 'box', 0x6a5030, 0, 0.06, 0, 0.3, 0.08, 0.07);
  w.add(broom, 'paint', 'box', 0x9a8450, 0, -0.06, 0, 0.29, 0.18, 0.06);
  w.keep.push(broom);
  return broom;
}

/** A steel dumpster: its body, two lids (one propped), lifting pockets, rust, rubbish round it. */
function dumpster(w: WKit, s: WhitlockSolid): void {
  const zone = alleyZone(w, (s.x0 + s.x1) / 2);
  const x0 = X(s.x0);
  const x1 = X(s.x1);
  const cx = (x0 + x1) / 2;
  const cz = (s.z0 + s.z1) / 2;
  const L = x1 - x0;
  const D = s.z1 - s.z0;
  const green = 0x26362a;
  w.add(zone, 'metal', 'box', green, cx, 0.68, cz - 0.05, L, 1.16, D - 0.1, { shadow: true });
  w.add(zone, 'metal', 'box', green, cx, 0.5, cz + D / 2 - 0.12, L - 0.04, 0.8, 0.14, { rx: -0.25 });
  for (const s2 of [-1, 1]) {
    w.add(zone, 'metal', 'box', 0x1a221c, cx + s2 * (L / 2 + 0.05), 0.75, cz, 0.1, 0.18, D * 0.7);
    w.add(zone, 'metal', 'box', 0x1a1a1a, cx + s2 * (L / 2 - 0.25), 0.06, cz, 0.12, 0.12, 0.12);
  }
  w.add(zone, 'metal', 'box', 0x1e2a20, cx - L / 4, 1.3, cz, L / 2 - 0.04, 0.04, D);
  w.add(zone, 'metal', 'box', 0x1e2a20, cx + L / 4, 1.42, cz - 0.2, L / 2 - 0.04, 0.04, D, { rx: -0.35 });
  w.add(zone, 'metal', 'box', 0x4a2a1a, cx, 0.2, cz + D / 2 - 0.04, L - 0.1, 0.3, 0.02);
  w.tbox(zone, w.m.wood, 0x6a5a44, 0.6, 0.4, 0.45, 2, cx + L / 2 + 0.45, 0.2, cz + 0.1, { ry: -0.4 });
  w.box(zone, 0x3a3a30, cx - L / 2 - 0.35, 0.18, cz + 0.2, 0.5, 0.36, 0.42, { ry: 0.5 });
}

function boardFence(w: WKit, s: WhitlockSolid): void {
  const zone = w.zones.alleyW;
  const x = X((s.x0 + s.x1) / 2);
  const cz = (s.z0 + s.z1) / 2;
  const L = s.z1 - s.z0;
  const h = s.y1;
  w.tbox(zone, w.m.wood, 0x5a4a3a, 0.04, h, L, 4, x + 0.12, h / 2, cz, { shadow: true });
  for (const y of [0.4, h - 0.4]) w.tbox(zone, w.m.wood, 0x4a3a2c, 0.06, 0.12, L, 4, x + 0.17, y, cz);
  for (let z = s.z0 + 0.1; z < s.z1; z += 1.6) w.tbox(zone, w.m.wood, 0x3a2e24, 0.1, h + 0.1, 0.1, 4, x - 0.02, (h + 0.1) / 2, z);
  // A gate in it (nailed shut), a theatre bill, a bill-poster's scraps.
  w.tbox(zone, w.m.wood, 0x4a3a2c, 0.03, 2.0, 1.1, 4, x + 0.15, 1.05, cz + 0.6);
  w.strut(zone, 'paint', 0x4a3a2c, [x + 0.17, 0.2, cz + 0.1], [x + 0.17, 1.9, cz + 1.1], 0.03, 0.1);
  w.sign(zone, 'poster1', 0.55, 0.82, x + 0.17, 1.7, cz - 1.1, Math.PI / 2, 0);
  w.sign(zone, 'poster2', 0.45, 0.7, x + 0.17, 1.45, cz - 1.8, Math.PI / 2, 0, false, 0xa8a090);
}

function brickWall(w: WKit, s: WhitlockSolid): void {
  const zone = w.zones.alleyE;
  const x = X((s.x0 + s.x1) / 2);
  const cz = (s.z0 + s.z1) / 2;
  const L = s.z1 - s.z0;
  w.tbox(zone, w.m.brick, 0x6a3c30, s.x1 - s.x0, s.y1, L, 4, x, s.y1 / 2, cz, { shadow: true });
  w.tbox(zone, w.m.stone, 0x8a8478, s.x1 - s.x0 + 0.12, 0.1, L + 0.04, 2, x, s.y1 + 0.05, cz);
  for (let z = s.z0 + 0.2; z < s.z1; z += 2.4) w.tbox(zone, w.m.brick, 0x6a3c30, 0.56, s.y1 + 0.1, 0.36, 4, x, (s.y1 + 0.1) / 2, z);
  w.sign(zone, 'ghost', 2.2, 0.8, X(s.x0) - 0.005, 2.2, cz, -Math.PI / 2, 0, false, 0x8a8278);
}

/** The cellar's bulkhead doors against the Whitlock's back, chained and locked (the crew's way in). */
function cellarDoor(w: WKit): void {
  const zone = w.zones.alleyE;
  const c = WHITLOCK_SPOTS.cellar;
  const x = c.x;
  const z0 = -20.9;
  const z1 = -20.02;
  const slope = Math.atan2(0.2, z1 - z0);
  w.tbox(zone, w.m.stone, 0x8a8a84, 1.5, 0.12, 0.95, 2, x, 0.06, (z0 + z1) / 2);
  for (const s of [-1, 1]) {
    w.add(zone, 'metal', 'box', 0x2a2e2a, x + s * 0.33, 0.2, (z0 + z1) / 2, 0.64, 0.04, z1 - z0, { rx: slope });
    for (const k of [0.25, 0.65]) w.add(zone, 'metal', 'box', 0x1a1c1a, x + s * 0.33, 0.14 + k * 0.2 + 0.03, z0 + k * (z1 - z0), 0.62, 0.02, 0.04, { rx: slope });
    w.add(zone, 'metal', 'box', P.iron, x + s * 0.07, 0.25, -20.45, 0.04, 0.06, 0.12);
  }
  w.add(zone, 'metal', 'box', 0x3a2a1a, x, 0.26, (z0 + z1) / 2, 1.34, 0.01, 0.9, { rx: slope });
  w.rope(zone, [x - 0.08, 0.3, -20.45], [x + 0.08, 0.3, -20.45], 0.05, 0.015, 0x3a3a38, 'metal');
  w.rope(zone, [x - 0.08, 0.3, -20.45], [x + 0.06, 0.2, -20.3], 0.02, 0.015, 0x3a3a38, 'metal');
  w.add(zone, 'metal', 'box', 0x7a6a3a, x + 0.04, 0.16, -20.3, 0.06, 0.08, 0.03);
}

/** Clotheslines across the alley on pulleys, a few things pegged out; a crate or two; a mattress against the back row. */
function alleyBits(w: WKit): void {
  const lines: [number, number, number][] = [
    [27.6, 6.6, 6.2],
    [57.6, 7.4, 7.0],
    [61.0, 4.6, 4.4],
  ];
  const rnd = w.k.rnd;
  for (const [x, ya, yb] of lines) {
    const zone = alleyZone(w, x);
    const a = [X(x), ya, -24.9] as const;
    const b = [X(x), yb, -20.1] as const;
    w.rope(zone, a, b, 0.12, 0.008, 0x9a948a);
    for (const p of [a, b]) w.add(zone, 'metal', 'ring', P.iron, p[0], p[1], p[2], 0.12, 0.12, 0.12, { ry: Math.PI / 2 });
    for (let k = 0; k < 4; k++) {
      const t = 0.2 + k * 0.18 + rnd() * 0.05;
      const z = a[2] + (b[2] - a[2]) * t;
      const y = a[1] + (b[1] - a[1]) * t - 0.12 * 4 * t * (1 - t);
      const kind = rnd();
      const ww = kind < 0.4 ? 0.7 : 0.4;
      const hh = kind < 0.4 ? 0.9 : 0.55;
      w.box(zone, [0xd8d0c0, 0x8a9aaa, 0xc8b8a0, 0x6a4a4a][k % 4], X(x), y - hh / 2, z, 0.01, hh, ww);
    }
  }
  const W = w.zones.alleyW;
  w.tbox(W, w.m.wood, 0x6a5a44, 0.6, 0.5, 0.5, 2, X(21.0), 0.25, -24.5, { ry: 0.2 });
  w.tbox(W, w.m.wood, 0x5a4a38, 0.5, 0.4, 0.45, 2, X(21.1), 0.7, -24.45, { ry: -0.15 });
  w.patternBox(w.zones.alleyE, 'quilt', 0x6a6050, X(51.6), 0.95, -24.8, 1.3, 1.9, 0.18, { rx: 0.08 });
  // Junk in the yards (seen from the roofs): a shed, crates, an old car's hulk under a tarp.
  w.tbox(w.zones.alleyW, w.m.wood, 0x4a3e32, 3, 2.2, 2.4, 4, X(6), 1.1, -22.6, { shadow: true });
  w.box(w.zones.alleyW, 0x2a2a28, X(6), 2.25, -22.6, 3.3, 0.08, 2.7, { rz: 0.05 });
  w.tbox(w.zones.alleyW, w.m.wood, 0x6a5a44, 1.2, 0.8, 1.0, 2, X(13), 0.4, -23.5);
  w.box(w.zones.alleyE, 0x2a3028, X(76), 0.7, -22.4, 4.2, 1.3, 1.7, { shadow: true });
  w.box(w.zones.alleyE, 0x2a3028, X(75.6), 1.45, -22.4, 2.2, 0.5, 1.5);
  w.tbox(w.zones.alleyE, w.m.wood, 0x6a5a44, 1.0, 0.7, 0.8, 2, X(70), 0.35, -24.2);
}

// ---------------------------------------------------------------- the fire escape

/**
 * The escape, rebuilt as iron (2026-12-20, the user: "the fire escape stairs are not well connected; some don't have
 * ground"). Every walkable piece of the layout (the three landings, the two pads at the flights' feet, every tread) is
 * a deck of flat bars on an angle-iron frame, with real gaps between the bars and nothing see-through drawn as a
 * texture; each landing hangs on knee brackets from the wall; the flights are treads on two channel stringers that run
 * from pad to landing, with a handrail and balusters both sides (as the layout's rails); every rail solid is a railing
 * of top rail, bottom rail and square balusters. Then the drop ladder in its guides (returned), the ladder up to the
 * roof, the neighbours' things and the light from their windows. All iron is one material: it batches to a draw or two.
 */
function escape(w: WKit): THREE.Object3D {
  const zone = w.zones.alleyE;
  const I = P.iron;
  const WORN = P.ironWorn;
  const wall = ESCAPE.z1; // the Whitlock's back
  // ------------------------------------------------ decks: the landings and the pads
  for (const s of WHITLOCK_SOLIDS) if (s.kind === 'landing') deck(w, zone, s);
  // Knee brackets under the landings: an arm under the deck, a diagonal from the wall, a plate bolted to the brick.
  for (const y of LANDINGS) {
    const n = 5;
    for (let k = 0; k < n; k++) {
      const bx = X(ESCAPE.x0 + 0.25 + ((ESCAPE.x1 - ESCAPE.x0 - 0.5) * k) / (n - 1));
      w.iron(zone, bx, y - 0.13, (ESCAPE.z0 + wall) / 2, 0.06, 0.08, wall - ESCAPE.z0);
      w.strut(zone, 'metal', I, [bx, y - 1.05, wall - 0.03], [bx, y - 0.16, ESCAPE.z0 + 0.1], 0.06, 0.05);
      w.iron(zone, bx, y - 0.55, wall - 0.012, 0.16, 1.1, 0.024, {}, WORN);
      for (const by of [y - 0.25, y - 0.95]) w.add(zone, 'metal', 'cyl6', WORN, bx, by, wall - 0.03, 0.05, 0.04, 0.05, { rx: Math.PI / 2 });
    }
  }
  // The pads' brackets: a hanger from the landing's outer beam and a diagonal back to it.
  for (const s of WHITLOCK_SOLIDS) {
    if (s.kind !== 'landing' || !s.tag?.startsWith('pad')) continue;
    for (const x of [s.x0 + 0.08, s.x1 - 0.08]) {
      w.iron(zone, X(x), s.y1 - 0.13, (s.z0 + s.z1) / 2, 0.05, 0.07, s.z1 - s.z0);
      w.strut(zone, 'metal', I, [X(x), s.y1 - 0.9, ESCAPE.z0 + 0.05], [X(x), s.y1 - 0.15, s.z0 + 0.06], 0.05, 0.04);
    }
  }
  // ------------------------------------------------ railings (landings, pads, the flights' heads)
  for (const s of WHITLOCK_SOLIDS) {
    if (s.kind !== 'rail' || s.tag?.startsWith('flight')) continue;
    railing(w, zone, s);
  }
  // ------------------------------------------------ the flights
  for (const f of [0, 1]) {
    const steps = WHITLOCK_SOLIDS.filter((s) => s.kind === 'step' && s.tag === `flight${f}`).sort((a, b) => a.y1 - b.y1);
    if (!steps.length) continue;
    const z0 = ESCAPE.stairZ0;
    const z1 = ESCAPE.stairZ1;
    for (const s of steps) tread(w, zone, X(s.x0), X(s.x1), z0, z1, s.y1, f === 0 ? -1 : 1);
    // The stringers: channels from the pad's beam to the landing's, under the treads' ends.
    const first = steps[0];
    const last = steps[steps.length - 1];
    const dir = f === 0 ? -1 : 1; // which way along x the flight climbs
    const foot = X(f === 0 ? first.x1 : first.x0) - dir * 0.02;
    const head = X(f === 0 ? last.x0 : last.x1) + dir * 0.02;
    const yb = LANDINGS[f];
    const yt = LANDINGS[f + 1];
    for (const z of [z0 + 0.025, z1 - 0.025]) {
      w.strut(zone, 'metal', I, [foot, yb - 0.12, z], [head, yt - 0.12, z], 0.012, 0.2);
      w.strut(zone, 'metal', WORN, [foot, yb - 0.21, z], [head, yt - 0.21, z], 0.05, 0.012);
    }
    // Handrails: the outer all the way, the inner as far as its rails go (it stops short of the landing above).
    const railLine = (tag: string, z: number): void => {
      const rails = WHITLOCK_SOLIDS.filter((s) => s.kind === 'rail' && s.tag === tag);
      if (!rails.length) return;
      // The handrail's run: from over the foot to over the last step its rails cover (+0.95 m over the nosings).
      const lastX = f === 0 ? Math.min(...rails.map((r) => r.x0)) : Math.max(...rails.map((r) => r.x1));
      const xs = steps.filter((s) => (f === 0 ? s.x0 >= lastX - 0.01 : s.x1 <= lastX + 0.01));
      const end = xs[xs.length - 1] ?? last;
      const ex = X(f === 0 ? end.x0 : end.x1);
      w.strut(zone, 'metal', I, [foot, yb + 0.95, z], [ex, end.y1 + 0.95, z], 0.045, 0.045, 'rod');
      w.strut(zone, 'metal', I, [foot, yb + 0.12, z], [ex, end.y1 + 0.12, z], 0.035, 0.012);
      // A baluster on each tread, a newel at each end.
      for (const s of xs) {
        const bx = X((s.x0 + s.x1) / 2);
        w.iron(zone, bx, s.y1 + 0.53, z, 0.018, 0.86, 0.018);
      }
      w.iron(zone, foot, yb + 0.5, z, 0.045, 1.0, 0.045);
      w.iron(zone, ex, end.y1 + 0.5, z, 0.045, 1.0, 0.045);
    };
    railLine(`flightRail${f}`, z0 - 0.025);
    railLine(`flightInner${f}`, z1 - 0.03);
    // The flight's own brace back to the wall at its middle (fire escapes hang; nothing stands on the alley).
    const mid = steps[Math.floor(steps.length / 2)];
    const mx = X((mid.x0 + mid.x1) / 2);
    w.strut(zone, 'metal', I, [mx, mid.y1 - 0.3, z0 + 0.05], [mx, mid.y1 - 0.25, wall - 0.03], 0.05, 0.05);
    w.iron(zone, mx, mid.y1 - 0.6, wall - 0.012, 0.16, 0.7, 0.024, {}, WORN);
  }
  // ------------------------------------------------ the drop ladder, in its guides on landing 0's edge
  // Its foot pulled up about 3 m (setLadder moves the group).
  const l = WHITLOCK_SPOTS.ladder;
  const ladder = new THREE.Group();
  ladder.name = 'whitlock-drop-ladder';
  ladder.position.set(l.x, 0, -21.6);
  zone.add(ladder);
  // 4.2 m: down, its top is 0.7 m over the first landing (hand holds); up, it clears the flight over it.
  const LH = 4.2;
  w.k.mesh(ladder, ladderGeo(w.k, LH, P.iron), w.m.metal, 0, 0, 0, 1, 1, 1, { shadow: false });
  for (const s of [-1, 1]) w.add(ladder, 'metal', 'bend', P.iron, s * 0.22, LH, 0, 0.6, 0.6, 0.6, { ry: -Math.PI / 2 });
  w.keep.push(ladder);
  for (const y of [LANDINGS[0] - 0.12, LANDINGS[0] + 0.9]) {
    for (const s of [-1, 1]) w.iron(zone, l.x + s * 0.3, y, -21.5, 0.06, 0.06, 0.16);
    w.iron(zone, l.x, y, -21.62, 0.66, 0.04, 0.04);
  }
  // Its counterweight's chain and pulley on the landing's beam.
  w.add(zone, 'metal', 'ring', WORN, l.x + 0.42, LANDINGS[0] - 0.2, -21.45, 0.16, 0.16, 0.04, { ry: Math.PI / 2 });
  w.iron(zone, l.x + 0.42, LANDINGS[0] - 0.9, -21.47, 0.012, 1.3, 0.012, {}, WORN);
  w.add(zone, 'metal', 'cyl6', WORN, l.x + 0.42, LANDINGS[0] - 1.65, -21.47, 0.09, 0.22, 0.09);
  // ------------------------------------------------ the ladder from the top landing up the wall and over the parapet
  const r = WHITLOCK_SPOTS.roofLadder;
  const rh = ROOF + 0.9 + 0.45 - LANDINGS[2];
  w.k.mesh(zone, ladderGeo(w.k, rh, P.iron), w.m.metal, r.x, LANDINGS[2], -20.14, 1, 1, 1, { shadow: false });
  for (const s of [-1, 1]) {
    w.add(zone, 'metal', 'bend', P.iron, r.x + s * 0.22, LANDINGS[2] + rh, -20.14, 0.9, 0.9, 0.9, { ry: -Math.PI / 2 });
    for (const y of [LANDINGS[2] + 1.2, LANDINGS[2] + 2.6]) w.iron(zone, r.x + s * 0.22, y, -20.07, 0.04, 0.04, 0.14);
  }
  // ------------------------------------------------ the neighbours' things
  // The flower box on the second landing (the rock pile is beside it), dead geraniums in it.
  {
    const bx = X(42.75);
    const by = LANDINGS[1];
    w.tbox(zone, w.m.wood, 0x5a4636, 0.85, 0.28, 0.36, 2, bx, by + 0.14, -20.26);
    w.box(zone, 0x1e1610, bx, by + 0.27, -20.26, 0.78, 0.02, 0.3);
    const rnd = w.k.rnd;
    for (let k = 0; k < 6; k++) {
      const px = bx - 0.32 + k * 0.13;
      w.strut(zone, 'paint', 0x4a4030, [px, by + 0.28, -20.26], [px + (rnd() - 0.5) * 0.15, by + 0.5 + rnd() * 0.2, -20.3 + (rnd() - 0.5) * 0.12], 0.012);
    }
  }
  // Light from the two lit windows, lying on the landings' bars (soft, additive: no real light).
  for (const [x, y] of [
    [37.0, LANDINGS[0]],
    [37.1, LANDINGS[1]],
  ] as const) {
    w.quad(zone, w.m.pool, 0x7a5a30, 1.6, 1.4, X(x), y + 0.01, -20.75, 0, -Math.PI / 2);
  }
  // A neighbour's things on the first landing: a milk crate, a dead plant in a tin; a mop bucket on the top one.
  w.tbox(zone, w.m.wood, 0x6a5a44, 0.4, 0.3, 0.32, 2, X(38.6), LANDINGS[0] + 0.15, -20.25);
  w.add(zone, 'metal', 'cyl', 0x5a5a54, X(39.2), LANDINGS[0] + 0.12, -20.3, 0.22, 0.24, 0.22);
  w.add(zone, 'paint', 'cyl6', 0x3a3020, X(39.2), LANDINGS[0] + 0.35, -20.3, 0.02, 0.3, 0.02);
  w.add(zone, 'metal', 'cyl', 0x4a4c48, X(41.4), LANDINGS[2] + 0.17, -20.28, 0.3, 0.34, 0.3);
  return ladder;
}

/**
 * A deck over a walkable solid (a landing, a pad): flat bars on edge along its length with gaps a finger wide, a
 * frame of angle iron round it, cross bearers under it. Its top is the solid's top.
 */
function deck(w: WKit, zone: THREE.Object3D, s: WhitlockSolid): void {
  const x0 = X(s.x0);
  const x1 = X(s.x1);
  const L = x1 - x0;
  const cx = (x0 + x1) / 2;
  const D = s.z1 - s.z0;
  const y = s.y1;
  const pitch = 0.075;
  const n = Math.max(2, Math.round((D - 0.08) / pitch));
  for (let k = 0; k < n; k++) {
    const z = s.z0 + 0.05 + ((D - 0.1) * (k + 0.5)) / n;
    w.iron(zone, cx, y - 0.02, z, L - 0.06, 0.04, 0.045, {}, k % 4 === 1 ? P.ironWorn : P.iron);
  }
  // The frame: angle on edge round the four sides, its top flush with the bars.
  for (const z of [s.z0 + 0.025, s.z1 - 0.025]) w.iron(zone, cx, y - 0.06, z, L, 0.12, 0.05);
  for (const x of [x0 + 0.025, x1 - 0.025]) w.iron(zone, x, y - 0.06, (s.z0 + s.z1) / 2, 0.05, 0.12, D);
  // Bearers under the bars, about every metre.
  const m = Math.max(1, Math.round(L / 1.05));
  for (let k = 1; k < m; k++) w.iron(zone, x0 + (L * k) / m, y - 0.07, (s.z0 + s.z1) / 2, 0.05, 0.06, D - 0.06, {}, P.ironWorn);
}

/** A tread: a frame, four bars along it, a nosing on its front edge (the side the flight descends to: `down`). */
function tread(w: WKit, zone: THREE.Object3D, x0: number, x1: number, z0: number, z1: number, y: number, down: -1 | 1): void {
  const zc = (z0 + z1) / 2;
  const D = z1 - z0 - 0.06;
  const run = x1 - x0;
  for (let k = 0; k < 4; k++) w.iron(zone, x0 + 0.03 + ((run - 0.06) * (k + 0.5)) / 4, y - 0.018, zc, 0.045, 0.036, D, {}, k === 2 ? P.ironWorn : P.iron);
  // The nosing: an angle across the front, a little proud; the back bar.
  const front = down < 0 ? x0 : x1;
  w.iron(zone, front - down * 0.02, y - 0.03, zc, 0.04, 0.06, D + 0.02);
  w.iron(zone, front + down * (run - 0.02), y - 0.04, zc, 0.03, 0.05, D);
}

/** One railing per the layout's rail solid: a top rail, a bottom rail, square balusters between, a post at each end. */
function railing(w: WKit, zone: THREE.Object3D, s: WhitlockSolid): void {
  const alongX = s.x1 - s.x0 > s.z1 - s.z0;
  const len = alongX ? s.x1 - s.x0 : s.z1 - s.z0;
  const cx = X((s.x0 + s.x1) / 2);
  const cz = (s.z0 + s.z1) / 2;
  const h = s.y1 - s.y0;
  const sx = alongX ? len : 0.045;
  const sz = alongX ? 0.045 : len;
  w.iron(zone, cx, s.y1 - 0.022, cz, sx, 0.045, sz);
  w.iron(zone, cx, s.y0 + 0.1, cz, sx * (alongX ? 1 : 0.7), 0.012, sz * (alongX ? 0.7 : 1));
  w.iron(zone, cx, s.y1 - 0.06, cz, sx * (alongX ? 1 : 0.5), 0.012, sz * (alongX ? 0.5 : 1));
  const n = Math.max(1, Math.round(len / 0.13));
  for (let k = 1; k < n; k++) {
    const t = -len / 2 + (len * k) / n;
    w.iron(zone, alongX ? cx + t : cx, s.y0 + 0.1 + (h - 0.16) / 2, alongX ? cz : cz + t, 0.016, h - 0.16, 0.016);
  }
  for (const e of [-1, 1]) {
    const px = alongX ? cx + (e * len) / 2 : cx;
    const pz = alongX ? cz : cz + (e * len) / 2;
    w.iron(zone, px, s.y0 + h / 2, pz, 0.04, h, 0.04);
  }
}
