import * as THREE from 'three';
import { baked } from '../baked-textures';
import type { ResourceBag } from '../kit';
import { FOG_K, O, rng, X } from './whitlock-city-plan';

/**
 * The far city (spec 0056 A6; the user, from the roofs: "missing buildings and life. Go wild"): past the last of the
 * skyline's own blocks (205 m), a whole New York of 1946 out to a kilometre: three rows of roofs climbing away, office
 * towers with their setbacks and masts, apartment houses, steeples, a power house, gas holders; midtown massed over the
 * river in the west, downtown in the south; a great bridge in the gap to the east, strung with lamps, a train over it
 * now and then; a landmark closing the view down each of the map's four street ends.
 *
 * - The buildings are cards: thirty-odd original ones modelled and rendered offline (tools/blender/skyline_cards.py),
 *   each at a slant so two of its faces show, in one atlas of masks: how light the wall is, the windows lit all night,
 *   the ones that come and go, the outline. The colour, the haze and the life are the shader's. They stand at their true
 *   distances (260 m to 1 km, and he moves 90 m), so they slide past each other as real ones would and never look flat.
 * - They are past the camera's far plane (250 m), so like the sky they are drawn at it: behind everything solid. No
 *   depth is written: they are in order in the index, the far ones first. The edges are blended, not cut.
 * - The haze is the city's own (FOG_K), its colour the night sky's at that height: the far ones go into the sky, by
 *   night or in the blue hour (the scene's fog colour carries both).
 * - The life, all in the vertex and pixel shader from the skyline's clock: windows going on and off, each on its own
 *   long clock; red lamps breathing on the masts; the bridge's lamps, its cars and trains; smoke leaning off the stacks.
 *
 * Performance: one draw, one material, one texture (2048², BC7), about 1.5k triangles, no lights, no shadows, nothing
 * per frame on the CPU. It took the old ring card's place, so the map has no more draws or materials than it had. On
 * Low (setFull) the near and middle rows are thinned.
 */

/** A card's picture in the atlas: x, y, w, h (pixels, from the top left), the metres its height stands for, and the building's own top. */
type Slot = readonly [number, number, number, number, number, number];
const slots = (n: number, w: number, h: number, y: number, metres: readonly number[], tops: readonly number[]): Slot[] =>
  Array.from({ length: n }, (_, i) => [w * (i % 8), y + h * Math.floor(i / 8), w, h, metres[i], tops[i]] as const);

/** The same as skyline_cards.py's SLOTS. */
const TOWER = slots(16, 256, 512, 0, [200, 170, 185, 160, 150, 144, 175, 130, 150, 138, 165, 140, 124, 155, 114, 134], [189, 158, 172, 150, 139, 111, 162, 110, 128, 95, 157, 122, 115, 149, 86, 111]);
const MID = slots(16, 256, 256, 1024, [58, 60, 70, 64, 48, 72, 52, 62, 58, 76, 50, 56, 64, 54, 46, 46], [45, 52, 60, 59, 41, 67, 41, 57, 42, 62, 42, 49, 55, 36, 39, 30]);
const STRIP: Slot[] = [0, 1, 2, 3].map((i) => [1024 * (i % 2), 1792 + 128 * Math.floor(i / 2), 1024, 128, 34, 31.5] as const);
const BRIDGES: Slot[] = [0, 1].map((i) => [1024 * i, 1536, 1024, 256, 160, 134] as const);
/** The bridge as skyline_cards.py builds it (m): its deck, its towers' tops and how far they are from its middle, half its length. */
const SPAN = { deck: 42, top: 124, tower: 170, half: 320 } as const;
/** The towers with a red lamp on the mast, and the lower ones whose stacks smoke: [across from the middle, height] (m). */
const LAMPED: Readonly<Record<number, number>> = { 0: 189, 2: 172, 3: 150, 6: 162, 10: 157, 13: 149 };
const STACKS: Readonly<Record<number, readonly [number, number]>> = { 5: [4, 67], 9: [20, 62], 10: [13, 42] };

const VERT = /* glsl */ `
uniform float uTime;
uniform vec2 uView;
attribute vec4 aK;
attribute vec4 aShape;
attribute vec3 aTint;
varying vec2 vUv;
varying vec4 vK;
varying vec3 vTint;
varying vec4 vShape;
varying float vUp;
#include <fog_pars_vertex>
void main() {
  vec3 p = position;
  float kind = aK.x;
  vUv = uv;
  vK = aK;
  vTint = aTint;
  vShape = aShape;
  if (kind > 2.5 && kind < 3.5) {
    // What runs over the bridge: along its deck (aTint: the whole way, end to end), out of sight between runs.
    float s = mod(uTime * aK.z + aK.w, aK.y);
    p += normalize(aTint) * s;
    vShape.w = s;
  }
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  if (kind > 0.5 && kind < 1.5) {
    // A lamp: a soft dot turned to the eye, a few pixels wide.
    float px = clamp(aK.z * uView.y * 0.75 / -mvPosition.z, 1.6, 14.0);
    gl_Position.xy += aShape.xy * px * 2.0 / uView * gl_Position.w;
  }
  // As far as there is (as the night sky does): behind all that is solid, past the camera's far plane.
  gl_Position.z = gl_Position.w * 0.99999;
  vUp = p.y;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec4 vK;
varying vec3 vTint;
varying vec4 vShape;
varying float vUp;
${FOG_K}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float kind = vK.x;
  float fk = fogK();
  // Lamps carry further than walls do.
  float carry = 1.0 - fk * 0.72;
  if (kind < 0.5) {
    vec4 t = texture2D(uAtlas, vUv);
    float a = t.a;
    if (a < 0.01) discard;
    float seed = floor(vK.y + 0.5);
    // The wall, in the light there is: the overcast from above, the streets' glow at its foot.
    float foot = exp(-max(vShape.y, 0.0) / 22.0);
    vec3 col = t.r / a * (vec3(0.016, 0.017, 0.022) + vec3(0.075, 0.044, 0.02) * foot) * vK.w;
    // The windows, in patches of a few (so one building twice in a view is not lit the same twice).
    vec2 at = vUv * 2048.0 / vec2(9.0, 10.0);
    vec2 patchId = floor(at / vec2(3.0, 2.0));
    // (Not the crowns and the clocks: they burn all night.)
    float all = max(step(h21(patchId + seed), 0.82), step(0.6, vShape.z));
    float h = h21(floor(at) + seed * 1.7);
    float period = 45.0 + 140.0 * h;
    float on = step(h31(vec3(floor(at), seed + floor(uTime / period + h * 17.0))), 0.6);
    vec3 warm = mix(vec3(1.0, 0.52, 0.2), vec3(1.0, 0.78, 0.46), h21(patchId * 1.3 + seed));
    vec3 glow = warm * (t.g * all + t.b * on) * vK.z;
    col = mix(col, fogTint(), fk);
    gl_FragColor = vec4((col * a + glow * carry), a);
    return;
  }
  if (kind < 1.5) {
    float r = length(vShape.xy) * 2.0;
    float a = exp(-r * r * 4.0) * (1.0 - smoothstep(0.8, 1.0, r));
    // A mast's lamp breathes; the rest are steady.
    float on = vK.w > 0.0 ? 0.12 + 0.88 * pow(0.5 + 0.5 * sin(uTime * 6.2832 / vK.w + vK.y), 3.0) : 1.0;
    gl_FragColor = vec4(vTint * a * on * carry, 0.0);
    return;
  }
  if (kind < 2.5) {
    // Smoke off a stack: thin at its mouth, leaning away on the wind, lit from under by the city.
    float u = vShape.x;
    float v = vShape.y;
    vec2 q = vec2(u * 1.5 + vK.y, v * 2.6 - uTime * 0.035);
    float n = vnoise(q * 2.0) * 0.6 + vnoise(q * 4.7 + 3.1) * 0.4;
    float wide = 0.07 + 0.4 * v;
    float edge = 1.0 - smoothstep(wide * 0.25, wide, abs(u - 0.5) + (n - 0.5) * 0.22 * (0.3 + v));
    float a = edge * smoothstep(0.0, 0.03, v) * (1.0 - smoothstep(0.3, 1.0, v)) * (0.35 + 0.65 * n) * 0.5;
    vec3 col = mix(vec3(0.05, 0.04, 0.032), fogTint(), 0.35 + 0.5 * fk);
    gl_FragColor = vec4(col * a, a);
    return;
  }
  if (kind < 3.5) {
    // The train: a line of lit windows, its cars a dark gap apart, only while it is on the bridge.
    float s = vShape.w + (vShape.x - 0.5) * vShape.z;
    float len = length(vTint);
    if (s < 0.0 || s > len) discard;
    float cars = fract(vShape.x * 6.0);
    float win = step(0.04, cars) * step(cars, 0.96) * mix(0.75, 1.0, step(0.3, fract(vShape.x * 48.0)));
    float band = smoothstep(0.0, 0.3, vShape.y) * (1.0 - smoothstep(0.7, 1.0, vShape.y));
    gl_FragColor = vec4(vec3(1.0, 0.8, 0.5) * win * band * 1.1 * carry, 0.0);
    return;
  }
  // The ground each row stands on, up to its roofs' feet: nothing of the sky shows under the city.
  gl_FragColor = vec4(mix(vec3(0.004, 0.004, 0.005), fogTint(), fk), 1.0);
}
`;

/** One thing in the far city: its quads, how far it is (the draw order) and whether Low leaves it out. */
interface Piece {
  r: number;
  extra: boolean;
  from: number;
  count: number;
}

/** The quads (four vertices each), gathered, then put in order. */
class FarQuads {
  readonly pos: number[] = [];
  readonly uv: number[] = [];
  readonly k: number[] = [];
  readonly shape: number[] = [];
  readonly tint: number[] = [];
  readonly pieces: Piece[] = [];

  get quads(): number {
    return this.pos.length / 12;
  }

  quad(p: number[][], uv: number[][], k: number[], shape: number[][], tint: readonly number[] = [0, 0, 0]): void {
    for (let i = 0; i < 4; i++) {
      this.pos.push(...p[i]);
      this.uv.push(...uv[i]);
      this.k.push(...k);
      this.shape.push(...shape[i]);
      this.tint.push(...tint);
    }
  }

  /** Everything `make` adds is one piece, r m off (+ a hair: later ones go over earlier ones at the same r). */
  piece(r: number, extra: boolean, make: () => void): void {
    const from = this.quads;
    make();
    this.pieces.push({ r, extra, from, count: this.quads - from });
  }

  /** The far ones first (painted over by the near); on Low without the extras. */
  index(full: boolean): number[] {
    const out: number[] = [];
    for (const p of [...this.pieces].sort((a, b) => b.r - a.r)) {
      if (p.extra && !full) continue;
      for (let q = p.from; q < p.from + p.count; q++) out.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
    }
    return out;
  }
}

/** A bearing (degrees: 0 north, 90 east) and a distance from the roofs' middle, as a spot in the world. */
const spot = (deg: number, r: number): [number, number] => {
  const a = THREE.MathUtils.degToRad(deg);
  return [X(O.x) + Math.sin(a) * r, O.z - Math.cos(a) * r];
};

/** Midtown from its south to its north, by TOWER: dealt by hand, no two tops alike side by side. */
const MIDTOWN = [14, 3, 9, 0, 5, 13, 1, 11, 2, 6, 8, 10, 7, 4, 3, 15, 12] as const;

const RED = [1.5, 0.12, 0.05] as const;
const LAMP = [1.0, 0.66, 0.34] as const;

export interface FarCity {
  mesh: THREE.Mesh;
  /** Every row (High), or the near and middle ones thinned (Low). */
  setFull(on: boolean): void;
}

export function buildFarCity(bag: ResourceBag, time: { value: number }): FarCity {
  const g = new FarQuads();
  const r = rng(0xfa2c17);
  const c0: [number, number] = [X(O.x), O.z];

  /**
   * A card standing at (x, z) on the height `y`, turned to the roofs' middle, `k` times its true size, mirrored or not,
   * cut in `cuts` lengths bent round the horizon (the long ones). Its lamp and its smoke go with it.
   */
  const card = (s: Slot, x: number, z: number, y: number, k: number, o: { flip?: boolean; bright?: number; extra?: boolean; cuts?: number; lamp?: number; stack?: readonly [number, number] } = {}): void => {
    const [ax, ay, aw, ah, metres, top] = s;
    const dist = Math.hypot(x - c0[0], z - c0[1]);
    // Its right hand, as seen from the roofs.
    const [dx, dz] = [(x - c0[0]) / dist, (z - c0[1]) / dist];
    const at = (u: number, h: number, bend: number): number[] => (bend ? [c0[0] + (dx * Math.cos(u / dist) - dz * Math.sin(u / dist)) * dist, y + h, c0[1] + (dz * Math.cos(u / dist) + dx * Math.sin(u / dist)) * dist] : [x - dz * u, y + h, z + dx * u]);
    const wide = (metres * aw) / ah;
    // Up to just over its top (the slot over it must not bleed in, small), from two texels up its foot.
    const high = Math.min(metres * 0.99, top + metres * 0.012);
    const low = (metres * 2) / ah;
    const n = o.cuts ?? 1;
    const seed = Math.floor(r() * 500);
    const v0 = 1 - (ay + ah - 2) / 2048;
    const v1 = 1 - (ay + ah - (high / metres) * ah) / 2048;
    const shade = 0.75 + r() * 0.5;
    g.piece(dist, o.extra ?? false, () => {
      for (let i = 0; i < n; i++) {
        const [a, b] = [i / n, (i + 1) / n];
        const [ua, ub] = o.flip ? [1 - a, 1 - b] : [a, b];
        const tu = (q: number): number => (ax + 1.5 + q * (aw - 3)) / 2048;
        const [wa, wb] = [(a - 0.5) * wide * k, (b - 0.5) * wide * k];
        g.quad(
          [at(wa, low * k, n > 1 ? 1 : 0), at(wb, low * k, n > 1 ? 1 : 0), at(wb, high * k, n > 1 ? 1 : 0), at(wa, high * k, n > 1 ? 1 : 0)],
          [
            [tu(ua), v0],
            [tu(ub), v0],
            [tu(ub), v1],
            [tu(ua), v1],
          ],
          [0, seed, o.bright ?? 0.85, shade],
          [
            [0, low * k, 0, 0],
            [0, low * k, 0, 0],
            [0, high * k, high / top, 0],
            [0, high * k, high / top, 0],
          ],
        );
      }
      if (o.lamp) glow([x, y + o.lamp * k + 1, z], RED, 4.2, 3 + r() * 1.6);
      if (o.stack) smoke(at((o.flip ? -1 : 1) * o.stack[0] * k, o.stack[1] * k, 0), 46 * k, [-dz, dx]);
    });
  };
  const DOT = [
    [-0.5, -0.5, 0, 0],
    [0.5, -0.5, 0, 0],
    [0.5, 0.5, 0, 0],
    [-0.5, 0.5, 0, 0],
  ];
  const FLAT = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  /** A lamp `size` m wide; breathing over `period` s (0: steady). */
  const glow = (p: number[], colour: readonly number[], size: number, period = 0): void => g.quad([p, p, p, p], FLAT, [1, r() * 6.28, size, period], DOT, colour);
  /** Smoke from p, `h` m of it, leaning the way the near chimneys' does; `across`: the card's right hand. */
  const smoke = (p: number[], h: number, across: readonly number[]): void => {
    const lean = (0.7 * across[0] + 0.35 * across[1]) * h * 1.1;
    const w = h * 0.8;
    const at = (u: number, v: number): number[] => {
      const q = u * w + lean * v;
      return [p[0] + across[0] * q, p[1] + v * h, p[2] + across[1] * q];
    };
    g.quad(
      [at(-0.5, 0), at(0.5, 0), at(0.5, 1), at(-0.5, 1)],
      FLAT,
      [2, r() * 40, 0, 0],
      FLAT.map((f) => [...f, 0, 0]),
    );
  };
  /** The dark ground a row stands on, all the way round. */
  const ground = (dist: number, top: number): void =>
    g.piece(dist + 0.5, false, () => {
      const n = 24;
      for (let i = 0; i < n; i++) {
        const [x0, z0] = spot((i / n) * 360, dist);
        const [x1, z1] = spot(((i + 1) / n) * 360, dist);
        g.quad([[x0, -70, z0], [x1, -70, z1], [x1, top, z1], [x0, top, z0]], FLAT, [4, 0, 0, 0], DOT);
      }
    });
  /** A row of roofs all the way round. */
  const roofs = (dist: number, y: number, k: number, bright: number): void => {
    const wide = STRIP[0][4] * 8 * k;
    const n = Math.round((2 * Math.PI * dist) / (wide * 0.99));
    let last = -1;
    for (let i = 0; i < n; i++) {
      let s = Math.floor(r() * 4);
      if (s === last) s = (s + 1) % 4;
      last = s;
      const [x, z] = spot(((i + 0.13 * dist) / n) * 360, dist + (i % 2) * 0.2);
      card(STRIP[s], x, z, y, k, { flip: r() < 0.5, cuts: Math.max(3, Math.ceil(360 / n / 11)), bright });
    }
  };
  /** One of a list never the same as the last two dealt. */
  const dealer = (n: number): (() => number) => {
    let bag2: number[] = [];
    const past: number[] = [];
    return () => {
      if (!bag2.length) bag2 = Array.from({ length: n }, (_, i) => i).sort(() => r() - 0.5);
      let i = bag2.findIndex((q) => !past.includes(q));
      if (i < 0) i = 0;
      const [q] = bag2.splice(i, 1);
      past.push(q);
      if (past.length > 4) past.shift();
      return q;
    };
  };
  const anyTower = dealer(16);
  const anyMid = dealer(16);
  const tower = (deg: number, dist: number, y: number, k: number, bright = 0.85, extra = false, which = anyTower()): void => {
    const [x, z] = spot(deg, dist);
    card(TOWER[which], x, z, y, k, { flip: r() < 0.5, bright, extra, lamp: LAMPED[which] });
  };

  // ------------------------------------------------ the furthest: midtown over the river, downtown, and what is between
  ground(1010, 14);
  roofs(1000, 10, 1.9, 0.5);
  for (let i = 0; i < 17; i++) {
    // Midtown: thick in its middle, its tallest there, thinning to its sides.
    const t = (i + 0.2 + r() * 0.6) / 17;
    const mass = Math.sin(t * Math.PI);
    tower(232 + t * 78, 600 + r() * 280, 8, 0.95 + mass * (0.5 + r() * 0.45), 1, false, MIDTOWN[i]);
  }
  for (let i = 0; i < 11; i++) {
    const t = (i + 0.2 + r() * 0.6) / 11;
    tower(146 + t * 44, 720 + r() * 200, 8, 0.75 + Math.sin(t * Math.PI) * (0.35 + r() * 0.45), 0.9);
  }
  for (const [a, b, n] of [
    [312, 440, 9],
    [128, 146, 2],
    [192, 230, 4],
  ] as const)
    for (let i = 0; i < n; i++) tower(a + ((i + 0.15 + r() * 0.7) / n) * (b - a), 680 + r() * 240, 8, 0.6 + r() * 0.45, 0.8);

  // ------------------------------------------------ the bridges: the great one in the gap to the east; one far up the river
  const bridge = (which: number, deg: number, dist: number, y: number, k: number, alive: boolean): void => {
    const [x, z] = spot(deg, dist);
    card(BRIDGES[which], x, z, y, k);
    const [dx, dz] = [(x - c0[0]) / dist, (z - c0[1]) / dist];
    const at = (u: number, h: number): number[] => [x - dz * u * k, y + h * k, z + dx * u * k];
    const cable = (u: number): number => {
      const { deck, top, tower: tx, half } = SPAN;
      if (Math.abs(u) <= tx) return deck + 6 + (top - deck - 6) * (u / tx) ** 2;
      return deck + 1 + (top - deck - 1) * ((half - Math.abs(u)) / (half - tx)) ** 1.25;
    };
    g.piece(dist - 0.5, false, () => {
      for (let u = -SPAN.half + 8; u < SPAN.half; u += alive ? 14 : 28) glow(at(u, cable(u) + 1.5), LAMP, alive ? 2.6 : 1.9);
      if (alive) for (let u = -SPAN.half + 14; u < SPAN.half; u += 34) glow(at(u, SPAN.deck + 6), LAMP, 2.8);
      for (const s of [-1, 1]) glow(at(s * SPAN.tower, 135), RED, 4, 3.4);
      if (!alive) return;
      // Two trains, one each way, and a few cars between: [end it starts from, speed m/s, how long a round (m), start].
      const len = SPAN.half * 2 * k;
      const across = [-dz, 0, dx];
      const run = (from: 1 | -1, speed: number, loop: number, start: number, long: number, high: number, h: number): void => {
        const a = at(-from * SPAN.half, h);
        const way = across.map((v) => v * from * len);
        const p = [
          [-0.5, 0],
          [0.5, 0],
          [0.5, 1],
          [-0.5, 1],
        ].map(([u, v]) => [a[0] + across[0] * from * u * long, a[1] + v * high, a[2] + across[2] * from * u * long]);
        g.quad(
          p,
          FLAT,
          [3, loop, speed, start],
          FLAT.map(([u, v]) => [u, v, long, 0]),
          way,
        );
      };
      run(1, 17, 1500, 300, 95, 4.4, SPAN.deck - 4.6);
      run(-1, 15, 2100, 1500, 95, 4.4, SPAN.deck - 4.6);
      for (let i = 0; i < 7; i++) run(i % 2 ? 1 : -1, 13 + r() * 5, len + 40, r() * 900, 3.4, 3.0, SPAN.deck + 1.5);
    });
  };
  bridge(1, 322, 900, 14, 1.05, false);
  bridge(0, 106, 600, 20, 1.05, true);

  // ------------------------------------------------ the middle row
  ground(462, 8);
  roofs(455, 5, 1.3, 0.75);
  // The landmark at the end of each street the map's ends look down (their middles: x −7.5 and 95.5, local).
  for (const [lx, z, which, k] of [
    [-7.5, -470, 4, 0.95],
    [-7.5, 440, 1, 0.9],
    [95.5, -470, 8, 0.95],
    [95.5, 430, 12, 1.0],
  ] as const)
    card(TOWER[which], X(lx), z, 3, k, { bright: 1.1, lamp: LAMPED[which] });
  for (let i = 0; i < 44; i++) {
    const deg = ((i + 0.15 + r() * 0.7) / 44) * 360;
    // The gap to the bridge stays open; so do the four streets' ends.
    if (deg > 84 && deg < 126) continue;
    const dist = 360 + r() * 85;
    const [x, z] = spot(deg, dist);
    if ([-7.5, 95.5].some((s) => Math.abs(x - X(s)) < 45)) continue;
    if (r() < 0.42) tower(deg, dist, 3, 0.5 + r() * 0.42, 0.95, i % 3 !== 0);
    else {
      const m = anyMid();
      card(MID[m], x, z, 4, 1.15 + r() * 0.5, { flip: r() < 0.5, bright: 0.95, extra: i % 3 !== 0, stack: STACKS[m] });
    }
  }

  // ------------------------------------------------ the near row, at the backs of the last real blocks
  ground(292, 4);
  roofs(285, 0, 1, 1);
  for (let i = 0; i < 34; i++) {
    const deg = ((i + 0.15 + r() * 0.7) / 34) * 360;
    const dist = 252 + r() * 28;
    const [x, z] = spot(deg, dist);
    if ([-7.5, 95.5].some((s) => Math.abs(x - X(s)) < 32)) continue;
    const m = anyMid();
    const low = deg > 88 && deg < 122;
    card(MID[m], x, z, low ? -14 : 0, low ? 0.7 : 0.85 + r() * 0.35, { flip: r() < 0.5, bright: 1.05, extra: i % 3 !== 0, stack: low ? undefined : STACKS[m] });
  }

  // ------------------------------------------------ the mesh
  const geo = bag.track(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
  geo.setAttribute('aK', new THREE.Float32BufferAttribute(g.k, 4));
  geo.setAttribute('aShape', new THREE.Float32BufferAttribute(g.shape, 4));
  geo.setAttribute('aTint', new THREE.Float32BufferAttribute(g.tint, 3));
  const all = new THREE.Uint16BufferAttribute(g.index(true), 1);
  const few = new THREE.Uint16BufferAttribute(g.index(false), 1);
  geo.setIndex(all);
  const atlas = baked('wl:farCity') ?? paintAtlas();
  if (atlas) bag.track(atlas);
  const mat = bag.track(
    new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uAtlas: { value: null }, uView: { value: new THREE.Vector2(1600, 900) } }]),
      vertexShader: VERT,
      fragmentShader: FRAG,
      fog: true,
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      side: THREE.DoubleSide,
    }),
  );
  mat.uniforms['uTime'] = time;
  mat.uniforms['uAtlas'].value = atlas;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'whitlock-city-ring';
  mesh.frustumCulled = false; // all round him
  mesh.renderOrder = -1000; // the first of the blended things: the beams, smoke, rain and halos go over it
  const view = mat.uniforms['uView'].value as THREE.Vector2;
  mesh.onBeforeRender = (renderer) => {
    const rt = renderer.getRenderTarget();
    if (rt) view.set(rt.width, rt.height);
    else renderer.getDrawingBufferSize(view);
  };
  return { mesh, setFull: (on) => void geo.setIndex(on ? all : few) };
}

/** The atlas painted plainly (blocks with windows in each slot), for when the baked one can't be had; null in the tests. */
function paintAtlas(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 2048;
  const g = c.getContext('2d');
  if (!g) return null;
  g.clearRect(0, 0, 2048, 2048);
  const r = rng(77);
  const block = (x: number, foot: number, w: number, h: number): void => {
    g.fillStyle = 'rgb(70,0,0)';
    g.fillRect(x, foot - h, w, h);
    for (let v = foot - h + 5; v < foot - 6; v += 10) for (let u = x + 4; u < x + w - 5; u += 9) {
      const q = r();
      if (q < 0.4) g.fillStyle = q < 0.28 ? 'rgb(70,255,0)' : 'rgb(70,0,255)';
      if (q < 0.4) g.fillRect(u, v, 4, 5);
    }
  };
  for (const [x, y, w, h, metres, top] of [...TOWER, ...MID]) {
    const tall = (top / metres) * h;
    for (const [k, s] of [[0.45, 0.72], [0.8, 0.5], [1, 0.3]]) block(x + (w * (1 - s)) / 2, y + h, w * s, tall * k);
  }
  for (const [x, y, w, h] of STRIP) for (let u = 0; u < w - 30; ) {
    const s = Math.min(34 + r() * 48, w - u);
    block(x + u, y + h, s, h * (0.35 + r() * 0.35));
    u += s;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}
