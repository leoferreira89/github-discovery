import * as THREE from 'three';
import { baked } from './baked-textures';
import { ResourceBag } from './kit';

/**
 * The shops he can walk into, seen through their street windows (spec 0056, 2026-12-22; the user: "I want you to do
 * interior mapping for the stores the player can enter"): Morelli & Sons, Pierce & Hart, the Riverside's lobby and the
 * Last Call. Behind the glass stands the very room he walks into, with its real depth.
 *
 * Each room is photographed once, offline (shop-capture.ts), in two parts:
 * - its shell: the walls, floor and ceiling, with what stands against them, each square on (five flat pictures);
 * - its relief: everything standing free in it (counters, tables, columns, people), as seen from the pavement, with how
 *   far off each point is in the alpha. One picture is only right near where it was taken, so there are three or four
 *   along each front, and the shader reads the one nearest the camera.
 * The shader takes the eye's ray through the glass into the room, walks it past the relief until it goes into
 * something, and shows that; or, if it gets by them all, the point of the shell it comes out at. So the walls keep the
 * right perspective from anywhere, things in the room slide in front of them, and behind a column there is the real wall.
 *
 * The rooms are not as wide as their fronts, and their doors are not always in the middle: each window says where along
 * the room's street wall it looks in (`shift`), so nothing is stretched and the counter is on the side it is inside.
 *
 * All of it is one atlas (public/textures/baked/shop_interiors.ktx2), one material, and no draw more than the flat
 * photos it replaces: the windows are named `interiors`, so interiors.ts merges them by street cell like the rest.
 * No atlas (an old browser, the tests): the photos stay. To take the pictures again: tools/textures/bake-shops.mjs.
 */
export const SHOP_ATLAS_KEY = 'shop_interiors';
export const SHOP_ATLAS_W = 2048;
export const SHOP_ATLAS_H = 3840;
/** Round each picture, more of the same view (px), so the smaller mips don't bleed. */
export const SHOP_GUTTER = 8;
/** The pictures' brightest value (linear): brighter is cut to it, so no bulb blows out in the bloom. */
export const SHOP_PEAK = 1.5;

export type ShopRoomId = 'gunsmith' | 'office' | 'bar' | 'hotel';

/**
 * A room's box (m) and its shell. In a room x runs across as the room has it (its middle 0; looking in from the street,
 * +x is on the left), y up from the floor, z in from the street wall.
 */
export interface ShopRoom {
  id: ShopRoomId;
  w: number;
  d: number;
  h: number;
  /** How far from each wall what stands there still counts as the wall. */
  band: { back: number; side: number; ceiling: number };
  /** Pixels a metre on each face. */
  ppm: Readonly<Record<'back' | 'side' | 'floor' | 'ceiling', number>>;
}

export const SHOP_ROOMS: readonly ShopRoom[] = [
  { id: 'gunsmith', w: 7, d: 10, h: 3.4, band: { back: 0.75, side: 0.6, ceiling: 0.3 }, ppm: { back: 88, side: 56, floor: 34, ceiling: 24 } },
  { id: 'office', w: 13, d: 8, h: 3.9, band: { back: 0.45, side: 0.12, ceiling: 0.25 }, ppm: { back: 60, side: 52, floor: 34, ceiling: 16 } },
  { id: 'bar', w: 15, d: 11, h: 3.6, band: { back: 0.3, side: 0.35, ceiling: 0.45 }, ppm: { back: 54, side: 50, floor: 28, ceiling: 16 } },
  { id: 'hotel', w: 16, d: 13, h: 4.6, band: { back: 0.3, side: 0.3, ceiling: 0.4 }, ppm: { back: 48, side: 40, floor: 26, ceiling: 14 } },
];

/** Under this height (m) what lies on the floor is the floor (rugs, papers). */
export const SHOP_FLOOR_BAND = 0.04;
/** Nothing nearer the street wall than this is in any picture (the wall itself, the window's frame, the view out). */
export const SHOP_CLIP = 0.18;

/** A relief: where it is seen from, out on the pavement (z < 0), where people stand and look. */
export interface ShopView {
  id: string;
  room: ShopRoomId;
  eye: readonly [number, number, number];
}

/** Out on the pavement, where he walks by. */
const OUT = -2.1;
const along = (room: ShopRoomId, ...xs: number[]): ShopView[] => xs.map((x, i) => ({ id: `${room}${i + 1}`, room, eye: [x, 1.7, OUT] }));
/** (A room's own together, from its -x to its +x.) */
export const SHOP_VIEWS: readonly ShopView[] = [
  ...along('gunsmith', -5, 0, 5),
  ...along('office', -6, 0, 6),
  ...along('bar', -7, -2.5, 2, 6.5),
  ...along('hotel', -8, -2.7, 2.7, 8),
];

/**
 * A relief's picture goes round its eye: across, the tangent of half the angle off straight in (−U..U); up, the height
 * over the distance on the ground. The distance itself is in the alpha, by its logarithm (NEAR..FAR; 1: nothing there).
 */
export const RELIEF = { w: 1008, h: 344, u: 0.8, v0: -0.6, v1: 0.6, near: 2, far: 22 } as const;

/** The faces of a room's shell (its street wall is the glass). */
export const SHOP_FACES = ['back', 'west', 'east', 'floor', 'ceiling'] as const;
export type ShopFace = (typeof SHOP_FACES)[number];

/** One pane of a storefront model, by the middle of it in the model's own x; what it shows. */
export interface ShopPane {
  /** Middle of the pane, model x (its right, seen from the street). */
  at: number;
  room: ShopRoomId;
  /** Room x = shift − model x. */
  shift: number;
  /** The light through it: 1, the room's own. */
  light?: number;
}

/** The panes of each storefront model (tools/blender/*.py); everything else on it keeps its photo or curtains. */
export const SHOP_PANES: Readonly<Record<string, readonly ShopPane[]>> = {
  // The shop is 7 m wide behind an 11 m front: each window looks into its own half and a little over.
  gunsmith: [
    { at: -3.19, room: 'gunsmith', shift: -1.75 },
    { at: 3.19, room: 'gunsmith', shift: 1.75 },
    { at: 0, room: 'gunsmith', shift: 0 },
  ],
  // The front is the room's own, metre for metre.
  pierce_hart: [
    { at: -4.05, room: 'office', shift: 0 },
    { at: 4.05, room: 'office', shift: 0 },
    { at: -0.55, room: 'office', shift: 0 },
    { at: 0.55, room: 'office', shift: 0 },
  ],
  // The room's door is 2.5 m east of its middle, the bar on the left as he comes in.
  lastcall: [
    { at: -6.5, room: 'bar', shift: -1.35 },
    { at: 6.5, room: 'bar', shift: 2.7 },
    { at: 0, room: 'bar', shift: 2.5 },
  ],
  // 16 m of lobby behind 20 m of windows: the outer ones look in 2.2 m nearer the middle.
  hotel: [
    { at: -8.25, room: 'hotel', shift: -2.2 },
    { at: -4.15, room: 'hotel', shift: 0 },
    { at: 4.15, room: 'hotel', shift: 0 },
    { at: 8.25, room: 'hotel', shift: 2.2 },
    { at: -1.45, room: 'hotel', shift: 0 },
    { at: 1.45, room: 'hotel', shift: 0 },
    { at: 0, room: 'hotel', shift: 0 },
  ],
};

/** A picture's place in the atlas (px, without its gutter). A shell's face, or a view's relief. */
export interface ShopTile {
  of: string;
  face: ShopFace | 'relief';
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where each picture goes: tallest first, on shelves. The same for the capture and the shader. */
export function shopTiles(): { tiles: ShopTile[]; height: number } {
  const tiles: ShopTile[] = [];
  const four = (px: number) => Math.round(px / 4) * 4;
  const add = (of: string, face: ShopTile['face'], w: number, h: number) => tiles.push({ of, face, x: 0, y: 0, w: four(w), h: four(h) });
  for (const r of SHOP_ROOMS) {
    add(r.id, 'back', r.w * r.ppm.back, r.h * r.ppm.back);
    add(r.id, 'west', r.d * r.ppm.side, r.h * r.ppm.side);
    add(r.id, 'east', r.d * r.ppm.side, r.h * r.ppm.side);
    add(r.id, 'floor', r.w * r.ppm.floor, r.d * r.ppm.floor);
    add(r.id, 'ceiling', r.w * r.ppm.ceiling, r.d * r.ppm.ceiling);
  }
  for (const v of SHOP_VIEWS) add(v.id, 'relief', RELIEF.w, RELIEF.h);
  const g = SHOP_GUTTER;
  const shelves: { y: number; h: number; x: number }[] = [];
  let bottom = 0;
  for (const t of [...tiles].sort((a, b) => b.h - a.h || b.w - a.w)) {
    const w = t.w + 2 * g;
    let s = shelves.find((k) => k.x + w <= SHOP_ATLAS_W);
    if (!s) {
      shelves.push((s = { y: bottom, h: t.h + 2 * g, x: 0 }));
      bottom += s.h;
    }
    t.x = s.x + g;
    t.y = s.y + g;
    s.x += w;
  }
  return { tiles, height: bottom };
}

/** How each face lies in its picture: which way the camera looks, its up, and whether the room's own axis runs right to left. */
export const FACE_FRAMES: Readonly<Record<ShopFace, { look: readonly [number, number, number]; up: readonly [number, number, number]; flipU: boolean }>> = {
  back: { look: [0, 0, 1], up: [0, 1, 0], flipU: true },
  west: { look: [-1, 0, 0], up: [0, 1, 0], flipU: true },
  east: { look: [1, 0, 0], up: [0, 1, 0], flipU: false },
  floor: { look: [0, -1, 0], up: [0, 0, 1], flipU: true },
  ceiling: { look: [0, 1, 0], up: [0, 0, 1], flipU: false },
};

/** The rooms, the tiles' rectangles and the eyes as the shader wants them. */
export function shopUniforms() {
  const { tiles } = shopTiles();
  const box: THREE.Vector3[] = [];
  const views: THREE.Vector2[] = []; // which eyes are the room's: from, to
  const eye: THREE.Vector3[] = [];
  const rects: THREE.Vector4[] = [];
  const relief: THREE.Vector4[] = [];
  const rect = (of: string, face: ShopTile['face'], flip: boolean): THREE.Vector4 => {
    const t = tiles.find((k) => k.of === of && k.face === face)!;
    const [u0, u1] = [t.x / SHOP_ATLAS_W, (t.x + t.w) / SHOP_ATLAS_W];
    return new THREE.Vector4(flip ? u1 : u0, t.y / SHOP_ATLAS_H, flip ? u0 : u1, (t.y + t.h) / SHOP_ATLAS_H);
  };
  for (const r of SHOP_ROOMS) {
    box.push(new THREE.Vector3(r.w, r.h, r.d));
    for (const face of SHOP_FACES) rects.push(rect(r.id, face, FACE_FRAMES[face].flipU));
    const first = SHOP_VIEWS.findIndex((v) => v.room === r.id);
    views.push(new THREE.Vector2(first, first + SHOP_VIEWS.filter((v) => v.room === r.id).length));
  }
  for (const v of SHOP_VIEWS) {
    eye.push(new THREE.Vector3(...v.eye));
    relief.push(rect(v.id, 'relief', true)); // (looking in, the picture's right is the room's -x)
  }
  return { box, views, eye, rects, relief };
}

/** Steps of the walk past the relief: all of them, or half on Low. */
const STEPS = { value: 44 };
export function setShopDetail(full: boolean): void {
  STEPS.value = full ? 44 : 22;
}

const VERTEX_DECL = /* glsl */ `
attribute vec3 aRoom; // where this corner of the pane is in the room
attribute vec2 aShop; // room, light
varying vec3 vRoomAt;
varying vec3 vRoomRay;
flat varying vec2 vShop;
`;

const VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
vec3 winN = normalize(normal);
vec3 winT = normalize(cross(vec3(0.0, 1.0, 0.0), winN));
vec3 toWin = transformed - (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
// The room's own axes: its x runs against the street's right, its z in from the glass.
vRoomRay = vec3(-dot(toWin, winT), toWin.y, -dot(toWin, winN));
vRoomAt = aRoom;
vShop = aShop;
`;

const f = (n: number) => n.toFixed(4);

const FRAGMENT_DECL = /* glsl */ `
uniform vec3 uShopBox[${SHOP_ROOMS.length}];
uniform vec2 uShopViews[${SHOP_ROOMS.length}];
uniform vec3 uShopEye[${SHOP_VIEWS.length}];
uniform vec4 uShopRect[${SHOP_ROOMS.length * SHOP_FACES.length}];
uniform vec4 uShopRelief[${SHOP_VIEWS.length}];
uniform int uShopSteps;
varying vec3 vRoomAt;
varying vec3 vRoomRay;
flat varying vec2 vShop;
const float THICK = 0.3;
const vec2 ATLAS = vec2(${f(SHOP_ATLAS_W)}, ${f(SHOP_ATLAS_H)});

/** Where p (from the relief's eye) is in its picture, 0..1 each way; z: how far off it is on the ground. */
vec3 reliefAt(vec3 p) {
  float r = length(p.xz);
  return vec3(p.x / (r + p.z) / ${f(2 * RELIEF.u)} + 0.5, (p.y / r - ${f(RELIEF.v0)}) / ${f(RELIEF.v1 - RELIEF.v0)}, r);
}

/**
 * How far p is behind what the relief has in its direction (m; below 0: in front of it). Of the four texels round it,
 * those of one surface are taken together, which smooths the depth's 8 bits; where there are two, the one with more
 * of the weight has it, so outlines run slanted between the texels and not round them in steps.
 */
float reliefGap(vec3 p, vec4 rect) {
  vec3 a = reliefAt(p);
  if (a.x <= 0.0 || a.x >= 1.0 || a.y <= 0.0 || a.y >= 1.0) return -1.0;
  vec2 at = mix(rect.xy, rect.zw, a.xy) * ATLAS - 0.5;
  ivec2 i = ivec2(floor(at));
  vec2 t = at - floor(at);
  vec4 k = vec4(texelFetch(map, i, 0).a, texelFetch(map, i + ivec2(1, 0), 0).a, texelFetch(map, i + ivec2(0, 1), 0).a, texelFetch(map, i + ivec2(1, 1), 0).a);
  vec4 w = vec4((1.0 - t.x) * (1.0 - t.y), t.x * (1.0 - t.y), (1.0 - t.x) * t.y, t.x * t.y);
  float least = min(min(k.x, k.y), min(k.z, k.w));
  vec4 own = w * step(k, vec4(least + 0.03));
  float share = own.x + own.y + own.z + own.w;
  if (share < 0.5) {
    own = w - own;
    share = 1.0 - share;
  }
  float one = dot(k, own) / share;
  return one > 0.985 ? -1.0 : a.z - ${f(RELIEF.near)} * exp(one * ${f(Math.log(RELIEF.far / RELIEF.near))});
}

float shopHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
`;

const FRAGMENT_MAP = /* glsl */ `
#ifdef USE_MAP
  int shop = int(vShop.x + 0.5);
  float away = length(vRoomRay);
  vec3 d = vRoomRay / away;
  // A pixel's width at a metre, for the pictures' mips.
  float cone = max(length(dFdx(vRoomRay)), length(dFdy(vRoomRay))) / away;
  vec3 o = vRoomAt;
  // Rain on the glass: a few beads, each a little lens that bends what is behind it.
  float near = 1.0 - smoothstep(1.5, 4.5, away);
  float bead = 0.0;
  if (near > 0.0) {
    vec2 cell = o.xy / 0.03;
    vec2 id = floor(cell);
    vec2 c = 0.3 + 0.4 * vec2(shopHash(id + 7.1), shopHash(id + 3.7));
    vec2 e = (fract(cell) - c) / (0.05 + 0.13 * shopHash(id + 1.3));
    if (shopHash(id) > 0.88 && dot(e, e) < 1.0) {
      bead = near;
      d = normalize(d + vec3(e, 0.0) * 0.2 * near);
    }
  }
  d.z = max(d.z, 1e-3);
  // Where the ray comes out of the room.
  vec3 box = uShopBox[shop];
  vec3 lo = vec3(-0.5 * box.x, 0.0, 0.0);
  vec3 hi = vec3(0.5 * box.x, box.y, box.z);
  vec3 dd = mix(vec3(-1.0), vec3(1.0), step(0.0, d)) * max(abs(d), 1e-5);
  vec3 out3 = (mix(lo, hi, step(0.0, d)) - o) / dd;
  float end = min(out3.x, min(out3.y, out3.z));

  // The relief taken nearest to where the camera is along the front (halfway between two, a grain of both).
  float camX = vRoomAt.x - vRoomRay.x + 0.3 * (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5);
  int view = int(uShopViews[shop].x);
  for (int i = view + 1; i < int(uShopViews[shop].y); i++) if (abs(uShopEye[i].x - camX) < abs(uShopEye[view].x - camX)) view = i;

  // Past the relief, until the ray is in something: behind its face, but not by more than it is taken to be thick
  // (more than that, and it has gone by behind it). Then back to just where it went in.
  vec3 q = o - uShopEye[view];
  vec4 relief = uShopRelief[view];
  float s0 = 0.0;
  float g0 = -1.0;
  float hit = -1.0;
  float stride = end / float(uShopSteps);
  for (int i = 1; i <= uShopSteps; i++) {
    float s = stride * float(i);
    float g = reliefGap(q + d * s, relief);
    if (g > 0.0 && (g < THICK || g0 <= 0.0)) {
      bool front = g0 <= 0.0;
      float a = s0;
      float b = s;
      float gb = g;
      for (int k = 0; k < 7; k++) {
        float m = 0.5 * (a + b);
        float gm = reliefGap(q + d * m, relief);
        if (gm > 0.0 && (front || gm < THICK)) { b = m; gb = gm; } else a = m;
      }
      if (gb < THICK) { hit = b; break; }
    }
    s0 = s;
    g0 = g;
  }
  vec3 room;
  if (hit >= 0.0) {
    vec3 a = reliefAt(q + d * hit);
    float lod = log2(max(cone * (away + hit) / a.z * ${f(RELIEF.h / (RELIEF.v1 - RELIEF.v0))}, 1.0));
    room = textureLod(map, mix(relief.xy, relief.zw, a.xy), lod).rgb;
  } else {
    vec3 w = (o + d * end - lo) / box;
    w.z = max(w.z, ${f(SHOP_CLIP + 0.03)} / box.z); // (the hand's breadth by the street wall isn't in the pictures)
    int face = out3.z <= end ? 0 : out3.x <= end ? (d.x < 0.0 ? 1 : 2) : d.y < 0.0 ? 3 : 4;
    vec2 a = face == 0 ? w.xy : face < 3 ? w.zy : w.xz;
    vec4 r = uShopRect[shop * ${SHOP_FACES.length} + face];
    float texels = abs(r.w - r.y) * ATLAS.y / (face < 3 ? box.y : box.z);
    float lod = log2(max(cone * (away + end) * texels, 1.0));
    room = textureLod(map, mix(r.xy, r.zw, clamp(a, 0.0, 1.0)), lod).rgb;
  }
  room *= ${f(SHOP_PEAK)} * vShop.y;

  // The glass: a dark film, more mirror the more it is seen along, and in the mirror the street's own lit windows
  // across the way, soft and faint.
  float fresnel = pow(1.0 - clamp(d.z, 0.0, 1.0), 4.0);
  vec2 street = o.xy + d.xy / max(d.z, 0.12) * 14.0;
  vec2 pane = street / vec2(3.2, 3.4);
  vec2 in2 = abs(fract(pane) - 0.5);
  float lit = step(0.55, shopHash(floor(pane))) * smoothstep(0.42, 0.12, in2.x) * smoothstep(0.46, 0.14, in2.y) * step(0.3, street.y);
  vec3 mirror = vec3(0.03, 0.037, 0.055) + vec3(0.2, 0.125, 0.06) * lit;
  vec3 col = room * (0.94 - 0.6 * fresnel) + mirror * (0.05 + 0.75 * fresnel);
  col += vec3(0.02, 0.022, 0.026) * bead * (0.5 + 0.5 * d.y);
  diffuseColor.rgb = col;
#endif
`;

const materials = new WeakMap<ResourceBag, THREE.Material>();

/** The one material of every shop's glass (null: no atlas). */
function shopMaterial(bag: ResourceBag): THREE.Material | null {
  const known = materials.get(bag);
  if (known) return known;
  const map = baked(SHOP_ATLAS_KEY);
  if (!map) return null;
  // Taken for another layout (the views were changed and not photographed again): better the old photos.
  const image = map.image as { width: number; height: number };
  if (image.width !== SHOP_ATLAS_W || image.height !== SHOP_ATLAS_H) return null;
  const mat = bag.track(new THREE.MeshBasicMaterial({ map: bag.track(map) }));
  const u = shopUniforms();
  mat.onBeforeCompile = (shader, renderer) => {
    THREE.Material.prototype.onBeforeCompile.call(mat, shader, renderer); // the height fog
    shader.uniforms['uShopBox'] = { value: u.box };
    shader.uniforms['uShopViews'] = { value: u.views };
    shader.uniforms['uShopEye'] = { value: u.eye };
    shader.uniforms['uShopRect'] = { value: u.rects };
    shader.uniforms['uShopRelief'] = { value: u.relief };
    shader.uniforms['uShopSteps'] = STEPS;
    shader.vertexShader = VERTEX_DECL + shader.vertexShader.replace('#include <begin_vertex>', VERTEX_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\n' + FRAGMENT_DECL)
      .replace('#include <map_fragment>', FRAGMENT_MAP);
  };
  mat.customProgramCacheKey = () => 'shop-interior';
  materials.set(bag, mat);
  return mat;
}

/** The pane a window quad is, by its middle in the model (ground floor only). */
export function paneAt(model: string | undefined, x: number, y: number): ShopPane | null {
  if (y > 3.6) return null;
  return (model && SHOP_PANES[model]?.find((p) => Math.abs(p.at - x) < 0.3)) || null;
}

/** A pane's corners, and where each is in its room. */
function paneGeometry(mesh: THREE.Mesh, toRoot: THREE.Matrix4, pane: ShopPane): THREE.BufferGeometry {
  const from = mesh.geometry;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', from.getAttribute('position').clone());
  g.setAttribute('normal', from.getAttribute('normal').clone());
  g.setAttribute('uv', from.getAttribute('uv').clone());
  if (from.index) g.setIndex(from.index.clone());
  g.applyMatrix4(toRoot);
  const v = SHOP_ROOMS.findIndex((k) => k.id === pane.room);
  const pos = g.getAttribute('position');
  const room = new Float32Array(pos.count * 3);
  const shop = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    // The glass is the room's street wall, however deep in its doorway the facade has it.
    room.set([pane.shift - pos.getX(i), pos.getY(i), 0], i * 3);
    shop.set([v, pane.light ?? 1], i * 2);
  }
  g.setAttribute('aRoom', new THREE.BufferAttribute(room, 3));
  g.setAttribute('aShop', new THREE.BufferAttribute(shop, 2));
  return g;
}

/**
 * Takes the shop panes out of a storefront model (before applyInteriors, which has the rest) and puts the rooms behind
 * them, in one mesh. Returns how many it took.
 */
export function applyShopInteriors(name: string | undefined, root: THREE.Object3D, bag: ResourceBag): number {
  if (!name || !SHOP_PANES[name]) return 0;
  const mat = shopMaterial(bag);
  if (!mat) return 0;
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const found: { mesh: THREE.Mesh; geo: THREE.BufferGeometry }[] = [];
  const mid = new THREE.Vector3();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.userData['interior']) return;
    const toRoot = inverse.clone().multiply(o.matrixWorld);
    const geometry = o.geometry as THREE.BufferGeometry;
    geometry.computeBoundingBox();
    geometry.boundingBox!.getCenter(mid).applyMatrix4(toRoot);
    const pane = paneAt(name, mid.x, mid.y);
    if (pane) found.push({ mesh: o, geo: paneGeometry(o, toRoot, pane) });
  });
  for (const { mesh, geo } of found) {
    const glass = new THREE.Mesh(bag.track(geo), mat);
    glass.name = 'interiors'; // mergeInteriors makes one of them (and of the next shop's, in the same cell)
    root.add(glass);
    mesh.removeFromParent();
  }
  return found.length;
}

// Dev: `?shopbake` in the URL takes the rooms' pictures again (shop-capture.ts, a chunk of its own; not in production).
declare const ngDevMode: unknown;
if ((typeof ngDevMode === 'undefined' || ngDevMode) && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('shopbake')) {
  void import('./shop-capture').then((m) => m.runShopBake());
}
