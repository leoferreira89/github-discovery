import * as THREE from 'three';
import { tint } from '../dock/dock-kit';
import { HER_CEILING, HER_FLOOR, WHITLOCK_SOLIDS, WHITLOCK_SPOTS, wx, type WhitlockSolid } from './whitlock-layout';
import { Face, type FaceDir, HER_WINDOWS, P, type WKit } from './whitlock-kit';
import { PATTERN, type Rect } from './whitlock-textures';

/**
 * Dr. Graves's top floor (x 30..50, z -20..-6, floor 10.5, ceiling 13.6): the stair landing and her door, the living
 * room along the street front (sofa, bookcase, the desk under the window with the police's lamp left on, the diploma),
 * the bedroom (the bed, the wardrobe he hides in, the dresser with its frame face down) and the kitchen (counter and
 * sink, icebox, table, the butter knife). Wallpaper, skirting, picture rails, plaster cornices; drapes at the windows.
 * The signs of the search and the clean-up: drawers shut square, things on the dresser lined up, books put back too
 * evenly, and under the rug a scrubbed pale patch on the boards and the loose board with the notebook beneath it.
 * Lit by the reading lamp only (whitlock.ts), and the street's glow on the ceiling (soft additive quads, no lights).
 */

const X = wx;
const F = HER_FLOOR;
const C = HER_CEILING;

const TINT = {
  living: 0x6e8064,
  bedroom: 0xb09088,
  landing: 0xa89678,
  kitchen: 0xd8d0b8,
} as const;
type Room = keyof typeof TINT;

const roomAt = (lx: number, z: number): Room => (z > -13.85 ? 'living' : lx < 32.85 ? 'landing' : lx < 41.85 ? 'bedroom' : 'kitchen');

/** The loose board (local x, z: along z, one board's width), its slot under it. */
const BOARD = { x0: 40.5, x1: 40.65, z0: -10.95, z1: -10.05 } as const;

export interface Rooms {
  setRug(moved: boolean): void;
  setBoard(up: boolean): void;
  notebook: THREE.Object3D;
}

export function buildRooms(w: WKit): Rooms {
  const g = w.zones.rooms;
  floorAndCeiling(w, g);
  walls(w, g);
  doors(w, g);
  windows(w, g);
  for (const s of WHITLOCK_SOLIDS) {
    if (s.kind !== 'furniture' || s.y0 !== F) continue;
    switch (s.tag) {
      case 'wardrobe':
        wardrobe(w, g, s);
        break;
      case 'bed':
        bed(w, g, s);
        break;
      case 'dresser':
        dresser(w, g, s);
        break;
      case 'desk':
        desk(w, g, s);
        break;
      case 'sofa':
        sofa(w, g, s);
        break;
      case 'bookcase':
        bookcase(w, g, s);
        break;
      case 'counter':
        counter(w, g, s);
        break;
      case 'icebox':
        icebox(w, g, s);
        break;
      case 'table':
        table(w, g, s);
        break;
      default:
        break;
    }
  }
  smallThings(w, g);
  glow(w, g);
  return secrets(w, g);
}

// ---------------------------------------------------------------- shell

function floorAndCeiling(w: WKit, g: THREE.Group): void {
  // The boards, with the loose one's slot cut out (UVs from the world origin: the boards line up with the slot).
  const tile = 2.4;
  const shape = new THREE.Shape([new THREE.Vector2(X(30), 20), new THREE.Vector2(X(50), 20), new THREE.Vector2(X(50), 6), new THREE.Vector2(X(30), 6)]);
  shape.holes.push(
    new THREE.Path([
      new THREE.Vector2(X(BOARD.x0), -BOARD.z1),
      new THREE.Vector2(X(BOARD.x0), -BOARD.z0),
      new THREE.Vector2(X(BOARD.x1), -BOARD.z0),
      new THREE.Vector2(X(BOARD.x1), -BOARD.z1),
    ]),
  );
  const geo = new THREE.ShapeGeometry(shape);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / tile, pos.getY(i) / tile);
  geo.rotateX(-Math.PI / 2).translate(0, F, 0);
  const boards = new THREE.Mesh(w.bag.track(tint(geo, 0x9a6e48)), w.m.wood);
  boards.receiveShadow = true;
  g.add(boards);
  w.ground.push(boards);
  w.keep.push(boards);
  // The kitchen's lino over the boards; a worn strip of runner on the landing.
  linoFloor(w, g, X(42.15), X(49.7), -19.7, -14.15);
  w.pattern(g, 'rug', 0x6a5a50, 0.8, 4.2, X(31.6), F + 0.004, -16.9, 0, -Math.PI / 2);
  // The ceiling (plaster, facing down), a rose and a dark pendant in each room.
  w.quad(g, w.m.paint, 0xc8c0ae, 20, 14, X(40), C - 0.002, -13, 0, Math.PI / 2);
  for (const [x, z] of [
    [40, -10],
    [37.5, -16.9],
    [46, -16.9],
    [31.6, -16.9],
  ] as const) {
    w.add(g, 'paint', 'cyl', 0xd0c8b8, X(x), C - 0.015, z, 0.5, 0.03, 0.5);
    w.add(g, 'metal', 'cyl6', 0x3a3020, X(x), C - 0.25, z, 0.012, 0.45, 0.012);
    w.add(g, 'paint', 'ball', 0xb8b0a0, X(x), C - 0.5, z, 0.34, 0.16, 0.34);
  }
}

/** Checked lino laid in whole sheets of the pattern (its 16 checks are 4.8 m), cut to the room. */
function linoFloor(w: WKit, g: THREE.Group, x0: number, x1: number, z0: number, z1: number): void {
  const sheet = 4.8;
  const [rx, ry, rw, rh] = PATTERN.lino;
  for (let x = x0; x < x1 - 0.001; x += sheet) {
    for (let z = z0; z < z1 - 0.001; z += sheet) {
      const ww = Math.min(sheet, x1 - x);
      const dd = Math.min(sheet, z1 - z);
      const part: Rect = [rx, ry, (rw * ww) / sheet, (rh * dd) / sheet];
      w.pattern(g, 'lino', 0xffffff, ww, dd, x + ww / 2, F + 0.003, z + dd / 2, 0, -Math.PI / 2, part);
    }
  }
}

/** A papered wall face from the floor to the ceiling, with its skirting, picture rail and cornice. */
function papered(w: WKit, g: THREE.Group, dir: FaceDir, a0: number, a1: number, c: number, room: Room, holes: { a: number; y: number; w: number; h: number }[] = []): Face {
  const f = new Face(w, g, dir, a0, a1, c);
  for (const h of holes) {
    const u = f.u(h.a);
    f.holes.push({ u0: u - h.w / 2, u1: u + h.w / 2, y0: h.y, y1: h.y + h.h });
  }
  const colour = TINT[room];
  if (room === 'kitchen') f.wall(w.m.paint, colour, F, C, 1);
  else f.wall(w.m.wallpaper, colour, F, C, 0.6);
  const len = f.len;
  const wood = room === 'kitchen' ? 0xd8d0c0 : P.walnut;
  w.tbox(f.g, w.m.wood, wood, len, 0.16, 0.025, 2, len / 2, F + 0.08, 0.0125);
  w.box(f.g, wood, len / 2, F + 2.4, 0.012, len, 0.04, 0.025);
  w.box(f.g, 0xd0c8b8, len / 2, C - 0.05, 0.03, len, 0.1, 0.06);
  return f;
}

function walls(w: WKit, g: THREE.Group): void {
  const fr = HER_WINDOWS.front;
  const [bl, bb, bk] = HER_WINDOWS.back;
  const hole = (h: { x: number; y: number; w: number; h: number }): { a: number; y: number; w: number; h: number } => ({ a: X(h.x), y: h.y, w: h.w, h: h.h });
  // The outer walls' inner faces.
  papered(w, g, '-z', X(30.3), X(49.7), -6.3, 'living', fr.bays.map((x) => hole({ x, y: fr.y, w: fr.w, h: fr.h })));
  papered(w, g, '+z', X(30.3), X(32.85), -19.7, 'landing', [hole(bl)]);
  papered(w, g, '+z', X(33.15), X(41.85), -19.7, 'bedroom', [hole(bb)]);
  papered(w, g, '+z', X(42.15), X(49.7), -19.7, 'kitchen', [hole(bk)]);
  papered(w, g, '+x', -13.85, -6.3, X(30.3), 'living');
  // (The stairwell door is a leaf on this wall, not an opening: there is no stair behind it to see.)
  papered(w, g, '+x', -19.7, -14.15, X(30.3), 'landing');
  papered(w, g, '-x', -13.85, -6.3, X(49.7), 'living');
  papered(w, g, '-x', -19.7, -14.15, X(49.7), 'kitchen');
  // The partition and the two walls behind it, each face papered for the room it is in.
  for (const s of WHITLOCK_SOLIDS) {
    if (s.kind !== 'wall' || s.tag) continue;
    if (s.z1 - s.z0 < 0.5) {
      papered(w, g, '+z', X(s.x0), X(s.x1), s.z1, 'living');
      // Its back face, split where the walls behind it meet it.
      const cuts = [32.85, 33.15, 41.85, 42.15].filter((x) => x > s.x0 && x < s.x1);
      const xs = [s.x0, ...cuts, s.x1];
      for (let i = 0; i < xs.length - 1; i++) {
        const a = xs[i];
        const b = xs[i + 1];
        if (b - a < 0.31 && cuts.includes(a) && cuts.includes(b)) continue;
        papered(w, g, '-z', X(a), X(b), s.z0, roomAt((a + b) / 2, -15));
      }
    } else {
      papered(w, g, '-x', s.z0, s.z1, X(s.x0), roomAt(s.x0 - 0.2, -16));
      papered(w, g, '+x', s.z0, s.z1, X(s.x1), roomAt(s.x1 + 0.2, -16));
    }
  }
}

/** The doorways in the partition: headers over them, architraves round them, the leaves standing open. */
function doors(w: WKit, g: THREE.Group): void {
  const zc = -14.0;
  const head = F + 2.1;
  for (const [x0, x1, hinge, into] of [
    [30.6, 32.6, 30.6, 1],
    [36.7, 38.3, 36.7, -1],
    [44.8, 46.4, 46.4, -1],
  ] as const) {
    const cx = X((x0 + x1) / 2);
    const wd = x1 - x0;
    // Header over the opening (papered both sides), the soffit, the jambs' faces.
    w.quad(g, w.m.wallpaper, TINT.living, wd, C - head, cx, (head + C) / 2, -13.85, 0, 0, 0.6);
    w.quad(g, w.m.wallpaper, TINT[roomAt((x0 + x1) / 2, -15)], wd, C - head, cx, (head + C) / 2, -14.15, Math.PI, 0, 0.6);
    w.quad(g, w.m.paint, 0x5a4030, wd, 0.3, cx, head, zc, 0, Math.PI / 2);
    for (const [x, ry] of [
      [x0, Math.PI / 2],
      [x1, -Math.PI / 2],
    ] as const)
      w.quad(g, w.m.paint, 0x5a4030, 0.3, 2.1, X(x), F + 1.05, zc, ry);
    // Architraves both sides.
    for (const z of [-13.84, -14.16]) {
      for (const x of [x0 - 0.05, x1 + 0.05]) w.box(g, P.walnut, X(x), F + 1.08, z, 0.1, 2.16, 0.03);
      w.box(g, P.walnut, cx, head + 0.05, z, wd + 0.2, 0.1, 0.03);
    }
    // The leaf, open against the wall: hinged at `hinge`, swung into the living room (1) or the room behind (-1).
    const hx = X(hinge);
    const sideSign = hinge === x0 ? 1 : -1;
    const leaf = new THREE.Group();
    leaf.position.set(hx + sideSign * 0.03, F, into > 0 ? -13.85 : -14.15);
    leaf.rotation.y = (into > 0 ? -1 : 1) * sideSign * (Math.PI / 2 - 0.12);
    g.add(leaf);
    const lw = wd - 0.06;
    w.box(leaf, P.walnut, (sideSign * lw) / 2, 1.03, 0.025 * into, lw, 2.06, 0.045);
    for (const y of [0.55, 1.5]) w.box(leaf, 0x4a2e1e, (sideSign * lw) / 2, y, 0.05 * into, lw - 0.2, 0.7, 0.01);
    w.add(leaf, 'metal', 'ball', 0x9a8450, sideSign * (lw - 0.08), 1.0, 0.06 * into, 0.06, 0.06, 0.06);
  }
  // The stairwell door on the landing (shut: the crew come through it), its frame, a mat.
  const dz = -17.2;
  const dx = X(30.3);
  w.box(g, P.walnut, dx + 0.03, F + 1.05, dz, 0.05, 2.1, 0.92);
  for (const y of [0.55, 1.55]) w.box(g, 0x4a2e1e, dx + 0.06, F + y, dz, 0.01, 0.72, 0.7);
  w.add(g, 'metal', 'ball', 0x9a8450, dx + 0.1, F + 1.0, dz + 0.36, 0.06, 0.06, 0.06);
  w.add(g, 'metal', 'box', 0x9a8450, dx + 0.07, F + 1.15, dz + 0.36, 0.02, 0.14, 0.06);
  for (const z of [dz - 0.52, dz + 0.52]) w.box(g, P.walnut, dx + 0.02, F + 1.1, z, 0.04, 2.2, 0.1);
  w.box(g, P.walnut, dx + 0.02, F + 2.22, dz, 0.04, 0.1, 1.14);
  w.box(g, 0x3a3226, dx + 0.6, F + 0.008, dz, 0.5, 0.012, 0.8);
  // Her own door's mat, the letter cage, coat hooks with her coat.
  w.box(g, 0x4a3a2a, X(31.7), F + 0.008, -14.6, 0.75, 0.012, 0.5);
  for (const z of [-18.6, -18.9]) w.add(g, 'metal', 'box', 0x9a8450, X(30.34), F + 1.75, z, 0.06, 0.03, 0.03);
  w.patternBox(g, 'velvet', 0x3a3430, X(30.45), F + 1.15, -18.75, 0.18, 1.1, 0.42);
}

/** Inside her windows: window boards, the drapes drawn back on their rods, the radiators under them. */
function windows(w: WKit, g: THREE.Group): void {
  const fr = HER_WINDOWS.front;
  for (const bx of fr.bays) {
    const x = X(bx);
    w.tbox(g, w.m.wood, 0xd8d0c0, fr.w + 0.2, 0.04, 0.16, 2, x, fr.y - 0.02, -6.36);
    w.add(g, 'metal', 'rod', 0x9a8450, x, fr.y + fr.h + 0.18, -6.45, 0.025, 0.025, fr.w + 0.9, { ry: Math.PI / 2 });
    for (const s of [-1, 1]) {
      w.patternBox(g, 'curtain', 0x4a6a4a, x + s * (fr.w / 2 + 0.2), (F + 0.04 + fr.y + fr.h + 0.16) / 2, -6.45, 0.34, fr.y + fr.h + 0.12 - F, 0.07);
      w.add(g, 'metal', 'ball', 0x9a8450, x + s * (fr.w / 2 + 0.47), fr.y + fr.h + 0.18, -6.45, 0.05, 0.05, 0.05);
    }
    if (bx < 46) radiator(w, g, x, -6.42);
  }
  // The back windows: the bedroom's drapes, the kitchen's half curtain, the landing's bare.
  const [, bb, bk] = HER_WINDOWS.back;
  for (const s of [-1, 1]) w.patternBox(g, 'curtain', 0x9a6a64, X(bb.x) + s * (bb.w / 2 + 0.18), (F + 0.3 + bb.y + bb.h + 0.12) / 2, -19.6, 0.3, bb.y + bb.h + 0.12 - F - 0.3, 0.06);
  w.add(g, 'metal', 'rod', 0x9a8450, X(bb.x), bb.y + bb.h + 0.15, -19.6, 0.02, 0.02, bb.w + 0.7, { ry: Math.PI / 2 });
  w.patternBox(g, 'curtain', 0xd8d0b0, X(bk.x), bk.y + bk.h * 0.3, -19.62, bk.w + 0.06, bk.h * 0.55, 0.02);
  for (const h of [bb, bk]) w.tbox(g, w.m.wood, 0xd8d0c0, h.w + 0.2, 0.04, 0.14, 2, X(h.x), h.y - 0.02, -19.63);
  radiator(w, g, X(35.4), -19.58);
}

function radiator(w: WKit, g: THREE.Group, x: number, z: number): void {
  const col = 0x8a8478;
  const dz = z > -13 ? -1 : 1;
  w.add(g, 'metal', 'box', col, x, F + 0.38, z + dz * 0.05, 0.9, 0.62, 0.08);
  for (let i = 0; i < 9; i++) w.add(g, 'metal', 'box', col, x - 0.4 + i * 0.1, F + 0.38, z + dz * 0.1, 0.05, 0.6, 0.06);
  for (const s of [-1, 1]) w.add(g, 'metal', 'box', col, x + s * 0.42, F + 0.04, z + dz * 0.07, 0.05, 0.08, 0.12);
}

// ---------------------------------------------------------------- her things

function foot(s: WhitlockSolid): { x0: number; x1: number; z0: number; z1: number; cx: number; cz: number; l: number; d: number; h: number } {
  const x0 = X(s.x0);
  const x1 = X(s.x1);
  return { x0, x1, z0: s.z0, z1: s.z1, cx: (x0 + x1) / 2, cz: (s.z0 + s.z1) / 2, l: x1 - x0, d: s.z1 - s.z0, h: s.y1 - s.y0 };
}

/**
 * The wardrobe: a hollow carcass of panels (seen from inside when he hides), two doors on its east face with a finger's
 * gap between them, her coats on the rail, a hatbox on the shelf.
 */
function wardrobe(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const t = 0.025;
  const wood = P.mahogany;
  const fx = f.x1 - 0.02;
  // Back (against the wall), sides, top, bottom: thin boxes, so their inner faces show.
  w.tbox(g, w.m.wood, wood, t, f.h - 0.1, f.d, 2, f.x0 + t / 2, F + 0.05 + (f.h - 0.1) / 2, f.cz);
  for (const z of [f.z0 + t / 2, f.z1 - t / 2]) w.tbox(g, w.m.wood, wood, f.l, f.h - 0.1, t, 2, f.cx, F + 0.05 + (f.h - 0.1) / 2, z);
  w.tbox(g, w.m.wood, wood, f.l, t, f.d, 2, f.cx, F + f.h - 0.06, f.cz);
  w.tbox(g, w.m.wood, wood, f.l, t, f.d, 2, f.cx, F + 0.1, f.cz);
  w.tbox(g, w.m.wood, wood, f.l + 0.06, 0.08, f.d + 0.06, 2, f.cx, F + f.h - 0.02, f.cz);
  w.tbox(g, w.m.wood, wood, f.l + 0.02, 0.1, f.d + 0.02, 2, f.cx, F + 0.05, f.cz);
  // The doors: each half the face, the gap between them, the south one standing a hand open.
  const dh = f.h - 0.22;
  const dw = f.d / 2 - 0.02;
  for (const [i, z] of [f.z0 + dw / 2 + 0.005, f.z1 - dw / 2 - 0.005].entries()) {
    const door = new THREE.Group();
    const hingeZ = i === 0 ? f.z0 + 0.005 : f.z1 - 0.005;
    door.position.set(fx, F + 0.12, hingeZ);
    door.rotation.y = i === 0 ? -0.08 : 0.03;
    g.add(door);
    const zz = z - hingeZ;
    w.tbox(door, w.m.wood, wood, t, dh, dw, 2, 0, dh / 2, zz);
    for (const y of [0.45, 1.3]) w.box(door, 0x3a2016, t / 2 + 0.006, y, zz, 0.01, 0.6, dw - 0.16);
    w.add(door, 'metal', 'box', 0x9a8450, t / 2 + 0.015, 1.0, zz + (i === 0 ? dw / 2 - 0.06 : -dw / 2 + 0.06), 0.02, 0.12, 0.02);
  }
  // Inside: the rail, coats and dresses, a hatbox, shoes.
  w.add(g, 'metal', 'rod', 0x8a7a50, f.cx, F + 1.75, f.cz, 0.02, 0.02, f.d - 0.06);
  const cols = [0x2a2a30, 0x5a3a30, 0x3a4a5a, 0x6a5a4a, 0x2e2622];
  for (let i = 0; i < 5; i++) {
    const z = f.z0 + 0.2 + i * 0.27;
    w.patternBox(g, 'velvet', cols[i], f.cx - 0.02, F + 1.15, z, 0.42, 1.15 - (i % 2) * 0.25, 0.06, { rz: 0.02 * i });
  }
  w.box(g, 0x8a7a68, f.cx - 0.05, F + 1.95, f.cz - 0.3, 0.38, 0.22, 0.38);
  for (const z of [f.z0 + 0.3, f.z0 + 0.5]) w.box(g, 0x1a1210, f.cx + 0.1, F + 0.16, z, 0.25, 0.08, 0.1);
}

function bed(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const frame = P.walnut;
  // Headboard at the wall, footboard, rails, mattress, the quilt pulled tight (the crew made it), pillows.
  w.tbox(g, w.m.wood, frame, f.l, 1.15, 0.06, 2, f.cx, F + 0.575, f.z0 + 0.03);
  w.tbox(g, w.m.wood, frame, f.l + 0.04, 0.06, 0.09, 2, f.cx, F + 1.18, f.z0 + 0.03);
  w.tbox(g, w.m.wood, frame, f.l, 0.75, 0.06, 2, f.cx, F + 0.375, f.z1 - 0.03);
  for (const x of [f.x0 + 0.03, f.x1 - 0.03]) {
    w.tbox(g, w.m.wood, frame, 0.06, 0.22, f.d, 2, x, F + 0.3, f.cz);
    for (const z of [f.z0 + 0.03, f.z1 - 0.03]) w.box(g, frame, x, F + 0.55, z, 0.07, 1.1, 0.07);
  }
  w.patternBox(g, 'velvet', 0xe0d8c8, f.cx, F + 0.47, f.cz, f.l - 0.1, 0.2, f.d - 0.14);
  w.pattern(g, 'quilt', 0xffffff, f.l - 0.02, f.d - 0.5, f.cx, F + 0.575, f.cz + 0.2, 0, -Math.PI / 2);
  for (const sx of [-1, 1]) w.pattern(g, 'quilt', 0xe0e0e0, f.d - 0.5, 0.28, f.cx + sx * (f.l / 2 - 0.01), F + 0.44, f.cz + 0.2, (sx * Math.PI) / 2, 0);
  w.pattern(g, 'quilt', 0xe0e0e0, f.l - 0.02, 0.28, f.cx, F + 0.44, f.z1 - 0.07, 0, 0);
  for (const sx of [-0.55, 0.55]) w.patternBox(g, 'velvet', 0xeeeae0, f.cx + sx, F + 0.64, f.z0 + 0.3, 0.75, 0.14, 0.38);
  // The nightstand by it: a lamp (dark), a glass, her spectacles.
  const nx = X(35.95);
  const nz = -19.35;
  w.tbox(g, w.m.wood, frame, 0.5, 0.6, 0.45, 2, nx, F + 0.3, nz);
  w.box(g, 0x2a1a10, nx, F + 0.4, nz + 0.23, 0.42, 0.14, 0.01);
  w.add(g, 'metal', 'cyl', 0x8a7a50, nx - 0.08, F + 0.75, nz - 0.05, 0.12, 0.3, 0.12);
  w.patternBox(g, 'shade', 0xd8c8a0, nx - 0.08, F + 0.98, nz - 0.05, 0.3, 0.2, 0.3, {}, 'cyl');
  w.add(g, 'metal', 'cyl', 0x8a9a9a, nx + 0.12, F + 0.65, nz + 0.06, 0.07, 0.1, 0.07);
  w.add(g, 'metal', 'box', 0x6a5a3a, nx + 0.05, F + 0.605, nz + 0.12, 0.12, 0.01, 0.04);
  // A print over the bed.
  w.box(g, 0x2a1a10, f.cx, F + 1.85, -19.68, 0.62, 0.62, 0.03);
  w.sign(g, 'print', 0.52, 0.52, f.cx, F + 1.85, -19.665, 0, 0);
}

/** The dresser: three drawers shut dead square, things on it lined up, the brass frame face down; the mirror over it. */
function dresser(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const wood = P.mahogany;
  w.tbox(g, w.m.wood, wood, f.l, f.h - 0.08, f.d, 2, f.cx, F + 0.04 + (f.h - 0.08) / 2, f.cz);
  w.tbox(g, w.m.wood, wood, f.l + 0.04, 0.04, f.d + 0.03, 2, f.cx, F + f.h - 0.02, f.cz + 0.01);
  const front = f.z1 + 0.005;
  for (let i = 0; i < 3; i++) {
    const y = F + 0.2 + i * 0.24;
    w.tbox(g, w.m.wood, 0x5a3424, f.l - 0.08, 0.2, 0.02, 2, f.cx, y, front);
    for (const sx of [-0.4, 0.4]) w.add(g, 'metal', 'box', 0x9a8450, f.cx + sx, y, front + 0.018, 0.1, 0.02, 0.02);
  }
  const top = F + f.h + 0.003;
  // Brush and comb parallel, a jewel box squared to the edge, a perfume bottle; the frame face down at its spot.
  w.box(g, 0x3a2a1a, f.cx - 0.5, top + 0.02, f.cz, 0.22, 0.04, 0.07);
  w.box(g, 0x2a2420, f.cx - 0.5, top + 0.005, f.cz + 0.1, 0.18, 0.01, 0.03);
  w.box(g, 0x5a3a2a, f.cx - 0.15, top + 0.05, f.cz - 0.05, 0.22, 0.1, 0.14);
  w.add(g, 'metal', 'cyl', 0x8a9aa0, f.cx + 0.25, top + 0.06, f.cz - 0.08, 0.06, 0.12, 0.06);
  const fr = WHITLOCK_SPOTS.frame;
  w.add(g, 'metal', 'box', 0x9a7a3a, fr.x, top + 0.008, f.cz + 0.03, 0.24, 0.016, 0.3);
  w.box(g, 0x3a2a1a, fr.x, top + 0.018, f.cz + 0.03, 0.2, 0.004, 0.26);
  // The mirror.
  w.box(g, 0x3a2016, f.cx, F + 1.6, -19.68, 0.82, 0.92, 0.03);
  w.add(g, 'metal', 'box', 0x6a7880, f.cx, F + 1.6, -19.66, 0.72, 0.82, 0.01);
}

function desk(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const wood = P.walnut;
  const top = F + f.h;
  // The top, two pedestals of drawers, the kneehole, a modesty panel at the back.
  w.tbox(g, w.m.wood, wood, f.l + 0.04, 0.04, f.d + 0.04, 2, f.cx, top - 0.02, f.cz);
  for (const sx of [-1, 1]) {
    const px = f.cx + sx * (f.l / 2 - 0.22);
    w.tbox(g, w.m.wood, wood, 0.44, f.h - 0.04, f.d - 0.04, 2, px, F + (f.h - 0.04) / 2, f.cz);
    for (let i = 0; i < 3; i++) {
      w.box(g, 0x3a2416, px, F + 0.14 + i * 0.22, f.z0 - 0.002, 0.38, 0.18, 0.01);
      w.add(g, 'metal', 'box', 0x9a8450, px, F + 0.14 + i * 0.22, f.z0 - 0.012, 0.08, 0.02, 0.02);
    }
  }
  w.tbox(g, w.m.wood, wood, f.l - 0.88, 0.5, 0.02, 2, f.cx, F + 0.5, f.z1 - 0.04);
  w.box(g, 0x3a2416, f.cx, top - 0.09, f.z0 - 0.002, f.l - 0.92, 0.12, 0.01);
  // The blotter, the folders (empty, squared), papers, the telephone, the inkstand.
  w.pattern(g, 'leather', 0x2e4a30, 0.75, 0.48, f.cx - 0.25, top + 0.003, f.cz, 0, -Math.PI / 2);
  const fd = WHITLOCK_SPOTS.folders;
  for (let i = 0; i < 4; i++) w.signBox(g, 'folder', fd.x - 0.15, top + 0.012 + i * 0.012, f.cz + 0.02, 0.32, 0.01, 0.24, {});
  w.sign(g, 'folder', 0.32, 0.24, fd.x + 0.25, top + 0.006, f.cz - 0.02, 0.25, -Math.PI / 2);
  w.sign(g, 'papers', 0.21, 0.29, fd.x + 0.25, top + 0.012, f.cz + 0.02, 0.1, -Math.PI / 2);
  w.sign(g, 'letters', 0.2, 0.12, f.cx - 0.7, top + 0.006, f.cz + 0.1, -0.2, -Math.PI / 2);
  const px = f.cx - 0.85;
  w.add(g, 'metal', 'box', 0x0e0e0e, px, top + 0.04, f.cz + 0.05, 0.16, 0.07, 0.2);
  w.add(g, 'metal', 'rod', 0x0e0e0e, px, top + 0.1, f.cz + 0.05, 0.04, 0.04, 0.22);
  w.add(g, 'metal', 'cyl', 0x9a8450, f.cx + 0.05, top + 0.03, f.cz + 0.15, 0.08, 0.06, 0.08);
  // The chair, pushed in.
  const cz = f.z0 - 0.15;
  w.tbox(g, w.m.wood, wood, 0.44, 0.04, 0.42, 2, f.cx, F + 0.46, cz + 0.12);
  w.tbox(g, w.m.wood, wood, 0.44, 0.5, 0.04, 2, f.cx, F + 0.74, cz - 0.08);
  for (const sx of [-0.19, 0.19]) for (const dz of [-0.07, 0.3]) w.box(g, wood, f.cx + sx, F + 0.23, cz + dz, 0.035, 0.46, 0.035);
}

function sofa(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const cloth = 0x5a2a2a;
  // Its back to the window wall (z1), facing into the room: plinth, seat cushions, back, rolled arms, legs.
  w.patternBox(g, 'velvet', cloth, f.cx, F + 0.28, f.cz, f.l - 0.2, 0.26, f.d - 0.06);
  for (let i = 0; i < 3; i++) w.patternBox(g, 'velvet', cloth, f.x0 + 0.1 + ((f.l - 0.2) * (i + 0.5)) / 3, F + 0.47, f.cz - 0.08, (f.l - 0.2) / 3 - 0.02, 0.13, f.d - 0.36);
  w.patternBox(g, 'velvet', cloth, f.cx, F + 0.6, f.z1 - 0.15, f.l - 0.2, 0.56, 0.26, { rx: -0.08 });
  for (const sx of [-1, 1]) {
    w.patternBox(g, 'velvet', cloth, f.cx + sx * (f.l / 2 - 0.1), F + 0.42, f.cz, 0.2, 0.42, f.d - 0.04);
    w.patternBox(g, 'velvet', cloth, f.cx + sx * (f.l / 2 - 0.1), F + 0.66, f.cz, 0.24, 0.12, f.d - 0.02, {}, 'box');
    for (const z of [f.z0 + 0.08, f.z1 - 0.08]) w.box(g, P.walnut, f.cx + sx * (f.l / 2 - 0.1), F + 0.07, z, 0.06, 0.14, 0.06);
  }
  // A cushion squared in the corner, a lamp table at its end with a dark lamp and an ashtray.
  w.patternBox(g, 'velvet', 0xb8a060, f.x0 + 0.42, F + 0.68, f.z1 - 0.3, 0.38, 0.36, 0.12, { rx: -0.2 });
  const tx = f.x0 - 0.3;
  w.tbox(g, w.m.wood, P.walnut, 0.42, 0.03, 0.42, 2, tx, F + 0.62, f.cz);
  for (const sx of [-0.17, 0.17]) for (const sz of [-0.17, 0.17]) w.box(g, P.walnut, tx + sx, F + 0.31, f.cz + sz, 0.03, 0.62, 0.03);
  w.add(g, 'metal', 'cyl', 0x8a7a50, tx, F + 0.7, f.cz, 0.1, 0.14, 0.1);
  w.patternBox(g, 'shade', 0xd8c8a0, tx, F + 0.92, f.cz, 0.34, 0.24, 0.34, {}, 'cyl');
  w.add(g, 'metal', 'cyl', 0x6a6a60, tx + 0.1, F + 0.645, f.cz + 0.12, 0.12, 0.02, 0.12);
}

/** The bookcase: five shelves of books, put back too evenly after the search; a few lying flat, a gap. */
function bookcase(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const wood = P.walnut;
  const face = f.x1;
  w.tbox(g, w.m.wood, wood, 0.03, f.h, f.d, 2, f.x0 + 0.03, F + f.h / 2, f.cz);
  for (const z of [f.z0 + 0.02, f.z1 - 0.02]) w.tbox(g, w.m.wood, wood, f.l, f.h, 0.04, 2, f.cx, F + f.h / 2, z);
  w.tbox(g, w.m.wood, wood, f.l + 0.04, 0.05, f.d + 0.04, 2, f.cx, F + f.h - 0.025, f.cz);
  const shelves = 5;
  const sh = (f.h - 0.15) / shelves;
  for (let i = 0; i <= shelves; i++) w.tbox(g, w.m.wood, wood, f.l - 0.04, 0.025, f.d - 0.06, 2, f.cx, F + 0.08 + i * sh, f.cz);
  for (let i = 0; i < shelves; i++) {
    const y = F + 0.095 + i * sh;
    const bh = sh * (0.72 + (i % 2) * 0.1);
    // A run of books (the spines' strip on its face), squared to the shelf's edge; one shelf with a gap and two lying.
    const gap = i === 2 ? 0.5 : 0;
    const len = f.d - 0.12 - gap;
    w.signBox(g, 'books', face - 0.14, y + bh / 2, f.z0 + 0.06 + len / 2, 0.2, bh, len, { ry: 0 });
    if (gap) {
      w.box(g, 0x5a1a14, face - 0.14, y + 0.03, f.z1 - 0.3, 0.22, 0.05, 0.3);
      w.box(g, 0x1a2a44, face - 0.14, y + 0.08, f.z1 - 0.3, 0.2, 0.04, 0.28);
    }
  }
}

function counter(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const top = F + f.h;
  const cream = 0xd8d0b8;
  // Cupboards (cream paint), an enamel top, the sink with its drainboard and tap, a two-ring gas plate.
  w.box(g, cream, f.cx, F + (f.h - 0.05) / 2, f.cz, f.l, f.h - 0.05, f.d - 0.02);
  for (let i = 0; i < 3; i++) {
    const x = f.x0 + (f.l * (i + 0.5)) / 3;
    w.box(g, 0xc8c0a8, x, F + 0.42, f.z1 + 0.002, f.l / 3 - 0.06, 0.6, 0.01);
    w.add(g, 'metal', 'box', 0x8a8a84, x + 0.3, F + 0.6, f.z1 + 0.012, 0.02, 0.08, 0.02);
  }
  w.box(g, 0x1a1a18, f.cx, F + 0.04, f.z1 - 0.04, f.l, 0.08, 0.02);
  w.add(g, 'metal', 'box', 0xe0e0d8, f.cx, top - 0.025, f.cz, f.l + 0.02, 0.05, f.d + 0.02);
  const sx = f.x0 + 0.65;
  w.add(g, 'metal', 'box', 0xd8d8d0, sx, top - 0.06, f.cz, 0.6, 0.08, 0.42);
  w.add(g, 'metal', 'box', 0x2a2c2e, sx, top - 0.02, f.cz, 0.52, 0.01, 0.34);
  w.add(g, 'metal', 'cyl6', P.chrome, sx, top + 0.15, f.z0 + 0.06, 0.03, 0.3, 0.03);
  w.add(g, 'metal', 'rod', P.chrome, sx, top + 0.29, f.z0 + 0.13, 0.025, 0.025, 0.16);
  const gx = f.x1 - 0.45;
  w.add(g, 'metal', 'box', 0x1a1a1a, gx, top + 0.05, f.cz, 0.62, 0.08, 0.4);
  for (const ox of [-0.15, 0.15]) w.add(g, 'metal', 'ring', 0x2a2a2a, gx + ox, top + 0.1, f.cz, 0.2, 0.2, 0.2, { rx: Math.PI / 2 });
  w.add(g, 'metal', 'cyl', 0x5a5a5a, gx - 0.15, top + 0.17, f.cz, 0.18, 0.12, 0.18);
  // The butter knife, at its spot on the edge; a plate rack, a jar, a cup upside down on the drainboard.
  const k = WHITLOCK_SPOTS.knife;
  w.add(g, 'metal', 'box', P.chrome, k.x, top + 0.006, f.z1 - 0.12, 0.2, 0.006, 0.02, { ry: 0.3 });
  w.box(g, 0xd8c8a0, k.x + 0.1, top + 0.008, f.z1 - 0.1, 0.07, 0.01, 0.025, { ry: 0.3 });
  w.add(g, 'metal', 'cyl', 0xe0e0d8, sx + 0.45, top + 0.04, f.cz, 0.08, 0.07, 0.08);
  w.add(g, 'metal', 'cyl', 0x8a9a8a, f.cx + 0.2, top + 0.09, f.z0 + 0.08, 0.1, 0.18, 0.1);
  // A shelf on the wall over it: plates on edge, tins.
  w.tbox(g, w.m.wood, cream, f.l, 0.03, 0.22, 2, f.cx, F + 1.75, -19.58);
  for (let i = 0; i < 6; i++) w.add(g, 'paint', 'cyl', 0xe8e4d8, f.x0 + 0.25 + i * 0.09, F + 1.88, -19.6, 0.22, 0.015, 0.22, { rx: Math.PI / 2 - 0.15 });
  for (let i = 0; i < 4; i++) w.add(g, 'metal', 'cyl', [0x7a2a1a, 0x3a5a3a, 0x8a7a3a, 0x3a3a5a][i], f.x0 + 1.2 + i * 0.3, F + 1.84, -19.58, 0.14, 0.16, 0.14);
}

function icebox(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const oak = P.oak;
  w.tbox(g, w.m.wood, oak, f.l, f.h, f.d, 2, f.cx, F + f.h / 2, f.cz);
  const face = f.x0 - 0.004;
  for (const [y, h] of [
    [F + 1.25, 0.6],
    [F + 0.5, 0.75],
  ] as const) {
    w.tbox(g, w.m.wood, 0x6a4a2a, 0.02, h, f.d - 0.16, 2, face, y, f.cz);
    w.add(g, 'metal', 'box', 0x9a8450, face - 0.02, y, f.z0 + 0.12, 0.04, 0.12, 0.06);
    for (const dz of [0.14, f.d - 0.14]) w.add(g, 'metal', 'box', 0x9a8450, face - 0.012, y + h / 2 - 0.08, f.z0 + dz, 0.02, 0.08, 0.04);
  }
}

function table(w: WKit, g: THREE.Group, s: WhitlockSolid): void {
  const f = foot(s);
  const top = F + f.h;
  w.add(g, 'metal', 'box', 0xe0dcd0, f.cx, top - 0.02, f.cz, f.l, 0.04, f.d);
  w.add(g, 'metal', 'box', 0x3a5a4a, f.cx, top - 0.02, f.cz, f.l + 0.01, 0.012, f.d + 0.01);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) w.box(g, 0xd8d0c0, f.cx + sx * (f.l / 2 - 0.05), F + (f.h - 0.04) / 2, f.cz + sz * (f.d / 2 - 0.05), 0.045, f.h - 0.04, 0.045);
  // Two chairs pushed in at its long sides; a cup and saucer, the sugar bowl, the morning paper folded.
  for (const sz of [-1, 1]) {
    const cz = f.cz + sz * (f.d / 2 + 0.05);
    w.tbox(g, w.m.wood, 0xd8d0c0, 0.4, 0.04, 0.38, 2, f.cx, F + 0.45, cz);
    w.tbox(g, w.m.wood, 0xd8d0c0, 0.4, 0.42, 0.04, 2, f.cx, F + 0.7, cz + sz * 0.2);
    for (const sx of [-0.17, 0.17]) for (const dz of [-0.15, 0.15]) w.box(g, 0xc8c0b0, f.cx + sx, F + 0.22, cz + dz, 0.03, 0.44, 0.03);
  }
  w.add(g, 'paint', 'cyl', 0xe8e4d8, f.cx - 0.3, top + 0.005, f.cz, 0.16, 0.01, 0.16);
  w.add(g, 'paint', 'cyl', 0xe8e4d8, f.cx - 0.3, top + 0.04, f.cz, 0.08, 0.07, 0.08);
  w.add(g, 'paint', 'ball', 0xe8e4d8, f.cx + 0.2, top + 0.05, f.cz - 0.1, 0.12, 0.1, 0.12);
  w.sign(g, 'newspaper', 0.36, 0.25, f.cx + 0.35, top + 0.004, f.cz + 0.2, 0.2, -Math.PI / 2);
}

/** The diploma, the calendar, a picture, a console radio, a floor lamp, a clock: her life in small things. */
function smallThings(w: WKit, g: THREE.Group): void {
  const d = WHITLOCK_SPOTS.diploma;
  w.box(g, 0x2a1a10, d.x, F + 1.65, -6.33, 0.56, 0.44, 0.03);
  w.sign(g, 'diploma', 0.48, 0.36, d.x, F + 1.65, -6.348, Math.PI, 0);
  // A landscape on the partition, the kitchen's calendar and clock.
  w.box(g, 0x3a2a1a, X(41.5), F + 1.75, -13.83, 0.78, 0.66, 0.03);
  w.sign(g, 'picture', 0.68, 0.56, X(41.5), F + 1.75, -13.81, 0, 0);
  w.sign(g, 'calendar', 0.26, 0.38, X(48.2), F + 1.6, -14.14, Math.PI, 0);
  w.add(g, 'paint', 'cyl20', 0xe8e0d0, X(44.3), F + 2.0, -14.16, 0.28, 0.04, 0.28, { rx: Math.PI / 2 });
  w.add(g, 'metal', 'ring', 0x3a3020, X(44.3), F + 2.0, -14.18, 0.28, 0.28, 0.2);
  // The radio cabinet against the front wall between the windows, its dial; a floor lamp by the sofa.
  const rx = X(43.5);
  w.tbox(g, w.m.wood, P.walnut, 0.7, 0.95, 0.36, 2, rx, F + 0.475, -6.5);
  w.box(g, 0x8a7a60, rx, F + 0.62, -6.69, 0.5, 0.36, 0.01);
  w.sign(g, 'dial', 0.3, 0.12, rx, F + 0.88, -6.685, Math.PI, 0);
  w.add(g, 'metal', 'cyl6', 0x8a7a50, X(37.1), F + 0.8, -6.75, 0.03, 1.6, 0.03);
  w.add(g, 'metal', 'cyl', 0x8a7a50, X(37.1), F + 0.02, -6.75, 0.3, 0.04, 0.3);
  w.patternBox(g, 'shade', 0xc8b890, X(37.1), F + 1.65, -6.75, 0.42, 0.3, 0.42, {}, 'cyl');
  // A plant on the landing's sill, gone dry; an umbrella stand.
  w.add(g, 'paint', 'cyl', 0x7a4a2a, X(31.6), HER_WINDOWS.back[0].y + 0.08, -19.62, 0.16, 0.16, 0.16);
  w.add(g, 'metal', 'cyl', 0x3a3a34, X(32.5), F + 0.3, -19.4, 0.22, 0.6, 0.22);
}

/** The street's lamplight thrown up on the ceiling through the front windows; the moon on the bedroom floor. */
function glow(w: WKit, g: THREE.Group): void {
  const fr = HER_WINDOWS.front;
  for (const bx of fr.bays) {
    const k = Math.max(0.25, 1 - Math.abs(bx - 42) / 10);
    w.quad(g, w.m.pool, new THREE.Color(0x5a3c1c).multiplyScalar(k).getHex(), fr.w * 1.6, 2.4, X(bx), C - 0.01, -7.7, 0, Math.PI / 2);
  }
  const bb = HER_WINDOWS.back[1];
  w.quad(g, w.m.pool, 0x1c2430, 1.3, 1.8, X(bb.x), F + 0.008, -18.8, 0, -Math.PI / 2);
}

// ---------------------------------------------------------------- the rug, the board, the notebook

function secrets(w: WKit, g: THREE.Group): Rooms {
  const r = WHITLOCK_SPOTS.rug;
  const RW = 3.2;
  const RD = 2.3;
  // The scrubbed patch on the boards (paler, soft-edged: additive), under where the rug lies.
  w.quad(g, w.m.pool, 0x3a3226, 1.7, 1.2, r.x + 0.1, F + 0.002, r.z + 0.05, 0.2, -Math.PI / 2);
  // The rug as it lies, and as he leaves it (slid back, its edge rolled over).
  const flat = new THREE.Group();
  flat.name = 'whitlock-rug';
  g.add(flat);
  w.pattern(flat, 'rug', 0xffffff, RW, RD, r.x, F + 0.007, r.z, 0, -Math.PI / 2);
  for (const sz of [-1, 1]) w.box(flat, 0xd8ccb0, r.x, F + 0.006, r.z + sz * (RD / 2 + 0.03), RW - 0.1, 0.004, 0.06);
  const moved = new THREE.Group();
  moved.name = 'whitlock-rug-moved';
  moved.visible = false;
  g.add(moved);
  const back = 1.35;
  w.pattern(moved, 'rug', 0xffffff, RW - back, RD, r.x - back / 2 - 0.3, F + 0.007, r.z + 0.1, 0.06, -Math.PI / 2, [PATTERN.rug[0], PATTERN.rug[1], (PATTERN.rug[2] * (RW - back)) / RW, PATTERN.rug[3]]);
  w.patternBox(moved, 'rug', 0xc8b8b0, r.x - 0.3 + (RW - back) / 2 - back / 2 + 0.02, F + 0.07, r.z + 0.1, 0.14, 0.14, RD, { ry: 0.06 });
  for (const o of [flat, moved]) w.keep.push(o);
  // The slot under the board: dark inside, the notebook in it (hidden until the board is up).
  const sx0 = X(BOARD.x0);
  const sx1 = X(BOARD.x1);
  const scx = (sx0 + sx1) / 2;
  const scz = (BOARD.z0 + BOARD.z1) / 2;
  const sl = BOARD.z1 - BOARD.z0;
  const sw = sx1 - sx0;
  const depth = 0.14;
  const dark = 0x0c0806;
  w.quad(g, w.m.paint, dark, sw, sl, scx, F - depth, scz, 0, -Math.PI / 2);
  w.quad(g, w.m.paint, 0x1a120c, sl, depth, sx0, F - depth / 2, scz, Math.PI / 2);
  w.quad(g, w.m.paint, 0x1a120c, sl, depth, sx1, F - depth / 2, scz, -Math.PI / 2);
  w.quad(g, w.m.paint, 0x140e0a, sw, depth, scx, F - depth / 2, BOARD.z0, 0);
  w.quad(g, w.m.paint, 0x140e0a, sw, depth, scx, F - depth / 2, BOARD.z1, Math.PI);
  const notebook = new THREE.Group();
  notebook.name = 'whitlock-notebook';
  notebook.position.set(scx, F - depth + 0.012, scz + 0.1);
  g.add(notebook);
  w.pattern(notebook, 'leather', 0x5a2a1a, 0.11, 0.17, 0, 0.022, 0, 0.04, -Math.PI / 2);
  w.add(notebook, 'paint', 'box', 0x4a2216, 0, 0.011, 0, 0.115, 0.022, 0.175, { ry: 0.04 });
  w.add(notebook, 'paint', 'box', 0xd8d0b8, 0.004, 0.011, 0, 0.11, 0.016, 0.168, { ry: 0.04 });
  w.add(notebook, 'paint', 'box', 0x8a2a1a, -0.02, 0.023, 0.09, 0.008, 0.002, 0.04);
  notebook.visible = false;
  w.keep.push(notebook);
  // The board: hinged at its north end, lifted by its south.
  const board = new THREE.Group();
  board.name = 'whitlock-board';
  board.position.set(scx, F, BOARD.z1);
  g.add(board);
  w.tbox(board, w.m.wood, 0xa07a54, sw - 0.006, 0.025, sl - 0.006, 2.4, 0, -0.0125, -sl / 2);
  w.keep.push(board);

  // The notebook is in the slot until the chapter hides it while the board is up (taken); putting the board down
  // remembers that, so lifting it again shows an empty slot.
  let present = true;
  let isUp = false;
  const setRug = (m: boolean): void => {
    flat.visible = !m;
    moved.visible = m;
  };
  const setBoard = (up: boolean): void => {
    if (isUp && !up) present = notebook.visible;
    isUp = up;
    board.rotation.x = up ? 1.15 : 0;
    notebook.visible = up && present;
  };
  return { setRug, setBoard, notebook };
}
