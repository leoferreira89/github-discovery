import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ResourceBag } from '../kit';
import { BarDressing } from './bar-dressing';
import { hyProps } from './hy-props';
import { grime, letters, paint, Room, RoomKit } from './room-kit';
import { OUTLOOKS } from './outlook';
import { buildStreetView } from './street-view';

/**
 * The Last Call (spec 0025): the bar next to the jazz club, a long narrow room the way old bars are.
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

/** The barman's side of the counter (world coordinates): between the counter's back and the east wall, its length. */
export const BEHIND_BAR = {
  x0: BAR_ORIGIN.x + COUNTER_X + 0.8,
  x1: BAR_ORIGIN.x + W / 2,
  z0: BAR_ORIGIN.z + COUNTER_Z0,
  z1: BAR_ORIGIN.z + COUNTER_Z1,
} as const;

/** Who's in tonight (the pedestrians' models): where, which way they face (three.js yaw), and what they're doing. */
/** The bar's small sounds, by name (the engine maps them to files): `sfx` on an act is [cue, seconds into it]. */
export type BarCue = 'clink' | 'cough' | 'laugh' | 'cards' | 'chips' | 'register' | 'wipe' | 'hiccup' | 'knock' | 'coins';

export interface RoomPerson {
  name: string;
  role: 'walker' | 'smoker' | 'staff' | 'sitter' | 'bar';
  /** Their base clip, the one they rest in. */
  clip: string;
  x: number;
  z: number;
  /** Feet off the floor (on a stool's rung). */
  y?: number;
  yaw: number;
  /** What they do now and then, played once, then back to the base clip; `every`: seconds between, at random. */
  acts?: readonly { clip: string; every: readonly [number, number]; sfx?: readonly (readonly [BarCue, number])[] }[];
  /** Sounds they make on their own now and then (a cough, a laugh, cards dealt), never while they are talking. */
  noises?: { cues: readonly BarCue[]; every: readonly [number, number] };
  /** The glass in their right hand (the model carries one; it shows only for them). */
  hold?: 'pint' | 'tumbler';
  /** Talking with the others of the same group, by turns: `clip` while it's their turn, `turn` seconds each. */
  talk?: { group: string; clip: string; turn: readonly [number, number] };
  /** A tint over their clothes, so a face seen twice isn't the same man twice. */
  tint?: number;
}

/**
 * Who's in tonight, each with a reason to be there (2026-12-16). Drinkers hold their glass and drink now and then,
 * with a long while between; nobody talks unless somebody is there to hear it, and they take turns.
 */
export const BAR_PEOPLE: readonly RoomPerson[] = [
  // The barman, behind the counter by the taps, facing his customers: he wipes the counter down between orders and
  // keeps up a conversation with the regular across it.
  {
    name: 'commuter',
    role: 'bar',
    clip: 'idle',
    ...at(5.0, 0.1),
    yaw: Math.PI / 2 - 0.25,
    acts: [{ clip: 'wipe', every: [14, 30], sfx: [['wipe', 0.8], ['wipe', 3.4], ['clink', 6.2]] }],
    noises: { cues: ['clink', 'register', 'coins', 'clink'], every: [12, 28] },
    talk: { group: 'counter', clip: 'talk', turn: [3, 6] },
  },
  // The regular standing at the bar between two stools, his pint in his hand: he drinks, slowly, and talks to the barman.
  {
    name: 'gent',
    role: 'bar',
    ...at(3.15, -0.75),
    yaw: -Math.PI / 2,
    clip: 'idle_hold',
    hold: 'pint',
    acts: [
      { clip: 'drink', every: [16, 32] },
      { clip: 'nod_hold', every: [6, 12] },
    ],
    noises: { cues: ['cough'], every: [30, 70] },
    talk: { group: 'counter', clip: 'talk_hold', turn: [4, 8] },
  },
  // At the column's ledge: a cabbie on his break, smoking, and a dock clerk with a pint. They're arguing about the fights.
  {
    name: 'cabbie',
    role: 'bar',
    clip: 'smoke',
    ...at(COLUMN.x + 0.05, COLUMN.z - 0.6),
    yaw: -0.7,
    acts: [{ clip: 'nod', every: [7, 14] }],
    noises: { cues: ['cough', 'cough', 'laugh'], every: [20, 45] },
    talk: { group: 'column', clip: 'talk', turn: [4, 9] },
  },
  {
    name: 'commuter',
    role: 'bar',
    ...at(COLUMN.x + 0.55, COLUMN.z - 1.05),
    yaw: Math.PI - 0.83,
    tint: 0x4a4a3a,
    clip: 'idle_hold',
    hold: 'pint',
    acts: [
      { clip: 'drink', every: [18, 36] },
      { clip: 'nod_hold', every: [6, 12] },
    ],
    noises: { cues: ['laugh'], every: [25, 55] },
    talk: { group: 'column', clip: 'talk_hold', turn: [3, 7] },
  },
  // The card game: two players and a hand dealt for a third who hasn't come back. They talk over the cards.
  {
    name: 'gent',
    role: 'bar',
    clip: 'sit_chair',
    ...at(CARD_TABLE.x, CARD_TABLE.z - 0.62),
    yaw: Math.PI,
    tint: 0x6a5a48,
    acts: [{ clip: 'sit_nod', every: [8, 16], sfx: [['chips', 0.6]] }],
    noises: { cues: ['cards', 'cards', 'chips'], every: [7, 16] },
    talk: { group: 'cards', clip: 'sit_talk', turn: [3, 6] },
  },
  {
    name: 'commuter',
    role: 'bar',
    clip: 'sit_chair',
    ...at(CARD_TABLE.x - 0.62, CARD_TABLE.z),
    yaw: -Math.PI / 2,
    tint: 0x4a5560,
    acts: [{ clip: 'sit_nod', every: [8, 16], sfx: [['cards', 0.4]] }],
    noises: { cues: ['laugh', 'chips'], every: [20, 45] },
    talk: { group: 'cards', clip: 'sit_talk', turn: [3, 6] },
  },
  // The singer from the club down the street, alone in a booth, waiting for somebody: she smokes and watches the door.
  { name: 'singer', role: 'bar', clip: 'sit_chair', ...at(-6.35, BOOTHS[2] + 0.62), yaw: 0, acts: [{ clip: 'sit_look', every: [9, 20] }] },
  // A drunk at the dartboard, rye in hand, swaying: he hiccups, and now and then the floor moves under him.
  {
    name: 'vagrant',
    role: 'bar',
    clip: 'drunk_hold',
    ...at(1.6, 4.35),
    yaw: Math.PI,
    hold: 'tumbler',
    acts: [
      { clip: 'hiccup', every: [6, 15], sfx: [['hiccup', 0.25]] },
      { clip: 'stumble', every: [20, 40], sfx: [['knock', 1.0], ['knock', 1.6]] },
    ],
  },
];

/** The bar's Hunyuan furniture (2026-12-16, from ChatGPT sheets): width × depth × height, front to +z. */
const BAR_PROPS = {
  stool: [0.42, 0.42, 0.78],
  pubchair: [0.42, 0.46, 0.9],
  round_table: [0.8, 0.8, 0.76],
  card_table: [0.9, 0.9, 0.78],
  booth: [1.6, 0.55, 1.42],
  counter: [1.7, 0.82, 1.1],
  backbar: [1.45, 0.55, 0.95],
  taps: [0.55, 0.3, 0.5],
  register: [0.4, 0.42, 0.45],
  coatrack: [0.5, 0.5, 1.9],
  cigmachine: [0.7, 0.45, 1.6],
} as const;

export function buildBar(bag: ResourceBag): Bar {
  const k = new RoomKit(bag, BAR_ORIGIN, W, D, H);
  const g = k.group;
  const { prop, load } = hyProps(k, bag, 'bar', BAR_PROPS);
  const dress = new BarDressing(k, bag);

  // ------------------------------------------------------------ materials
  const mahogany = k.std(0x3b1a10, 0.35);
  const darkWood = k.std(0x1e0f08, 0.5);
  const brass = k.std(0xc09a52, 0.28, 0.85);
  const chrome = k.std(0xc8ccd0, 0.18, 0.9);
  const black = k.std(0x0e0e0e, 0.5);
  // Oak boards (2026-12-15: a pub's floor, not a diner's tiles), dark with age, worn pale where the feet go.
  const boardsTex = paint(512, 512, (c, w, h) => {
    const rows = 8;
    const bh = h / rows;
    for (let r = 0; r < rows; r++) {
      let x = -Math.random() * 200;
      while (x < w) {
        const len = 140 + Math.random() * 220;
        const v = 105 + Math.random() * 40;
        c.fillStyle = `rgb(${v}, ${v * 0.62}, ${v * 0.36})`;
        c.fillRect(x, r * bh, len, bh);
        for (let i = 0; i < 6; i++) {
          c.fillStyle = `rgba(30, 16, 8, ${0.12 + Math.random() * 0.15})`;
          c.fillRect(x, r * bh + Math.random() * bh, len, 1 + Math.random());
        }
        c.fillStyle = 'rgba(14, 8, 4, 0.9)';
        c.fillRect(x, r * bh, 2, bh); // the butt joint
        c.fillStyle = 'rgba(20, 10, 6, 0.6)';
        c.fillRect(x + 8, r * bh + bh / 2 - 1, 3, 3); // a nail
        c.fillRect(x + len - 10, r * bh + bh / 2 - 1, 3, 3);
        x += len;
      }
      c.fillStyle = 'rgba(12, 6, 2, 0.95)';
      c.fillRect(0, r * bh + bh - 2, w, 2);
    }
    grime(c, w, h, 1.4);
  });
  const paperTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#2e4a36';
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) {
      c.fillStyle = 'rgba(190, 150, 80, 0.22)';
      c.fillRect(x + 14, 0, 3, h);
      for (let y = 8; y < h; y += 32) {
        c.fillStyle = 'rgba(190, 150, 80, 0.16)';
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
  k.floor(k.textured(boardsTex, W / 3.2, D / 3.2, { roughness: 0.6 }));
  k.ceiling(k.textured(tinTex, W / 1.5, D / 1.5, { roughness: 0.6, metalness: 0.3 }));
  k.lid();
  const paper = k.textured(paperTex, 1, 1, { roughness: 0.9 });
  const wains = { mat: mahogany, trim: darkWood, height: 1.55 };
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
  buildStreetView(k, bag, N - 0.12, BIG.from, SMALL.to, { across: OUTLOOKS.bar });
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

  // ------------------------------------------------------------ the pub's bones: beams across, a plate rail
  // Dark oak beams across the ceiling, and a shelf of old plates and jugs running round above the panelling.
  for (let x = -W / 2 + 1.2; x < W / 2; x += 2.4) k.block(g, darkWood, 0.24, 0.26, D, x, H - 0.26, 0);
  k.block(g, darkWood, W, 0.2, 0.22, 0, H - 0.46, 0); // the long beam they sit on
  for (const side of ['s', 'w'] as const) {
    const len = side === 's' ? W : D;
    const r = k.onWall(side, 0);
    k.block(r, darkWood, len, 0.04, 0.14, 0, 2.35, 0.07);
    for (let p = -len / 2 + 0.4; p < len / 2 - 0.3; p += 0.42 + Math.random() * 0.3) {
      if (Math.random() < 0.5) {
        const plate = new THREE.Mesh(bag.track(new THREE.CircleGeometry(0.13, 18)), k.std([0xe8e0cc, 0x3a5a8a, 0xb89a5a][Math.floor(Math.random() * 3)], 0.4));
        plate.position.set(p, 2.52, 0.06);
        plate.rotation.x = -0.12;
        r.add(plate);
      } else k.rod(r, k.std([0x8a5a2a, 0xd8ccb0, 0x4a4a4a][Math.floor(Math.random() * 3)], 0.5), 0.06, 0.16, p, 2.39, 0.07); // a jug
    }
  }
  // Pewter tankards on hooks along a rail over the bar.
  const pewter = k.std(0x8a8c88, 0.35, 0.75);
  const tank = k.rod(g, darkWood, 0.03, COUNTER_Z1 - COUNTER_Z0, COUNTER_X + 0.3, 2.3, (COUNTER_Z0 + COUNTER_Z1) / 2);
  tank.rotation.x = Math.PI / 2;
  tank.position.y = 2.3;
  for (let z = COUNTER_Z0 + 0.4; z < COUNTER_Z1 - 0.3; z += 0.32) {
    k.rod(g, pewter, 0.045, 0.14, COUNTER_X + 0.3, 2.08, z);
    k.block(g, pewter, 0.015, 0.08, 0.02, COUNTER_X + 0.35, 2.12, z); // the handle
  }
  // A chalkboard by the door: tonight's beer and the pie.
  const chalk = k.onWall('w', -3.6);
  k.block(chalk, darkWood, 1.0, 0.74, 0.04, 0, 1.62, 0.02);
  const menu = letters('ALE · 15¢\nSTOUT · 20¢\nRYE · 35¢\nPIE & PEAS · 25¢', 512, 360, '#e8e4d6', '#1a1e1a', 'bold 46px Georgia, serif');
  k.plane(chalk, k.std(0xffffff, 0.95, 0, { map: bag.track(menu) }), 0.9, 0.64, 0, 1.99, 0.045);

  // ------------------------------------------------------------ the bar counter (east side, front to back)
  // Four sections down the room, their panelled fronts to the customers, and two more back to the east wall.
  for (let i = 0; i < 4; i++) prop('counter', COUNTER_X + 0.41, COUNTER_Z0 + 0.85 + i * 1.7, -Math.PI / 2, 0, false);
  for (let i = 0; i < 2; i++) prop('counter', COUNTER_X + 0.85 + i * 1.7, COUNTER_Z1 + 0.41, 0, 0, false);
  k.solid(COUNTER_X, COUNTER_X + 0.62, COUNTER_Z0, COUNTER_Z1 + 0.62, 0, 1.1);
  k.solid(COUNTER_X, W / 2, COUNTER_Z1, COUNTER_Z1 + 0.62, 0, 1.1);
  // On the counter: the cash register at the door end, three beer taps, glasses, a bowl of nuts, a tip jar.
  prop('register', COUNTER_X + 0.45, COUNTER_Z0 + 0.45, Math.PI / 2, 1.1, false); // its keys to the barman
  prop('taps', COUNTER_X + 0.45, 0.57, -Math.PI / 2, 1.1, false);
  const glassMat = k.std(0xcfe0e8, 0.05, 0.1, { transparent: true, opacity: 0.35 });
  // The regular's pint, one half gone, one drained; mats under them, and the barman's towel by the taps.
  for (const [x, z, full] of [
    [COUNTER_X + 0.18, -0.75, 0.9],
    [COUNTER_X + 0.2, 1.6, 0.45],
    [COUNTER_X + 0.16, 2.6, 0],
  ] as const) {
    dress.mat(x, 1.1, z);
    if (z !== -0.75) dress.pint(x, 1.103, z, full); // the regular's is in his hand
  }
  dress.towel(COUNTER_X + 0.05, 1.1, 1.05);
  for (let i = 0; i < 4; i++) dress.pint(COUNTER_X + 0.62, 1.1, -1.05 + i * 0.09, 0); // clean glasses, waiting
  dress.ashtray(COUNTER_X + 0.22, 1.1, -1.3, 4);
  k.rod(g, k.std(0x8a6a3a, 0.8), 0.08, 0.05, COUNTER_X + 0.25, 1.1, -1.7); // nuts
  k.rod(g, glassMat, 0.06, 0.16, COUNTER_X + 0.3, 1.1, -2.2); // tip jar
  // Hart's stool, the last one: an ashtray in front of it, clean. Nobody's sat there for three nights.
  k.rod(g, k.std(0x3a3a3a, 0.4, 0.6), 0.07, 0.025, COUNTER_X + 0.2, 1.1, STOOLS[6]);
  // The stools.
  for (const z of STOOLS) {
    prop('stool', STOOL_X, z, Math.PI / 2, 0, false);
    k.solidAt(STOOL_X, z, 0.34, 0.34, 0.8);
  }

  // ------------------------------------------------------------ the back bar: cabinets, mirror, bottles (east wall)
  const BB0 = -2.4;
  const BB1 = 3.4;
  const bbz = (BB0 + BB1) / 2;
  const bbLen = BB1 - BB0;
  for (let i = 0; i < 4; i++) prop('backbar', W / 2 - 0.28, BB0 + 0.725 + i * 1.45, -Math.PI / 2, 0, false);
  k.solid(W / 2 - 0.56, W / 2, BB0, BB1, 0, 1.0);
  dress.mirror(bbLen - 0.3, 1.25, W / 2 - 0.03, 1.75, bbz, -Math.PI / 2); // the mirror, a real one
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
    // The two settles face each other across it.
    prop('booth', -W / 2 + 0.85, c - 0.78, 0, 0, false);
    prop('booth', -W / 2 + 0.85, c + 0.78, Math.PI, 0, false);
    // A brass sconce over each table, and what's on it.
    k.block(b, brass, 0.06, 0.18, 0.1, 0.05, 1.7, 0);
    const shade = k.rod(b, k.std(0xf3d9a0, 0.6, 0, { emissive: 0xffc070, emissiveIntensity: 0.9 }), 0.09, 0.14, 0.15, 1.78, 0, 0.06);
    shade.castShadow = false;
    if (i !== 2) {
      dress.mat(-W / 2 + 0.9, 0.77, c + 0.15);
      dress.pint(-W / 2 + 0.9, 0.773, c + 0.15, i === 0 ? 0.3 : 0);
    }
    dress.ashtray(-W / 2 + 1.15, 0.77, c - 0.1, i === 2 ? 2 : 1 + i);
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
  dress.pint(COLUMN.x - 0.22, 1.13, COLUMN.z - 0.15, 0.6); // the cabbie's
  dress.ashtray(COLUMN.x, 1.13, COLUMN.z - 0.3, 3);
  const chair = (x: number, z: number, rotY: number) => {
    prop('pubchair', x, z, rotY, 0, false);
    k.solidAt(x, z, 0.44, 0.44, 0.5);
  };
  const roundTable = (x: number, z: number) => {
    prop('round_table', x, z, Math.random() * Math.PI, 0, false);
    k.solidAt(x, z, 0.8, 0.8, 0.78);
  };
  // By the big window: a round table for two.
  roundTable(-3.6, -3.4);
  chair(-3.6, -2.75, Math.PI);
  chair(-4.25, -3.65, Math.PI / 2);
  dress.pint(-3.5, 0.76, -3.3, 0.1);
  dress.paper(-3.75, 0.76, -3.45, 0.5);
  // The card game under its own lamp.
  const ct = CARD_TABLE;
  prop('card_table', ct.x, ct.z, 0, 0, false);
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
  dress.pint(ct.x + 0.3, 0.782, ct.z - 0.3, 0.55);
  dress.pint(ct.x - 0.3, 0.782, ct.z + 0.3, 0.2);
  dress.ashtray(ct.x + 0.3, 0.782, ct.z + 0.28, 6);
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
  k.keep(jb); // its boxes hide when the model comes in, and the record turns while a song plays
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
  // A record on the turntable behind the window, turning while a song plays.
  const record = new THREE.Mesh(bag.track(new THREE.CylinderGeometry(0.15, 0.15, 0.01, 24)), k.std(0x111111, 0.25, 0.3));
  record.rotation.x = Math.PI / 2;
  record.position.set(0, 0.83, 0.33);
  jb.add(record);
  const label = new THREE.Mesh(bag.track(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 16)), k.std(0xb01a14, 0.6));
  label.rotation.x = Math.PI / 2;
  label.position.set(0.0, 0.83, 0.335);
  jb.add(label);
  const spin = new THREE.Mesh(bag.track(new THREE.BoxGeometry(0.02, 0.06, 0.013)), k.std(0xe8e0c8, 0.6));
  spin.position.set(0.03, 0.83, 0.336);
  jb.add(spin);
  let playing = false;
  const tubeColor = new THREE.Color();
  // The Hunyuan jukebox (2026-12-15, from a ChatGPT sheet): it takes the boxes' place once it loads, and glows by its
  // own painted colours (its texture as its emissive map), brighter while a song plays.
  const jbModelMats: THREE.MeshStandardMaterial[] = [];
  loadJukebox(bag, (model) => {
    for (const c of jb.children) c.visible = false; // the boxes, and the record behind their window
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = true;
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.emissive = new THREE.Color(0xffffff);
      mat.emissiveMap = mat.map;
      mat.emissiveIntensity = 0.22;
      jbModelMats.push(mat);
    });
    jb.add(model);
  });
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
  prop('coatrack', 1.3, N + 0.35, 0.4, 0, false);
  k.solidAt(1.3, N + 0.35, 0.36, 0.36, 1.9);
  prop('cigmachine', 0.2, N + 0.3, 0, 0, false);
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
  k.addLight(new THREE.PointLight(0xa08a6a, 9, 15, 1), 0, 3.0, 0); // what the room bounces back

  k.every((dt, t) => {
    for (const f of fans) f.rotation.y += dt * 1.6;
    neonLight.intensity = Math.random() < 0.015 ? 1 : 5; // the neon buzzes
    if (!playing) {
      jbLight.intensity = 3.4 + Math.sin(t * 2.2) * 0.8; // the jukebox breathes
      for (const m of jbModelMats) m.emissiveIntensity = 0.22 + Math.sin(t * 2.2) * 0.04;
      return;
    }
    // Playing: the tubes run through their colours, the light pulses, the record turns.
    tubeColor.setHSL((t * 0.08) % 1, 0.85, 0.55);
    jbTubes.emissive.copy(tubeColor);
    jbTubes.emissiveIntensity = 2.2 + Math.sin(t * 6) * 0.4;
    jbGlow.emissiveIntensity = 2.0;
    jbLight.color.copy(tubeColor).lerp(new THREE.Color(0xff7a40), 0.5);
    jbLight.intensity = 6 + Math.sin(t * 6) * 1.2;
    for (const m of jbModelMats) m.emissiveIntensity = 0.45 + Math.sin(t * 6) * 0.1;
    spin.position.set(Math.cos(t * 3.5) * 0.03, 0.83 + Math.sin(t * 3.5) * 0.03, 0.336);
    spin.rotation.z = t * 3.5;
  });

  const setJukebox = (on: boolean) => {
    playing = on;
    if (on) return;
    jbTubes.emissive.setHex(0xff3a5a);
    jbTubes.emissiveIntensity = 1.6;
    jbGlow.emissiveIntensity = 1.4;
    jbLight.color.setHex(0xff7a40);
  };
  // Smoke under the ceiling, thickest over the card game, the booths and along the bar.
  dress.smoke([
    { x: CARD_TABLE.x, z: CARD_TABLE.z, y: 2.5, r: 2.6 },
    { x: -5.8, z: -1.0, y: 2.7, r: 3.0 },
    { x: -5.8, z: 3.0, y: 2.7, r: 3.0 },
    { x: COUNTER_X - 0.5, z: -1.5, y: 2.8, r: 2.8 },
    { x: COUNTER_X - 0.5, z: 2.0, y: 2.8, r: 2.8 },
    { x: COLUMN.x, z: COLUMN.z, y: 2.4, r: 2.2 },
  ]);
  // Ends on the boards under the stools, where a night's worth get ground out.
  for (let i = 0; i < 26; i++) {
    const b = k.rod(g, k.std(0xcfc4a8, 0.9), 0.005, 0.025, STOOL_X - 0.5 + Math.random() * 0.8, 0.003, -2.6 + Math.random() * 6.4);
    b.rotation.z = Math.PI / 2;
    b.rotation.y = Math.random() * Math.PI;
    b.castShadow = false;
  }
  load();
  return { ...k.finish(), setJukebox };
}

/** The Last Call, and its jukebox: lit up and turning while a song plays (spec 0025). */
export interface Bar extends Room {
  setJukebox(on: boolean): void;
}

/** The jukebox's model: public/models/hy/bar/prop_jukebox.glb (Draco). Keeps the boxes if it cannot load. */
function loadJukebox(bag: ResourceBag, done: (model: THREE.Object3D) => void): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !('fetch' in window)) return;
  const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('draco/'));
  loader
    .loadAsync('models/hy/bar/prop_jukebox.glb')
    .then((gltf) => {
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        bag.track(m.geometry);
        bag.track(m.material as THREE.Material);
      });
      done(gltf.scene);
    })
    .catch(() => console.warn('The jukebox model failed to load; keeping its boxes.'));
}
