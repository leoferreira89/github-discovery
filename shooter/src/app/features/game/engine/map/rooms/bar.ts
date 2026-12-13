import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { grime, letters, paint, Room, RoomKit } from './room-kit';
import { buildStreetView } from './street-view';

/**
 * The Last Call (spec 0025): the bar next to the pawn shop, a long narrow room the way old bars are.
 *
 *            street (north): big window ·········· door · small window
 *   ┌──────────────────────────────────────────────────────────┐
 *   │ booth   round        cig.    coats     ║ │ cash register  │
 *   │ booth        card table   (column)     ║ │ taps     back  │
 *   │ booth   ·  · ·  · ·  ·   · · · · ·  stools │  barman   bar  │
 *   │ booth   round                          ║ │                │
 *   │ jukebox      phone  restrooms  darts   ╚═╧══ storeroom    │
 *   └──────────────────────────────────────────────────────────┘
 *
 * Coming in from the street, the bar runs away from him down the right-hand side (the room's east), stools along its
 * front and the barman behind it against the mirror and the bottles; the booths line the west wall under the big
 * window, high-backed so each is its own little room; the middle is loose tables round a cast-iron column, the card
 * game under its own green lamp; the jukebox glows in the far corner where there's room to stand round it, with the
 * phone, the restrooms and the dartboard along the back wall. A clear lane runs from the door down the stools.
 */

export const BAR_ORIGIN = { x: 15, z: -240 } as const;
const W = 15;
const D = 11;
const H = 3.6;
const N = -D / 2;

/** The counter: its customer face at x = COUNTER_X, from z = COUNTER_Z0 to COUNTER_Z1, then it turns to the east wall. */
const COUNTER_X = 3.9;
const COUNTER_Z0 = -2.8;
const COUNTER_Z1 = 4.0;
const STOOL_X = 3.35;
const STOOLS = Array.from({ length: 7 }, (_, i) => -2.2 + i * 0.95);
const BOOTHS = [-4.15, -1.95, 0.25, 2.45];
const CARD_TABLE = { x: -2.2, z: 0.6 };
const COLUMN = { x: 0.8, z: 1.4 };

const at = (x: number, z: number) => ({ x: BAR_ORIGIN.x + x, z: BAR_ORIGIN.z + z });

/** Where things are, in world coordinates. */
export const BAR_SPOTS = {
  arrive: { ...at(2.5, -4.5), yaw: Math.PI + 0.25 },
  streetDoor: at(2.5, -5.0),
  /** Across the counter from the barman. */
  barman: at(3.3, 0.6),
  hartsStool: at(STOOL_X, STOOLS[6]),
  jukebox: at(-6.2, 4.4),
  phone: at(-3.0, 4.9),
  restrooms: at(-1.0, 4.9),
  cards: at(CARD_TABLE.x + 0.1, CARD_TABLE.z + 1.05),
} as const;

/** Who's in tonight (the pedestrians' models): where, which way they face (three.js yaw), and what they're doing. */
export interface RoomPerson {
  name: string;
  role: 'walker' | 'smoker';
  clip: 'idle' | 'smoke' | 'sit_chair';
  x: number;
  z: number;
  yaw: number;
  /** A tint over their clothes, so a face seen twice isn't the same man twice. */
  tint?: number;
}

export const BAR_PEOPLE: readonly RoomPerson[] = [
  // The barman, behind the counter by the taps, facing his customers.
  { name: 'commuter', role: 'walker', clip: 'idle', ...at(5.0, 0.6), yaw: Math.PI / 2 },
  // A regular standing at the bar between two stools.
  { name: 'gent', role: 'walker', clip: 'idle', ...at(3.15, -0.75), yaw: -Math.PI / 2 },
  // A cabbie on his break, smoking at the column's drink ledge.
  { name: 'cabbie', role: 'smoker', clip: 'smoke', ...at(COLUMN.x + 0.05, COLUMN.z - 0.55), yaw: Math.PI * 0.95 },
  // The card game: two players and a hand dealt for a third who hasn't come back.
  { name: 'gent', role: 'walker', clip: 'sit_chair', ...at(CARD_TABLE.x, CARD_TABLE.z - 0.62), yaw: Math.PI, tint: 0x6a5a48 },
  { name: 'commuter', role: 'walker', clip: 'sit_chair', ...at(CARD_TABLE.x - 0.62, CARD_TABLE.z), yaw: -Math.PI / 2, tint: 0x4a5560 },
  // The singer from the club down the street, alone in a booth, waiting for somebody.
  { name: 'singer', role: 'smoker', clip: 'sit_chair', ...at(-6.35, BOOTHS[2] + 0.62), yaw: 0 },
];

export function buildBar(bag: ResourceBag): Room {
  const k = new RoomKit(bag, BAR_ORIGIN, W, D, H);
  const g = k.group;

  // ------------------------------------------------------------ materials
  const mahogany = k.std(0x3b1a10, 0.35);
  const darkWood = k.std(0x1e0f08, 0.5);
  const brass = k.std(0xc09a52, 0.28, 0.85);
  const chrome = k.std(0xc8ccd0, 0.18, 0.9);
  const leather = k.std(0x5a1414, 0.45, 0.05);
  const black = k.std(0x0e0e0e, 0.5);
  const felt = k.std(0x1d4a2c, 0.95);
  const tileTex = paint(512, 512, (c, w, h) => {
    const n = 8;
    const s = w / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const light = (i + j) % 2 === 0;
        const v = light ? 196 + Math.random() * 20 : 26 + Math.random() * 12;
        c.fillStyle = `rgb(${v}, ${v * 0.96}, ${v * 0.88})`;
        c.fillRect(i * s, j * s, s, s);
      }
    c.strokeStyle = 'rgba(40, 34, 26, 0.7)';
    c.lineWidth = 2;
    for (let i = 0; i <= n; i++) {
      c.beginPath();
      c.moveTo(i * s, 0);
      c.lineTo(i * s, h);
      c.moveTo(0, i * s);
      c.lineTo(w, i * s);
      c.stroke();
    }
    grime(c, w, h, 1.6);
  });
  const paperTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#4a1414';
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) {
      c.fillStyle = 'rgba(120, 70, 40, 0.35)';
      c.fillRect(x + 12, 0, 8, h);
      for (let y = 8; y < h; y += 32) {
        c.fillStyle = 'rgba(160, 110, 60, 0.28)';
        c.beginPath();
        c.ellipse(x + 16, y + 8, 6, 9, 0, 0, Math.PI * 2);
        c.fill();
      }
    }
    grime(c, w, h, 0.7);
  });
  const tinTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#2a241c';
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 64)
      for (let y = 0; y < h; y += 64) {
        c.strokeStyle = 'rgba(190, 160, 110, 0.25)';
        c.lineWidth = 3;
        c.strokeRect(x + 6, y + 6, 52, 52);
        c.beginPath();
        c.arc(x + 32, y + 32, 14, 0, Math.PI * 2);
        c.stroke();
      }
    grime(c, w, h, 0.5);
  });

  // ------------------------------------------------------------ the shell
  k.floor(k.textured(tileTex, W / 4, D / 4, { roughness: 0.45 }));
  k.ceiling(k.textured(tinTex, W / 1.5, D / 1.5, { roughness: 0.6, metalness: 0.3 }));
  k.lid();
  const paper = k.textured(paperTex, 1, 1, { roughness: 0.9 });
  const wains = { mat: mahogany, trim: darkWood, height: 1.15 };
  // Two big plate-glass windows on the street, one each side of the door (spec 0025).
  const BIG = { from: -6.8, to: -0.8, y0: 0.8, y1: 2.95 };
  const SMALL = { from: 3.4, to: 6.9, y0: 0.8, y1: 2.95 };
  k.wall('n', paper, [BIG, SMALL], wains);
  k.wall('s', paper, [], wains);
  k.wall('e', paper, [], wains);
  k.wall('w', paper, [], wains);
  // The street windows: the neon hangs in them, its back to us.
  k.window('n', BIG.from, BIG.to, BIG.y0, BIG.y1, darkWood, { mullions: 2, view: null });
  k.window('n', SMALL.from, SMALL.to, SMALL.y0, SMALL.y1, darkWood, { mullions: 1, view: null });
  // And Delancey Street out there, in the rain.
  buildStreetView(k, bag, N - 0.12, BIG.from, SMALL.to);
  const NEONS = [
    { text: 'Last Call', color: '#ff5a8a', w: 2.6, h: 0.8 },
    { text: 'BEER', color: '#6ab8ff', w: 1.2, h: 0.42 },
  ];
  for (const n of NEONS) {
    const big = n.text === 'Last Call';
    const mat = bag.track(
      new THREE.MeshBasicMaterial({
        map: bag.track(letters(n.text, 512, 160, n.color, null, 'italic bold 96px Georgia, serif')),
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    // Hung in the window facing the street: from in here it reads backwards, as it should.
    k.plane(g, mat, n.w, n.h, big ? (BIG.from + BIG.to) / 2 : (SMALL.from + SMALL.to) / 2, 2.05, N + 0.1, Math.PI);
  }
  const neonLight = k.addLight(new THREE.PointLight(0xff4f80, 5, 7, 1.6), (BIG.from + BIG.to) / 2, 2.1, N + 0.6);
  // The street door, frosted glass with the name backwards.
  k.door('n', 2.5, mahogany, darkWood, 'THE LAST CALL\nCOCKTAILS');
  // A storeroom door behind the bar, and the restrooms off the back wall.
  k.door('e', 2.6, darkWood, darkWood, undefined, 0.85);
  k.door('s', -1.0, mahogany, darkWood, 'RESTROOMS\n← MEN  ·  LADIES →');

  // ------------------------------------------------------------ the bar counter (east side, front to back)
  const counterLen = COUNTER_Z1 - COUNTER_Z0;
  const cz = (COUNTER_Z0 + COUNTER_Z1) / 2;
  k.block(g, mahogany, 0.62, 1.04, counterLen, COUNTER_X + 0.31, 0, cz); // body
  k.block(g, k.std(0x2a0f08, 0.18, 0.1), 0.82, 0.06, counterLen + 0.1, COUNTER_X + 0.31, 1.04, cz); // polished top, overhanging
  for (let z = COUNTER_Z0 + 0.45; z < COUNTER_Z1 - 0.2; z += 0.9) k.block(g, darkWood, 0.02, 0.7, 0.72, COUNTER_X - 0.01, 0.18, z); // panels
  k.block(g, darkWood, 0.04, 0.16, counterLen, COUNTER_X - 0.02, 0, cz); // kick
  const rail = k.rod(g, brass, 0.025, counterLen, COUNTER_X - 0.25, 0.2, cz);
  rail.rotation.x = Math.PI / 2;
  rail.position.y = 0.2;
  // The return to the east wall at the back, closing the barman in.
  const retLen = W / 2 - COUNTER_X;
  k.block(g, mahogany, retLen, 1.04, 0.62, COUNTER_X + retLen / 2, 0, COUNTER_Z1 + 0.31);
  k.block(g, k.std(0x2a0f08, 0.18, 0.1), retLen + 0.1, 0.06, 0.82, COUNTER_X + retLen / 2, 1.04, COUNTER_Z1 + 0.31);
  k.solid(COUNTER_X, COUNTER_X + 0.62, COUNTER_Z0, COUNTER_Z1 + 0.62, 0, 1.1);
  k.solid(COUNTER_X, W / 2, COUNTER_Z1, COUNTER_Z1 + 0.62, 0, 1.1);
  // On the counter: the cash register at the door end, three beer taps, glasses, a bowl of nuts, a tip jar.
  const reg = k.piece(COUNTER_X + 0.35, COUNTER_Z0 + 0.45, -Math.PI / 2);
  k.block(reg, brass, 0.42, 0.24, 0.36, 0, 1.1, 0);
  k.block(reg, brass, 0.36, 0.16, 0.12, 0, 1.34, -0.1);
  k.block(reg, k.std(0xf2ead0, 0.6), 0.26, 0.06, 0.01, 0, 1.4, -0.035); // the sale flag
  for (let i = 0; i < 3; i++) {
    const tz = 0.35 + i * 0.22;
    k.rod(g, chrome, 0.03, 0.32, COUNTER_X + 0.5, 1.1, tz);
    k.block(g, black, 0.03, 0.14, 0.03, COUNTER_X + 0.42, 1.38, tz); // handle
  }
  const glassMat = k.std(0xcfe0e8, 0.05, 0.1, { transparent: true, opacity: 0.35 });
  const beer = k.std(0xb8741a, 0.2, 0, { transparent: true, opacity: 0.85 });
  for (const [x, z, full] of [
    [COUNTER_X + 0.18, -0.75, 1],
    [COUNTER_X + 0.2, 1.6, 0.5],
    [COUNTER_X + 0.16, 2.6, 0],
  ] as const) {
    k.rod(g, glassMat, 0.04, 0.15, x, 1.1, z);
    if (full) k.rod(g, beer, 0.036, 0.13 * full, x, 1.105, z);
  }
  k.rod(g, k.std(0x8a6a3a, 0.8), 0.08, 0.05, COUNTER_X + 0.25, 1.1, -1.7); // nuts
  k.rod(g, glassMat, 0.06, 0.16, COUNTER_X + 0.3, 1.1, -2.2); // tip jar
  // Hart's stool, the last one: an ashtray in front of it, clean. Nobody's sat there for three nights.
  k.rod(g, k.std(0x3a3a3a, 0.4, 0.6), 0.07, 0.025, COUNTER_X + 0.2, 1.1, STOOLS[6]);
  // The stools.
  for (const z of STOOLS) {
    k.rod(g, chrome, 0.2, 0.03, STOOL_X, 0, z);
    k.rod(g, chrome, 0.03, 0.72, STOOL_X, 0.03, z);
    const ring = new THREE.Mesh(bag.track(new THREE.TorusGeometry(0.16, 0.012, 6, 20)), chrome);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(STOOL_X, 0.32, z);
    g.add(ring);
    k.rod(g, leather, 0.2, 0.09, STOOL_X, 0.74, z);
    k.solidAt(STOOL_X, z, 0.34, 0.34, 0.8);
  }

  // ------------------------------------------------------------ the back bar: cabinets, mirror, bottles (east wall)
  const BB0 = -2.4;
  const BB1 = 3.4;
  const bbz = (BB0 + BB1) / 2;
  const bbLen = BB1 - BB0;
  k.block(g, mahogany, 0.55, 0.95, bbLen, W / 2 - 0.28, 0, bbz);
  k.block(g, darkWood, 0.6, 0.04, bbLen + 0.05, W / 2 - 0.3, 0.95, bbz);
  k.solid(W / 2 - 0.56, W / 2, BB0, BB1, 0, 1.0);
  k.plane(g, k.std(0x30383c, 0.05, 1.0), bbLen - 0.3, 1.25, W / 2 - 0.02, 1.75, bbz, -Math.PI / 2); // the mirror
  k.block(g, darkWood, 0.08, 0.08, bbLen, W / 2 - 0.04, 2.38, bbz); // its cornice
  const goldTex = letters('THE LAST CALL · EST. 1931', 1024, 128, '#d9b25a', null, 'bold 72px Georgia, serif');
  k.plane(g, bag.track(new THREE.MeshStandardMaterial({ map: bag.track(goldTex), transparent: true, emissive: 0x6a4a18, emissiveMap: goldTex, emissiveIntensity: 0.6 })), 3.2, 0.4, W / 2 - 0.03, 2.62, bbz, -Math.PI / 2);
  // Two glass shelves of bottles across the mirror.
  const bottleMats = [0x2f5a2a, 0x6a3a12, 0x8a6a2a, 0x2a2a3a, 0x5a1a1a, 0xcfd6d8].map((c) =>
    k.std(c, 0.1, 0.1, { transparent: true, opacity: 0.85 }),
  );
  for (const sy of [1.3, 1.82]) {
    k.block(g, glassMat, 0.28, 0.02, bbLen - 0.4, W / 2 - 0.16, sy, bbz);
    for (let z = BB0 + 0.4; z < BB1 - 0.3; z += 0.16 + Math.random() * 0.06) {
      const h = 0.24 + Math.random() * 0.1;
      const m = bottleMats[Math.floor(Math.random() * bottleMats.length)];
      const x = W / 2 - 0.12 - Math.random() * 0.08;
      k.rod(g, m, 0.035, h, x, sy + 0.02, z).castShadow = false;
      k.rod(g, m, 0.012, 0.07, x, sy + 0.02 + h, z).castShadow = false;
    }
  }
  // A clock over the storeroom door.
  const clockTex = paint(128, 128, (c) => {
    c.fillStyle = '#e8dcc0';
    c.beginPath();
    c.arc(64, 64, 60, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#222';
    c.lineWidth = 5;
    c.stroke();
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(64, 64);
    c.lineTo(64 + 30 * Math.cos(-1.9), 64 + 30 * Math.sin(-1.9)); // a quarter to midnight
    c.moveTo(64, 64);
    c.lineTo(64, 18);
    c.stroke();
  });
  k.plane(g, k.std(0xffffff, 0.6, 0, { map: bag.track(clockTex) }), 0.4, 0.4, W / 2 - 0.02, 2.95, 2.6, -Math.PI / 2);

  // ------------------------------------------------------------ the booths (west wall)
  for (const [i, c] of BOOTHS.entries()) {
    const b = k.piece(-W / 2, c);
    // Table out from the wall, a bench each side with a high back.
    k.block(b, darkWood, 1.2, 0.05, 0.72, 0.95, 0.72, 0);
    k.block(b, darkWood, 0.1, 0.7, 0.1, 1.2, 0.02, 0);
    k.block(b, darkWood, 0.5, 0.03, 0.4, 1.2, 0, 0);
    for (const s of [-1, 1]) {
      const z = s * 0.72;
      k.block(b, leather, 1.6, 0.12, 0.48, 0.85, 0.36, z); // seat
      k.block(b, darkWood, 1.6, 0.36, 0.44, 0.85, 0, z);
      k.block(b, leather, 1.6, 0.85, 0.12, 0.85, 0.48, z + s * 0.25); // back
      k.block(b, mahogany, 1.65, 1.42, 0.06, 0.85, 0, z + s * 0.33); // high wood back
    }
    // A brass sconce over each table, and what's on it.
    k.block(b, brass, 0.06, 0.18, 0.1, 0.05, 1.7, 0);
    const shade = k.rod(b, k.std(0xf3d9a0, 0.6, 0, { emissive: 0xffc070, emissiveIntensity: 0.9 }), 0.09, 0.14, 0.15, 1.78, 0, 0.06);
    shade.castShadow = false;
    if (i !== 2) k.rod(b, glassMat, 0.035, 0.12, 0.9, 0.77, 0.15);
    k.rod(b, k.std(0x3a3a3a, 0.4, 0.6), 0.06, 0.02, 1.15, 0.77, -0.1);
    k.solid(-W / 2, -W / 2 + 1.7, c - 1.08, c + 1.08, 0, 1.45);
  }
  // The singer's booth: her drink, her cigarette in the ashtray.
  k.rod(g, k.std(0xd23a3a, 0.2, 0, { transparent: true, opacity: 0.8 }), 0.035, 0.1, -6.55, 0.77, BOOTHS[2] + 0.2);
  // Framed fight photos over the booths.
  for (const z of [-3.1, -0.85, 1.35, 3.55]) {
    const pic = paint(96, 128, (c, w, h) => {
      c.fillStyle = '#5a5850';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#1c1b18';
      c.fillRect(20 + Math.random() * 10, 30, 22, 70);
      c.fillRect(54 - Math.random() * 10, 34, 22, 66);
      grime(c, w, h, 0.4);
    });
    k.block(g, darkWood, 0.03, 0.52, 0.42, -W / 2 + 0.02, 1.95, z);
    k.plane(g, k.std(0xffffff, 0.7, 0, { map: bag.track(pic) }), 0.34, 0.44, -W / 2 + 0.04, 2.21, z, Math.PI / 2);
  }

  // ------------------------------------------------------------ the middle: a column, loose tables, the card game
  // The cast-iron column, a drink ledge round it.
  k.rod(g, k.std(0x23201c, 0.5, 0.5), 0.13, H, COLUMN.x, 0, COLUMN.z);
  k.rod(g, darkWood, 0.36, 0.05, COLUMN.x, 1.08, COLUMN.z);
  k.rod(g, k.std(0x23201c, 0.5, 0.5), 0.2, 0.18, COLUMN.x, H - 0.18, COLUMN.z, 0.13);
  k.solidAt(COLUMN.x, COLUMN.z, 0.3, 0.3, H);
  k.rod(g, glassMat, 0.04, 0.14, COLUMN.x - 0.22, 1.13, COLUMN.z - 0.15); // the cabbie's glass
  const chair = (x: number, z: number, rotY: number) => {
    const c = k.piece(x, z, rotY);
    for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) k.block(c, darkWood, 0.04, 0.45, 0.04, lx, 0, lz);
    k.block(c, darkWood, 0.44, 0.04, 0.44, 0, 0.45, 0);
    k.block(c, darkWood, 0.44, 0.5, 0.04, 0, 0.49, -0.2);
    k.solidAt(x, z, 0.44, 0.44, 0.5);
  };
  const roundTable = (x: number, z: number) => {
    k.rod(g, darkWood, 0.42, 0.04, x, 0.74, z);
    k.rod(g, darkWood, 0.05, 0.74, x, 0, z);
    k.rod(g, darkWood, 0.22, 0.03, x, 0, z);
    k.solidAt(x, z, 0.8, 0.8, 0.78);
  };
  // By the big window: a round table for two.
  roundTable(-3.6, -3.4);
  chair(-3.6, -2.75, Math.PI);
  chair(-4.25, -3.65, Math.PI / 2);
  k.rod(g, glassMat, 0.035, 0.1, -3.5, 0.78, -3.3);
  // The card game under its own lamp.
  const ct = CARD_TABLE;
  k.block(g, darkWood, 0.9, 0.05, 0.9, ct.x, 0.72, ct.z);
  k.block(g, felt, 0.8, 0.012, 0.8, ct.x, 0.77, ct.z);
  for (const [lx, lz] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) k.block(g, darkWood, 0.05, 0.72, 0.05, ct.x + lx, 0, ct.z + lz);
  k.solidAt(ct.x, ct.z, 0.9, 0.9, 0.78);
  chair(ct.x, ct.z - 0.62, 0); // the gent's (he faces the room's back)
  chair(ct.x - 0.62, ct.z, -Math.PI / 2);
  chair(ct.x + 0.62, ct.z, Math.PI / 2);
  chair(ct.x + 0.05, ct.z + 0.66, Math.PI + 0.2); // the empty chair, pushed out
  const cardMat = k.std(0xf0ece0, 0.7);
  for (const [cx, cz, r] of [[0, -0.22, 0.1], [-0.22, 0, 1.6], [0.02, 0.24, 3.0], [0.25, 0.02, -1.4], [0.04, 0.02, 0.6]] as const) {
    const card = k.block(g, cardMat, 0.07, 0.004, 0.1, ct.x + cx, 0.782, ct.z + cz);
    card.rotation.y = r;
  }
  for (const [cx, cz] of [[0.18, -0.25], [-0.25, 0.18]]) for (let i = 0; i < 5; i++) k.rod(g, k.std(i % 2 ? 0xa01a14 : 0xe0dcd0, 0.4), 0.02, 0.008, ct.x + cx, 0.782 + i * 0.008, ct.z + cz);
  k.rod(g, glassMat, 0.035, 0.1, ct.x + 0.3, 0.782, ct.z - 0.3);
  k.rod(g, glassMat, 0.035, 0.1, ct.x - 0.3, 0.782, ct.z + 0.3);
  const lampShade = new THREE.Mesh(bag.track(new THREE.ConeGeometry(0.34, 0.22, 20, 1, true)), k.std(0x1f5a32, 0.4, 0.2, { side: THREE.DoubleSide, emissive: 0x0f3a1c, emissiveIntensity: 0.4 }));
  lampShade.position.set(ct.x, 1.95, ct.z);
  g.add(lampShade);
  k.rod(g, black, 0.006, H - 2.05, ct.x, 2.05, ct.z).castShadow = false;
  const cardLight = k.addLight(new THREE.SpotLight(0xffe0a0, 14, 5, 0.9, 0.5, 1.4), ct.x, 1.88, ct.z);
  cardLight.target.position.set(ct.x, 0, ct.z);
  g.add(cardLight.target);
  cardLight.castShadow = true;
  cardLight.shadow.mapSize.set(512, 512);
  // Near the back: a round table and the old man's empty chair.
  roundTable(-3.9, 2.9);
  chair(-3.25, 3.1, -Math.PI / 2 - 0.3);
  chair(-4.5, 2.6, Math.PI / 2);

  // ------------------------------------------------------------ the back wall: jukebox, phone, darts
  // The jukebox in the corner, turned to face the room, a clear patch of floor in front of it.
  const jb = k.piece(-6.55, 4.75, Math.PI * 0.82);
  k.block(jb, k.std(0x5a2a12, 0.3, 0.2), 0.95, 1.15, 0.6, 0, 0, 0);
  // The round top: a drum lying front to back, its lower half inside the cabinet.
  const arch = new THREE.Mesh(bag.track(new THREE.CylinderGeometry(0.475, 0.475, 0.6, 24)), k.std(0x5a2a12, 0.3, 0.2));
  arch.rotation.x = Math.PI / 2;
  arch.position.set(0, 1.15, 0);
  jb.add(arch);
  const jbGlow = k.std(0xffb040, 0.3, 0, { emissive: 0xff8a20, emissiveIntensity: 1.4 });
  const jbTubes = k.std(0xff4a6a, 0.3, 0, { emissive: 0xff3a5a, emissiveIntensity: 1.6 });
  for (const s of [-1, 1]) k.block(jb, jbTubes, 0.06, 1.3, 0.04, s * 0.38, 0.15, 0.31);
  k.block(jb, jbGlow, 0.6, 0.42, 0.02, 0, 0.62, 0.31); // the record window
  k.block(jb, k.std(0x1a1a1a, 0.4, 0.5), 0.7, 0.3, 0.02, 0, 0.2, 0.31); // speaker grille
  k.block(jb, k.std(0xe8e0c8, 0.5, 0, { emissive: 0x8a7a50, emissiveIntensity: 0.5 }), 0.5, 0.12, 0.02, 0, 1.1, 0.31); // the title strips
  k.solidAt(-6.55, 4.75, 1.0, 0.8, 1.6);
  const jbLight = k.addLight(new THREE.PointLight(0xff7a40, 4, 4.5, 1.6), -6.0, 1.2, 4.1);
  // The pay phone, a shelf and the directory under it.
  const ph = k.onWall('s', -3.0);
  k.block(ph, black, 0.22, 0.36, 0.14, 0, 1.35, 0.07);
  k.block(ph, chrome, 0.05, 0.05, 0.03, 0, 1.6, 0.15); // coin slot
  k.block(ph, black, 0.06, 0.24, 0.06, -0.15, 1.45, 0.14); // handset
  k.block(ph, darkWood, 0.5, 0.04, 0.26, 0, 1.0, 0.13);
  k.block(ph, k.std(0xa8962a, 0.9), 0.24, 0.06, 0.18, 0.05, 1.04, 0.12); // the directory
  // The dartboard and its chalk board.
  const dart = k.onWall('s', 1.6);
  const dartTex = paint(128, 128, (c) => {
    for (let r = 60, i = 0; r > 4; r -= 7, i++) {
      c.fillStyle = i % 2 ? '#1a1a14' : '#d8cca0';
      c.beginPath();
      c.arc(64, 64, r, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#a01a14';
    c.beginPath();
    c.arc(64, 64, 5, 0, Math.PI * 2);
    c.fill();
  });
  const board = new THREE.Mesh(bag.track(new THREE.CircleGeometry(0.23, 28)), k.std(0xffffff, 0.8, 0, { map: bag.track(dartTex) }));
  board.position.set(0, 1.73, 0.04);
  dart.add(board);
  k.block(dart, k.std(0x1d2420, 0.95), 0.5, 0.6, 0.02, 0.62, 1.4, 0.01);
  k.block(dart, darkWood, 0.56, 0.66, 0.015, 0.62, 1.37, 0.0);
  // By the street door: the coat rack and the cigarette machine.
  const coat = k.piece(1.3, N + 0.35);
  k.rod(coat, darkWood, 0.025, 1.85, 0, 0, 0);
  k.rod(coat, darkWood, 0.18, 0.03, 0, 0, 0);
  k.block(coat, k.std(0x2a2420, 0.9), 0.36, 0.7, 0.2, 0.08, 1.1, 0.06); // a coat on it
  k.solidAt(1.3, N + 0.35, 0.36, 0.36, 1.9);
  const cig = k.piece(0.2, N + 0.3);
  k.block(cig, k.std(0x7a1a14, 0.4, 0.3), 0.7, 1.55, 0.45, 0, 0, 0);
  k.block(cig, k.std(0xe8dcc0, 0.4, 0, { emissive: 0x7a6a40, emissiveIntensity: 0.6 }), 0.56, 0.45, 0.02, 0, 0.95, 0.23);
  for (let i = 0; i < 6; i++) k.block(cig, chrome, 0.06, 0.05, 0.04, -0.22 + i * 0.09, 0.62, 0.24);
  k.solidAt(0.2, N + 0.3, 0.7, 0.45, 1.6);

  // ------------------------------------------------------------ ceiling: two fans, the lamps over the bar
  const fans: THREE.Object3D[] = [];
  for (const [fx, fz] of [[-2.6, -1.6], [-2.6, 2.6]]) {
    k.rod(g, brass, 0.02, 0.45, fx, H - 0.45, fz);
    k.rod(g, brass, 0.1, 0.14, fx, H - 0.59, fz);
    const blades = new THREE.Group();
    blades.position.set(fx, H - 0.53, fz);
    for (let i = 0; i < 4; i++) {
      const b = k.block(blades, darkWood, 0.6, 0.012, 0.13, 0.4, 0, 0);
      b.position.set(Math.cos((i * Math.PI) / 2) * 0.4, 0, Math.sin((i * Math.PI) / 2) * 0.4);
      b.rotation.y = (-i * Math.PI) / 2;
    }
    g.add(blades);
    fans.push(blades);
  }
  const pendantGlass = k.std(0xf4e0b0, 0.4, 0, { emissive: 0xffcf80, emissiveIntensity: 1.3 });
  for (const z of [-1.8, 0.6, 3.0]) {
    k.rod(g, black, 0.006, 1.1, COUNTER_X + 0.3, H - 1.1, z).castShadow = false;
    const pg = new THREE.Mesh(bag.track(new THREE.SphereGeometry(0.14, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2)), pendantGlass);
    pg.rotation.x = Math.PI;
    pg.position.set(COUNTER_X + 0.3, H - 1.08, z);
    g.add(pg);
  }
  const barLight = k.addLight(new THREE.PointLight(0xffc887, 16, 10, 1.3), COUNTER_X + 0.4, H - 1.3, 0.6);
  barLight.castShadow = true;
  barLight.shadow.mapSize.set(512, 512);
  barLight.shadow.bias = -0.002;
  k.addLight(new THREE.PointLight(0xffb070, 7, 7, 1.4), -5.8, 2.0, 0.2); // the booth sconces, together
  k.addLight(new THREE.PointLight(0x8a7a6a, 6, 14, 1), 0, 3.2, 0); // what the room bounces back

  k.every((dt, t) => {
    for (const f of fans) f.rotation.y += dt * 1.6;
    neonLight.intensity = Math.random() < 0.015 ? 1 : 5; // the neon buzzes
    jbLight.intensity = 3.4 + Math.sin(t * 2.2) * 0.8; // the jukebox breathes
  });

  return k.finish();
}
