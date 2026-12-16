import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { grime, paint, Room, RoomKit } from './room-kit';
import { buildShaftView } from './shaft';

/**
 * 2B, the flat across the air shaft from 2A: one room, a seamstress's, piecework. In by the shaft window (the plank
 * from 2A's sill to hers), out by the door to the Tenement's hall. She's at the laundry on the night shift; the bulb
 * is on low, the machine's covered, and there are coal-dust boot prints from her sill to her door.
 *
 *            north (the bed in the corner)
 *   ┌──────────────────────────┬───bed───┐
 *   ▓ shaft window   cutting    │         │
 *   │ machine        table      └─────────┤
 *   │ dress form    (washing line)        │
 *   │ stove sink               door ▒▒    │
 *   └──────────────────────────────────────┘
 */

export const FLAT2_ORIGIN = { x: -15, z: -700 } as const;
const W = 7;
const D = 5.5;
const H = 2.85;
const N = -D / 2;
const S = D / 2;
const Wst = -W / 2;
const E = W / 2;
const WIN = { from: -1.6, to: -0.7, y0: 0.75, y1: 2.1 };
const DOOR_X = 1.8;

const at = (x: number, z: number) => ({ x: FLAT2_ORIGIN.x + x, z: FLAT2_ORIGIN.z + z });

export const FLAT2_SPOTS = {
  /** In over the sill, looking into the room. */
  fromShaft: { ...at(Wst + 0.75, -1.15), yaw: -Math.PI / 2 - 0.3 },
  /** In from the hall, by the door. */
  fromHall: { ...at(DOOR_X, S - 0.75), yaw: 0 },
  window: at(Wst + 0.4, -1.15),
  door: at(DOOR_X, S - 0.4),
  machine: at(Wst + 0.75, 0.55),
  bootprints: at(-0.6, 0.9),
  photo: at(E - 0.5, 0.6),
} as const;

export function buildFlat2(bag: ResourceBag): Room {
  const k = new RoomKit(bag, FLAT2_ORIGIN, W, D, H);
  const g = k.group;

  // ------------------------------------------------------------ materials
  const pine = k.std(0x6a4a2a, 0.7);
  const darkWood = k.std(0x2e1c10, 0.6);
  const enamel = k.std(0xe8e4da, 0.3, 0.1);
  const black = k.std(0x121212, 0.5);
  const iron = k.std(0x1a1a1a, 0.4, 0.6);
  const paperTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#6e7a6a';
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) {
      c.fillStyle = x % 32 ? 'rgba(220, 210, 180, 0.18)' : 'rgba(60, 50, 40, 0.15)';
      c.fillRect(x, 0, 6, h);
    }
    grime(c, w, h, 1.6);
  });
  const boardsTex = paint(256, 256, (c, w, h) => {
    for (let i = 0; i < 8; i++) {
      const v = 70 + Math.random() * 25;
      c.fillStyle = `rgb(${v}, ${v * 0.7}, ${v * 0.45})`;
      c.fillRect(0, i * 32, w, 31);
      c.fillStyle = 'rgba(20, 12, 6, 0.8)';
      c.fillRect(0, i * 32 + 31, w, 1);
    }
    grime(c, w, h, 1.8);
  });

  // ------------------------------------------------------------ the shell
  k.floor(k.textured(boardsTex, W / 2.5, D / 2.5, { roughness: 0.75 }));
  k.ceiling(k.std(0xb0a898, 0.95));
  k.lid();
  const paper = k.textured(paperTex, 1, 1, { roughness: 0.9 });
  const skirting = { mat: k.std(0x4a3e32, 0.8), trim: darkWood, height: 0.12 };
  k.wall('n', paper, [], skirting);
  k.wall('s', paper, [], skirting);
  k.wall('w', paper, [WIN], skirting);
  k.wall('e', paper, [], skirting);
  // The shaft window, its sash up, the plank on the sill; 2A's window lit across the way.
  const frame = k.std(0xd8d0bc, 0.6);
  const win = k.window('w', WIN.from, WIN.to, WIN.y0, WIN.y1, frame, { view: null, mullions: 0, transom: false });
  k.block(win, frame, WIN.to - WIN.from, 0.06, 0.05, 0, WIN.y1 - 0.06, 0.06); // the raised sash
  buildShaftView(k, 'w', (WIN.from + WIN.to) / 2, WIN.y0 + 0.02, WIN.to - WIN.from, WIN.y1 - WIN.y0);
  // The door to the hall: no chain on this one, the bolt drawn back.
  const door = k.door('s', DOOR_X, pine, darkWood, undefined, 0.85);
  k.block(door, k.std(0xb8bcc0, 0.25, 0.85), 0.14, 0.04, 0.03, -0.3, 1.3, 0.13);

  // ------------------------------------------------------------ the work: the machine, the form, the cutting table
  // The treadle machine by the window for the light, its cover off, a sleeve half sewn under the foot.
  const m = k.piece(Wst + 0.4, 0.55, Math.PI / 2);
  k.block(m, darkWood, 1.0, 0.05, 0.5, 0, 0.74, 0);
  for (const s of [-1, 1]) {
    k.block(m, iron, 0.05, 0.74, 0.42, s * 0.42, 0, 0); // the iron legs
    k.block(m, iron, 0.03, 0.03, 0.42, s * 0.42, 0.12, 0);
  }
  k.block(m, iron, 0.6, 0.04, 0.3, 0, 0.12, 0.05); // the treadle
  const head = k.std(0x101010, 0.3, 0.5);
  k.block(m, head, 0.44, 0.1, 0.16, 0, 0.79, 0);
  k.block(m, head, 0.08, 0.26, 0.14, 0.18, 0.79, 0);
  k.block(m, head, 0.34, 0.08, 0.13, 0.05, 1.05, 0);
  k.block(m, head, 0.06, 0.16, 0.08, -0.12, 0.89, 0);
  k.rod(m, k.std(0xc8a050, 0.3, 0.8), 0.05, 0.02, 0.24, 1.05, 0.1).rotation.x = Math.PI / 2; // the wheel
  k.block(m, k.std(0x8a2a2a, 0.95), 0.36, 0.01, 0.28, -0.12, 0.79, 0.08); // the sleeve, red wool
  k.rod(m, k.std(0xe8e0d0, 0.8), 0.02, 0.05, -0.3, 0.79, -0.12); // a spool
  k.solid(Wst, Wst + 0.65, 0.0, 1.1, 0, 1.0);
  // A stool pushed back from it.
  k.rod(g, pine, 0.17, 0.04, Wst + 0.95, 0.45, 0.6);
  for (const [dx, dz] of [[-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1], [0.1, 0.1]]) k.rod(g, pine, 0.015, 0.45, Wst + 0.95 + dx, 0, 0.6 + dz);
  // The dress form, a jacket pinned on it.
  const form = k.piece(-2.0, 1.45);
  k.rod(form, darkWood, 0.18, 0.03, 0, 0, 0);
  k.rod(form, darkWood, 0.02, 0.95, 0, 0.03, 0);
  const torso = k.sphere(form, k.std(0x2a2a3a, 0.95), 0.22, 0, 1.28, 0);
  torso.scale.set(0.42, 0.62, 0.3);
  k.sphere(form, k.std(0x6a6458, 0.8), 0.05, 0, 1.62, 0);
  k.solidAt(-2.0, 1.45, 0.45, 0.45, 1.7);
  // The cutting table: bolts of cloth, a paper pattern, the big shears.
  const T = { x: 0.2, z: -0.4 };
  k.block(g, pine, 1.7, 0.05, 0.85, T.x, 0.8, T.z);
  for (const [lx, lz] of [[-0.8, -0.38], [0.8, -0.38], [-0.8, 0.38], [0.8, 0.38]]) k.block(g, pine, 0.05, 0.8, 0.05, T.x + lx, 0, T.z + lz);
  k.solidAt(T.x, T.z, 1.7, 0.85, 0.85);
  const cloths = [0x4a5a6a, 0x6a2a2a, 0x2a2a2a, 0x8a7a5a];
  cloths.forEach((c, i) => k.rod(g, k.std(c, 0.95), 0.07, 0.75, T.x - 0.6 + i * 0.14, 0.92 - 0.375, T.z - 0.28).rotation.z = Math.PI / 2);
  const pattern = paint(128, 96, (c, w, h) => {
    c.fillStyle = '#c8b88a';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#3a2a1a';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(20, 10);
    c.lineTo(60, 14);
    c.lineTo(80, 80);
    c.lineTo(14, 86);
    c.closePath();
    c.stroke();
    c.setLineDash([4, 4]);
    c.strokeRect(70, 20, 44, 50);
  });
  const pat = k.block(g, k.std(0xffffff, 0.9, 0, { map: bag.track(pattern) }), 0.7, 0.004, 0.5, T.x + 0.3, 0.85, T.z + 0.1);
  pat.rotation.y = -0.15;
  const shears = k.block(g, k.std(0x9a9a9a, 0.3, 0.9), 0.28, 0.012, 0.05, T.x - 0.2, 0.855, T.z + 0.2);
  shears.rotation.y = 0.5;

  // ------------------------------------------------------------ living: the bed, the stove, the washing line
  const bed = k.piece(2.4, N + 1.0);
  k.block(bed, iron, 0.04, 1.0, 0.04, -0.47, 0, -0.95);
  k.block(bed, iron, 0.04, 1.0, 0.04, 0.47, 0, -0.95);
  k.block(bed, iron, 0.98, 0.04, 0.04, 0, 0.95, -0.95);
  k.block(bed, iron, 0.98, 0.04, 0.04, 0, 0.6, 0.95);
  k.block(bed, k.std(0xd8d0c0, 0.95), 0.92, 0.18, 1.9, 0, 0.3, 0);
  k.block(bed, k.std(0x7a4a4a, 0.95), 0.96, 0.05, 1.2, 0, 0.48, 0.3); // a quilt, patched
  k.block(bed, k.std(0xf0ece0, 0.95), 0.6, 0.12, 0.32, 0, 0.48, -0.7);
  k.solid(1.9, 2.9, N, N + 2.0, 0, 0.7);
  // A curtain on a wire hiding the bed's corner, pulled back.
  k.block(g, k.std(0x8a7a5a, 0.95), 0.5, 2.2, 0.03, 1.65, 0.1, N + 2.1);
  // The stove and the sink, in the south-west corner.
  k.block(g, enamel, 0.6, 0.86, 0.6, Wst + 0.35, 0, S - 0.45);
  k.block(g, black, 0.56, 0.02, 0.56, Wst + 0.35, 0.86, S - 0.45);
  k.rod(g, k.std(0x5a5a5a, 0.4, 0.6), 0.1, 0.14, Wst + 0.35, 0.88, S - 0.45); // a pot
  k.block(g, k.std(0x5a5a50, 0.4), 0.6, 0.86, 0.7, Wst + 0.35, 0, S - 1.15);
  k.block(g, enamel, 0.45, 0.06, 0.5, Wst + 0.37, 0.86, S - 1.15);
  k.solid(Wst, Wst + 0.65, S - 1.5, S, 0, 0.95);
  // Washing across the room on a line, drying in the cold.
  k.rod(g, k.std(0x8a8a80, 0.7), 0.005, 4.2, -0.4, 2.25 - 2.1, 0.9).rotation.z = Math.PI / 2;
  for (const [x, c, h] of [[-1.8, 0x8a867a, 0.6], [-1.2, 0x4a5a6a, 0.75], [-0.4, 0x9a9488, 0.5], [0.4, 0x6a4a3a, 0.7], [1.1, 0x8a867a, 0.45]] as const)
    k.block(g, k.std(c, 0.95), 0.42, h, 0.02, x, 2.25 - h, 0.9).castShadow = false;
  // A photograph on the east wall: a young man in uniform, a ribbon on the frame.
  const ph = paint(96, 120, (c, w, h) => {
    c.fillStyle = '#5a5448';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#2a2a26';
    c.fillRect(30, 50, 36, 70);
    c.fillStyle = '#c8b8a0';
    c.beginPath();
    c.arc(48, 40, 13, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#2a2a26';
    c.fillRect(32, 24, 32, 8);
    grime(c, w, h, 0.4);
  });
  const pw = k.onWall('e', 0.6);
  k.block(pw, darkWood, 0.3, 0.38, 0.025, 0, 1.45, 0.012);
  k.plane(pw, k.std(0xffffff, 0.7, 0, { map: bag.track(ph) }), 0.24, 0.31, 0, 1.64, 0.027);
  k.block(pw, k.std(0x1a1a1a, 0.9), 0.04, 0.2, 0.01, 0.12, 1.7, 0.03);
  // A trunk under it.
  k.block(g, k.std(0x4a3a24, 0.7), 0.5, 0.45, 0.9, E - 0.3, 0, 0.9);
  k.solid(E - 0.55, E, 0.45, 1.35, 0, 0.5);

  // ------------------------------------------------------------ his boot prints, sill to door
  const mud = k.std(0x15110c, 1);
  const from = new THREE.Vector2(Wst + 0.7, -1.15);
  const to = new THREE.Vector2(DOOR_X, S - 0.5);
  const steps = 11;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const p = from.clone().lerp(to, t);
    const dir = to.clone().sub(from).normalize();
    const side = i % 2 ? 0.1 : -0.1;
    const fp = k.block(g, mud, 0.1, 0.002, 0.26, p.x - dir.y * side, 0.004, p.y + dir.x * side, Math.atan2(dir.x, dir.y));
    fp.castShadow = false;
    fp.material = bag.track(new THREE.MeshStandardMaterial({ color: 0x15110c, roughness: 1, transparent: true, opacity: 0.75 - t * 0.5 }));
  }
  // Coal dust on the sill.
  k.block(g, mud, 0.6, 0.004, 0.18, Wst + 0.08, WIN.y0 + 0.01, (WIN.from + WIN.to) / 2, Math.PI / 2).castShadow = false;

  // ------------------------------------------------------------ light
  k.bulb(0.2, -0.4, 0.55, 0xffd9a0, 4.5, 3.4);
  k.addLight(new THREE.PointLight(0x8a7a6a, 0.7, 9, 1), 0, H - 0.2, 0);

  return k.finish();
}
