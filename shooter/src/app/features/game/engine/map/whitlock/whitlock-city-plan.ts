import * as THREE from 'three';
import { WX } from './whitlock-layout';

/**
 * The plan of the city round the Whitlock (whitlock-skyline.ts builds its blocks, whitlock-city-streets.ts its streets):
 * where the streets run and how wide, what the map and its builders already stand on, where the street lamps go, and
 * the rounds the traffic drives and the people walk. Local coordinates (x along the map, WX off in the world).
 */

/** Map-local x → world. */
export const X = (lx: number): number => WX + lx;
/** Where the views are from (the roofs' middle, local): the city is built out to R from here. */
export const O = { x: 55, z: -13 } as const;
export const R = 205;
/** The ring card's radius (past every block). */
export const RING = 212;

/** What is already built round the map (the other builders'), with a margin: no block of ours goes in it. */
export const TAKEN: readonly Rect[] = [
  [-1.4, 89.4, -38.4, 18.4],
  [-30.4, -13.6, -46.4, 46.4],
  [101.6, 120.4, -46.4, 46.4],
];

/** The map's two cross streets (their own road and pavements, whitlock-street.ts): ours carry on from their ends. */
export const CROSS_STREETS: readonly Rect[] = [
  [-14, -1, -46, 46],
  [89, 102, -46, 46],
];

/**
 * Where our streets' ground must not go: the map itself (its rows, the alley, the avenue), its two cross streets, the
 * blocks across them; the river. (Their far ends were closed by blocks till 2026-12-21; the user, from the avenue: "the
 * road is blocked with buildings". Now the streets run on into the city, ours from z ±46.)
 */
export const OWN_GROUND: readonly Rect[] = [[-1, 89, -38, 18], ...CROSS_STREETS, [-30, -14, -46, 46], [102, 120, -46, 46]];

/**
 * The cars parked down the two cross streets (local x, z; the way the nose points along z), at the kerbs clear of the
 * lanes (laneOf), of the crossings' turns and of the avenue's mouth: seen from the avenue, the streets are lived in.
 */
export const PARKED: readonly (readonly [number, number, 1 | -1])[] = [
  // The west street: the east kerb's cars face north (as traffic runs), the west kerb's south.
  [-4.0, -15.5, -1],
  [-4.0, -29.5, -1],
  [-11.0, -21.0, 1],
  [-11.0, 11.5, 1],
  [-4.0, 36.5, -1],
  [-11.0, 58.0, 1],
  [-4.0, -63.0, -1],
  // The east street.
  [99.0, -13.0, -1],
  [92.0, -26.0, 1],
  [92.0, 13.5, 1],
  [99.0, 34.0, -1],
  [92.0, -61.0, 1],
  [99.0, 60.0, -1],
];

/** x0, x1, z0, z1. */
export type Rect = readonly [number, number, number, number];

/** The streets (local): north-south ones by x, east-west by z, each [centre, width]. The cross streets and the alley's
 * back row are the map's; these carry on past them. */
export const NS: readonly [number, number][] = [
  [-170, 10],
  [-127, 10],
  [-68, 10],
  [-38, 16],
  [-7.5, 13],
  [44, 10],
  [95.5, 13],
  [128, 16],
  [168, 12],
  [215, 12],
];
export const EW: readonly [number, number][] = [
  [-200, 12],
  [-150, 10],
  [-100, 12],
  [-43, 10],
  [23, 10],
  [75, 12],
  [128, 10],
  [180, 12],
  [230, 10],
];
/** The river (local x), west under the bluff; its water's height. */
export const RIVER = { x0: -112, x1: -80, y: -24 } as const;
/** The El on the west avenue: its two tracks' x (local), the deck's top, how far it runs either way. */
export const EL = { x: -38, tracks: [-39.3, -36.7], deck: 12, z0: -178, z1: 178, cars: 4, car: 13.5, speed: 10, loop: 800 } as const;
/** The high bridge across the river: its line (local z), its ends, its deck and its towers. */
export const BRIDGE = { z: 95, x0: -64, x1: -136, deck: 6, towers: [-86, -112], top: 34 } as const;
/** The avenue with the streetcar line (its x), and how far the cars run up and down it. */
export const TRAM = { x: 128, z0: -146, z1: 124 } as const;

/** The ground under a point (local): flat on the hill, falling to the river in the west, the far bank low and flat. */
export function groundAt(lx: number, z: number): number {
  void z;
  if (lx < RIVER.x0) return -21;
  const t = THREE.MathUtils.clamp((-20 - lx) / (-20 - RIVER.x1), 0, 1);
  return -22 * t * t * (3 - 2 * t);
}

/** A seeded random (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const lin = (hex: number): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/**
 * The scene's fog, as a share (0 clear, 1 all fog), and its colour; two hashes. For every shader of the city.
 * Near by it is the scene's own; past 80 m it thickens ever slower (spec 0056 A6), so there is still something of the
 * city left to see at a kilometre (three's squared fog has all of it gone by 250 m). Its colour is the night sky's at
 * that height, not the horizon's all the way up: a far tower goes into the sky behind it, never paler than it.
 */
export const FOG_K = /* glsl */ `
#include <fog_pars_fragment>
float fogK() {
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float d = vFogDepth > 80.0 ? 80.0 * (1.0 + 0.6 * log(vFogDepth / 80.0)) : vFogDepth;
      return 1.0 - exp(-fogDensity * fogDensity * d * d);
    #else
      return smoothstep(fogNear, fogFar, vFogDepth);
    #endif
  #else
    return 0.0;
  #endif
}
vec3 fogTint() {
  #ifdef USE_FOG
    float up = normalize(vFogWorld - cameraPosition).y;
    return fogColor * mix(vec3(1.0), vec3(0.42, 0.44, 0.58), smoothstep(0.04, 0.38, up));
  #else
    return vec3(0.0);
  #endif
}
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float h31(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
`;

// ---------------------------------------------------------------- the streets' cross-section

/** A street: which way it runs ('x' east-west, at z = c; 'z' north-south, at x = c), its width, its road's. */
export interface Street {
  along: 'x' | 'z';
  c: number;
  w: number;
  /** Half the road's width (kerb to kerb). */
  road: number;
  /** The streetcar's tracks down its middle. */
  tram: boolean;
}

/** Pavements 2 m (2.5 on the wide avenues), the road the rest. */
const street = (along: 'x' | 'z', [c, w]: readonly [number, number]): Street => ({ along, c, w, road: w / 2 - (w >= 16 ? 2.5 : 2), tram: along === 'z' && c === TRAM.x });
export const STREETS_NS: readonly Street[] = NS.map((s) => street('z', s));
export const STREETS_EW: readonly Street[] = EW.map((s) => street('x', s));

/**
 * The lane a car keeps (off the street's middle): out past the El's columns on the El's avenue, past the tracks on the
 * streetcar's; close in on the map's two cross streets (13 m), so cars parked at their kerbs (PARKED) are passed clear.
 */
export const laneOf = (s: Street): number => (s.w >= 16 ? 4.0 : s.w === 12 ? 2.0 : 1.5);

/** Rect minus rects: what is left, in rects. */
export function subtract(r: Rect, cut: readonly Rect[]): Rect[] {
  let out: Rect[] = [r];
  for (const [a0, a1, b0, b1] of cut) {
    const next: Rect[] = [];
    for (const q of out) {
      const [x0, x1, z0, z1] = q;
      if (a1 <= x0 || a0 >= x1 || b1 <= z0 || b0 >= z1) {
        next.push(q);
        continue;
      }
      if (a0 > x0) next.push([x0, a0, z0, z1]);
      if (a1 < x1) next.push([a1, x1, z0, z1]);
      const cx0 = Math.max(x0, a0);
      const cx1 = Math.min(x1, a1);
      if (b0 > z0) next.push([cx0, cx1, z0, b0]);
      if (b1 < z1) next.push([cx0, cx1, b1, z1]);
    }
    out = next;
  }
  return out.filter(([x0, x1, z0, z1]) => x1 - x0 > 0.05 && z1 - z0 > 0.05);
}

const RIVER_CUT: Rect = [RIVER.x0, RIVER.x1, -1000, 1000];
const CUT: readonly Rect[] = [...OWN_GROUND, RIVER_CUT];
/** How far out the streets go (a square round O, the ring's corners in the fog). */
const EXTENT = RING + 4;
/** Nearest distance of a rect to O. */
export const rectDist = ([x0, x1, z0, z1]: Rect): number => Math.hypot(Math.max(x0 - O.x, O.x - x1, 0), Math.max(z0 - O.z, O.z - z1, 0));

/** A piece of street ground: a stretch between two crossings (one street), or a crossing (both). */
export interface StreetPiece {
  rect: Rect;
  a: Street;
  /** The crossing street (crossings only). */
  b?: Street;
  /** The stretch's ends along it (its lamps are spaced between them), and how many lamps. */
  s0: number;
  s1: number;
  lamps: number;
  /**
   * A crossing's dead ends: where a street stops at it (into the map's walls, at the river), the pavement runs across.
   * Bits: 1 street a goes no further to −z, 2 nor to +z; 4 street b none to −x, 8 nor to +x.
   */
  ends: number;
}

/** Every piece of our streets' ground, cut round the map's own and the river, none past the ring. */
export function streetPieces(): StreetPiece[] {
  const out: StreetPiece[] = [];
  const push = (rect: Rect, p: Omit<StreetPiece, 'rect'>): void => {
    for (const q of subtract(rect, CUT)) if (rectDist(q) < RING) out.push({ ...p, rect: q });
  };
  const run = (a: Street, cross: readonly Street[]): void => {
    // The stretches between the crossings (and out past the last ones to the edge).
    const base = a.along === 'x' ? O.x : O.z;
    const ends = [base - EXTENT, ...cross.flatMap((b) => [b.c - b.w / 2, b.c + b.w / 2]), base + EXTENT];
    for (let i = 0; i < ends.length; i += 2) {
      const s0 = ends[i];
      const s1 = ends[i + 1];
      if (s1 - s0 < 0.5) continue;
      const lamps = Math.max(1, Math.round((s1 - s0) / 24));
      const rect: Rect = a.along === 'x' ? [s0, s1, a.c - a.w / 2, a.c + a.w / 2] : [a.c - a.w / 2, a.c + a.w / 2, s0, s1];
      push(rect, { a, s0, s1, lamps, ends: 0 });
    }
  };
  for (const a of STREETS_NS) run(a, STREETS_EW);
  for (const a of STREETS_EW) run(a, STREETS_NS);
  for (const a of STREETS_NS) {
    for (const b of STREETS_EW) push([a.c - a.w / 2, a.c + a.w / 2, b.c - b.w / 2, b.c + b.w / 2], { a, b, s0: 0, s1: 0, lamps: 0, ends: 0 });
  }
  const meets = (p: StreetPiece, s: Street, x0: number, x1: number, z0: number, z1: number): boolean =>
    out.some((q) => !q.b && q.a === s && q.rect[0] < x1 + 0.01 && q.rect[1] > x0 - 0.01 && q.rect[2] < z1 + 0.01 && q.rect[3] > z0 - 0.01 && q !== p);
  for (const p of out) {
    if (!p.b) continue;
    const [x0, x1, z0, z1] = p.rect;
    if (!meets(p, p.a, x0 + 0.1, x1 - 0.1, z0, z0)) p.ends |= 1;
    if (!meets(p, p.a, x0 + 0.1, x1 - 0.1, z1, z1)) p.ends |= 2;
    if (!meets(p, p.b, x0, x0, z0 + 0.1, z1 - 0.1)) p.ends |= 4;
    if (!meets(p, p.b, x1, x1, z0 + 0.1, z1 - 0.1)) p.ends |= 8;
  }
  return out;
}

/** A street lamp: its post's foot, which way its arm reaches (to the road), its lantern's spot. */
export interface CityLamp {
  x: number;
  z: number;
  nx: number;
  nz: number;
  hx: number;
  hz: number;
}

/** The lantern's height; how far out over the kerb the arm reaches. */
export const LAMP_H = 4.9;
export const LAMP_REACH = 1.0;

/**
 * The lamps along a stretch: n of them, evenly, on alternate sides, the post 0.45 m in from the kerb, the lantern out
 * over the gutter (the street shader puts the same ones' pools on the ground: keep the two in step).
 */
export function stretchLamps(p: StreetPiece): CityLamp[] {
  const out: CityLamp[] = [];
  if (p.b || p.lamps < 1) return out;
  const sp = (p.s1 - p.s0) / p.lamps;
  for (let k = 0; k < p.lamps; k++) {
    const s = p.s0 + (k + 0.5) * sp;
    const side = k % 2 === 0 ? -1 : 1;
    const t = side * (p.a.road + 0.45);
    const th = side * (p.a.road + 0.45 - LAMP_REACH);
    const [x, z, hx, hz] = p.a.along === 'x' ? [s, p.a.c + t, s, p.a.c + th] : [p.a.c + t, s, p.a.c + th, s];
    const [x0, x1, z0, z1] = p.rect;
    if (x < x0 - 0.01 || x > x1 + 0.01 || z < z0 - 0.01 || z > z1 + 0.01) continue;
    out.push({ x, z, nx: p.a.along === 'x' ? 0 : -side, nz: p.a.along === 'x' ? -side : 0, hx, hz });
  }
  return out;
}

/** A crossing's two lamps, on its north-west and south-east corners, leaning in over it (the shader's the same). */
export function crossingLamps(p: StreetPiece): CityLamp[] {
  const out: CityLamp[] = [];
  if (!p.b) return out;
  const [x0, x1, z0, z1] = p.rect;
  for (const k of [-1, 1]) {
    const x = p.a.c + k * (p.a.road + 0.45);
    const z = p.b.c + k * (p.b.road + 0.45);
    if (x < x0 - 0.01 || x > x1 + 0.01 || z < z0 - 0.01 || z > z1 + 0.01) continue;
    const r = LAMP_REACH * 0.7;
    out.push({ x, z, nx: -k * 0.7071, nz: -k * 0.7071, hx: x - k * r, hz: z - k * r });
  }
  return out;
}

/**
 * The lamps down the map's own two cross streets (2026-12-21: from the avenue they were dark): two a side, alternate,
 * clear of the avenue's mouth, the post 0.45 m in from the kerb as ours are.
 */
export function crossStreetLamps(): CityLamp[] {
  const out: CityLamp[] = [];
  for (const s of STREETS_NS.filter((q) => CROSS_STREETS.some((r) => Math.abs((r[0] + r[1]) / 2 - q.c) < 0.01))) {
    for (const [z, side] of [
      [-36, -1],
      [-15, 1],
      [15, -1],
      [36, 1],
    ] as const) {
      out.push({ x: s.c + side * (s.road + 0.45), z, nx: -side, nz: 0, hx: s.c + side * (s.road + 0.45 - LAMP_REACH), hz: z });
    }
  }
  return out;
}

/** Every street lamp of ours (none of the map's avenue's own), within R of O. */
export function cityLamps(): CityLamp[] {
  return [...streetPieces().flatMap((p) => (p.b ? crossingLamps(p) : stretchLamps(p))), ...crossStreetLamps()].filter((l) => Math.hypot(l.x - O.x, l.z - O.z) < R);
}

// ---------------------------------------------------------------- the rounds

/** A closed round (local x, z: the streets' middles), driven or walked anticlockwise (seen from above, north up). */
export type Round = readonly (readonly [number, number])[];

/** Which street a straight run of a round is on (its middle at c, running along `along`). */
export function streetAt(along: 'x' | 'z', c: number): Street | undefined {
  return (along === 'x' ? STREETS_EW : STREETS_NS).find((s) => Math.abs(s.c - c) < 0.01);
}

/** How many of trafficRounds' first rounds are the map's own (round it, and the six about it). */
export const NEAR_ROUNDS = 7;

/**
 * The rounds the traffic drives: the faces of the street net, each the same way round, so every street between two of
 * them is driven once each way (and no two cars share a lane). Round the map; the six either side of it (out to the
 * El's avenue and the streetcar's, north to the 100s, south to the 75s, the map's street 44 between, the cross streets
 * dividing them); the grid's cells beyond, the river's (and the bridge's: its lamps are the skyline's) left out.
 */
export function trafficRounds(): Round[] {
  const out: Round[] = [
    [
      [-7.5, -43],
      [95.5, -43],
      [95.5, 23],
      [-7.5, 23],
    ],
    // Either side of the map, split down its cross streets (2026-12-21), so they carry traffic both ways on out into
    // the city, past the map's ends: the west half's, out to the El's avenue; north of the map; south of it.
    [
      [-38, -100],
      [-7.5, -100],
      [-7.5, 75],
      [-38, 75],
    ],
    [
      [-7.5, -100],
      [44, -100],
      [44, -43],
      [-7.5, -43],
    ],
    [
      [-7.5, 23],
      [44, 23],
      [44, 75],
      [-7.5, 75],
    ],
    // The east half's: out to the streetcar's avenue; north; south.
    [
      [95.5, -100],
      [128, -100],
      [128, 75],
      [95.5, 75],
    ],
    [
      [44, -100],
      [95.5, -100],
      [95.5, -43],
      [44, -43],
    ],
    [
      [44, 23],
      [95.5, 23],
      [95.5, 75],
      [44, 75],
    ],
  ];
  const xs = [-170, -127, -68, -38, 44, 128, 168, 215];
  const zs = [-200, -150, -100, 75, 128, 180, 230];
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      const [x0, x1, z0, z1] = [xs[i], xs[i + 1], zs[j], zs[j + 1]];
      if (x0 === -127) continue; // the river
      if (x0 >= -38 && x1 <= 128 && z0 >= -100 && z1 <= 75) continue; // the halves round the map
      if (Math.hypot((x0 + x1) / 2 - O.x, (z0 + z1) / 2 - O.z) > 190) continue;
      out.push([
        [x0, z0],
        [x1, z0],
        [x1, z1],
        [x0, z1],
      ]);
    }
  }
  return out;
}

/**
 * The blocks whose pavements people walk round, within `within` of O: each the path round it (local x0, x1, z0, z1:
 * the pavements' middles) and how near O it is. None whose path would go through what the map has built; round the map
 * itself on its cross streets' pavements, the back street's and the far row's.
 */
export function walkRounds(within: number): { path: Rect; near: number; sparse?: boolean }[] {
  // A quarter of a metre in from the pavement's middle: the two ways pass clear of the lamp posts at the kerb.
  const out: { path: Rect; near: number; sparse?: boolean }[] = [{ path: [-1.75, 89.75, -38.75, 18.75], near: 0 }];
  const xs = STREETS_NS;
  const zs = STREETS_EW;
  const half = (s: Street): number => (s.w / 2 - s.road) / 2 - 0.25;
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      const rect: Rect = [xs[i].c + xs[i].w / 2, xs[i + 1].c - xs[i + 1].w / 2, zs[j].c + zs[j].w / 2, zs[j + 1].c - zs[j + 1].w / 2];
      if (rect[1] > RIVER.x0 - 6 && rect[0] < RIVER.x1 + 6) continue;
      const d = rectDist(rect);
      if (d > within) continue;
      const path: Rect = [rect[0] - half(xs[i]), rect[1] + half(xs[i + 1]), rect[2] - half(zs[j]), rect[3] + half(zs[j + 1])];
      const [x0, x1, z0, z1] = path;
      const sides: Rect[] = [
        [x0 - 0.5, x1 + 0.5, z0 - 0.5, z0 + 0.5],
        [x0 - 0.5, x1 + 0.5, z1 - 0.5, z1 + 0.5],
        [x0 - 0.5, x0 + 0.5, z0 - 0.5, z1 + 0.5],
        [x1 - 0.5, x1 + 0.5, z0 - 0.5, z1 + 0.5],
      ];
      // (The cross streets' own pavements they may walk: the blocks down them are walked round on them too, by fewer.)
      const over = (g: Rect): boolean => sides.some((s) => s[0] < g[1] && s[1] > g[0] && s[2] < g[3] && s[3] > g[2]);
      if (OWN_GROUND.some((g) => !CROSS_STREETS.includes(g) && over(g))) continue;
      // (Those on them or at their ends, the rounds that came with the streets running on: sparse.)
      const sparse = CROSS_STREETS.some(([a0, a1]) => over([a0, a1, -62, 62]));
      out.push({ path, near: d, ...(sparse ? { sparse } : {}) });
    }
  }
  return out;
}
