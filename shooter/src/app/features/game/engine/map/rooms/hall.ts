import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { grime, letters, paint, Room, RoomKit } from './room-kit';

/**
 * The Tenement's second-floor hall: a long narrow corridor, brown below the rail and green above, one bulb. The flats'
 * doors along it (2A with its chain on, 2B he came out of, 2C and 2D across), the W.C. at the far end, and at the near
 * end the stairs down to the street door, the banister worn pale.
 *
 *   stairs ┌──2A────────────2B──────────┐
 *   down ◀ ·                            │ W.C.
 *          └────────2C───────────2D─────┘
 */

export const HALL_ORIGIN = { x: -15, z: -760 } as const;
const W = 10;
const D = 2.2;
const H = 2.9;
const N = -D / 2;
const S = D / 2;
const Wst = -W / 2;
const E = W / 2;
const STAIR = { from: -0.65, to: 0.65 };
const RISE = 0.19;
const RUN = 0.27;
const STEPS = 11;
export const HALL_DOORS = { a: -2.0, b: 1.8, c: -0.4, d: 3.0 } as const;

const at = (x: number, z: number) => ({ x: HALL_ORIGIN.x + x, z: HALL_ORIGIN.z + z });

export const HALL_SPOTS = {
  /** Up from the street door: at the stair head, looking down the hall. */
  fromStairs: { ...at(Wst + 0.9, 0), yaw: -Math.PI / 2 },
  /** Out of 2B, looking back along the hall to the stairs. */
  from2B: { ...at(HALL_DOORS.b, N + 0.75), yaw: Math.PI / 2 },
  stairs: at(Wst + 0.4, 0),
  door2A: at(HALL_DOORS.a, N + 0.45),
  door2B: at(HALL_DOORS.b, N + 0.45),
} as const;

export function buildHall(bag: ResourceBag): Room {
  const k = new RoomKit(bag, HALL_ORIGIN, W, D, H);
  const g = k.group;

  // ------------------------------------------------------------ materials
  const darkWood = k.std(0x2e1c10, 0.6);
  const doorWood = k.std(0x4a2e1a, 0.65);
  const brass = k.std(0xb08a4a, 0.35, 0.8);
  const greenTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#4e5e48';
    c.fillRect(0, 0, w, h);
    grime(c, w, h, 2.2);
    // Paint gone in flakes, the plaster underneath.
    for (let i = 0; i < 26; i++) {
      c.fillStyle = 'rgba(190, 180, 150, 0.55)';
      c.beginPath();
      c.ellipse(Math.random() * w, Math.random() * h, 4 + Math.random() * 14, 3 + Math.random() * 8, Math.random() * 3, 0, Math.PI * 2);
      c.fill();
    }
  });
  const green = k.textured(greenTex, 1, 1, { roughness: 0.9 });
  const brown = k.std(0x3a2618, 0.6);
  const tileTex = paint(256, 256, (c, w, h) => {
    const s = 16;
    for (let x = 0; x < w; x += s)
      for (let y = 0; y < h; y += s) {
        const hexish = ((x / s + y / s) % 5 === 0);
        c.fillStyle = hexish ? '#3a2a22' : '#b8b0a0';
        c.fillRect(x, y, s - 1, s - 1);
      }
    grime(c, w, h, 3);
  });

  // ------------------------------------------------------------ the shell
  k.floor(k.textured(tileTex, W / 1.5, D / 1.5, { roughness: 0.55 }));
  const tin = paint(128, 128, (c, w, h) => {
    c.fillStyle = '#8a8676';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(40, 36, 30, 0.6)';
    c.lineWidth = 2;
    for (let x = 0; x < w; x += 32) for (let y = 0; y < h; y += 32) c.strokeRect(x + 4, y + 4, 24, 24);
    grime(c, w, h, 1.5);
  });
  k.ceiling(k.textured(tin, W / 1.2, D / 1.2, { roughness: 0.6, metalness: 0.3 }));
  k.lid();
  const wains = { mat: brown, trim: darkWood, height: 1.05 };
  k.wall('n', green, [], wains);
  k.wall('s', green, [], wains);
  k.wall('w', green, [{ ...STAIR, y0: 0, y1: 2.3 }], wains);
  k.wall('e', green, [{ from: -0.85, to: -0.15, y0: 1.2, y1: 2.2 }], wains);
  // The window at the far end: the night, the rain on it.
  k.window('e', -0.85, -0.15, 1.2, 2.2, k.std(0x2a2a24, 0.7), { mullions: 0 });

  // ------------------------------------------------------------ the doors
  const numbered = (side: 'n' | 's', x: number, label: string) => {
    const d = k.door(side, x, doorWood, darkWood, undefined, 0.85);
    const plate = bag.track(letters(label, 64, 32, '#d8b870', '#1a1208', 'bold 22px Georgia, serif'));
    k.plane(d, k.std(0xffffff, 0.4, 0.3, { map: plate }), 0.12, 0.06, 0, 1.62, 0.13);
    k.sphere(d, brass, 0.008, 0, 1.45, 0.13); // the spyhole
    return d;
  };
  numbered('n', HALL_DOORS.a, '2A');
  numbered('n', HALL_DOORS.b, '2B');
  numbered('s', HALL_DOORS.c, '2C');
  numbered('s', HALL_DOORS.d, '2D');
  // The W.C. at the end, its door ajar, the cistern's chain.
  const wc = k.onWall('e', 0.55);
  k.block(wc, darkWood, 0.8, 2.15, 0.06, 0, 0, 0.03);
  const ajar = k.block(wc, k.std(0x5a4a36, 0.7), 0.7, 2.05, 0.04, 0, 0, 0);
  ajar.position.set(-0.3, 1.025, 0.25);
  ajar.rotation.y = -0.6;
  const wcSign = bag.track(letters('W.C.', 64, 32, '#d8d0b8', '#2a2a26', 'bold 20px Georgia, serif'));
  k.plane(wc, k.std(0xffffff, 0.6, 0, { map: wcSign }), 0.16, 0.08, 0, 2.3, 0.07);
  k.solid(E - 0.8, E, 0.1, 1.1, 0, 2.2); // the door swung out

  // ------------------------------------------------------------ what's left in the hall
  // A pram by 2C, a milk bottle by 2B, a mop and bucket, a radiator, yesterday's paper by 2D.
  const pram = k.piece(HALL_DOORS.c + 0.9, S - 0.4);
  k.block(pram, k.std(0x1a1a22, 0.6), 0.75, 0.4, 0.45, 0, 0.35, 0);
  const hood = k.sphere(pram, k.std(0x1a1a22, 0.6), 0.25, -0.25, 0.8, 0);
  hood.scale.set(0.5, 0.45, 0.45);
  for (const [dx, dz] of [[-0.28, -0.24], [0.28, -0.24], [-0.28, 0.24], [0.28, 0.24]]) k.rod(pram, k.std(0x2a2a2a, 0.5, 0.5), 0.13, 0.03, dx, 0.13, dz).rotation.x = Math.PI / 2;
  k.rod(pram, k.std(0x8a8a8a, 0.4, 0.8), 0.012, 0.5, 0.4, 0.75, 0).rotation.z = 0.6;
  k.solidAt(HALL_DOORS.c + 0.9, S - 0.4, 0.8, 0.5, 1.0);
  k.rod(g, k.std(0xe8ece8, 0.1, 0, { transparent: true, opacity: 0.8 }), 0.04, 0.24, HALL_DOORS.b + 0.6, 0, N + 0.12);
  const bucket = k.rod(g, k.std(0x6a6a62, 0.5, 0.7), 0.15, 0.3, E - 1.4, 0, S - 0.22, 0.17);
  bucket.castShadow = true;
  const mop = k.rod(g, k.std(0x8a6a4a, 0.7), 0.015, 1.4, E - 1.4, 0.1, S - 0.22);
  mop.rotation.z = 0.25;
  k.solidAt(E - 1.4, S - 0.22, 0.35, 0.35, 0.4);
  const rad = k.piece(0.2, N + 0.12);
  for (let i = 0; i < 9; i++) k.block(rad, k.std(0x6a6656, 0.5, 0.6), 0.05, 0.65, 0.14, -0.3 + i * 0.075, 0.08, 0);
  k.block(rad, k.std(0x6a6656, 0.5, 0.6), 0.7, 0.04, 0.12, 0, 0.08, 0);
  k.solid(-0.2, 0.6, N, N + 0.22, 0, 0.75);
  k.block(g, k.std(0xd6ceb6, 0.9), 0.4, 0.01, 0.3, HALL_DOORS.d - 0.2, 0, S - 0.3, 0.3);

  // ------------------------------------------------------------ the stairs down
  // Through the opening in the west wall: eleven steps down to the turn, the banister on the open side.
  const stairWood = k.std(0x4a3420, 0.7);
  const worn = k.std(0x6a5030, 0.55);
  const half = (STAIR.to - STAIR.from) / 2;
  for (let i = 0; i < STEPS; i++) {
    const x = Wst - RUN / 2 - i * RUN;
    const top = -RISE * (i + 1);
    k.block(g, stairWood, RUN, 3 + top, 2 * half, x, -3, 0);
    k.block(g, worn, RUN - 0.02, 0.01, 0.5, x, top, 0).castShadow = false; // worn pale up the middle
  }
  const run = STEPS * RUN;
  // The stairwell's walls and its ceiling, and the light from the street door far below.
  for (const s of [-1, 1]) k.plane(g, green, run + 0.4, 5.4, Wst - run / 2, -0.4, s * half, s < 0 ? 0 : Math.PI);
  const ceil = k.plane(g, k.std(0x6a6656, 0.9), run, 2 * half, Wst - run / 2, 2.3, 0);
  ceil.rotation.x = Math.PI / 2;
  k.plane(g, k.std(0x1a1612, 0.95), 2 * half, 5.4, Wst - run, -0.4, 0, Math.PI / 2);
  k.addLight(new THREE.PointLight(0xffc080, 3, 5, 1.6), Wst - run + 0.4, -RISE * STEPS + 0.8, 0);
  // The banister: a newel at the head, a rail down along the steps.
  k.block(g, darkWood, 0.12, 1.15, 0.12, Wst + 0.08, 0, half - 0.1);
  k.sphere(g, darkWood, 0.07, Wst + 0.08, 1.2, half - 0.1);
  const rail = k.block(g, k.std(0x8a6a48, 0.45), Math.hypot(run, RISE * STEPS), 0.05, 0.07, Wst - run / 2, 0.9 - (RISE * STEPS) / 2, half - 0.1);
  rail.rotation.z = Math.atan2(RISE * STEPS, run);
  for (let i = 0; i < STEPS; i += 1) k.rod(g, darkWood, 0.015, 0.9, Wst - RUN / 2 - i * RUN, -RISE * (i + 1), half - 0.1);
  // He can't walk down them here: the stairs are an interaction (down to the street).
  k.solid(Wst - 0.3, Wst, STAIR.from, STAIR.to, 0, 2.3);

  // ------------------------------------------------------------ light
  k.bulb(0.8, 0, 0.35, 0xffd9a0, 4, 3.6);
  k.addLight(new THREE.PointLight(0x8a7a6a, 0.6, 10, 1), 0, H - 0.2, 0);
  k.addLight(new THREE.PointLight(0x6a80c0, 1.5, 3, 1.4), E - 0.5, 1.7, 0);

  return k.finish();
}
