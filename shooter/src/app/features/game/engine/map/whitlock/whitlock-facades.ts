import type * as THREE from 'three';
import type { RoomKey, SignKey } from './whitlock-textures';
import { Face, type FaceDir, P, type WinOpts, type WKit } from './whitlock-kit';

/**
 * Period fronts and backs (1910s-30s brick apartment houses and shops, as Linden Avenue has them): a face with its
 * windows cut in, stone sills and lintels, string courses, a cornice, a parapet and its coping, shopfronts with their
 * bulkheads, transoms, fascia signs and awnings, recessed entrances, drainpipes.
 */

export interface ShopSpec {
  a0: number;
  a1: number;
  sign: SignKey;
  room: RoomKey;
  bright: number;
  /** The door at the left or the right end (seen from outside). */
  door: 'left' | 'right';
  awning?: 'awning' | 'awningGreen';
  lit?: boolean;
  frame?: number;
}

export interface FrontSpec {
  dir: FaceDir;
  /** Extent along the face's axis, and the plane it is in (world). */
  a0: number;
  a1: number;
  c: number;
  /** Top of the wall (the parapet's top). */
  top: number;
  brick: number;
  stone?: number;
  /** The ground floor: its height; shops, entrances (recessed doors) and windows on it. */
  groundH: number;
  stoneGround?: boolean;
  shops?: ShopSpec[];
  doors?: { a: number; w: number; h: number; depth?: number; double?: boolean; colour?: number }[];
  groundWins?: { a: number; y: number; w: number; h: number }[];
  /** Upper floors: their sills, the bays (world, along), the windows' size. */
  sills: number[];
  bays: number[];
  win: readonly [number, number];
  panes?: number;
  sash?: number;
  lintel?: 'flat' | 'key' | 'none';
  /** The cornice's height (under the parapet), none if absent. */
  cornice?: number;
  /** Chance a window is lit, and rooms to pick from. */
  lit?: number;
  rooms?: readonly RoomKey[];
  /** Windows to leave out: [bay index, floor index]. */
  skip?: readonly (readonly [number, number])[];
  /** A coping on the parapet (its depth into the building). */
  coping?: number;
  /** Plain: no sills, no lintels (backs, far rows). */
  plain?: boolean;
  /** False: leave the wall over the ground floor to the caller (who cuts more windows in it first). */
  upperWall?: boolean;
}

const CURTAINS = [0xc8a070, 0xb88a6a, 0xd0b890, 0xa07a6a, 0xc0a8a0, 0x9a8a60] as const;

/** Builds a front (or a back) from its spec, into `parent`. Returns the face, for more dressing. */
export function front(w: WKit, parent: THREE.Object3D, s: FrontSpec): Face {
  const f = new Face(w, parent, s.dir, s.a0, s.a1, s.c);
  const rnd = w.k.rnd;
  const stone = s.stone ?? P.limestone;
  const rooms = s.rooms ?? (['parlour', 'kitchen', 'bedroom', 'hall'] as const);
  // Upper windows.
  s.sills.forEach((y, fi) => {
    s.bays.forEach((a, bi) => {
      if (s.skip?.some(([b, ff]) => b === bi && ff === fi)) return;
      const lit = rnd() < (s.lit ?? 0.3);
      const o: WinOpts = {
        room: rooms[Math.floor(rnd() * rooms.length) % rooms.length],
        bright: lit ? 0.85 + rnd() * 0.4 : 0.05 + rnd() * 0.1,
        panes: s.panes ?? 1,
        sash: s.sash,
        lintel: s.plain ? 'none' : (s.lintel ?? 'flat'),
        sill: !s.plain || rnd() < 0.5,
        stone,
      };
      const k = rnd();
      if (lit && k < 0.45) o.curtain = CURTAINS[Math.floor(rnd() * CURTAINS.length)];
      else if (k > 0.85) o.blinds = rnd() < 0.5 ? 1 : 2;
      if (o.curtain !== undefined && rnd() < 0.3) o.silhouette = 0.25 + rnd() * 0.5;
      f.window(a, y, s.win[0], s.win[1], o);
    });
  });
  // The ground floor.
  for (const sh of s.shops ?? []) shopfront(w, f, sh, s.groundH);
  for (const d of s.doors ?? []) {
    f.door(d.a, 0.05, d.w, d.h, { depth: d.depth ?? 0.9, double: d.double, colour: d.colour, transom: true, glass: true, reveal: s.stoneGround ? P.revealStone : P.reveal });
    // A step at the door (inside the recess) and a lamp-less bracket over it.
    const u = f.u(d.a);
    w.tbox(f.g, w.m.stone, P.granite, d.w, 0.05, (d.depth ?? 0.9) - 0.05, 2, u, 0.025, -(d.depth ?? 0.9) / 2);
  }
  for (const gw of s.groundWins ?? []) {
    f.window(gw.a, gw.y, gw.w, gw.h, { room: rooms[Math.floor(rnd() * rooms.length) % rooms.length], bright: rnd() < 0.25 ? 0.9 : 0.07, panes: s.panes ?? 1, sash: s.sash, stone, lintel: s.plain ? 'none' : 'flat' });
  }
  // The wall: stone below the string course, brick above (or brick all the way).
  const len = f.len;
  const upper = s.upperWall ?? true;
  if (s.stoneGround || !upper) {
    f.wall(s.stoneGround ? w.m.stone : w.m.brick, s.stoneGround ? stone : s.brick, 0, s.groundH, 4);
    if (upper) f.wall(w.m.brick, s.brick, s.groundH, s.top, 4);
  } else {
    f.wall(w.m.brick, s.brick, 0, s.top, 4);
  }
  if (!s.plain) {
    // String course over the ground floor; a plinth.
    w.tbox(f.g, w.m.stone, stone, len + 0.04, 0.2, 0.12, 2, len / 2, s.groundH, 0.06);
    w.tbox(f.g, w.m.stone, P.granite, len + 0.02, 0.32, 0.06, 2, len / 2, 0.16, 0.03);
  }
  if (s.cornice !== undefined) cornice(w, f, s.cornice, stone, !s.plain);
  if (s.coping !== undefined) w.tbox(f.g, w.m.stone, stone, len + 0.06, 0.08, s.coping + 0.06, 2, len / 2, s.top + 0.04, -s.coping / 2 + 0.03);
  return f;
}

/** A cornice along a face at `y`: a projecting band, its cap, and (rich) brackets under it. */
export function cornice(w: WKit, f: Face, y: number, colour: number, rich: boolean): void {
  const len = f.len;
  w.tbox(f.g, w.m.stone, colour, len + 0.3, 0.16, 0.42, 2, len / 2, y + 0.18, 0.21);
  w.tbox(f.g, w.m.stone, colour, len + 0.2, 0.18, 0.26, 2, len / 2, y + 0.01, 0.13);
  if (!rich) return;
  const n = Math.max(2, Math.round(len / 1.6));
  for (let i = 0; i <= n; i++) w.tbox(f.g, w.m.stone, colour, 0.14, 0.3, 0.3, 2, 0.3 + ((len - 0.6) * i) / n, y - 0.17, 0.15);
}

/** A shopfront in an opening of the ground floor: bulkhead, display glass in panes, transom, a recessed door, fascia, awning. */
export function shopfront(w: WKit, f: Face, s: ShopSpec, groundH: number): void {
  const u0 = f.u(s.a0);
  const u1 = f.u(s.a1);
  const ul = Math.min(u0, u1);
  const ur = Math.max(u0, u1);
  const top = Math.min(3.0, groundH - 0.45);
  const depth = 0.35;
  f.holes.push({ u0: ul, u1: ur, y0: 0.02, y1: top });
  f.reveals({ u0: ul, u1: ur, y0: 0.02, y1: top }, depth, P.reveal, false);
  const frame = s.frame ?? 0x1e1a16;
  const doorW = 1.0;
  const doorU = s.door === 'left' ? ul + doorW / 2 + 0.1 : ur - doorW / 2 - 0.1;
  const gl = s.door === 'left' ? ul + doorW + 0.2 : ul;
  const gr = s.door === 'left' ? ur : ur - doorW - 0.2;
  const gw = gr - gl;
  const bulk = 0.55;
  const transom = top - 0.42;
  // Bulkhead, the sill board, the glass (fake shop behind), its mullions, the transom bar and lights.
  w.box(f.g, frame, (gl + gr) / 2, bulk / 2, -depth + 0.12, gw, bulk, 0.08);
  w.box(f.g, frame, (gl + gr) / 2, bulk + 0.03, -depth + 0.16, gw + 0.04, 0.06, 0.16);
  w.fakeRoom(f.g, (gl + gr) / 2, (bulk + transom) / 2, -depth + 0.04, gw - 0.04, transom - bulk - 0.04, { room: s.room, bright: s.bright });
  const panes = Math.max(1, Math.round(gw / 1.6));
  for (let i = 0; i <= panes; i++) w.box(f.g, frame, gl + (gw * i) / panes, (bulk + transom) / 2, -depth + 0.08, 0.06, transom - bulk, 0.07);
  w.box(f.g, frame, (gl + gr) / 2, transom, -depth + 0.08, gw, 0.07, 0.08);
  w.fakeRoom(f.g, (gl + gr) / 2, (transom + top) / 2, -depth + 0.04, gw - 0.04, top - transom - 0.06, { room: s.room, bright: s.bright * 0.6 });
  for (let i = 1; i < panes * 2; i++) w.box(f.g, frame, gl + (gw * i) / (panes * 2), (transom + top) / 2, -depth + 0.08, 0.035, top - transom, 0.05);
  // The door, set back, glazed.
  const dd = 0.95;
  w.quad(f.g, w.m.paint, P.reveal, dd - depth, top, doorU - doorW / 2 - 0.05, top / 2, -(depth + dd) / 2, Math.PI / 2);
  w.quad(f.g, w.m.paint, P.reveal, dd - depth, top, doorU + doorW / 2 + 0.05, top / 2, -(depth + dd) / 2, -Math.PI / 2);
  w.box(f.g, frame, doorU, 1.08, -dd + 0.03, doorW, 2.16, 0.05);
  w.fakeRoom(f.g, doorU, 1.35, -dd + 0.06, doorW - 0.24, 1.2, { room: s.room, bright: s.bright * 0.8 });
  w.box(f.g, frame, doorU, 1.35, -dd + 0.065, 0.05, 1.2, 0.02);
  w.add(f.g, 'metal', 'box', 0x9a8450, doorU + (s.door === 'left' ? 0.4 : -0.4), 1.0, -dd + 0.1, 0.04, 0.3, 0.04);
  w.fakeRoom(f.g, doorU, (2.2 + top) / 2, -dd + 0.06, doorW - 0.1, top - 2.25, { room: s.room, bright: s.bright * 0.5 });
  w.quad(f.g, w.m.paint, 0x2a2622, doorW + 0.1, dd - depth, doorU, top, -(depth + dd) / 2, 0, Math.PI / 2);
  w.tbox(f.g, w.m.stone, P.granite, doorW + 0.1, 0.04, dd - depth + 0.02, 2, doorU, 0.02, -(depth + dd) / 2);
  // Fascia with the sign, a cap moulding.
  const fw = ur - ul + 0.2;
  w.box(f.g, frame, (ul + ur) / 2, top + 0.27, 0.04, fw, 0.5, 0.08);
  w.sign(f.g, s.sign, Math.min(fw - 0.3, 5.4), 0.4, (ul + ur) / 2, top + 0.27, 0.085, 0, 0, s.lit ?? false);
  w.box(f.g, frame, (ul + ur) / 2, top + 0.56, 0.07, fw + 0.1, 0.08, 0.14);
  // Pilasters either side.
  for (const pu of [ul - 0.12, ur + 0.12]) w.box(f.g, frame, pu, top / 2 + 0.15, 0.05, 0.22, top + 0.3, 0.1);
  if (s.awning) {
    const aw = ur - ul;
    w.signBox(f.g, s.awning, (ul + ur) / 2, top - 0.05, 0.62, aw, 0.04, 1.2, { rx: 0.38 });
    w.sign(f.g, s.awning, aw, 0.22, (ul + ur) / 2, top - 0.38, 1.18, 0, 0);
    w.add(f.g, 'metal', 'rod', P.iron, (ul + ur) / 2, top - 0.27, 1.17, 0.03, 0.03, aw, { ry: Math.PI / 2 });
  }
}

/** A cast-iron drainpipe down a face from `y1` with its hopper head, at u (local), `d` out. */
export function drainpipe(w: WKit, f: Face, u: number, y1: number, d = 0.08): void {
  w.add(f.g, 'metal', 'cyl6', P.ironWorn, u, y1 / 2, d, 0.09, y1, 0.09);
  w.add(f.g, 'metal', 'box', P.ironWorn, u, y1 - 0.1, d + 0.03, 0.24, 0.22, 0.18);
  w.add(f.g, 'metal', 'box', P.ironWorn, u, 0.12, d + 0.1, 0.1, 0.06, 0.22);
  for (let y = 1.5; y < y1 - 0.4; y += 2.2) w.add(f.g, 'metal', 'box', P.iron, u, y, d - 0.02, 0.14, 0.04, 0.1);
}
