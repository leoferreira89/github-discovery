import type * as THREE from 'three';
import { type LetterKey, type RoomKey, type SignKey, SIGNS } from './whitlock-textures';
import { Face, type FaceDir, type Lintel, P, type WinOpts, type WKit } from './whitlock-kit';

/**
 * Period fronts and backs (1910s-30s brick apartment houses and shops, as Linden Avenue has them): a face with its
 * windows cut in, and dressed from the facade kit (tools/blender/whitlock_kit.py): stone sills with their drips,
 * lintels (flat, keyed, hooded on consoles, brick arches), cornices with consoles and dentils and their returned ends;
 * shopfronts on cast-iron columns, with panelled bulkheads, display glass, transoms, a recessed entry closed on every
 * side, the sign board in its mouldings, gold leaf on the glass and a scalloped awning; recessed doors with panelled
 * leaves; string courses, a plinth, drainpipes.
 */

export interface ShopSpec {
  a0: number;
  a1: number;
  sign?: SignKey;
  /** Or its name in gold leaf on the board (the ends' shops: whitlock-ends.ts). */
  board?: LetterKey;
  room: RoomKey;
  bright: number;
  /** The door at the left or the right end (seen from outside). */
  door: 'left' | 'right';
  awning?: 'awning' | 'awningGreen';
  lit?: boolean;
  frame?: number;
  /** Gold leaf on the display glass. */
  letters?: LetterKey;
  /**
   * He goes in (the Linden Diner, 2026-12-21): the fake room behind its glass goes into this group (whitlock-diner.ts
   * hides it while the real room is drawn), and its entry has no door of the kit's: the diner hangs one that opens.
   */
  inside?: THREE.Group;
  /** A window display (the bakery's, 2026-12-21): no fake room on the display glass; whitlock-diner.ts dresses it. */
  display?: boolean;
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
  doors?: { a: number; w: number; h: number; depth?: number; double?: boolean; colour?: number; steps?: number }[];
  groundWins?: { a: number; y: number; w: number; h: number }[];
  /** Upper floors: their sills, the bays (world, along), the windows' size. */
  sills: number[];
  bays: number[];
  win: readonly [number, number];
  panes?: number;
  sash?: number;
  lintel?: Lintel;
  /** The first floor's lintel, if not the rest's (a hood over the parlour floor's windows). */
  lintel1?: Lintel;
  /** The cornice's height (under the parapet), none if absent. */
  cornice?: number;
  /** Chance a window is lit, and rooms to pick from. */
  lit?: number;
  rooms?: readonly RoomKey[];
  /** Windows to leave out: [bay index, floor index]. */
  skip?: readonly (readonly [number, number])[];
  /** A coping on the parapet (its depth into the building). */
  coping?: number;
  /** Plain: no stone lintels (brick arches), sills here and there, no string course (backs, far rows). */
  plain?: boolean;
  /** False: leave the wall over the ground floor to the caller (who cuts more windows in it first). */
  upperWall?: boolean;
}

const CURTAINS = [0xc8a070, 0xb88a6a, 0xd0b890, 0xa07a6a, 0xc0a8a0, 0x9a8a60] as const;

/** A shade darker (the arches' headers, the soot in the joints). */
const darker = (c: number, k = 0.82): number => (Math.round(((c >> 16) & 255) * k) << 16) | (Math.round(((c >> 8) & 255) * k) << 8) | Math.round((c & 255) * k);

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
        lintel: s.plain ? (s.lintel ?? 'arch') : fi === 0 && s.lintel1 ? s.lintel1 : (s.lintel ?? 'flat'),
        sill: !s.plain || rnd() < 0.5,
        stone,
        brick: darker(s.brick),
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
  for (const d of s.doors ?? []) entrance(w, f, d, stone, s.stoneGround ? P.revealStone : P.reveal);
  for (const gw of s.groundWins ?? []) {
    f.window(gw.a, gw.y, gw.w, gw.h, { room: rooms[Math.floor(rnd() * rooms.length) % rooms.length], bright: rnd() < 0.25 ? 0.9 : 0.07, panes: s.panes ?? 1, sash: s.sash, stone, lintel: s.plain ? (s.lintel ?? 'arch') : 'flat', brick: darker(s.brick) });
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
    // String course over the ground floor (its ends returned); a granite plinth.
    w.tbox(f.g, w.m.stone, stone, len, 0.2, 0.12, 2, len / 2, s.groundH, 0.06);
    w.tbox(f.g, w.m.stone, P.granite, len, 0.32, 0.06, 2, len / 2, 0.16, 0.03);
  }
  if (s.cornice !== undefined) cornice(w, f, s.cornice, stone, !s.plain);
  if (s.coping !== undefined) w.tbox(f.g, w.m.stone, stone, len, 0.08, s.coping + 0.06, 2, len / 2, s.top + 0.04, -s.coping / 2 + 0.03);
  return f;
}

/**
 * A cornice along a face at `y`, from the kit: rich, the stone one (consoles every 1.2 m, dentils between); plain,
 * the pressed-metal one of the tenements (a bracket every 1.5 m, panels in the frieze). Its ends are returned (capped),
 * so from the side it is a moulding, not a slab.
 */
export function cornice(w: WKit, f: Face, y: number, colour: number, rich: boolean): void {
  const len = f.len;
  const seg = rich ? 2.4 : 1.5;
  const n = Math.max(1, Math.round(len / seg));
  const sx = len / (n * seg);
  const sy = rich ? 0.78 : 1;
  const base = rich ? y - 0.2 : y - 0.25;
  const piece = rich ? 'cornice' : 'cornice_b';
  const cap = rich ? 'cornice_cap' : 'cornice_b_cap';
  for (let i = 0; i < n; i++) w.piece(f.g, piece, (i + 0.5) * seg * sx, base, 0, sx, sy, 1, { tint: colour });
  w.piece(f.g, cap, 0, base, 0, -1, sy, 1, { tint: colour });
  w.piece(f.g, cap, len, base, 0, 1, sy, 1, { tint: colour });
}

/** A house's door in its recess: the kit's leaves, a transom, a granite step or two up to it; closed behind. */
function entrance(w: WKit, f: Face, d: NonNullable<FrontSpec['doors']>[number], stone: number, reveal: number): void {
  const depth = d.depth ?? 0.9;
  const steps = d.steps ?? (depth >= 0.9 ? 2 : 1);
  const rise = 0.14;
  // The leaves stand on the top step; the recess itself is cut from the pavement up.
  const raise = 0.07 + rise * steps;
  f.door(d.a, 0.05, d.w, d.h, { depth, double: d.double, colour: d.colour, transom: true, glass: true, reveal, raise });
  const u = f.u(d.a);
  // The steps fill the recess's floor from its mouth back (the last one the landing at the door).
  for (let i = 0; i < steps; i++) {
    const from = (depth * i) / steps;
    const h = rise * (i + 1);
    w.tbox(f.g, w.m.stone, P.granite, d.w + 0.02, h, depth - from + 0.01, 2, u, 0.12 + h / 2, -from - (depth - from) / 2 - 0.005);
  }
  // The surround: a stone architrave round the recess's mouth, its head a small cornice on two consoles.
  for (const s of [-1, 1]) w.tbox(f.g, w.m.stone, stone, 0.18, d.h + 0.1, 0.08, 2, u + s * (d.w / 2 + 0.09), (d.h + 0.1) / 2 + 0.05, 0.04);
  w.piece(f.g, 'lintel_hood', u, 0.05 + d.h + 0.12, 0, (d.w / 2 + 0.16) / 0.53, 1, 1, { tint: stone });
}

/**
 * A shopfront in an opening of the ground floor, 1940s New York: cast-iron columns at its ends (and its middle, if
 * wide); the glazing set back 0.28 m, on panelled bulkheads, the display glass in thin frames, a transom of small
 * lights over it; a recessed entry at one end, 1.2 m deep and closed on every side (its returns glazed, a mosaic floor,
 * a ceiling, the glazed door at the back); the sign board in its mouldings, gold leaf on the glass, the scalloped
 * awning on its roller.
 */
export function shopfront(w: WKit, f: Face, s: ShopSpec, groundH: number): void {
  const u0 = f.u(s.a0);
  const u1 = f.u(s.a1);
  const ul = Math.min(u0, u1);
  const ur = Math.max(u0, u1);
  const top = Math.min(3.0, groundH - 0.45);
  const G = 0.28;
  const De = 1.2;
  const E = 1.5;
  const frame = s.frame ?? 0x1e1a16;
  const floorY = 0.125;
  f.holes.push({ u0: ul, u1: ur, y0: 0.02, y1: top });
  f.reveals({ u0: ul, u1: ur, y0: 0.02, y1: top }, G + 0.01, P.reveal, false);
  // The entry's span along the front, and the glazing either side of it.
  const e0 = s.door === 'left' ? ul + 0.2 : ur - 0.2 - E;
  const e1 = e0 + E;
  const runs: [number, number][] = s.door === 'left' ? [[e1, ur]] : [[ul, e0]];
  if (s.door === 'left') runs.unshift([ul, e0]);
  else runs.push([e1, ur]);
  const transom = top - 0.48;
  const lit = s.bright;
  // The floor of the setback (and the entry), a little over the pavement.
  w.quad(f.g, w.m.stone, 0x9a948a, ur - ul, G + 0.01, (ul + ur) / 2, floorY, -G / 2, 0, -Math.PI / 2, 1);
  w.quad(f.g, w.m.stone, 0xc8c0ae, E + 0.02, De + 0.02, (e0 + e1) / 2, floorY + 0.002, -G - De / 2, 0, -Math.PI / 2, 0.5);
  w.quad(f.g, w.m.stone, 0x4a2a22, E - 0.3, 0.12, (e0 + e1) / 2, floorY + 0.004, -G - 0.25, 0, -Math.PI / 2, 0);
  // The glazing line: bulkheads, display glass, mullions, the transom bar and lights; a narrow run is a panel.
  for (const [g0, g1] of runs) {
    const gw = g1 - g0;
    if (gw < 0.05) continue;
    const gc = (g0 + g1) / 2;
    if (gw < 0.4) {
      w.quad(f.g, w.m.paint, frame, gw + 0.02, top - floorY, gc, (top + floorY) / 2, -G);
      continue;
    }
    glazing(w, f, s, gc, -G, gw, top, transom, floorY, frame, lit, 0);
    if (s.letters && gw > 2.2) w.letter(f.g, s.letters, Math.min(gw - 0.5, 2.6), gc, (0.72 + transom) / 2 + 0.35, -G + 0.012);
  }
  // The entry's returns (glazed onto the shop), its back with the door, its ceiling; nothing open round them.
  for (const side of [-1, 1] as const) {
    const eu = side < 0 ? e0 : e1;
    glazing(w, f, s, eu, -G - De / 2, De, top, transom, floorY, frame, lit * 0.9, side < 0 ? Math.PI / 2 : -Math.PI / 2);
  }
  const back = -G - De;
  const du = (e0 + e1) / 2;
  const into = s.inside ?? w.windows;
  if (!s.inside) {
    w.quad(f.g, w.m.paint, frame, E + 0.14, top - floorY + 0.02, du, (top + floorY) / 2, back - 0.005);
    w.piece(f.g, 'door_leaf', du, floorY, back, 1.0, 2.2, 1, { paint: frame });
    w.fakeRoom(f.g, du, floorY + 1.56, back + 0.015, 0.74, 0.84, { room: s.room, bright: lit * 0.8 });
    w.fakeRoom(f.g, du, floorY + 0.68, back + 0.012, 0.74, 0.5, { room: s.room, bright: lit * 0.5 });
    w.box(f.g, frame, du, floorY + 2.25, back + 0.03, 1.08, 0.1, 0.06);
    w.add(f.g, 'metal', 'box', 0x9a8450, du + (s.door === 'left' ? 0.4 : -0.4), floorY + 1.05, back + 0.08, 0.03, 0.32, 0.03);
  }
  if (top - floorY - 2.3 > 0.15) w.fakeRoom(f.g, du, (floorY + 2.3 + top) / 2, back + 0.015, 0.96, top - floorY - 2.36, { room: s.room, bright: lit * 0.5 }, 0, into);
  w.quad(f.g, w.m.paint, darker(frame, 0.9), E + 0.14, De + 0.04, du, top - 0.005, -G - De / 2, 0, Math.PI / 2);
  w.add(f.g, 'glow', 'ball', 0x3a2a1a, du, top - 0.06, -G - De / 2, 0.2, 0.1, 0.2, {}, lit > 0.4 ? 1.6 : 0.6);
  // The columns (base, fluted shaft, capital) on the opening's edges, one in the middle of a wide front.
  const cols = [ul, ur];
  if (ur - ul > 7) cols.push(s.door === 'left' ? (e1 + ur) / 2 : (ul + e0) / 2);
  for (const cu of cols) {
    w.piece(f.g, 'col_base', cu, 0.1, -0.04, 1, 1, 1, { metal: frame });
    w.piece(f.g, 'col_shaft', cu, 0.52, -0.04, 1, top - 0.92, 1, { metal: frame });
    w.piece(f.g, 'col_cap', cu, top - 0.4, -0.04, 1, 1, 1, { metal: frame });
  }
  // The sign board: the kit's mouldings round it, the board, the painted sign (lit, or not).
  const fw = ur - ul + 0.5;
  const fc = (ul + ur) / 2;
  w.piece(f.g, 'fascia', fc, top + 0.02, 0, fw, 1, 1, { paint: frame });
  w.box(f.g, frame, fc, top + 0.3, 0.03, fw, 0.5, 0.06);
  if (s.board) w.letter(f.g, s.board, 2.3, fc, top + 0.29, 0.065);
  if (s.sign) w.sign(f.g, s.sign, Math.min(fw - 0.5, 5.4), 0.4, fc, top + 0.3, 0.065, 0, 0, s.lit ?? false);
  if (s.awning) {
    // The awning in metre lengths along the front, its stripes the sign sheet's; iron arms out to its front bar.
    const aw = ur - ul + 0.1;
    const n = Math.max(1, Math.round(aw));
    for (let i = 0; i < n; i++) w.piece(f.g, 'awning', ul - 0.05 + (aw * (i + 0.5)) / n, top - 0.02, 0.04, aw / n, 1, 1, { rect: SIGNS[s.awning] });
    for (const au of [ul + 0.05, ur - 0.05]) w.strut(f.g, 'metal', P.iron, [au, top - 1.05, 0.02], [au, top - 0.6, 1.27], 0.025);
  }
}

/**
 * One run of shop glazing, `gw` wide, its centre at (gu, gz) of the face, turned ry (0: along the front; ±π/2: an
 * entry's return): the kit's bulkhead, display glass in panes, mullions, the transom bar, the transom's small lights.
 */
function glazing(w: WKit, f: Face, s: ShopSpec, gu: number, gz: number, gw: number, top: number, transom: number, floorY: number, frame: number, lit: number, ry: number): void {
  const g = f.g;
  // Points along the run: along the front for ry 0, back into the entry for a return.
  const at = (t: number, z: number): [number, number] => (ry === 0 ? [gu + t, gz + z] : [gu + (ry > 0 ? z : -z), gz + (ry > 0 ? -t : t)]);
  const [cx, cz] = at(0, 0);
  w.piece(g, 'bulkhead', cx, floorY - 0.02, cz, gw, 1, 1, { paint: frame, ry });
  const g0 = floorY + 0.6;
  const panes = Math.max(1, Math.round(gw / 1.7));
  if (!(s.display && ry === 0)) {
    const into = s.inside ?? w.windows;
    w.fakeRoom(g, at(0, -0.04)[0], (g0 + transom) / 2, at(0, -0.04)[1], gw - 0.04, transom - g0, { room: s.room, bright: lit }, ry, into);
    w.fakeRoom(g, at(0, -0.04)[0], (transom + top) / 2, at(0, -0.04)[1], gw - 0.04, top - transom - 0.04, { room: s.room, bright: lit * 0.55 }, ry, into);
  }
  for (let i = 0; i <= panes; i++) {
    const [mx, mz] = at(-gw / 2 + (gw * i) / panes, 0.0);
    w.box(g, frame, mx, (g0 + top) / 2, mz, 0.05, top - g0, 0.06, { ry });
  }
  const [tx, tz] = at(0, 0);
  w.box(g, frame, tx, transom, tz, gw, 0.07, 0.07, { ry });
  w.box(g, frame, tx, top - 0.03, tz, gw, 0.06, 0.07, { ry });
  // The transom's small lights (prism glass, in a lead grid).
  const tl = Math.max(2, Math.round(gw / 0.3));
  for (let i = 1; i < tl; i++) {
    const [lx, lz] = at(-gw / 2 + (gw * i) / tl, 0.0);
    w.box(g, frame, lx, (transom + top) / 2, lz, 0.025, top - transom, 0.04, { ry });
  }
}

/** A cast-iron drainpipe down a face from `y1` with its hopper head, at u (local), `d` out. */
export function drainpipe(w: WKit, f: Face, u: number, y1: number, d = 0.08): void {
  w.add(f.g, 'metal', 'cyl6', P.ironWorn, u, y1 / 2, d, 0.09, y1, 0.09);
  w.add(f.g, 'metal', 'box', P.ironWorn, u, y1 - 0.1, d + 0.03, 0.24, 0.22, 0.18);
  w.add(f.g, 'metal', 'box', P.ironWorn, u, 0.12, d + 0.1, 0.1, 0.06, 0.22);
  for (let y = 1.5; y < y1 - 0.4; y += 2.2) w.add(f.g, 'metal', 'box', P.iron, u, y, d - 0.02, 0.14, 0.04, 0.1);
}
