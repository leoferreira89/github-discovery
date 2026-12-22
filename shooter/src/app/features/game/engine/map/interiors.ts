import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ResourceBag } from './kit';
import { bakeMerged } from './static-batch';

/**
 * Fake interiors for building windows — spec 0004 D-9.
 *
 * Blender exports each window as a flat quad on any wall (UV 0..1, u left→right seen from outside) whose glTF extras say
 * `interior: 1`, plus `brightness`, `depth` (metres), `w`/`h` (metres), `rect` ([u0, v0, u1, v1]: the part of the room
 * image to show, e.g. one panel of a 3-room sheet) and optionally `curtain` ([r, g, b]: closed curtains lit from
 * behind), `silhouette` (0..1 across the window, -1 = nobody) or `blinds` (venetian blinds over the room: 1 half open,
 * 2 shut).
 * Its base-colour map is a photo of a room. Sash bars are real geometry in front of the quad.
 *
 * The photo is treated as a flat plane a short way behind the glass: the view ray is intersected with it per pixel, so
 * the room slides gently behind the window frame as you walk past, without warping the picture.
 *
 * All windows sharing an image are merged into one mesh (one draw call); each window's settings travel as vertex
 * attributes instead of uniforms.
 *
 * Life in the windows (2026-12-19; the user: "add some gif in some windows, to give houses more life"): some windows
 * move, drawn in the same shader from one shared clock (no textures, no extra draws). Which ones is fixed by where
 * the window is (windowLife): somebody crossing behind the curtains, somebody crossing a lit room, or a television
 * flickering blue in a dim one. The kind and the window's own phase travel in aWin.z (kind + phase, phase < 1).
 *
 * More of it for the Whitlock (2026-12-20; the user: "use maybe some gifs to give windows more life, do more than simple
 * shapes"): a couple having it out, a man by his radio, a lamp on the blink, a cat on the sill, a man smoking at his
 * window, the curtains blowing. Those are never picked by windowLife (Delancey's windows stay as they were): a builder
 * asks for one with the quad's `life` extra (whitlock-windows.ts does).
 */

/** The windows' clock (seconds): one uniform shared by every interior material. */
const LIFE = { value: 0 };

/** Runs the windows' clock (the arena calls it while he is outdoors). */
export function tickInteriors(dt: number): void {
  LIFE.value = (LIFE.value + dt) % 3600;
}

/**
 * What moves in a window: 0 nothing, 1 a television, 2 somebody behind the curtains, 3 somebody in the room; asked for
 * by name only: 4 a couple arguing (in the room, or their shadows on the curtains), 5 a man listening to his radio, 6 a
 * lamp flickering, 7 a cat on the sill, 8 a man at the window with a cigarette, 9 the curtains blowing.
 */
export type WindowLife = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export const LIFE_KIND = { telly: 1, curtainWalker: 2, walker: 3, couple: 4, radio: 5, lamp: 6, cat: 7, smoker: 8, blowing: 9 } as const;

/**
 * Which life a window gets: `pick` and `phase` are 0..1, fixed for that window. Curtained windows that already had a
 * figure standing in them mostly get him walking; other curtains, lit rooms and a few dark ones get the rest.
 */
export function windowLife(mode: number, brightness: number, silhouette: number, pick: number): WindowLife {
  if (mode === 1) return silhouette >= 0 ? (pick < 0.65 ? 2 : 0) : pick < 0.22 ? 1 : pick < 0.36 ? 2 : 0;
  if (mode !== 0) return 0; // blinds: as they are
  if (brightness < 0.25) return pick < 0.07 ? 1 : 0; // a dark room: now and then a television left on
  return pick < 0.18 ? 3 : pick < 0.3 ? 1 : 0;
}

/** How much larger than the window the photo plane is, so parallax never reveals its edge. */
const OVERSCAN = 1.3;
/** Distance (m) of the photo plane behind the glass. Small = subtle parallax. */
const PHOTO_DEPTH = 0.35;

const VERTEX_DECL = /* glsl */ `
attribute vec2 aSize;
attribute vec4 aWin;     // brightness, depth (m), life (kind + phase), silhouette
attribute vec4 aCurtain; // rgb, mode (0 none, 1 curtains, 2 blinds, 3 blinds shut)
attribute vec4 aRect;    // part of the room image: u0, v0, u1, v1
varying vec3 vRoomRay;
varying vec2 vSize;
varying vec4 vWin;
varying vec4 vCurtain;
varying vec4 vRect;
`;

const VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
// View ray in the window's own frame (x right, y up, z out of the wall), so windows can sit on any wall.
vec3 winN = normalize(normal);
vec3 winUp = vec3(0.0, 1.0, 0.0);
vec3 winT = normalize(cross(winUp, winN));
vec3 toWin = transformed - (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
vRoomRay = vec3(dot(toWin, winT), dot(toWin, winUp), dot(toWin, winN));
vRect = aRect;
vSize = aSize;
vWin = aWin;
vCurtain = aCurtain;
`;

const FRAGMENT_DECL = /* glsl */ `
uniform float uLife;
varying vec3 vRoomRay;
varying vec2 vSize;
varying vec4 vWin;
varying vec4 vCurtain;
varying vec4 vRect;

/** Somebody's shadow (0..1) at cx metres across the window, m in metres from its top-left corner. */
float figure(vec2 m, float cx, float bob) {
  float head = length(m - vec2(cx, 0.62 + bob)) - 0.11;
  vec2 s = (m - vec2(cx, 1.05 + bob)) / vec2(0.27, 0.3);
  float body = (length(s) - 1.0) * 0.27;
  return 1.0 - smoothstep(-0.07, 0.07, min(head, body));
}

/** Where somebody walking to and fro is now (metres across; off either side between passes), and his step's bob. */
vec2 walker(float ph) {
  float t = uLife * 0.24 + ph * 6.2831;
  return vec2((0.5 + 0.95 * sin(t)) * vSize.x, 0.012 * sin(uLife * 5.5 + ph * 40.0) * abs(cos(t)));
}

/** A television's light, 0.3..1: it jumps a few times a second, as the picture cuts. */
float telly(float ph) {
  float t = uLife * 5.0 + ph * 50.0;
  float k = floor(t);
  float a = fract(sin(k * 91.7 + ph * 13.1) * 43758.5453);
  float b = fract(sin((k + 1.0) * 91.7 + ph * 13.1) * 43758.5453);
  return 0.3 + 0.7 * mix(a, b, smoothstep(0.7, 1.0, fract(t)));
}

float sdSeg(vec2 p, vec2 a, vec2 b, float r) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

/** Two people having it out: he closes in and backs off, jabbing a finger in bursts; she throws up her hands. */
float couple(vec2 m, float ph) {
  float t = uLife + ph * 40.0;
  float w = vSize.x;
  float ax = w * 0.28 + 0.04 * sin(t * 0.7);
  float bx = w * 0.72 - 0.1 * (0.5 + 0.5 * sin(t * 0.45));
  float a = figure(m, ax, 0.015 * sin(t * 3.1));
  float b = figure(m, bx, 0.012 * abs(sin(t * 2.3)));
  float burst = smoothstep(0.2, 0.6, sin(t * 0.9));
  float jab = burst * (0.5 + 0.5 * sin(t * 9.0));
  vec2 sh = vec2(bx - 0.13, 0.9);
  float arm = 1.0 - smoothstep(-0.015, 0.015, sdSeg(m, sh, sh + vec2(-0.16 - 0.12 * jab, -0.06 - 0.12 * burst), 0.032));
  float up2 = smoothstep(0.4, 0.8, sin(t * 0.9 + 2.4));
  vec2 sh2 = vec2(ax + 0.13, 0.9);
  float arm2 = 1.0 - smoothstep(-0.015, 0.015, sdSeg(m, sh2, sh2 + vec2(0.1, 0.05 - 0.32 * up2), 0.03));
  return max(max(a, b), max(arm, arm2 * up2));
}

/** A man in his chair by the radio cabinet, leaning in to it, nodding along; the dial's warm light on him. */
vec3 radio(vec3 room, vec2 m, float ph) {
  float t = uLife + ph * 30.0;
  float w = vSize.x;
  float H = vSize.y;
  vec2 rc = vec2(w * 0.8, H - 0.3);
  float cab = 1.0 - smoothstep(-0.01, 0.01, max(abs(m.x - rc.x) - 0.15, abs(m.y - rc.y) - 0.3));
  vec2 dc = vec2(rc.x, H - 0.47);
  float dial = 1.0 - smoothstep(0.0, 0.015, max(abs(m.x - dc.x) - 0.075, abs(m.y - dc.y) - 0.022));
  float lean = 0.03 * sin(t * 0.3);
  float nod = 0.012 * sin(t * 2.2) * step(0.0, sin(t * 0.17));
  float hx = w * 0.42 + lean;
  float head = length(m - vec2(hx + 0.05, H - 0.8 + nod)) - 0.1;
  float body = (length((m - vec2(hx, H - 0.42) ) / vec2(0.25, 0.34)) - 1.0) * 0.25;
  float chair = max(abs(m.x - (hx - 0.14)) - 0.2, abs(m.y - (H - 0.46)) - 0.44);
  float fig = 1.0 - smoothstep(-0.03, 0.03, min(head, body));
  room *= 1.0 - 0.6 * (1.0 - smoothstep(-0.02, 0.02, chair));
  room *= 1.0 - 0.88 * max(fig, cab);
  room += vec3(1.0, 0.62, 0.25) * dial * (0.85 + 0.15 * sin(t * 1.3));
  room += vec3(0.35, 0.2, 0.07) * fig * smoothstep(0.25, 0.0, abs(m.x - (hx + 0.22))) * 0.25;
  return room;
}

/** A lamp on the blink: steady with a buzz, it dips now and then, and some minutes are worse than others. */
float lampFlicker(float ph) {
  float k = floor(uLife * 11.0 + ph * 70.0);
  float n = fract(sin(k * 78.233 + ph * 31.4) * 43758.5453);
  float spell = step(0.6, fract(sin(floor(uLife * 0.15 + ph * 9.0) * 12.9898) * 43758.5453));
  float dip = step(0.84 - 0.2 * spell, n) * (0.35 + 0.45 * fract(n * 13.0));
  return 1.0 - dip + 0.03 * sin(uLife * 120.0);
}

/** A cat sitting on the inside sill, side on: its head turns to the street now and then (eyes catching the light), the tail swishes. */
vec3 cat(vec3 room, vec2 m, float ph) {
  float t = uLife + ph * 50.0;
  float H = vSize.y;
  float cx = vSize.x * (0.25 + 0.5 * ph);
  float b = H - 0.02;
  float haunch = length((m - vec2(cx, b - 0.1)) / vec2(0.12, 0.1)) - 1.0;
  float chest = length((m - vec2(cx + 0.08, b - 0.16)) / vec2(0.065, 0.15)) - 1.0;
  float look = smoothstep(0.5, 0.9, sin(t * 0.21));
  vec2 hc = vec2(cx + 0.095 - 0.012 * look, b - 0.32);
  vec2 e = m - hc;
  float head = length(e / vec2(0.062, 0.052)) - 1.0;
  float ears = min(length((e - vec2(-0.032, -0.05)) / vec2(0.017, 0.034)) - 1.0, length((e - vec2(0.03, -0.05)) / vec2(0.017, 0.034)) - 1.0);
  float body = min(min(haunch, chest), min(head, ears));
  float sw = sin(t * 1.6) * 0.5 + sin(t * 0.7) * 0.5;
  vec2 t0 = vec2(cx - 0.1, b - 0.03);
  vec2 t1 = t0 + vec2(-0.08, -0.06 - 0.03 * sw);
  vec2 t2 = t1 + vec2(-0.02 + 0.05 * sw, -0.09);
  float tail = min(sdSeg(m, t0, t1, 0.016), sdSeg(m, t1, t2, 0.014));
  float mask = max(1.0 - smoothstep(-0.12, 0.12, body), 1.0 - smoothstep(-0.006, 0.006, tail));
  room *= 1.0 - 0.94 * mask;
  float eye = exp(-pow(length(e - vec2(0.022, 0.0)) / 0.009, 2.0)) + exp(-pow(length(e - vec2(-0.012, 0.0)) / 0.009, 2.0));
  room += vec3(0.55, 0.65, 0.15) * eye * look * 0.6;
  return room;
}

/** A man leaning on his sill in his hat, smoking: the ember to his lips and away, brightening as he draws, the smoke after. */
vec3 smoker(vec3 room, vec2 m, float ph, float bright) {
  float t = uLife + ph * 60.0;
  float w = vSize.x;
  float H = vSize.y;
  float cx = w * 0.48 + 0.04 * sin(t * 0.13);
  vec2 hc = vec2(cx, H - 0.5 + 0.02 * sin(t * 0.4));
  float head = length(m - hc) - 0.1;
  float shoulders = (length((m - vec2(cx, H - 0.1)) / vec2(0.34, 0.24)) - 1.0) * 0.25;
  float brim = max(abs(m.x - cx) - 0.15, abs(m.y - (hc.y - 0.07)) - 0.014);
  float crown = max(abs(m.x - cx) - 0.085, abs(m.y - (hc.y - 0.13)) - 0.055);
  float fig = 1.0 - smoothstep(-0.012, 0.012, min(min(head, shoulders), min(brim, crown)));
  room *= 1.0 - 0.9 * fig;
  float cyc = fract(t / 7.0);
  float atLips = smoothstep(0.0, 0.08, cyc) * (1.0 - smoothstep(0.25, 0.35, cyc));
  vec2 ember = mix(vec2(cx + 0.22, H - 0.17), vec2(cx + 0.08, hc.y + 0.05), atLips);
  float drawK = atLips * smoothstep(0.08, 0.2, cyc);
  float e = exp(-pow(length(m - ember) / (0.012 + 0.008 * drawK), 2.0));
  room += vec3(1.0, 0.35, 0.08) * e * (0.7 + 2.3 * drawK);
  room += vec3(1.0, 0.4, 0.1) * 0.1 * drawK * fig * exp(-pow(length(m - ember) / 0.14, 2.0));
  float exhale = smoothstep(0.33, 0.42, cyc) * (1.0 - smoothstep(0.5, 0.9, cyc));
  float yy = ember.y - m.y;
  float wisp = exp(-pow((m.x - ember.x - 0.03 * sin(yy * 18.0 + t * 2.0)) / (0.006 + max(yy, 0.0) * 0.05), 2.0)) * step(0.0, yy) * exp(-yy * 2.5) * (1.0 - atLips);
  float k = max(cyc - 0.33, 0.0);
  float puff = exhale * exp(-pow(length(m - vec2(cx + 0.14 + 0.5 * k, hc.y + 0.06 - 0.6 * k)) / (0.06 + 0.4 * k), 2.0));
  room += vec3(0.25, 0.25, 0.28) * (wisp * 0.25 + puff * 0.2) * max(bright, 0.4);
  return room;
}

/** Venetian blinds, slats tilted half open: thin bright slats with the room glimpsed between them. */
vec3 blinds(vec2 uv, vec3 room, float bright) {
  float s = fract(uv.y * vSize.y / 0.065);
  float slat = smoothstep(0.25, 0.32, s) * (1.0 - smoothstep(0.92, 0.99, s));
  vec3 slatCol = vec3(0.85, 0.72, 0.5) * bright * (0.35 + 0.45 * s);
  return mix(room * 0.9, slatCol, slat * 0.8);
}

/** Venetian blinds shut: lamp-lit slats edge to edge, a hairline of light between them, no room to see. */
vec3 closedBlinds(vec2 uv, float bright) {
  vec2 m = uv * vSize;
  float s = fract(m.y / 0.055);
  float slat = 0.7 + 0.3 * smoothstep(0.0, 0.85, s);       // each slat lit from above, curving down
  float gap = 1.0 - smoothstep(0.0, 0.08, min(s, 1.0 - s)); // the thin bright line where two slats meet
  float glow = exp(-(pow(uv.x - 0.5, 2.0) * 3.0 + pow(uv.y - 0.45, 2.0) * 2.5));
  vec3 col = vec3(0.8, 0.66, 0.44) * bright * (0.03 + 0.2 * glow) * slat;
  col += vec3(1.0, 0.82, 0.55) * gap * bright * (0.04 + 0.2 * glow);
  // The cords and the bottom rail.
  float cord = 1.0 - smoothstep(0.004, 0.01, min(abs(m.x - vSize.x * 0.25), abs(m.x - vSize.x * 0.75)));
  col *= 1.0 - 0.35 * cord;
  col *= 1.0 - 0.5 * smoothstep(vSize.y - 0.06, vSize.y - 0.04, m.y);
  return col;
}

/** Closed curtains lit from behind: soft folds, a glowing lamp spot, light leaking where the two drapes meet. */
vec3 curtains(vec2 uv, float bright) {
  // uv.y runs top-down (glTF); work in metres from the window's top-left corner.
  vec2 m = uv * vSize;
  float kind = floor(vWin.z + 0.01);
  float ph = fract(vWin.z);
  // Blowing (9): gusts through the open sash belly the drapes into the room and part them at the foot.
  float gust = kind > 8.5 ? (0.5 + 0.5 * sin(uLife * 0.6 + ph * 20.0)) * (0.6 + 0.4 * sin(uLife * 1.7 + ph * 7.0)) : 0.0;
  float wave = gust * sin(m.y * 4.0 - uLife * 3.0 + ph * 9.0) * (m.y / vSize.y);
  float folds = 0.72 + 0.28 * sin(m.x * 42.0 + sin(m.y * 3.0) * 0.6 + wave * 6.0);
  float glow = exp(-(pow(uv.x - 0.5, 2.0) * 5.0 + pow(uv.y - 0.6, 2.0) * 3.5));
  vec3 col = vCurtain.rgb * folds * bright * (0.12 + 0.6 * glow) * (1.0 + 0.25 * wave);
  if (kind > 1.5 && kind < 2.5) {
    vec2 w = walker(ph);
    col *= 1.0 - 0.6 * figure(m, w.x, w.y);
  } else if (kind > 3.5 && kind < 4.5) {
    col *= 1.0 - 0.6 * couple(m, ph);
  } else if (vWin.w >= 0.0) {
    col *= 1.0 - 0.6 * figure(m, vWin.w * vSize.x, 0.0);
  }
  if (kind > 0.5 && kind < 1.5) {
    // The lamp is off and the set is on: the drapes go dim and blue, and jump with the picture.
    float low = exp(-(pow(uv.x - 0.35, 2.0) * 4.0 + pow(uv.y - 0.75, 2.0) * 4.0));
    col = col * 0.25 + (vCurtain.rgb * 0.5 + 0.5) * vec3(0.3, 0.48, 0.85) * folds * max(bright, 0.6) * telly(ph) * (0.08 + 0.5 * low);
  }
  float open = gust * smoothstep(vSize.y * 0.3, vSize.y, m.y) * 0.16;
  float seam = 1.0 - smoothstep(0.003 + open, 0.012 + open * 1.4, abs(m.x - vSize.x * 0.5 - wave * 0.04));
  if (kind > 5.5 && kind < 6.5) col *= lampFlicker(ph);
  return col + vec3(1.0, 0.7, 0.4) * seam * bright * (0.35 + 1.2 * open);
}
`;

const FRAGMENT_MAP = /* glsl */ `
#ifdef USE_MAP
  vec3 d = normalize(vRoomRay);
  float bright = vWin.x;
  // The photo hangs as a flat plane behind the glass, slightly oversized so its edges never show.
  // glTF UVs run top-down (v is flipped), while the ray is in object space (y up): flip y to match.
  float depth = min(vWin.y, ${PHOTO_DEPTH.toFixed(2)});
  vec2 pos = (vMapUv - 0.5) * vSize;
  vec2 hitPos = pos + vec2(d.x, -d.y) * (depth / max(-d.z, 0.25));
  vec2 photo = clamp(hitPos / (vSize * ${OVERSCAN.toFixed(2)}) + 0.5, 0.002, 0.998);
  photo = vRect.xy + photo * (vRect.zw - vRect.xy);
  vec3 room = texture2D(map, photo).rgb * bright;
  float kind = floor(vWin.z + 0.01);
  float ph = fract(vWin.z);
  vec2 mm = vMapUv * vSize;
  if (vCurtain.a < 0.5) {
    if (kind > 7.5 && kind < 8.5) {
      room = smoker(room, mm, ph, bright);
    } else if (kind > 5.5 && kind < 6.5) {
      room *= lampFlicker(ph);
    } else if (kind > 4.5 && kind < 5.5) {
      room = radio(room, mm, ph);
    } else if (kind > 3.5 && kind < 4.5) {
      room *= 1.0 - 0.85 * couple(mm, ph);
    } else if (kind > 2.5 && kind < 3.5) {
      vec2 w = walker(ph);
      room *= 1.0 - 0.85 * figure(mm, w.x, w.y);
    } else if (kind > 0.5 && kind < 1.5) {
      float low = exp(-(pow(vMapUv.x - 0.3, 2.0) * 4.0 + pow(vMapUv.y - 0.75, 2.0) * 5.0));
      room = room * 0.3 + vec3(0.3, 0.48, 0.85) * max(bright, 0.6) * telly(ph) * (0.1 + 0.55 * low);
    }
  }
  if (vCurtain.a > 2.5) room = closedBlinds(vMapUv, bright);
  else if (vCurtain.a > 1.5) room = blinds(vMapUv, room, bright);
  else if (vCurtain.a > 0.5) room = curtains(vMapUv, bright);
  // The cat sits in front of whatever is behind it.
  if (kind > 6.5 && kind < 7.5) room = cat(room, mm, ph);

  // Glass: darker and more reflective at grazing angles, faint sky reflection towards the top.
  float fresnel = pow(1.0 - clamp(abs(d.z), 0.0, 1.0), 3.0);
  vec3 col = mix(room, vec3(0.045, 0.055, 0.08), 0.15 + 0.55 * fresnel);
  col += vec3(0.02, 0.025, 0.035) * (1.0 - vMapUv.y);

  diffuseColor.rgb = col;
#endif
`;

/** Bakes one window's settings into per-vertex attributes on a copy of its quad, in `root`'s space. */
function windowGeometry(mesh: THREE.Mesh, toRoot: THREE.Matrix4, place: number): THREE.BufferGeometry {
  const g = mesh.geometry.clone();
  g.applyMatrix4(toRoot);
  const u = mesh.userData;
  const rect = (u['rect'] as number[] | undefined) ?? [0, 0, 1, 1];
  const curtain = u['curtain'] as number[] | undefined;
  const curtainColor = curtain ? new THREE.Color(curtain[0], curtain[1], curtain[2]).convertSRGBToLinear() : null;
  const n = g.attributes['position'].count;
  const fill = (values: number[]) =>
    new THREE.Float32BufferAttribute(Array.from({ length: n }, () => values).flat(), values.length);
  g.setAttribute('aSize', fill([Math.max(Number(u['w'] ?? 1), 0.01), Math.max(Number(u['h'] ?? 1), 0.01)]));
  g.setAttribute('aRect', fill(rect.slice(0, 4)));
  const mode = curtainColor ? 1 : Number(u['blinds']) === 2 ? 3 : u['blinds'] ? 2 : 0;
  // Fixed by where the window is, so the same ones move every run.
  g.computeBoundingBox();
  const c = g.boundingBox!.getCenter(new THREE.Vector3());
  const hash = (k: number): number => {
    const v = Math.sin(c.x * 12.9898 + c.y * 78.233 + c.z * 37.719 + k) * 43758.5453;
    return v - Math.floor(v);
  };
  const brightness = Number(u['brightness'] ?? 1);
  const silhouette = Number(u['silhouette'] ?? -1);
  const asked = u['life'];
  const life = asked !== undefined ? (Number(asked) as WindowLife) : windowLife(mode, brightness, silhouette, hash(place));
  g.setAttribute('aWin', fill([brightness, Number(u['depth'] ?? 1.5), life ? life + Math.min(0.99, hash(place + 7.3)) : 0, silhouette]));
  g.setAttribute('aCurtain', fill(curtainColor ? [curtainColor.r, curtainColor.g, curtainColor.b, mode] : [0, 0, 0, mode]));
  return g;
}

/** Replaces every exported window quad under `root` with fake-interior meshes, one per room image. */
export function applyInteriors(root: THREE.Object3D, bag: ResourceBag): void {
  root.updateMatrixWorld(true);
  const groups = new Map<THREE.Texture, THREE.Mesh[]>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.userData['interior']) return;
    const map = (o.material as THREE.MeshStandardMaterial).map;
    if (!map) return;
    groups.set(map, [...(groups.get(map) ?? []), o]);
  });

  const rootInverse = root.matrixWorld.clone().invert();
  for (const [map, meshes] of groups) {
    // (The building's own place goes into the pick: the same model twice does not move alike.)
    const where = root.matrixWorld.elements[12] * 0.37 + root.matrixWorld.elements[14] * 0.91;
    const parts = meshes.map((m) => windowGeometry(m, rootInverse.clone().multiply(m.matrixWorld), where));
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    if (!merged) continue;

    const mat = bag.track(new THREE.MeshBasicMaterial({ map }));
    mat.onBeforeCompile = (shader) => {
      shader.uniforms['uLife'] = LIFE;
      shader.vertexShader = VERTEX_DECL + shader.vertexShader.replace('#include <begin_vertex>', VERTEX_BODY);
      shader.fragmentShader = FRAGMENT_DECL + shader.fragmentShader.replace('#include <map_fragment>', FRAGMENT_MAP);
    };
    mat.customProgramCacheKey = () => 'fake-interior';
    const windows = new THREE.Mesh(bag.track(merged), mat);
    windows.name = 'interiors';
    root.add(windows);
    meshes.forEach((m) => m.removeFromParent());
  }
}

/**
 * The windows of several buildings in one draw per room image and cell (spec 0056 E5). Their pictures must be the same
 * texture (share-materials.ts first); each window's frame is told from its own normal, so any wall will do.
 */
export function mergeInteriors(root: THREE.Object3D, cell: number, bag: ResourceBag): void {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const at = new THREE.Vector3();
  const groups = new Map<string, { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[]>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.name !== 'interiors') return;
    mesh.getWorldPosition(at);
    const key = `${(mesh.material as THREE.Material).uuid}|${Math.floor(at.x / cell)},${Math.floor(at.z / cell)}`;
    const list = groups.get(key) ?? [];
    list.push({ mesh, matrix: toRoot.clone().multiply(mesh.matrixWorld) });
    groups.set(key, list);
  });
  for (const parts of groups.values()) {
    if (parts.length < 2) continue;
    const geo = bakeMerged(parts);
    if (!geo) continue;
    const windows = new THREE.Mesh(bag.track(geo), parts[0].mesh.material);
    windows.name = 'interiors';
    root.add(windows);
    for (const p of parts) p.mesh.removeFromParent();
  }
}
