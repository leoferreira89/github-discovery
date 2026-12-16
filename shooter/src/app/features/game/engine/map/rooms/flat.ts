import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { grime, paint, Room, RoomKit } from './room-kit';
import { buildShaftView } from './shaft';
import { OUTLOOKS } from './outlook';
import { buildStreetView } from './street-view';

/**
 * A flat in the Tenement (spec 0025), second floor, in through the window off the fire escape. Two rooms, the way these
 * cold-water flats are built: the kitchen and the living room in one, the bedroom behind a partition.
 *
 *          fire-escape window                    bedroom window     (north: the street)
 *   ┌────────────────▓▓▓▓────────────┬──────────▓▓────────┐
 *   │ stove  table+2 chairs          │ dresser            │
 *   │ sink   (the paper, a cup)      │ (mirror)   ┌──bed──┤
 *   │ counter                        │            │       │
 *   │ icebox      rug   armchair     ·  (doorway) └───────┤
 *   │ radio          floor lamp      ·   chair      wardrobe│
 *   └───────────────────── door (chain on) ──┴────────────┘
 *
 * He climbs in over the sill into the kitchen end: the stove, the sink and the icebox along the west wall where the
 * pipes come up, the table by the window for the light. The rest of the room is for sitting: an armchair turned
 * towards the radio, a lamp beside it left on, a rug. The front door is in the back wall to the stairs, its chain on
 * from inside. Through the partition's doorway, the bedroom: the bed's head against the outside wall, the dresser
 * against the partition with its mirror, the wardrobe in the corner. Nobody home, the kettle still warm.
 */

export const FLAT_ORIGIN = { x: -15, z: -320 } as const;
const W = 10;
const D = 7;
const H = 2.9;
const N = -D / 2;
const S = D / 2;
const E = W / 2;
const Wst = -W / 2;
/** The partition between the two rooms, and the doorway through it. */
const PART_X = 1.2;
const DOORWAY = { from: 1.2, to: 2.15 };
const ESCAPE = { from: -2.4, to: -1.2 };
/** The bedroom window onto the air shaft, the plank across it to 2B (rooms/shaft.ts). */
const SHAFT_WIN = { from: -3.05, to: -2.15, y0: 0.75, y1: 2.1 };

const at = (x: number, z: number) => ({ x: FLAT_ORIGIN.x + x, z: FLAT_ORIGIN.z + z });

export const FLAT_SPOTS = {
  arrive: { ...at(-1.8, -2.75), yaw: Math.PI + 0.45 },
  window: at(-1.8, -3.15),
  kettle: at(-4.2, -2.0),
  paper: at(-3.3, -1.75),
  radio: at(-3.4, 2.6),
  frontDoor: at(-0.4, 3.0),
  dresser: at(1.95, -1.8),
  wardrobe: at(3.95, 2.5),
  shaftWindow: at(E - 0.4, (SHAFT_WIN.from + SHAFT_WIN.to) / 2),
  /** Back in over the sill from the plank. */
  fromShaft: { ...at(E - 0.8, (SHAFT_WIN.from + SHAFT_WIN.to) / 2), yaw: Math.PI / 2 },
} as const;

export function buildFlat(bag: ResourceBag): Room {
  const k = new RoomKit(bag, FLAT_ORIGIN, W, D, H);
  const g = k.group;

  // ------------------------------------------------------------ materials
  const pine = k.std(0x6a4a2a, 0.7);
  const darkWood = k.std(0x2e1c10, 0.6);
  const paint1 = k.std(0xd8d0b8, 0.7); // cupboards, painted cream
  const enamel = k.std(0xe8e4da, 0.3, 0.1);
  const black = k.std(0x121212, 0.5);
  const chrome = k.std(0xb8bcc0, 0.25, 0.85);
  const fabric = k.std(0x5a3a2a, 0.95);
  const paperTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#7a7a5e';
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 42)
      for (let y = 0; y < h; y += 42) {
        c.fillStyle = 'rgba(150, 120, 90, 0.4)';
        c.beginPath();
        c.arc(x + 21 + ((y / 42) % 2) * 21, y + 21, 7, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = 'rgba(60, 80, 50, 0.35)';
        c.fillRect(x + 18 + ((y / 42) % 2) * 21, y + 28, 6, 10);
      }
    grime(c, w, h, 1.2);
    // A water stain from the corner down.
    const grad = c.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(80, 60, 30, 0.35)');
    grad.addColorStop(1, 'rgba(80, 60, 30, 0)');
    c.fillStyle = grad;
    c.fillRect(w * 0.6, 0, 40, h * 0.7);
  });
  const linoTex = paint(512, 512, (c, w, h) => {
    const n = 10;
    const s = w / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        c.fillStyle = (i + j) % 2 ? '#6a6248' : '#4a3a2a';
        c.fillRect(i * s, j * s, s, s);
      }
    grime(c, w, h, 2);
    // Worn through in front of the stove and the sink.
    c.fillStyle = 'rgba(30, 22, 14, 0.5)';
    c.fillRect(0, h * 0.25, w * 0.18, h * 0.45);
  });

  // ------------------------------------------------------------ the shell
  k.floor(k.textured(linoTex, W / 3, D / 3, { roughness: 0.6 }));
  k.ceiling(k.std(0xbab2a0, 0.95));
  k.lid();
  const paper = k.textured(paperTex, 1, 1, { roughness: 0.9 });
  const skirting = { mat: k.std(0x5a4a3a, 0.8), trim: darkWood, height: 0.12 };
  const BED_WIN = { from: 3.2, to: 4.1, y0: 0.85, y1: 2.15 };
  k.wall('n', paper, [{ ...ESCAPE, y0: 0.55, y1: 2.15 }, BED_WIN], skirting);
  k.wall('s', paper, [], skirting);
  k.wall('w', paper, [], skirting);
  k.wall('e', paper, [SHAFT_WIN], skirting);
  // The partition, papered the same, with its doorway.
  k.partition(PART_X, N, PART_X, S, 0.12, paper, [{ ...DOORWAY, y1: 2.05 }]);
  k.block(g, darkWood, 0.18, 0.08, DOORWAY.to - DOORWAY.from + 0.16, PART_X, 2.05, (DOORWAY.from + DOORWAY.to) / 2); // its head
  // The fire-escape window, its lower sash pushed up (how he came in); the fire escape's iron outside.
  const escView = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#0a0f1c';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 30; i++) {
      c.fillStyle = `rgba(255, 200, 120, ${0.3 + Math.random() * 0.5})`;
      c.fillRect(Math.random() * w, Math.random() * h * 0.6, 6, 9);
    }
    c.fillStyle = 'rgba(255, 170, 90, 0.25)';
    c.fillRect(0, h * 0.75, w, h * 0.25);
    // The fire escape's railing and slats, close.
    c.strokeStyle = '#050505';
    c.lineWidth = 6;
    c.strokeRect(-10, h * 0.55, w + 20, 6);
    for (let x = 0; x < w; x += 18) {
      c.beginPath();
      c.moveTo(x, h * 0.55);
      c.lineTo(x, h);
      c.stroke();
    }
  });
  const win = k.window('n', ESCAPE.from, ESCAPE.to, 0.55, 2.15, k.std(0xe0d8c4, 0.6), { view: bag.track(escView), mullions: 0, transom: false });
  k.block(win, k.std(0xe0d8c4, 0.6), 1.2, 0.06, 0.05, 0, 2.15 - 0.06, 0.06); // the raised sash at the top
  k.block(win, k.std(0xe0d8c4, 0.6), 1.2, 0.06, 0.05, 0, 1.38, 0.0);
  k.window('n', BED_WIN.from, BED_WIN.to, BED_WIN.y0, BED_WIN.y1, k.std(0xe0d8c4, 0.6), { mullions: 0, view: null });
  // The shaft window in the bedroom, its sash up: the plank on the sill, 2B lit across the way.
  const shaftWin = k.window('e', SHAFT_WIN.from, SHAFT_WIN.to, SHAFT_WIN.y0, SHAFT_WIN.y1, k.std(0xe0d8c4, 0.6), { view: null, mullions: 0, transom: false });
  k.block(shaftWin, k.std(0xe0d8c4, 0.6), SHAFT_WIN.to - SHAFT_WIN.from, 0.06, 0.05, 0, SHAFT_WIN.y1 - 0.06, 0.06);
  buildShaftView(k, 'e', (SHAFT_WIN.from + SHAFT_WIN.to) / 2, SHAFT_WIN.y0 + 0.02, 0.9, 1.35);
  buildStreetView(k, bag, N - 0.12, BED_WIN.from, BED_WIN.to, { below: OUTLOOKS.flat.below, neon: false, across: OUTLOOKS.flat }); // Delancey, a floor down
  // A curtain on a wire over the bedroom window, half drawn.
  k.block(g, k.std(0x8a7a5a, 0.95), 0.5, 1.4, 0.03, BED_WIN.from + 0.25, 0.8, N + 0.08);
  // The front door to the stairs: the chain is on, from inside.
  const door = k.door('s', -0.4, pine, darkWood, undefined, 0.85);
  const chain = k.std(0x9a9a92, 0.4, 0.8);
  for (let i = 0; i < 7; i++) k.sphere(door, chain, 0.012, -0.3 + i * 0.035, 1.42 - Math.sin((i / 6) * Math.PI) * 0.05, 0.14);
  k.block(door, chrome, 0.04, 0.06, 0.03, -0.32, 1.42, 0.13);
  k.block(door, chrome, 0.08, 0.04, 0.03, -0.42, 1.42, 0.13);
  // Coats by the door: a docker's jacket and cap on a hook, his boots under them.
  const hooks = k.onWall('s', 0.55);
  k.block(hooks, darkWood, 0.6, 0.06, 0.04, 0, 1.7, 0.02);
  k.block(hooks, k.std(0x2a3442, 0.95), 0.42, 0.8, 0.16, -0.1, 0.92, 0.1);
  k.rod(hooks, k.std(0x2a2a26, 0.9), 0.11, 0.08, 0.2, 1.62, 0.1);
  k.block(hooks, k.std(0x2a1a10, 0.7), 0.12, 0.16, 0.3, -0.12, 0, 0.18);
  k.block(hooks, k.std(0x2a1a10, 0.7), 0.12, 0.16, 0.3, 0.06, 0, 0.18);

  // ------------------------------------------------------------ the kitchen (west wall)
  const kx = Wst + 0.3;
  // Stove: four rings, the oven door, the kettle on a ring.
  k.block(g, enamel, 0.6, 0.88, 0.7, kx, 0, -2.0);
  k.block(g, black, 0.56, 0.02, 0.66, kx, 0.88, -2.0);
  for (const [dx, dz] of [[-0.12, -0.15], [0.12, -0.15], [-0.12, 0.15], [0.12, 0.15]]) k.rod(g, k.std(0x2a2a2a, 0.5, 0.5), 0.08, 0.01, kx + dx, 0.9, -2.0 + dz);
  k.block(g, chrome, 0.02, 0.5, 0.55, kx + 0.31, 0.2, -2.0); // oven door handle-ish edge
  const kettle = k.piece(kx + 0.12, -1.85);
  k.rod(kettle, k.std(0x8a2a1a, 0.35, 0.3), 0.11, 0.16, 0, 0.91, 0, 0.07);
  k.rod(kettle, k.std(0x2a2a2a, 0.4), 0.02, 0.04, 0, 1.07, 0);
  const spout = k.rod(kettle, k.std(0x8a2a1a, 0.35, 0.3), 0.015, 0.12, 0.1, 0.96, 0);
  spout.rotation.z = -0.9;
  k.solid(Wst, Wst + 0.6, -2.35, -1.65, 0, 0.95);
  // Sink and counter, cupboards under, a shelf of plates over.
  k.block(g, paint1, 0.6, 0.86, 1.8, kx, 0, -0.35);
  k.block(g, k.std(0x5a5a50, 0.4), 0.62, 0.04, 1.82, kx, 0.86, -0.35);
  k.block(g, enamel, 0.5, 0.06, 0.6, kx + 0.02, 0.86, -0.75); // the sink, white
  k.rod(g, chrome, 0.012, 0.25, Wst + 0.08, 0.9, -0.75); // the tap
  for (const z of [-1.0, -0.35, 0.3]) k.block(g, k.std(0xc8c0a8, 0.7), 0.02, 0.6, 0.5, kx + 0.31, 0.15, z); // cupboard doors
  k.solid(Wst, Wst + 0.62, -1.25, 0.55, 0, 0.92);
  k.block(g, paint1, 0.35, 0.7, 1.6, Wst + 0.18, 1.55, -0.35); // wall cupboard
  k.block(g, darkWood, 0.25, 0.02, 1.3, Wst + 0.13, 2.35, -0.35);
  for (let i = 0; i < 5; i++) k.rod(g, enamel, 0.1, 0.012, Wst + 0.12, 2.37, -0.9 + i * 0.26).rotation.z = Math.PI / 2;
  // The icebox, standing on its own.
  const ice = k.piece(Wst + 0.36, 1.25, Math.PI / 2);
  k.block(ice, k.std(0xd8d2c0, 0.4, 0.1), 0.7, 1.45, 0.62, 0, 0, 0);
  k.block(ice, chrome, 0.04, 0.2, 0.05, 0.28, 0.9, 0.33);
  k.block(ice, k.std(0xc0b8a4, 0.5), 0.66, 0.02, 0.02, 0, 1.0, 0.315);
  k.solid(Wst, Wst + 0.7, 0.9, 1.6, 0, 1.45);
  // A calendar by it, a church's, on this month.
  const cal = paint(96, 128, (c, w, h) => {
    c.fillStyle = '#efe6cc';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#7a1a14';
    c.fillRect(0, 0, w, 40);
    c.fillStyle = '#2a2a2a';
    for (let i = 0; i < 30; i++) c.fillRect(8 + (i % 7) * 12, 50 + Math.floor(i / 7) * 14, 8, 8);
    c.strokeStyle = '#b01a14';
    c.lineWidth = 2;
    c.strokeRect(6 + 3 * 12, 48 + 2 * 14, 12, 12); // a day circled
  });
  k.plane(g, k.std(0xffffff, 0.9, 0, { map: bag.track(cal) }), 0.3, 0.4, Wst + 0.01, 1.55, 2.1, Math.PI / 2);

  // ------------------------------------------------------------ the table by the window
  const T = { x: -3.2, z: -2.45 };
  k.block(g, pine, 0.9, 0.04, 0.75, T.x, 0.73, T.z);
  for (const [lx, lz] of [[-0.4, -0.32], [0.4, -0.32], [-0.4, 0.32], [0.4, 0.32]]) k.block(g, pine, 0.04, 0.73, 0.04, T.x + lx, 0, T.z + lz);
  k.block(g, k.std(0xe8e0d0, 0.85), 0.92, 0.005, 0.77, T.x, 0.77, T.z); // oilcloth
  k.solidAt(T.x, T.z, 0.9, 0.75, 0.78);
  const chair = (x: number, z: number, rotY: number) => {
    const c = k.piece(x, z, rotY);
    for (const [lx, lz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) k.block(c, pine, 0.035, 0.45, 0.035, lx, 0, lz);
    k.block(c, pine, 0.4, 0.035, 0.4, 0, 0.45, 0);
    for (const lx of [-0.17, 0.17]) k.block(c, pine, 0.035, 0.45, 0.035, lx, 0.48, -0.18);
    k.block(c, pine, 0.4, 0.08, 0.03, 0, 0.82, -0.18);
    k.solidAt(x, z, 0.4, 0.4, 0.5);
  };
  chair(T.x, T.z + 0.62, Math.PI);
  chair(T.x + 0.68, T.z - 0.05, -Math.PI / 2 - 0.25);
  // On it: tonight's paper, folded open at page six; a cup; the sugar.
  const news = paint(128, 96, (c, w, h) => {
    c.fillStyle = '#d6ceb6';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#2a2a2a';
    c.fillRect(8, 8, w - 16, 10);
    for (let y = 26; y < h - 6; y += 6) c.fillRect(8 + Math.random() * 4, y, w / 2 - 14 - Math.random() * 10, 2);
    for (let y = 26; y < h - 6; y += 6) c.fillRect(w / 2 + 4, y, w / 2 - 14 - Math.random() * 10, 2);
    c.strokeStyle = '#a01a14';
    c.lineWidth = 2;
    c.strokeRect(w / 2 + 2, 40, w / 2 - 10, 22); // a story circled
  });
  const np = k.block(g, k.std(0xffffff, 0.9, 0, { map: bag.track(news) }), 0.42, 0.006, 0.32, T.x - 0.12, 0.775, T.z + 0.05);
  np.rotation.y = 0.3;
  k.rod(g, enamel, 0.045, 0.08, T.x + 0.25, 0.775, T.z + 0.18);
  k.rod(g, k.std(0x5a3a1a, 0.3), 0.04, 0.005, T.x + 0.25, 0.85, T.z + 0.18); // coffee left in it
  k.rod(g, k.std(0xc0c4c8, 0.3, 0.6), 0.04, 0.09, T.x + 0.3, 0.775, T.z - 0.2);

  // ------------------------------------------------------------ the sitting end: radio, armchair, lamp, rug
  const rug = k.block(g, k.std(0x5a2a22, 0.98), 2.0, 0.008, 1.5, -2.3, 0, 1.6);
  rug.receiveShadow = true;
  const radio = k.piece(-3.4, S - 0.25, Math.PI);
  k.block(radio, k.std(0x4a2a14, 0.35), 0.7, 0.9, 0.4, 0, 0, 0);
  k.block(radio, k.std(0x2a1a0c, 0.4), 0.72, 0.06, 0.42, 0, 0.9, 0);
  const dial = k.block(radio, k.std(0xe8c070, 0.4, 0, { emissive: 0xffa040, emissiveIntensity: 0.9 }), 0.3, 0.08, 0.02, 0, 0.72, 0.2);
  dial.castShadow = false;
  k.block(radio, k.std(0x3a3020, 0.95), 0.5, 0.35, 0.02, 0, 0.22, 0.2); // speaker cloth
  for (const dx of [-0.25, 0.25]) k.rod(radio, k.std(0x1a1a1a, 0.4), 0.03, 0.02, dx, 0.6, 0.2).rotation.x = Math.PI / 2;
  k.solidAt(-3.4, S - 0.25, 0.7, 0.4, 0.95);
  // A wedding photo over the radio.
  const wed = paint(96, 120, (c, w, h) => {
    c.fillStyle = '#6a6458';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#e8e2d0';
    c.fillRect(30, 40, 22, 60); // her dress
    c.fillStyle = '#1a1a18';
    c.fillRect(54, 34, 18, 66); // his suit
    c.fillStyle = '#c8b8a0';
    c.beginPath();
    c.arc(41, 34, 8, 0, Math.PI * 2);
    c.arc(63, 28, 8, 0, Math.PI * 2);
    c.fill();
    grime(c, w, h, 0.3);
  });
  const photo = k.onWall('s', -3.4);
  k.block(photo, darkWood, 0.34, 0.42, 0.025, 0, 1.55, 0.012);
  k.plane(photo, k.std(0xffffff, 0.7, 0, { map: bag.track(wed) }), 0.28, 0.36, 0, 1.76, 0.027);
  // The armchair, turned to the radio.
  const arm = k.piece(-2.45, 1.55, -0.51);
  k.block(arm, fabric, 0.8, 0.42, 0.75, 0, 0.1, 0);
  k.block(arm, fabric, 0.8, 0.6, 0.18, 0, 0.45, -0.3);
  for (const s of [-1, 1]) k.block(arm, fabric, 0.15, 0.25, 0.7, s * 0.37, 0.45, 0);
  k.block(arm, k.std(0x6a4a36, 0.95), 0.55, 0.08, 0.55, 0, 0.52, 0.05); // the cushion, dented
  for (const s of [-1, 1]) for (const t of [-1, 1]) k.block(arm, darkWood, 0.05, 0.1, 0.05, s * 0.33, 0, t * 0.3);
  k.solidAt(-2.45, 1.55, 0.85, 0.85, 0.9);
  // The floor lamp, left on.
  const lamp = k.piece(-1.55, 2.35);
  k.rod(lamp, darkWood, 0.16, 0.03, 0, 0, 0);
  k.rod(lamp, k.std(0x8a7a5a, 0.4, 0.6), 0.015, 1.45, 0, 0.03, 0);
  k.rod(lamp, k.std(0xe8cc98, 0.7, 0, { emissive: 0xffc070, emissiveIntensity: 0.8, side: THREE.DoubleSide }), 0.2, 0.28, 0, 1.4, 0, 0.13).castShadow = false;
  k.solidAt(-1.55, 2.35, 0.3, 0.3, 1.7);
  const lampLight = k.addLight(new THREE.PointLight(0xffc887, 4.5, 6, 1.6), -1.55, 1.5, 2.35);
  lampLight.castShadow = true;
  lampLight.shadow.mapSize.set(512, 512);
  lampLight.shadow.bias = -0.002;
  // A side table by the chair: an ashtray, a pipe.
  k.rod(g, darkWood, 0.22, 0.03, -3.3, 0.55, 1.15);
  k.rod(g, darkWood, 0.03, 0.55, -3.3, 0, 1.15);
  k.rod(g, k.std(0x3a3a3a, 0.4, 0.6), 0.06, 0.02, -3.25, 0.58, 1.1);
  k.solidAt(-3.3, 1.15, 0.4, 0.4, 0.6);

  // ------------------------------------------------------------ the bedroom
  // The bed: its head against the outside (east) wall, unmade on one side.
  const bed = k.piece(E - 1.0, 0.15, -Math.PI / 2);
  k.block(bed, darkWood, 1.42, 1.05, 0.06, 0, 0, -1.0); // headboard
  k.block(bed, darkWood, 1.42, 0.6, 0.06, 0, 0, 1.0); // footboard
  k.block(bed, darkWood, 1.4, 0.2, 1.95, 0, 0.25, 0);
  k.block(bed, k.std(0xe0d8c8, 0.95), 1.34, 0.16, 1.9, 0, 0.45, 0); // mattress
  const blanket = k.block(bed, k.std(0x5a6a7a, 0.95), 1.36, 0.06, 1.35, 0.0, 0.6, 0.28);
  blanket.rotation.y = 0.04;
  k.block(bed, k.std(0x4a5a6a, 0.95), 0.6, 0.14, 0.5, 0.35, 0.62, -0.15); // turned back on his side
  for (const s of [-1, 1]) k.block(bed, k.std(0xf0ece0, 0.95), 0.55, 0.12, 0.35, s * 0.33, 0.6, -0.75); // pillows
  k.solid(E - 2.05, E, -0.6, 0.9, 0, 0.7);
  // A crucifix over it.
  const cross = k.onWall('e', 0.15);
  k.block(cross, darkWood, 0.04, 0.32, 0.02, 0, 1.55, 0.01);
  k.block(cross, darkWood, 0.2, 0.04, 0.02, 0, 1.75, 0.01);
  // The nightstand: an alarm clock, a glass of water, a lamp (off).
  const ns = k.piece(E - 0.3, -1.05, -Math.PI / 2);
  k.block(ns, darkWood, 0.45, 0.6, 0.4, 0, 0, 0);
  k.block(ns, k.std(0x8a8a80, 0.3, 0.7), 0.12, 0.12, 0.06, -0.1, 0.6, 0); // alarm clock
  k.rod(ns, k.std(0xcfe0e8, 0.05, 0.1, { transparent: true, opacity: 0.35 }), 0.03, 0.1, 0.12, 0.6, 0.05);
  k.rod(ns, k.std(0x8a7a5a, 0.4, 0.6), 0.012, 0.3, 0.05, 0.6, -0.1);
  k.rod(ns, k.std(0xd8c8a0, 0.8), 0.1, 0.14, 0.05, 0.88, -0.1, 0.06);
  k.solidAt(E - 0.3, -1.05, 0.4, 0.45, 0.7);
  // The dresser against the partition, its mirror over it.
  const dr = k.piece(PART_X + 0.32, -1.8, Math.PI / 2);
  k.block(dr, pine, 1.2, 0.95, 0.5, 0, 0, 0);
  for (let i = 0; i < 3; i++) {
    k.block(dr, darkWood, 1.1, 0.26, 0.02, 0, 0.06 + i * 0.3, 0.255);
    for (const s of [-1, 1]) k.block(dr, chrome, 0.08, 0.02, 0.03, s * 0.3, 0.19 + i * 0.3, 0.27);
  }
  k.block(dr, darkWood, 0.85, 0.75, 0.04, 0, 1.05, -0.2);
  k.plane(dr, k.std(0x4a5458, 0.05, 1.0), 0.72, 0.62, 0, 1.43, -0.17);
  k.block(dr, k.std(0xc8a8b8, 0.7), 0.12, 0.05, 0.08, -0.35, 0.95, 0.05); // her hairbrush
  k.rod(dr, k.std(0x6a2a5a, 0.2, 0, { transparent: true, opacity: 0.8 }), 0.03, 0.1, -0.15, 0.95, 0.0); // a scent bottle
  k.solid(PART_X + 0.06, PART_X + 0.6, -2.4, -1.2, 0, 1.0);
  // The wardrobe in the corner, one door open, half the hangers bare; his suitcase still on top.
  const wd = k.piece(3.95, S - 0.33, Math.PI);
  k.block(wd, darkWood, 1.2, 2.0, 0.6, 0, 0, 0);
  k.block(wd, pine, 0.58, 1.8, 0.03, 0.3, 0.1, 0.3);
  const openDoor = k.block(wd, pine, 0.58, 1.8, 0.03, 0, 0.1, 0);
  openDoor.position.set(-0.55, 1.0, 0.55);
  openDoor.rotation.y = 1.2;
  k.block(wd, k.std(0x1a1a1a, 0.9), 0.5, 1.6, 0.02, -0.3, 0.2, 0.29); // the dark inside
  k.block(wd, k.std(0x3a2e24, 0.9), 0.12, 0.9, 0.4, -0.42, 0.9, 0.1); // one coat left
  k.block(wd, k.std(0x5a3a1a, 0.6), 0.8, 0.22, 0.45, 0, 2.0, 0); // the suitcase
  k.solid(3.35, 4.55, S - 0.65, S, 0, 2.2);
  // A chair with his work clothes folded on it.
  chair(2.0, 2.9, Math.PI * 0.85);
  k.block(g, k.std(0x2a3442, 0.95), 0.36, 0.1, 0.32, 2.0, 0.49, 2.9);
  k.block(g, k.std(0x4a4438, 0.95), 0.3, 0.06, 0.28, 2.0, 0.59, 2.9);

  // ------------------------------------------------------------ light
  // The kitchen's bulb on its cord, on; the lamp by the chair; the street's light into the bedroom.
  k.rod(g, black, 0.006, 0.5, -3.6, H - 0.5, -1.0).castShadow = false;
  const bulbMat = bag.track(new THREE.MeshBasicMaterial({ color: 0xfff0c8 }));
  const bulb = new THREE.Mesh(k.ball, bulbMat);
  bulb.scale.setScalar(0.08);
  bulb.position.set(-3.6, H - 0.55, -1.0);
  g.add(bulb);
  k.addLight(new THREE.PointLight(0xffe0b0, 2.6, 6, 1.6), -3.6, H - 0.65, -1.0);
  k.addLight(new THREE.PointLight(0x6a80c0, 5, 6, 1.4), 3.6, 1.8, N + 0.6);
  k.addLight(new THREE.PointLight(0x8a7a6a, 0.8, 10, 1), 0, H - 0.2, 0);
  // Steam off the kettle.
  const steamTex = paint(64, 64, (c) => {
    const grad = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(240, 240, 240, 0.5)');
    grad.addColorStop(1, 'rgba(240, 240, 240, 0)');
    c.fillStyle = grad;
    c.fillRect(0, 0, 64, 64);
  });
  bag.track(steamTex);
  const puffs = Array.from({ length: 4 }, (_, i) => {
    const s = new THREE.Sprite(bag.track(new THREE.SpriteMaterial({ map: steamTex, transparent: true, depthWrite: false })));
    g.add(s);
    return { s, t: i / 4 };
  });
  const spoutAt = new THREE.Vector3(kx + 0.12 + 0.17, 1.06, -1.85);
  k.every((dt) => {
    for (const p of puffs) {
      p.t = (p.t + dt * 0.35) % 1;
      p.s.position.set(spoutAt.x + p.t * 0.15, spoutAt.y + p.t * 0.45, spoutAt.z + Math.sin(p.t * 6) * 0.04);
      p.s.scale.setScalar(0.06 + p.t * 0.2);
      p.s.material.opacity = 0.3 * Math.sin(p.t * Math.PI);
    }
  });

  return k.finish();
}
