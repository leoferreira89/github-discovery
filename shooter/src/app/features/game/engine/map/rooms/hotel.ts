import * as THREE from 'three';
import { ResourceBag } from '../kit';
import type { ShootableLight } from '../lights';
import type { RoomPerson } from './bar';
import { hyProps } from './hy-props';
import { BENCH } from './pianist';
import { grime, letters, paint, Room, RoomKit } from './room-kit';
import { OUTLOOKS } from './outlook';
import { buildStreetView } from './street-view';

/**
 * The Riverside Hotel's lobby (spec 0026): a commercial hotel built in 1911 for the river trade, done over in the
 * twenties when the money was good, and let go since. The marble and the brass are still there under the dust.
 *
 *              street (north): window ·· revolving doors ·· window
 *   ┌───────────────────────────────────────────────────────────┐
 *   │ radiator        palm piano║  runner  ║  luggage    PRIVATE │
 *   │ sofa  low table  armchairs (col)   ║     (col)  cart        │
 *   │                                    ║        ┌── front desk ─┤ key rack
 *   │ stairs        tea table            ║        │ clerk  ·      │ clock
 *   │ stairs        (col)                ║     (col)  switchboard │
 *   │ ↑ stairs booth desk palm elevator · mail chute   · lamp          │
 *   └───────────────────────────────────────────────────────────┘
 *
 * A worn red runner goes from the doors straight to the front desk (the east side), where the night clerk writes in
 * the register under a green lamp, the key rack behind him (305's hook is empty) and the switchboard with one lamp lit.
 * The lounge is the west half, armchairs round a low table under the windows, a writing desk and the telephone booth;
 * the elevator (its operator beside the gate) and the stairs are at the back. Two chandeliers, a slow fan.
 */

// Interior east = world west (spec 0032): the building stands on the south row and faces north.
export const HOTEL_ORIGIN = { x: -30, z: -470 } as const;
const W = 16;
const D = 13;
const H = 4.6;
const N = -D / 2;
const S = D / 2;
const E = W / 2;
const WW = -W / 2;

/** The front desk: its guest face at x = DESK_X, from z = DESK_Z0 to DESK_Z1, then it turns to the east wall. */
const DESK_X = 4.4;
const DESK_Z0 = -2.0;
const DESK_Z1 = 2.8;
const COLUMNS = [
  [-3.2, -2.2],
  [3.0, -2.2],
  [-3.2, 2.8],
  [3.0, 2.8],
] as const;
const ELEVATOR_X = -1.5;
/** The baby grand (2026-12-22), just inside the doors: its tail to the street, the man at it facing whoever comes in. */
export const HOTEL_PIANO = { x: -2.35, z: N + 1.1 } as const;
const TEA = { x: -4.4, z: 1.2 };
/** The writing desk and the telephone booth, against the back (south) wall between the stairs and the elevator. */
const WRITING = { x: -3.9, z: S - 0.35 };
const BOOTH = { x: -5.6, z: S - 0.55 };

const at = (x: number, z: number) => ({ x: HOTEL_ORIGIN.x + x, z: HOTEL_ORIGIN.z + z });

/** Where things are, in world coordinates. */
export const HOTEL_SPOTS = {
  arrive: { ...at(0, N + 0.9), yaw: Math.PI },
  streetDoor: at(0, N + 0.4),
  /** Across the desk from the clerk. */
  desk: at(DESK_X - 0.55, 0.4),
  register: at(DESK_X - 0.5, -0.5),
  keyRack: at(DESK_X - 0.5, 1.4),
  bell: at(DESK_X - 0.55, -1.2),
  switchboard: at(DESK_X - 0.5, 2.3),
  elevator: { ...at(ELEVATOR_X, S - 1.0), yaw: Math.PI },
  operator: at(ELEVATOR_X + 1.1, S - 0.9),
  stairs: { ...at(WW + 1.6, 1.2), yaw: Math.PI },
  mailChute: at(0.4, S - 0.6),
  phoneBooth: at(BOOTH.x, BOOTH.z - 0.8),
  lady: at(TEA.x, TEA.z + 0.62),
  bellhop: at(2.2, N + 1.9),
  writingDesk: at(WRITING.x + 0.5, WRITING.z - 1.0),
  painting: at(-0.8, -2.0),
  luggage: at(3.5, N + 1.4),
} as const;

/** Who's in the lobby tonight (the street's figures and the hotel's own, spec 0026). */
export const HOTEL_PEOPLE: readonly RoomPerson[] = [
  // The pianist, playing low for nobody in particular (pianist.ts moves his hands).
  { name: 'commuter', role: 'walker', clip: 'sit_chair', ...at(HOTEL_PIANO.x, HOTEL_PIANO.z + BENCH.sit), yaw: 0, piano: at(HOTEL_PIANO.x, HOTEL_PIANO.z) },
  // The night clerk behind the desk, writing in the register, looking up now and then.
  { name: 'clerk', role: 'staff', clip: 'desk', ...at(DESK_X + 0.75, 0.2), yaw: Math.PI / 2 },
  // The bellhop by the luggage cart, hands behind his back, watching the doors.
  { name: 'bellhop', role: 'staff', clip: 'attend', ...at(2.2, N + 1.9), yaw: Math.PI - 0.6 },
  // The elevator man beside his gate.
  { name: 'operator', role: 'staff', clip: 'attend', ...at(ELEVATOR_X + 1.1, S - 0.55), yaw: 0.15 },
  // A guest at the tea table who doesn't sleep, smoking, her back to the wall so she can see the doors.
  { name: 'lady', role: 'smoker', clip: 'sit_chair', ...at(TEA.x, TEA.z + 0.62), yaw: 0 },
  // A salesman writing a letter home at the writing desk.
  { name: 'gent', role: 'walker', clip: 'sit_chair', ...at(WRITING.x, WRITING.z - 0.62), yaw: Math.PI, tint: 0x4a4038 },
];

export function buildHotel(bag: ResourceBag): Hotel {
  const k = new RoomKit(bag, HOTEL_ORIGIN, W, D, H);
  const g = k.group;

  // ------------------------------------------------------------ materials
  const mahogany = k.std(0x3a1a0e, 0.38);
  const darkWood = k.std(0x1c0e07, 0.5);
  const oak = k.std(0x5a3a1e, 0.55);
  const brass = k.std(0xc09a52, 0.3, 0.85);
  const oldBrass = k.std(0x8a6a34, 0.45, 0.8);
  const iron = k.std(0x1a1a1a, 0.55, 0.6);
  const leather = k.std(0x4a2414, 0.5, 0.05);
  const greenLeather = k.std(0x1f3326, 0.55, 0.05);
  const plaster = k.std(0xcdbf9e, 0.85);
  const cream = k.std(0xe6dcc4, 0.75);
  const black = k.std(0x0d0d0d, 0.5);
  const paperWhite = k.std(0xe8e0cc, 0.9);
  const palmGreen = k.std(0x1e3a1c, 0.8, 0, { side: THREE.DoubleSide });
  const marbleTex = paint(512, 512, (c, w, h) => {
    c.fillStyle = '#d8d2c4';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      c.strokeStyle = `rgba(${70 + Math.random() * 40}, ${70 + Math.random() * 30}, ${60 + Math.random() * 30}, ${0.15 + Math.random() * 0.3})`;
      c.lineWidth = 0.6 + Math.random() * 2.2;
      c.beginPath();
      let x = Math.random() * w;
      let y = Math.random() * h;
      c.moveTo(x, y);
      for (let j = 0; j < 9; j++) {
        x += (Math.random() - 0.3) * 90;
        y += (Math.random() - 0.5) * 70;
        c.lineTo(x, y);
      }
      c.stroke();
    }
    grime(c, w, h, 0.4);
  });
  const marble = k.textured(marbleTex, 1, 1, { roughness: 0.22 });
  const darkMarble = k.std(0x1d2a24, 0.18, 0.05);

  // ------------------------------------------------------------ textures
  // The floor: a white hexagonal mosaic, a black flower every so often, a meander border round the room's edge.
  const hexTex = paint(512, 512, (c, w, h) => {
    c.fillStyle = '#3a3630';
    c.fillRect(0, 0, w, h);
    const r = 9;
    const dx = r * Math.sqrt(3);
    for (let row = 0, y = 0; y < h + r; row++, y += r * 1.5)
      for (let x = row % 2 ? dx / 2 : 0; x < w + dx; x += dx) {
        const col = Math.round(x / dx);
        const flower = (row % 8 === 2 && col % 8 === 3) || (row % 8 === 6 && col % 8 === 7);
        const near = [0, 1].some((k2) => (row + k2) % 8 === 3 && (col % 8 === 3 || col % 8 === 4));
        const v = flower || near ? 28 + Math.random() * 12 : 158 + Math.random() * 30;
        c.fillStyle = `rgb(${v}, ${v * 0.97}, ${v * 0.9})`;
        c.beginPath();
        for (let a = 0; a < 6; a++) {
          const t = Math.PI / 6 + (a * Math.PI) / 3;
          c.lineTo(x + Math.cos(t) * (r - 1), y + Math.sin(t) * (r - 1));
        }
        c.fill();
      }
    grime(c, w, h, 1.8);
  });
  const borderTex = paint(512, 64, (c, w, h) => {
    c.fillStyle = '#e0d8c6';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#1a1814';
    c.fillRect(0, 4, w, 6);
    c.fillRect(0, h - 10, w, 6);
    c.strokeStyle = '#7a2216';
    c.lineWidth = 5;
    c.beginPath();
    for (let x = 0; x < w; x += 32) {
      c.moveTo(x, 48);
      c.lineTo(x, 18);
      c.lineTo(x + 24, 18);
      c.lineTo(x + 24, 40);
      c.lineTo(x + 10, 40);
      c.lineTo(x + 10, 28);
    }
    c.stroke();
    grime(c, w, h, 0.6);
  });
  // The wallpaper: a faded green damask above the panelling.
  const damaskTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#26382c';
    c.fillRect(0, 0, w, h);
    const motif = (x: number, y: number) => {
      c.fillStyle = 'rgba(170, 150, 90, 0.22)';
      c.beginPath();
      c.ellipse(x, y, 14, 30, 0, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.ellipse(x - 18, y + 8, 8, 16, 0.6, 0, Math.PI * 2);
      c.ellipse(x + 18, y + 8, 8, 16, -0.6, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = 'rgba(20, 30, 22, 0.5)';
      c.beginPath();
      c.ellipse(x, y, 5, 14, 0, 0, Math.PI * 2);
      c.fill();
    };
    for (const [x, y] of [
      [64, 64],
      [192, 64],
      [0, 192],
      [128, 192],
      [256, 192],
    ])
      motif(x, y);
    // Where the damp got in at the top.
    const grad = c.createLinearGradient(0, 0, 0, 60);
    grad.addColorStop(0, 'rgba(60, 50, 30, 0.35)');
    grad.addColorStop(1, 'rgba(60, 50, 30, 0)');
    c.fillStyle = grad;
    c.fillRect(0, 0, w, 60);
    grime(c, w, h, 0.8);
  });
  const cofferTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#b8ab8c';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#d6caa8';
    c.fillRect(18, 18, w - 36, h - 36);
    c.strokeStyle = 'rgba(120, 100, 60, 0.6)';
    c.lineWidth = 4;
    c.strokeRect(30, 30, w - 60, h - 60);
    c.fillStyle = 'rgba(150, 120, 60, 0.5)';
    c.beginPath();
    c.arc(w / 2, h / 2, 22, 0, Math.PI * 2);
    c.fill();
    grime(c, w, h, 0.7);
    // A water stain in one corner.
    const s = c.createRadialGradient(200, 60, 0, 200, 60, 50);
    s.addColorStop(0, 'rgba(110, 80, 40, 0.35)');
    s.addColorStop(1, 'rgba(110, 80, 40, 0)');
    c.fillStyle = s;
    c.fillRect(140, 0, 116, 120);
  });
  const runnerTex = paint(128, 512, (c, w, h) => {
    c.fillStyle = '#5a1210';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#b08a3a';
    c.fillRect(6, 0, 6, h);
    c.fillRect(w - 12, 0, 6, h);
    c.fillStyle = '#2a0806';
    c.fillRect(16, 0, 3, h);
    c.fillRect(w - 19, 0, 3, h);
    for (let y = 20; y < h; y += 64) {
      c.strokeStyle = 'rgba(176, 138, 58, 0.55)';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(w / 2, y);
      c.lineTo(w / 2 + 22, y + 22);
      c.lineTo(w / 2, y + 44);
      c.lineTo(w / 2 - 22, y + 22);
      c.closePath();
      c.stroke();
    }
    // Worn grey down the middle where the guests walk.
    const wear = c.createLinearGradient(0, 0, w, 0);
    wear.addColorStop(0.2, 'rgba(90, 80, 70, 0)');
    wear.addColorStop(0.5, 'rgba(90, 80, 70, 0.45)');
    wear.addColorStop(0.8, 'rgba(90, 80, 70, 0)');
    c.fillStyle = wear;
    c.fillRect(0, 0, w, h);
    grime(c, w, h, 1.2);
  });

  // ------------------------------------------------------------ the shell
  k.floor(k.textured(hexTex, W / 1.6, D / 1.6, { roughness: 0.55 }));
  // The border, inset from the walls.
  const border = k.textured(borderTex, 1, 1, { roughness: 0.4 });
  for (const [len, x, z, rot] of [
    [W - 1.2, 0, N + 0.55, 0],
    [W - 1.2, 0, S - 0.55, 0],
    [D - 1.2, WW + 0.55, 0, Math.PI / 2],
    [D - 1.2, E - 0.55, 0, Math.PI / 2],
  ] as const) {
    const m = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(len, 0.32).rotateX(-Math.PI / 2)), border);
    m.position.set(x, 0.005, z);
    m.rotation.y = rot;
    m.receiveShadow = true;
    g.add(m);
  }
  k.ceiling(k.textured(cofferTex, W / 2, D / 2, { roughness: 0.8 }));
  k.lid();
  const paper = k.textured(damaskTex, 1, 1, { roughness: 0.9 });
  const wains = { mat: mahogany, trim: darkWood, height: 1.25 };
  const WIN_W = { from: -6.6, to: -2.2, y0: 1.0, y1: 3.7 };
  const WIN_E = { from: 2.2, to: 6.6, y0: 1.0, y1: 3.7 };
  const DOORWAY = { from: -1.1, to: 1.1, y0: 0, y1: 3.1 };
  const LIFT = { from: ELEVATOR_X - 0.7, to: ELEVATOR_X + 0.7, y0: 0, y1: 2.35 };
  k.wall('n', paper, [WIN_W, WIN_E, DOORWAY], wains);
  k.wall('s', paper, [LIFT], wains);
  k.wall('e', paper, [], wains);
  k.wall('w', paper, [], wains);
  // A plaster cornice and a picture rail all round.
  for (const side of ['n', 's', 'e', 'w'] as const) {
    const len = side === 'n' || side === 's' ? W : D;
    const wg = k.onWall(side, 0);
    k.block(wg, plaster, len, 0.28, 0.16, 0, H - 0.28, 0.08);
    k.block(wg, plaster, len, 0.06, 0.24, 0, H - 0.34, 0.12);
    k.block(wg, darkWood, len, 0.05, 0.035, 0, 3.05, 0.018);
  }
  k.window('n', WIN_W.from, WIN_W.to, WIN_W.y0, WIN_W.y1, darkWood, { mullions: 2, view: null });
  k.window('n', WIN_E.from, WIN_E.to, WIN_E.y0, WIN_E.y1, darkWood, { mullions: 2, view: null });
  buildStreetView(k, bag, N - 0.12, WIN_W.from, WIN_E.to, { neon: false, across: OUTLOOKS.hotelLobby }); // the agency across
  // Velvet drapes tied back at each window, and a pelmet.
  const velvet = k.std(0x4a0f14, 0.95);
  for (const win of [WIN_W, WIN_E]) {
    const wg = k.onWall('n', (win.from + win.to) / 2);
    const ww = win.to - win.from;
    k.block(wg, mahogany, ww + 0.7, 0.3, 0.16, 0, win.y1 + 0.12, 0.1);
    for (const s of [-1, 1]) {
      const drape = k.block(wg, velvet, 0.42, win.y1 + 0.1, 0.12, (s * (ww + 0.3)) / 2, 0, 0.16);
      drape.scale.x = 0.42;
      k.rod(wg, brass, 0.03, 0.06, (s * (ww + 0.15)) / 2, 1.3, 0.2); // the tie-back
    }
  }
  // The doorway: a vestibule of revolving doors, brass and glass, the name on the fanlight above.
  {
    const dg = k.onWall('n', 0);
    const vest = k.std(0x161210, 0.6);
    k.block(dg, vest, 2.2, 0.02, 1.6, 0, 3.1, -0.8); // its ceiling
    for (const s of [-1, 1]) k.block(dg, mahogany, 0.08, 3.1, 1.6, s * 1.1, 0, -0.8);
    // The drum: a curved glass shell each side, the four leaves turning slowly while the room is shown.
    const glassMat = bag.track(new THREE.MeshStandardMaterial({ color: 0x9fb0b8, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.25 }));
    for (const s of [-1, 1]) {
      const shell = new THREE.Mesh(bag.track(new THREE.CylinderGeometry(1.0, 1.0, 2.6, 20, 1, true, s > 0 ? 0.35 : Math.PI + 0.35, Math.PI - 0.7)), glassMat);
      shell.position.set(0, 1.3, -0.8);
      dg.add(shell);
    }
    k.rod(dg, brass, 1.02, 0.08, 0, 2.6, -0.8);
    k.rod(dg, brass, 1.02, 0.03, 0, 0, -0.8);
    const leaves = new THREE.Group();
    leaves.position.set(0, 0, -0.8);
    dg.add(leaves);
    k.rod(leaves, brass, 0.05, 2.6, 0, 0, 0);
    for (let i = 0; i < 4; i++) {
      const leaf = new THREE.Group();
      leaf.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;
      leaves.add(leaf);
      k.block(leaf, mahogany, 0.94, 0.12, 0.05, 0.5, 0.05, 0);
      k.block(leaf, mahogany, 0.94, 0.1, 0.05, 0.5, 2.4, 0);
      k.block(leaf, mahogany, 0.06, 2.45, 0.05, 0.96, 0.05, 0);
      const pane = k.block(leaf, glassMat, 0.86, 2.2, 0.015, 0.5, 0.18, 0);
      pane.castShadow = false;
      k.block(leaf, brass, 0.7, 0.05, 0.07, 0.5, 1.05, 0); // push bar
    }
    // The fanlight over it, "RIVERSIDE" in gold leaf, read from the street (so backwards from in here).
    const fan = new THREE.Mesh(
      bag.track(new THREE.PlaneGeometry(2.1, 0.5)),
      bag.track(new THREE.MeshBasicMaterial({ map: bag.track(letters('RIVERSIDE', 512, 128, '#d8b860', 'rgba(20, 24, 30, 0.9)', 'bold 80px Georgia, serif')), fog: false })),
    );
    fan.position.set(0, 3.38, 0.02);
    fan.scale.x = -1;
    dg.add(fan);
    k.block(dg, mahogany, 2.4, 0.1, 0.1, 0, 3.1, 0.05);
    k.block(dg, mahogany, 2.4, 0.08, 0.1, 0, 3.64, 0.05);
    k.every((dt) => (leaves.rotation.y += dt * 0.05)); // the draught turns them a little
  }

  // The doormat inside the doors.
  // One runner that comes in straight from the doors and sweeps round to the desk in a quarter circle.
  {
    const pts: THREE.Vector2[] = [];
    const R0 = 2.0; // the bend's radius, about (R0, -R0)
    for (let z = N + 0.3; z < -R0; z += 0.5) pts.push(new THREE.Vector2(0, z));
    for (let i = 0; i <= 16; i++) {
      const t = (i / 16) * (Math.PI / 2);
      pts.push(new THREE.Vector2(R0 - R0 * Math.cos(t), -R0 + R0 * Math.sin(t)));
    }
    for (let x = R0 + 0.5; x <= DESK_X - 0.1; x += 0.5) pts.push(new THREE.Vector2(x, 0));
    const half = 0.65;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let dist = 0;
    pts.forEach((p, i) => {
      const q = pts[Math.min(i + 1, pts.length - 1)];
      const o = pts[Math.max(i - 1, 0)];
      if (i > 0) dist += p.distanceTo(o);
      const dx = q.x - o.x;
      const dz = q.y - o.y;
      const l = Math.hypot(dx, dz);
      const nx = -dz / l;
      const nz = dx / l;
      pos.push(p.x + nx * half, 0, p.y + nz * half, p.x - nx * half, 0, p.y - nz * half);
      uv.push(0, dist / 1.55, 1, dist / 1.55);
      if (i > 0) idx.push(2 * i - 2, 2 * i, 2 * i - 1, 2 * i - 1, 2 * i, 2 * i + 1);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, j) => (j % 3 === 1 ? 1 : 0)), 3));
    geo.setIndex(idx);
    const run = new THREE.Mesh(bag.track(geo), k.textured(runnerTex, 1, 1, { roughness: 0.95 }));
    run.position.y = 0.008;
    run.receiveShadow = true;
    g.add(run);
  }
  k.block(g, k.std(0x2a2218, 1), 1.9, 0.015, 0.9, 0, 0, N + 0.5); // the doormat, wet
  k.block(g, k.std(0x0e0d0b, 0.15), 1.3, 0.004, 1.6, 0, 0.016, N + 1.6); // wet footprints on the tiles, a dark smear

  // ------------------------------------------------------------ columns: marble bases, plaster shafts, gilt capitals
  for (const [x, z] of COLUMNS) {
    k.block(g, marble, 0.66, 1.25, 0.66, x, 0, z);
    k.block(g, darkMarble, 0.72, 0.12, 0.72, x, 0, z);
    k.block(g, darkWood, 0.68, 0.05, 0.68, x, 1.25, z);
    k.block(g, plaster, 0.52, H - 1.95, 0.52, x, 1.3, z);
    k.block(g, oldBrass, 0.62, 0.08, 0.62, x, H - 0.66, z);
    k.block(g, plaster, 0.72, 0.36, 0.72, x, H - 0.58, z);
    k.block(g, plaster, 0.84, 0.22, 0.84, x, H - 0.22, z);
    k.solidAt(x, z, 0.72, 0.72, H);
  }
  // A brass spittoon and a sand urn by the columns.
  const spit = k.piece(COLUMNS[1][0] - 0.55, COLUMNS[1][1] + 0.45);
  k.rod(spit, oldBrass, 0.15, 0.08, 0, 0, 0, 0.2);
  k.rod(spit, oldBrass, 0.2, 0.12, 0, 0.08, 0, 0.12);
  const urn = k.piece(COLUMNS[0][0] + 0.55, COLUMNS[0][1] - 0.5);
  k.rod(urn, black, 0.14, 0.62, 0, 0, 0, 0.12);
  k.rod(urn, oldBrass, 0.16, 0.06, 0, 0.62, 0);
  k.rod(urn, k.std(0xb8a888, 1), 0.14, 0.01, 0, 0.68, 0);
  k.solidAt(COLUMNS[0][0] + 0.55, COLUMNS[0][1] - 0.5, 0.32, 0.32, 0.7);

  // ------------------------------------------------------------ the front desk (east)
  const deskLen = DESK_Z1 - DESK_Z0;
  const dz = (DESK_Z0 + DESK_Z1) / 2;
  k.block(g, mahogany, 0.6, 1.0, deskLen, DESK_X + 0.3, 0, dz);
  k.block(g, darkMarble, 0.78, 0.05, deskLen + 0.12, DESK_X + 0.32, 1.0, dz); // the green marble top
  k.block(g, oldBrass, 0.04, 0.03, deskLen + 0.12, DESK_X - 0.07, 1.02, dz); // brass nosing
  for (let z = DESK_Z0 + 0.4; z < DESK_Z1 - 0.2; z += 0.8) {
    k.block(g, darkWood, 0.02, 0.64, 0.66, DESK_X - 0.01, 0.2, z);
    k.block(g, mahogany, 0.02, 0.5, 0.52, DESK_X - 0.02, 0.27, z);
  }
  k.block(g, darkMarble, 0.05, 0.16, deskLen, DESK_X - 0.02, 0, dz); // the kick, marble
  // The return to the east wall, a hinged flap to pass through.
  const retLen = E - DESK_X - 0.9;
  k.block(g, mahogany, retLen, 1.0, 0.6, DESK_X + retLen / 2, 0, DESK_Z1 + 0.3);
  k.block(g, darkMarble, retLen + 0.1, 0.05, 0.78, DESK_X + retLen / 2, 1.0, DESK_Z1 + 0.32);
  k.block(g, mahogany, 0.85, 0.05, 0.6, E - 0.45, 1.0, DESK_Z1 + 0.3); // the flap, down
  k.solid(DESK_X - 0.1, DESK_X + 0.65, DESK_Z0 - 0.05, DESK_Z1 + 0.6, 0, 1.1);
  k.solid(DESK_X, E, DESK_Z1, DESK_Z1 + 0.6, 0, 1.1);
  k.solid(DESK_X, E, DESK_Z0 - 0.4, DESK_Z0 - 0.05, 0, 1.1); // the clerk's side is closed at the front end too
  k.block(g, mahogany, E - DESK_X, 1.0, 0.35, (DESK_X + E) / 2, 0, DESK_Z0 - 0.22);
  k.block(g, darkMarble, E - DESK_X + 0.1, 0.05, 0.45, (DESK_X + E) / 2, 1.0, DESK_Z0 - 0.22);

  // On the desk: the register open on its stand, a pen in the inkwell, the bell, the telephone, the lamp, a card.
  const ledgerTex = paint(512, 256, (c, w, h) => {
    c.fillStyle = '#e8dfc6';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#c9bd9c';
    c.fillRect(w / 2 - 3, 0, 6, h);
    c.strokeStyle = 'rgba(80, 100, 140, 0.5)';
    c.lineWidth = 1;
    for (let y = 30; y < h; y += 14) {
      c.beginPath();
      c.moveTo(8, y);
      c.lineTo(w - 8, y);
      c.stroke();
    }
    c.strokeStyle = 'rgba(160, 40, 40, 0.6)';
    for (const x of [60, 196, 316, 450]) {
      c.beginPath();
      c.moveTo(x, 18);
      c.lineTo(x, h - 6);
      c.stroke();
    }
    c.fillStyle = 'rgba(30, 30, 50, 0.75)';
    c.font = 'italic 11px Georgia, serif';
    const names = ['J. Hollis', 'Mr & Mrs Brand', 'C. Okafor', 'R. Dunn', 'Miss I. Vale', 'T. Webb', 'L. Marchetti', 'H. Kessler', 'A. Sorensen'];
    names.forEach((n, i) => {
      const x = i < 6 ? 66 : 322;
      const y = 40 + (i % 6) * 28;
      c.fillText(n, x, y);
      c.fillText(String(101 + ((i * 103) % 412)), x - 52, y);
    });
    c.fillStyle = 'rgba(30, 30, 50, 0.85)';
    c.fillText('305', 270, 40 + 4 * 28);
    // Today's last line, still wet: two names in one hand.
    c.fillText('"cousins" - to see Miss Vale', 330, 40 + 3 * 28 + 14);
  });
  const ledger = k.piece(DESK_X + 0.32, -0.5, Math.PI / 2);
  k.block(ledger, darkWood, 0.5, 0.05, 0.3, 0, 1.05, 0.02, 0).rotation.x = -0.12;
  const pages = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(0.48, 0.3)), k.std(0xffffff, 0.9, 0, { map: bag.track(ledgerTex) }));
  pages.rotation.x = -Math.PI / 2 + 0.12;
  pages.position.set(0, 1.115, 0.02);
  ledger.add(pages);
  k.rod(ledger, black, 0.025, 0.04, 0.32, 1.05, -0.06); // the inkwell
  const pen = k.rod(ledger, black, 0.004, 0.16, 0.32, 1.06, -0.06);
  pen.rotation.z = 0.35;
  pen.castShadow = false;
  const bell = k.piece(DESK_X + 0.15, -1.2);
  k.rod(bell, iron, 0.05, 0.015, 0, 1.025, 0);
  k.sphere(bell, brass, 0.045, 0, 1.05, 0).scale.y = 0.06;
  k.rod(bell, brass, 0.006, 0.02, 0, 1.08, 0);
  const phone = k.piece(DESK_X + 0.45, 1.1);
  k.rod(phone, black, 0.05, 0.02, 0, 1.025, 0);
  k.rod(phone, black, 0.013, 0.26, 0, 1.04, 0);
  k.rod(phone, black, 0.028, 0.05, 0, 1.3, 0, 0.02);
  const earpiece = k.rod(phone, black, 0.016, 0.09, 0.05, 1.2, 0);
  earpiece.rotation.z = 0.15;
  k.block(g, k.std(0xe8dcc0, 0.9), 0.02, 0.12, 0.26, DESK_X - 0.05, 1.03, 2.0).rotation.z = -0.3; // a card, propped
  const cardTex = bag.track(letters('NO VACANCY', 256, 128, '#7a1212', '#e8dcc0', 'bold 34px Georgia, serif'));
  k.plane(g, k.std(0xffffff, 0.9, 0, { map: cardTex }), 0.26, 0.12, DESK_X + 0.02, 1.11, 2.0, -Math.PI / 2).rotation.x = 0.3;
  // The banker's lamp: green glass shade, a pool of light on the register.
  const lamp = k.piece(DESK_X + 0.42, -0.05);
  k.rod(lamp, brass, 0.06, 0.02, 0, 1.025, 0);
  k.rod(lamp, brass, 0.008, 0.3, 0, 1.04, 0);
  const shadeMat = k.std(0x1a5a30, 0.25, 0.1, { emissive: 0x1a7a3a, emissiveIntensity: 0.8 });
  const shade = new THREE.Mesh(bag.track(new THREE.CylinderGeometry(0.03, 0.09, 0.08, 16, 1, true, 0, Math.PI)), shadeMat);
  shade.rotation.set(0, Math.PI / 2, Math.PI / 2);
  shade.position.set(0, 1.33, 0);
  lamp.add(shade);
  const deskLight = k.addLight(new THREE.PointLight(0xffd890, 4.5, 4.5, 1.6), DESK_X + 0.2, 1.28, -0.1);
  // Behind the desk: the key rack (five floors, ten rooms each), the clock, the switchboard, the mail pigeonholes.
  const rackTex = paint(512, 256, (c, w, h) => {
    c.fillStyle = '#2a140a';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#d8c28a';
    c.font = 'bold 13px Georgia, serif';
    c.textAlign = 'center';
    for (let f = 0; f < 5; f++)
      for (let r = 0; r < 10; r++) {
        const x = 26 + r * 49;
        const y = 34 + f * 48;
        c.fillText(String((5 - f) * 100 + r + 1), x, y - 14);
        c.fillStyle = '#c8a050';
        c.beginPath();
        c.arc(x, y - 6, 3, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#d8c28a';
      }
    grime(c, w, h, 0.5);
  });
  const rack = k.onWall('e', 0);
  k.block(rack, darkWood, 3.0, 1.45, 0.06, 0, 1.25, 0.03);
  k.plane(rack, k.std(0xffffff, 0.7, 0, { map: bag.track(rackTex) }), 2.9, 1.4, 0, 1.97, 0.065);
  k.block(rack, mahogany, 3.1, 0.1, 0.12, 0, 2.7, 0.06);
  // The keys on their hooks: brass fobs, one instanced mesh. 305's hook is empty, and a few others.
  const keyGeo = bag.track(new THREE.BoxGeometry(0.03, 0.09, 0.012));
  const keys = new THREE.InstancedMesh(keyGeo, brass, 50);
  const m4 = new THREE.Matrix4();
  let n = 0;
  for (let f = 0; f < 5; f++)
    for (let r = 0; r < 10; r++) {
      const room = (5 - f) * 100 + r + 1;
      if (room === 305 || room === 412 || room === 207 || room === 109) continue;
      const lx = -1.45 + (26 + r * 49) * (2.9 / 512);
      const ly = 1.97 + 0.7 - (34 + f * 48) * (1.4 / 256) - 0.04;
      m4.makeRotationZ((Math.random() - 0.5) * 0.15).setPosition(lx, ly, 0.08);
      keys.setMatrixAt(n++, m4);
    }
  keys.count = n;
  keys.castShadow = false;
  rack.add(keys);
  // The clock over the rack.
  const clockTex = paint(256, 256, (c, w) => {
    c.fillStyle = '#ece2c8';
    c.beginPath();
    c.arc(w / 2, w / 2, w / 2 - 4, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#1a1a1a';
    c.font = 'bold 22px Georgia, serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const roman = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
    roman.forEach((s, i) => {
      const a = (i * Math.PI) / 6;
      c.fillText(s, w / 2 + Math.sin(a) * 96, w / 2 - Math.cos(a) * 96);
    });
    c.font = 'italic 12px Georgia, serif';
    c.fillText('Riverside', w / 2, w / 2 + 40);
  });
  const clock = k.onWall('e', 0);
  k.rod(clock, darkWood, 0.3, 0.06, 0, 3.3, 0.03).rotation.x = Math.PI / 2;
  const face = new THREE.Mesh(bag.track(new THREE.CircleGeometry(0.26, 32)), k.std(0xffffff, 0.6, 0, { map: bag.track(clockTex) }));
  face.position.set(0, 3.33, 0.065);
  clock.add(face);
  const hand = (len: number, wd: number) => {
    const p = new THREE.Group();
    p.position.set(0, 3.33, 0.075);
    const m = new THREE.Mesh(k.unit, black);
    m.scale.set(wd, len, 0.004);
    m.position.y = len / 2 - 0.02;
    p.add(m);
    clock.add(p);
    return p;
  };
  const hourHand = hand(0.13, 0.018);
  const minHand = hand(0.2, 0.012);
  const secHand = hand(0.22, 0.004);
  // The switchboard: a cord board with a jack for every room; 305's lamp lit.
  const sb = k.piece(E - 0.32, 2.2, -Math.PI / 2);
  k.block(sb, oak, 0.75, 0.8, 0.4, 0, 0, 0);
  k.block(sb, oak, 0.75, 0.75, 0.12, 0, 0.8, -0.14);
  k.block(sb, black, 0.66, 0.62, 0.02, 0, 0.88, -0.07);
  const jackMat = k.std(0xb8a070, 0.4, 0.7);
  const jacks = new THREE.InstancedMesh(bag.track(new THREE.CylinderGeometry(0.008, 0.008, 0.01, 6)), jackMat, 60);
  for (let i = 0; i < 60; i++) {
    m4.makeRotationX(Math.PI / 2).setPosition(-0.28 + (i % 10) * 0.062, 0.95 + Math.floor(i / 10) * 0.085, -0.055);
    jacks.setMatrixAt(i, m4);
  }
  jacks.castShadow = false;
  sb.add(jacks);
  const switchLamp = k.std(0x3a0a06, 0.4, 0, { emissive: 0xff3a1a, emissiveIntensity: 2.2 });
  const lit = k.sphere(sb, switchLamp, 0.012, -0.28 + 4 * 0.062, 0.95 + 2 * 0.085 + 0.035, -0.05);
  lit.castShadow = false;
  // Cords, a couple plugged in, hanging in loops.
  for (const [x, y] of [
    [-0.15, 1.12],
    [0.1, 0.98],
  ])
    k.rod(sb, black, 0.005, 0.35, x, y - 0.35, -0.04).castShadow = false;
  k.solidAt(E - 0.32, 2.2, 0.4, 0.75, 1.6, true);
  // The clerk's stool.
  const stool = k.piece(DESK_X + 1.3, 1.2);
  k.rod(stool, leather, 0.17, 0.06, 0, 0.72, 0);
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ])
    k.rod(stool, darkWood, 0.015, 0.72, sx * 0.1, 0, sz * 0.1);
  // A door to the manager's office at the front end of the east wall.
  k.door('e', -4.6, mahogany, darkWood, 'PRIVATE');
  // The guest sign by the desk.
  const rules = bag.track(letters('GUESTS WILL PLEASE\nLEAVE VALUABLES\nAT THE DESK\n—\nTHE MANAGEMENT IS NOT\nRESPONSIBLE', 256, 320, '#2a1a0a', '#d8cca8', 'bold 20px Georgia, serif'));
  const rg = k.onWall('e', -2.75);
  k.block(rg, darkWood, 0.52, 0.66, 0.03, 0, 1.55, 0.015);
  k.plane(rg, k.std(0xffffff, 0.85, 0, { map: rules }), 0.46, 0.6, 0, 1.88, 0.035);

  // ------------------------------------------------------------ the elevator (back wall) and the mail chute
  let elevatorNeedle: THREE.Object3D | null = null;
  {
    const eg = k.onWall('s', ELEVATOR_X);
    // The car beyond the gate: brass-panelled, a bulb, the operator's stool.
    const car = k.std(0x6a4a24, 0.5, 0.4);
    k.block(eg, car, 1.4, 2.5, 0.02, 0, 0, -1.5);
    for (const s of [-1, 1]) k.block(eg, car, 0.02, 2.5, 1.5, s * 0.7, 0, -0.75);
    k.block(eg, k.std(0x2a1e14, 0.7), 1.4, 0.02, 1.5, 0, 2.45, -0.75);
    k.block(eg, k.std(0x1a1410, 0.9), 1.4, 0.01, 1.5, 0, 0, -0.75);
    const carGlow = bag.track(new THREE.MeshBasicMaterial({ color: 0xffe0a0 }));
    const cb = new THREE.Mesh(k.ball, carGlow);
    cb.scale.setScalar(0.09);
    cb.position.set(0, 2.36, -0.75);
    eg.add(cb);
    k.rod(eg, leather, 0.13, 0.05, -0.45, 0.62, -1.2);
    k.rod(eg, iron, 0.015, 0.62, -0.45, 0, -1.2);
    k.block(eg, brass, 0.12, 0.3, 0.04, 0.55, 1.1, -1.45); // the control wheel's housing
    k.rod(eg, brass, 0.1, 0.02, 0.55, 1.25, -1.42).rotation.x = Math.PI / 2;
    // The surround: brass architrave, the gate (a scissor lattice, half open), the dial over the top.
    k.block(eg, oldBrass, 1.75, 0.18, 0.08, 0, 2.35, 0.04);
    for (const s of [-1, 1]) k.block(eg, oldBrass, 0.18, 2.35, 0.08, s * 0.79, 0, 0.04);
    const gate = new THREE.Group();
    gate.position.set(0, 0, 0.03);
    eg.add(gate);
    k.block(gate, brass, 1.4, 0.04, 0.03, 0, 2.25, 0);
    k.block(gate, brass, 1.4, 0.04, 0.03, 0, 0.04, 0);
    const bars = 9;
    for (let i = 0; i < bars; i++) {
      const x = -0.68 + (i / (bars - 1)) * 0.9; // folded towards the left
      k.block(gate, brass, 0.02, 2.2, 0.03, x, 0.06, 0);
      if (i < bars - 1) {
        const step = 0.9 / (bars - 1);
        for (let j = 0; j < 4; j++) {
          const d1 = k.block(gate, brass, 0.012, Math.hypot(step, 0.55), 0.015, x + step / 2, 0.06 + j * 0.55, 0.01);
          d1.position.y = 0.06 + j * 0.55 + 0.275;
          d1.rotation.z = (j % 2 ? 1 : -1) * Math.atan2(step, 0.55);
        }
      }
    }
    const dialTex = paint(256, 128, (c, w, h) => {
      c.fillStyle = '#1a140c';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#d8c28a';
      c.beginPath();
      c.arc(w / 2, h - 6, h - 16, Math.PI, 0);
      c.fill();
      c.fillStyle = '#1a140c';
      c.font = 'bold 18px Georgia, serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      ['L', '2', '3', '4', '5'].forEach((s, i) => {
        const a = Math.PI + (i / 4) * Math.PI;
        c.fillText(s, w / 2 + Math.cos(a) * (h - 34), h - 6 + Math.sin(a) * (h - 34));
      });
    });
    k.block(eg, oldBrass, 0.62, 0.36, 0.05, 0, 2.55, 0.03);
    k.plane(eg, k.std(0xffffff, 0.5, 0.2, { map: bag.track(dialTex) }), 0.56, 0.28, 0, 2.72, 0.06);
    const needle = new THREE.Group();
    needle.position.set(0, 2.6, 0.065);
    const nm = new THREE.Mesh(k.unit, black);
    nm.scale.set(0.008, 0.2, 0.004);
    nm.position.y = 0.1;
    needle.add(nm);
    eg.add(needle);
    needle.rotation.z = Math.PI / 2; // at L
    // The call button.
    k.block(eg, oldBrass, 0.08, 0.16, 0.03, 0.98, 1.25, 0.015);
    k.sphere(eg, k.std(0xe8dcc0, 0.4, 0, { emissive: 0xffb060, emissiveIntensity: 0.6 }), 0.018, 0.98, 1.33, 0.035);
    // A brass sign.
    const lift = bag.track(letters('ELEVATOR', 256, 64, '#d8c28a', '#1a140c', 'bold 34px Georgia, serif'));
    k.plane(eg, k.std(0xffffff, 0.4, 0.3, { map: lift }), 0.6, 0.15, 0, 3.05, 0.02);
    elevatorNeedle = needle;
    k.keep(needle); // it turns when the car moves
  }
  // The mail chute: a glass-fronted brass channel down the wall from the floors above to a box at hand height.
  {
    const mg = k.onWall('s', 0.4);
    k.block(mg, oldBrass, 0.4, 0.55, 0.16, 0, 0.9, 0.08);
    k.block(mg, brass, 0.26, 0.03, 0.02, 0, 1.3, 0.165); // the slot
    const mailTex = bag.track(letters('U.S.\nMAIL', 128, 128, '#1a140c', null, 'bold 34px Georgia, serif'));
    k.plane(mg, k.std(0xffffff, 0.5, 0.5, { map: mailTex, transparent: true }), 0.22, 0.22, 0, 1.1, 0.165);
    k.block(mg, oldBrass, 0.14, H - 1.45, 0.08, 0, 1.45, 0.04);
    k.block(mg, k.std(0x8ea0a8, 0.1, 0.1, { transparent: true, opacity: 0.4 }), 0.1, H - 1.45, 0.01, 0, 1.45, 0.085);
    // A letter caught halfway down.
    k.block(mg, paperWhite, 0.08, 0.13, 0.005, 0, 2.6, 0.06).rotation.z = 0.2;
  }

  // ------------------------------------------------------------ the stairs (west, at the back), going up
  {
    const steps = 22;
    const rise = H / steps;
    const run = 0.27;
    const z0 = S - 0.3 - steps * run;
    const sx0 = WW + 0.05;
    const sw = 1.25;
    for (let i = 0; i < steps; i++) {
      const z = z0 + i * run;
      k.block(g, oak, sw, rise * (i + 1), run, sx0 + sw / 2, 0, z + run / 2);
      k.block(g, k.std(0x4a1010, 0.95), sw - 0.3, 0.01, run, sx0 + sw / 2, rise * (i + 1), z + run / 2); // a stair carpet
      k.rod(g, brass, 0.008, sw - 0.3, sx0 + sw / 2, rise * (i + 1) + 0.01, z + 0.02).rotation.z = Math.PI / 2; // stair rods
    }
    // The stringer and banister on the open side, balusters every step, a newel post with a brass ball.
    const sxIn = sx0 + sw + 0.03;
    const len = Math.hypot(steps * run, H);
    const slope = Math.atan2(H, steps * run);
    const str = k.block(g, mahogany, 0.08, 0.3, len, sxIn, 0, z0 + (steps * run) / 2);
    str.position.y = H / 2 - 0.1;
    str.rotation.x = -slope;
    const hr = k.block(g, mahogany, 0.08, 0.07, len, sxIn, 0, z0 + (steps * run) / 2);
    hr.position.y = H / 2 + 0.85;
    hr.rotation.x = -slope;
    for (let i = 0; i < steps; i += 1) {
      const z = z0 + i * run + run / 2;
      k.rod(g, darkWood, 0.016, 0.9, sxIn, rise * (i + 1), z);
    }
    k.block(g, mahogany, 0.18, 1.15, 0.18, sxIn, 0, z0 - 0.1);
    k.sphere(g, brass, 0.08, sxIn, 1.23, z0 - 0.1);
    k.solid(WW, sxIn + 0.1, z0 - 0.2, S, 0, H);
    // A stand with a brass sign: "STAIRS · ALL FLOORS".
    const st = bag.track(letters('STAIRS\nALL FLOORS', 256, 128, '#d8c28a', '#1a140c', 'bold 30px Georgia, serif'));
    const sg = k.piece(sxIn + 0.45, z0 - 0.35, Math.PI);
    k.rod(sg, brass, 0.012, 1.1, 0, 0, 0);
    k.rod(sg, brass, 0.12, 0.03, 0, 0, 0);
    k.plane(sg, k.std(0xffffff, 0.5, 0.3, { map: st }), 0.36, 0.18, 0, 1.15, 0.01, Math.PI);
  }

  // ------------------------------------------------------------ the lounge (west): armchairs, sofa, tables, palms
  const armchair = (x: number, z: number, rot: number, mat: THREE.Material) => {
    const a = k.piece(x, z, rot);
    k.block(a, mat, 0.78, 0.42, 0.78, 0, 0.08, 0);
    k.block(a, mat, 0.78, 0.55, 0.2, 0, 0.45, -0.3); // back
    for (const s of [-1, 1]) k.block(a, mat, 0.16, 0.25, 0.78, s * 0.33, 0.45, 0); // arms
    k.block(a, k.std(0x6a3a22, 0.6), 0.6, 0.1, 0.55, 0, 0.5, 0.05); // the cushion, worn paler
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      k.rod(a, darkWood, 0.025, 0.08, sx * 0.33, 0, sz * 0.33);
    // Brass studs along the arms' fronts.
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) k.sphere(a, brass, 0.008, s * 0.33, 0.5 + i * 0.05, 0.395).castShadow = false;
    k.solidAt(x, z, 0.8, 0.8, 1.0);
  };
  armchair(-5.9, -3.6, Math.PI / 2 - 0.35, leather);
  armchair(-3.7, -3.6, -Math.PI / 2 + 0.35, leather);
  armchair(-4.8, -2.4, Math.PI, greenLeather);
  // The chesterfield under the window.
  {
    const sofa = k.piece(-4.8, N + 0.75);
    k.block(sofa, leather, 2.1, 0.42, 0.8, 0, 0.06, 0);
    k.block(sofa, leather, 2.1, 0.5, 0.22, 0, 0.42, -0.29);
    for (const s of [-1, 1]) k.block(sofa, leather, 0.2, 0.32, 0.8, s * 0.95, 0.42, 0);
    for (let i = 0; i < 3; i++) k.block(sofa, k.std(0x5a2a18, 0.55), 0.6, 0.1, 0.55, -0.66 + i * 0.66, 0.48, 0.05);
    // Buttoned: a grid of studs on the back.
    for (let i = 0; i < 9; i++) for (let j = 0; j < 2; j++) k.sphere(sofa, darkWood, 0.012, -0.9 + i * 0.225, 0.62 + j * 0.16, -0.175).castShadow = false;
    k.solidAt(-4.8, N + 0.75, 2.2, 0.85, 0.95);
    // A folded newspaper on the arm.
    k.block(sofa, paperWhite, 0.3, 0.02, 0.22, 0.95, 0.75, 0.1).rotation.y = 0.2;
  }
  // The low table: an ashtray, the newspaper, a cup gone cold.
  {
    const lt = k.piece(-4.8, -3.75);
    k.block(lt, mahogany, 1.0, 0.04, 0.6, 0, 0.42, 0);
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      k.rod(lt, darkWood, 0.025, 0.42, sx * 0.44, 0, sz * 0.25);
    k.rod(lt, k.std(0x8a8a88, 0.2, 0.6), 0.08, 0.03, -0.25, 0.46, 0.05);
    for (let i = 0; i < 3; i++) k.rod(lt, k.std(0xd8d0c0, 0.9), 0.004, 0.06, -0.25 + i * 0.02, 0.49, 0.05).rotation.z = 1.3; // stubs
    const newsTex = paint(256, 320, (c, w, h) => {
      c.fillStyle = '#ddd6c2';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#1a1a1a';
      c.font = 'bold 26px Georgia, serif';
      c.textAlign = 'center';
      c.fillText('THE HERALD', w / 2, 34);
      c.font = 'bold 17px Georgia, serif';
      c.fillText('DOCK STRIKE ENDS', w / 2, 66);
      c.fillText('AT DAWN AGAIN', w / 2, 86);
      for (let y = 104; y < h - 10; y += 8) {
        c.fillStyle = 'rgba(30, 30, 30, 0.45)';
        c.fillRect(14, y, w / 2 - 22, 3);
        c.fillRect(w / 2 + 8, y, w / 2 - 22, 3);
      }
    });
    k.plane(lt, k.std(0xffffff, 0.9, 0, { map: bag.track(newsTex) }), 0.32, 0.4, 0.2, 0.465, 0, 0).rotation.set(-Math.PI / 2, 0, 0.3);
    k.rod(lt, cream, 0.04, 0.06, 0.0, 0.46, -0.16);
    k.rod(lt, cream, 0.07, 0.008, 0.0, 0.46, -0.16);
    k.solidAt(-4.8, -3.75, 1.0, 0.6, 0.5);
  }
  // The tea table, where she sits: marble top, two chairs, her cup, her cigarette case.
  const chair = (x: number, z: number, rot: number) => {
    const c = k.piece(x, z, rot);
    k.block(c, darkWood, 0.44, 0.04, 0.42, 0, 0.44, 0);
    k.block(c, k.std(0x3a1414, 0.8), 0.38, 0.03, 0.36, 0, 0.48, 0);
    k.block(c, darkWood, 0.42, 0.5, 0.04, 0, 0.46, -0.2);
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      k.rod(c, darkWood, 0.016, 0.44, sx * 0.18, 0, sz * 0.17);
  };
  {
    const tt = k.piece(TEA.x, TEA.z);
    k.rod(tt, marble, 0.36, 0.035, 0, 0.72, 0);
    k.rod(tt, iron, 0.03, 0.72, 0, 0, 0);
    k.rod(tt, iron, 0.2, 0.03, 0, 0, 0);
    k.rod(tt, cream, 0.04, 0.06, 0.08, 0.755, 0.18);
    k.rod(tt, cream, 0.065, 0.008, 0.08, 0.755, 0.18);
    k.rod(tt, k.std(0x2a1a0c, 0.3), 0.034, 0.005, 0.08, 0.81, 0.18); // tea, cold
    k.block(tt, k.std(0xb8b8b8, 0.2, 0.8), 0.08, 0.012, 0.05, -0.12, 0.755, 0.15); // the cigarette case
    k.rod(tt, k.std(0x8a8a88, 0.2, 0.6), 0.05, 0.02, -0.1, 0.755, 0.0); // ashtray
    k.solidAt(TEA.x, TEA.z, 0.7, 0.7, 0.8);
    chair(TEA.x, TEA.z + 0.62, Math.PI);
    chair(TEA.x, TEA.z - 0.62, 0);
  }
  // The writing desk against the back wall, hotel paper and a lamp; the salesman's chair.
  {
    const wd = k.piece(WRITING.x, WRITING.z, Math.PI);
    k.block(wd, mahogany, 1.1, 0.04, 0.55, 0, 0.74, 0);
    k.block(wd, mahogany, 1.1, 0.45, 0.12, 0, 0.78, -0.22); // the pigeonhole back
    for (let i = 0; i < 5; i++) k.block(wd, darkWood, 0.015, 0.4, 0.1, -0.5 + i * 0.25, 0.8, -0.2);
    for (const sx of [-1, 1]) k.block(wd, mahogany, 0.04, 0.74, 0.5, sx * 0.52, 0, 0);
    k.block(wd, paperWhite, 0.21, 0.003, 0.28, 0.05, 0.78, 0.05).rotation.y = 0.15; // the letter he's writing
    k.block(wd, k.std(0xe0d4b8, 0.9), 0.18, 0.04, 0.24, -0.35, 0.78, 0.0); // a stack of hotel paper
    k.solidAt(WRITING.x, WRITING.z, 1.1, 0.55, 0.9, true);
    chair(WRITING.x, WRITING.z - 0.62, 0);
  }
  // The telephone booth: a wooden box with a folding glass door, a bulb inside, the phone on its wall.
  {
    const pb = k.piece(BOOTH.x, BOOTH.z, Math.PI);
    k.block(pb, mahogany, 1.0, 2.3, 0.05, 0, 0, -0.48); // back (against the wall)
    for (const s of [-1, 1]) k.block(pb, mahogany, 0.05, 2.3, 1.0, s * 0.5, 0, 0);
    k.block(pb, mahogany, 1.06, 0.1, 1.06, 0, 2.3, 0);
    const doorGlass = k.std(0x8ea0a8, 0.1, 0.1, { transparent: true, opacity: 0.35 });
    for (const s of [-1, 1]) {
      const leaf = k.piece(s * 0.24, 0.48, s * 0.4, pb);
      k.block(leaf, mahogany, 0.46, 0.3, 0.04, 0, 0, 0);
      k.block(leaf, doorGlass, 0.38, 1.6, 0.02, 0, 0.35, 0).castShadow = false;
      k.block(leaf, mahogany, 0.46, 0.1, 0.04, 0, 1.95, 0);
      for (const e of [-1, 1]) k.block(leaf, mahogany, 0.04, 1.75, 0.04, e * 0.21, 0.3, 0);
    }
    const sign = bag.track(letters('TELEPHONE', 256, 64, '#d8c28a', '#1a140c', 'bold 36px Georgia, serif'));
    k.plane(pb, k.std(0xffffff, 0.4, 0.2, { map: sign, emissive: 0x3a2a10, emissiveMap: sign }), 0.8, 0.18, 0, 2.2, 0.535);
    k.block(pb, black, 0.2, 0.3, 0.12, 0, 1.3, -0.4); // the phone box on the wall
    k.rod(pb, black, 0.02, 0.15, 0.13, 1.35, -0.36);
    k.block(pb, k.std(0x3a1414, 0.8), 0.4, 0.05, 0.3, 0, 0.45, -0.25); // the little seat
    const directory = bag.track(letters('CITY\nDIRECTORY', 128, 160, '#e8dcc0', '#5a1410', 'bold 20px Georgia, serif'));
    k.plane(pb, k.std(0xffffff, 0.8, 0, { map: directory }), 0.16, 0.2, -0.3, 1.0, -0.43);
    k.solidAt(BOOTH.x, BOOTH.z, 1.05, 1.05, 2.4, true);
  }
  const boothLight = k.addLight(new THREE.PointLight(0xffd8a0, 2.2, 3, 1.8), BOOTH.x, 2.1, BOOTH.z);
  // Potted palms in brass planters: a fan of fronds each.
  const palm = (x: number, z: number) => {
    const p = k.piece(x, z, Math.random() * Math.PI);
    k.rod(p, oldBrass, 0.26, 0.5, 0, 0, 0, 0.3);
    k.rod(p, k.std(0x1a120a, 1), 0.27, 0.02, 0, 0.5, 0);
    k.rod(p, k.std(0x3a2a14, 0.9), 0.03, 0.8, 0, 0.5, 0);
    const frond = bag.track(new THREE.PlaneGeometry(0.22, 0.9).translate(0, 0.45, 0));
    for (let i = 0; i < 9; i++) {
      const f = new THREE.Mesh(frond, palmGreen);
      f.position.set(0, 1.25, 0);
      f.rotation.set(0.6 + Math.random() * 0.5, (i / 9) * Math.PI * 2, 0, 'YXZ');
      f.castShadow = true;
      p.add(f);
    }
    k.solidAt(x, z, 0.6, 0.6, 1.0);
  };
  palm(WW + 0.5, N + 0.5);
  palm(-2.3, S - 0.55);
  palm(E - 0.6, N + 0.6);
  // The baby grand by the doors, its lid up toward the room; the bench, and the man on it, are not to be walked through.
  {
    const hy = hyProps(k, bag, 'hotel', { piano: [1.48, 1.56, 1.0] });
    hy.prop('piano', HOTEL_PIANO.x, HOTEL_PIANO.z, 0);
    k.solidAt(HOTEL_PIANO.x, HOTEL_PIANO.z + BENCH.z, 0.85, 0.75, 1.3);
    void hy.load();
  }
  // The floor lamp by the armchairs, a fringed shade.
  {
    const fl = k.piece(-6.9, -2.6);
    k.rod(fl, oldBrass, 0.16, 0.03, 0, 0, 0);
    k.rod(fl, oldBrass, 0.015, 1.55, 0, 0, 0);
    k.rod(fl, k.std(0xc8a070, 0.9, 0, { emissive: 0xffb060, emissiveIntensity: 0.55, side: THREE.DoubleSide }), 0.24, 0.28, 0, 1.45, 0, 0.14);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      k.block(fl, k.std(0x6a4a20, 0.9), 0.01, 0.06, 0.004, Math.cos(a) * 0.235, 1.39, Math.sin(a) * 0.235).rotation.y = -a;
    }
    k.solidAt(-6.9, -2.6, 0.35, 0.35, 1.8);
  }
  const floorLight = k.addLight(new THREE.PointLight(0xffc070, 3.2, 5, 1.6), -6.9, 1.5, -2.6);
  // Radiators under the windows, cast iron, ribbed.
  for (const win of [WIN_W, WIN_E]) {
    const rg2 = k.onWall('n', (win.from + win.to) / 2, 0.12);
    for (let i = 0; i < 16; i++) k.block(rg2, k.std(0x5a564e, 0.6, 0.4), 0.07, 0.72, 0.16, -0.68 + i * 0.09, 0.12, 0);
    k.block(rg2, k.std(0x5a564e, 0.6, 0.4), 1.5, 0.04, 0.12, 0, 0.1, 0);
  }
  // A luggage cart by the door, brass, with a guest's cases on it.
  {
    const lc = k.piece(3.5, N + 1.4, 0.3);
    k.block(lc, k.std(0x5a0f10, 0.9), 0.65, 0.05, 1.1, 0, 0.2, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.rod(lc, brass, 0.015, 1.5, sx * 0.3, 0.2, sz * 0.52);
    k.rod(lc, brass, 0.015, 1.05, 0, 1.7, -0.52).rotation.x = Math.PI / 2;
    const top = k.rod(lc, brass, 0.015, 0.62, 0, 1.7, -0.52);
    top.rotation.z = Math.PI / 2;
    top.position.set(0, 1.7, -0.52);
    const top2 = k.rod(lc, brass, 0.015, 0.62, 0, 1.7, 0.52);
    top2.rotation.z = Math.PI / 2;
    top2.position.set(0, 1.7, 0.52);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const wh = k.rod(lc, black, 0.07, 0.04, sx * 0.3, 0.07, sz * 0.45);
      wh.rotation.z = Math.PI / 2;
      wh.position.set(sx * 0.3, 0.08, sz * 0.45);
    }
    k.block(lc, k.std(0x5a3a1e, 0.7), 0.55, 0.38, 0.75, 0, 0.25, -0.1); // a trunk
    k.block(lc, brass, 0.56, 0.04, 0.05, 0, 0.45, -0.1);
    k.block(lc, k.std(0x2a3a4a, 0.7), 0.45, 0.32, 0.18, 0, 0.63, 0.0); // a valise
    k.block(lc, k.std(0x6a1a1a, 0.6), 0.3, 0.22, 0.2, 0.05, 0.95, -0.05); // a hatbox, round really
    k.solidAt(3.5, N + 1.4, 0.75, 1.2, 1.8);
  }
  // A painting of a riverboat over the sofa, and the founder by the stairs.
  const boatTex = paint(512, 320, (c, w, h) => {
    const sky = c.createLinearGradient(0, 0, 0, h * 0.6);
    sky.addColorStop(0, '#3a2a3a');
    sky.addColorStop(1, '#c87a4a');
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h * 0.6);
    c.fillStyle = '#2a3a40';
    c.fillRect(0, h * 0.6, w, h * 0.4);
    c.fillStyle = 'rgba(230, 150, 90, 0.4)';
    for (let y = h * 0.62; y < h; y += 6) c.fillRect(w * 0.3 + Math.random() * 40, y, 80 + Math.random() * 60, 2);
    c.fillStyle = '#1a1414';
    c.fillRect(120, 150, 260, 40);
    c.fillRect(150, 120, 200, 30);
    c.fillRect(190, 96, 120, 24);
    c.fillRect(230, 40, 14, 60);
    c.fillRect(262, 40, 14, 60);
    c.beginPath();
    c.arc(330, 170, 34, Math.PI, 0);
    c.fill();
    c.fillStyle = '#f0c070';
    for (let x = 160; x < 340; x += 18) c.fillRect(x, 130, 6, 6);
    grime(c, w, h, 0.9);
  });
  {
    const pg = k.onWall('w', -4.8);
    k.block(pg, k.std(0x8a6a2a, 0.4, 0.6), 1.7, 1.15, 0.06, 0, 1.75, 0.03);
    k.plane(pg, k.std(0xffffff, 0.8, 0, { map: bag.track(boatTex) }), 1.5, 0.95, 0, 2.33, 0.065);
  }
  const founderTex = paint(256, 320, (c, w, h) => {
    c.fillStyle = '#2a2018';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#c8a888';
    c.beginPath();
    c.ellipse(w / 2, 120, 50, 64, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#1a1210';
    c.fillRect(w / 2 - 90, 200, 180, 140);
    c.fillStyle = '#e8e0d0';
    c.fillRect(w / 2 - 14, 196, 28, 50);
    c.fillStyle = '#d8d0c0';
    c.fillRect(w / 2 - 44, 138, 88, 22); // the moustache, white
    c.fillStyle = '#3a2a1a';
    c.fillRect(w / 2 - 52, 58, 104, 26);
    grime(c, w, h, 1.2);
  });
  {
    const fg = k.onWall('s', 2.4);
    k.block(fg, k.std(0x8a6a2a, 0.4, 0.6), 0.75, 0.95, 0.06, 0, 1.7, 0.03);
    k.plane(fg, k.std(0xffffff, 0.8, 0, { map: bag.track(founderTex) }), 0.62, 0.8, 0, 2.17, 0.065);
    const plate = bag.track(letters('AMBROSE KELL\nPROPRIETOR 1911', 256, 64, '#1a140c', '#c8a860', 'bold 20px Georgia, serif'));
    k.plane(fg, k.std(0xffffff, 0.4, 0.5, { map: plate }), 0.4, 0.1, 0, 1.6, 0.065);
  }
  // The rates, in gilt on a board by the door.
  {
    const rg3 = k.onWall('n', 1.7, 0);
    const rates = bag.track(letters('THE RIVERSIDE\n—\nROOMS  $2\nWITH BATH  $3\nWEEKLY RATES', 256, 320, '#d8b860', '#14100c', 'bold 24px Georgia, serif'));
    k.block(rg3, darkWood, 0.5, 0.64, 0.03, 0, 1.45, 0.015);
    k.plane(rg3, k.std(0xffffff, 0.6, 0, { map: rates }), 0.45, 0.58, 0, 1.77, 0.035);
  }
  // A fire bucket on its hook and a cigarette machine by the elevator.
  {
    const fb = k.onWall('s', 3.6);
    k.rod(fb, k.std(0x9a1a14, 0.5, 0.3), 0.13, 0.3, 0, 0.8, 0.15, 0.1);
    k.block(fb, iron, 0.04, 0.06, 0.06, 0, 1.12, 0.05);
    const fire = bag.track(letters('FIRE', 128, 48, '#e8dcc0', null, 'bold 30px Georgia, serif'));
    k.plane(fb, k.std(0xffffff, 0.6, 0, { map: fire, transparent: true }), 0.2, 0.08, 0, 0.98, 0.255);
    const cm = k.piece(1.6, S - 0.35, Math.PI);
    k.block(cm, k.std(0x2a3a2a, 0.4, 0.3), 0.66, 1.5, 0.4, 0, 0, 0);
    k.block(cm, k.std(0xe8dcc0, 0.4, 0, { emissive: 0x6a5a30, emissiveIntensity: 0.5 }), 0.52, 0.42, 0.02, 0, 0.9, 0.205);
    for (let i = 0; i < 6; i++) k.block(cm, k.std(0xc8ccd0, 0.18, 0.9), 0.06, 0.05, 0.04, -0.21 + i * 0.085, 0.6, 0.215);
    k.solidAt(1.6, S - 0.35, 0.66, 0.4, 1.55);
  }

  // ------------------------------------------------------------ light: two chandeliers (shootable), the fan, the fill
  const chandeliers: ShootableLight[] = [];
  const bowlMat = k.std(0xf0e0b8, 0.35, 0, { emissive: 0xffc070, emissiveIntensity: 0.55, side: THREE.DoubleSide });
  for (const [cx, cz] of [
    [-2.2, -1.4],
    [2.0, 1.4],
  ]) {
    const l = k.bulb(cx, cz, 1.1, 0xffc888, 6, 4.5, false);
    l.light.distance = 12;
    // The alabaster bowl round the bulb, hung on three brass chains from a ceiling rose.
    const bowl = new THREE.Mesh(bag.track(new THREE.SphereGeometry(0.36, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2.6)), bowlMat);
    bowl.position.set(cx, H - 1.08, cz);
    g.add(bowl);
    l.glows.push(bowl);
    k.rod(g, oldBrass, 0.37, 0.04, cx, H - 1.12, cz).castShadow = false;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const ch = k.rod(g, oldBrass, 0.005, 1.08, cx + Math.cos(a) * 0.17, H - 1.08, cz + Math.sin(a) * 0.17);
      ch.rotation.set(Math.sin(a) * 0.16, 0, -Math.cos(a) * 0.16);
      ch.castShadow = false;
    }
    k.rod(g, plaster, 0.22, 0.05, cx, H - 0.05, cz);
    chandeliers.push(l);
  }
  chandeliers[0].light.castShadow = true;
  chandeliers[0].light.shadow.mapSize.set(512, 512);
  chandeliers[0].light.shadow.bias = -0.002;
  // The fan between them, slow.
  const fan = new THREE.Group();
  fan.position.set(-4.6, H - 0.55, 0.4);
  g.add(fan);
  k.rod(g, oldBrass, 0.02, 0.5, -4.6, H - 0.5, 0.4);
  k.rod(g, oldBrass, 0.1, 0.14, -4.6, H - 0.62, 0.4);
  for (let i = 0; i < 4; i++) {
    const b = k.block(fan, darkWood, 0.7, 0.012, 0.14, 0, 0, 0);
    b.position.set(Math.cos((i * Math.PI) / 2) * 0.45, 0, Math.sin((i * Math.PI) / 2) * 0.45);
    b.rotation.y = (-i * Math.PI) / 2;
  }
  k.addLight(new THREE.PointLight(0x6a6050, 2.5, 16, 1), 0, 3.6, 0); // what the room gives back
  // Two tulip sconces either side of the revolving door: one light between them, for the doorway and the bellhop.
  const tulip = k.std(0xf6e2b8, 0.4, 0, { emissive: 0xffc070, emissiveIntensity: 0.7 });
  for (const sx of [-1.75, 1.75]) {
    k.block(g, oldBrass, 0.08, 0.16, 0.04, sx, 2.32, N + 0.03);
    k.rod(g, oldBrass, 0.012, 0.18, sx, 2.38, N + 0.12).rotation.x = Math.PI / 2;
    const shade = k.rod(g, tulip, 0.06, 0.16, sx, 2.42, N + 0.2, 0.09);
    shade.castShadow = false;
  }
  k.addLight(new THREE.PointLight(0xffc888, 3.2, 5.5, 1.6), 0.8, 2.3, N + 0.9);
  // A lamp over the elevator, for the dial and the man who runs the car.
  for (const sx of [-0.75, 0.75]) {
    k.block(g, oldBrass, 0.08, 0.16, 0.04, ELEVATOR_X + sx, 2.62, S - 0.03);
    k.rod(g, tulip, 0.06, 0.16, ELEVATOR_X + sx, 2.7, S - 0.2, 0.09).castShadow = false;
  }
  k.addLight(new THREE.PointLight(0xffc888, 3.0, 4.5, 1.6), ELEVATOR_X + 0.6, 2.4, S - 1.0);

  // ------------------------------------------------------------ the clock, the fan, the switchboard lamp
  let elevatorTarget = Math.PI / 2;
  k.every((dt, t) => {
    fan.rotation.y += dt * 0.9;
    const now = new Date();
    // Night time in Vesper: twenty past midnight and running.
    const secs = 20 * 60 + t;
    secHand.rotation.z = -((now.getSeconds() + t) % 60) * ((Math.PI * 2) / 60);
    minHand.rotation.z = -(secs / 60) * ((Math.PI * 2) / 60);
    hourHand.rotation.z = -(secs / 3600) * ((Math.PI * 2) / 12);
    // 305's lamp on the switchboard blinks: a call nobody answers.
    switchLamp.emissiveIntensity = Math.sin(t * 5) > 0 ? 2.4 : 0.2;
    deskLight.intensity = 4.5 + Math.sin(t * 13) * 0.05;
    boothLight.intensity = Math.random() < 0.01 ? 0.6 : 2.2;
    floorLight.intensity = 3.2;
    if (elevatorNeedle) elevatorNeedle.rotation.z += (elevatorTarget - elevatorNeedle.rotation.z) * Math.min(1, dt * 0.8);
  });

  return {
    ...k.finish(),
    setElevatorFloor: (floor: number) => {
      // L, 2, 3, 4, 5 across the dial from left (π/2) to right (−π/2).
      elevatorTarget = Math.PI / 2 - ((Math.max(1, Math.min(5, floor)) - 1) / 4) * Math.PI;
    },
  };
}

/** The lobby, and its elevator's dial (it follows the car). */
export interface Hotel extends Room {
  setElevatorFloor(floor: number): void;
}
