import * as THREE from 'three';
import type { ResourceBag } from '../kit';
import { BRIDGE, cityLamps, EL, EW, FOG_K, groundAt, LAMP_H, lin, NS, O, R, RING, RIVER, rng, streetPieces, subtract, TAKEN, X } from './whitlock-city-plan';
import { buildCityStreets, type CityStreets } from './whitlock-city-streets';

export { groundAt } from './whitlock-city-plan';

/**
 * The city round the Whitlock (2026-12-20; the user, from the top of the fire escape: "you see there's no detail at
 * all, missing buildings and life. Go wild on this one"). Ashgrove Heights is on a bluff over the river: the blocks of
 * tenements go on in every direction, the ground falls away to the west to the river, a high bridge crosses it with
 * its cables strung with lamps, and across the water the towers of midtown stand up in the haze, a searchlight
 * sweeping the clouds over them. An El runs past on the west avenue, its cars lit, sparks under them. Water tanks on the
 * roofs, washing on lines, smoke from the chimneys, steam out of the manholes, neon and painted signs on the walls,
 * pigeons over the coop. The shops at the foot of the near blocks lit, their awnings out. The streets between, and the
 * life on them (2026-12-21), are whitlock-city-streets.ts's; the plan of it all whitlock-city-plan.ts's.
 *
 * Performance (the user's rule: as light as possible):
 * - every block, tower, tank, chimney, the El's iron and the bridge is one shader (CityMat) in 4 meshes by quarter, so
 *   the frustum culls the quarters behind him; the faces nobody on the map can see are never built;
 * - the windows (and the shops under them) are drawn by that shader from the wall's own position (no textures, no
 *   lights): thousands of them, a few going on and off, a few flickering;
 * - the horizon past the last blocks is one ring card (a skyline drawn in its shader);
 * - what moves is moved in the vertex shaders from one clock: the cars' lamps on the bridge, the beams, the smoke, the
 *   washing, the birds;
 * - the signs, washing, smoke and birds, every glowing point (the lamps, the bridge's string, the El's sparks) and the
 *   searchlights' beams are one card draw (premultiplied: the cards over, the glows added);
 * - the streets, everything on them and the El's trains: one more (a BatchedMesh), and one for the cars' lamps.
 * About 7 draws, none casting or taking shadows, no real lights.
 *
 * The air: the Whitlock's fog (0.017) lies on the street; from the roofs the city must carry to the horizon, so the
 * arena thins the fog as the camera climbs (fogLift, below). Everything here takes the scene's own fog.
 */

/** How thin the fog gets as the camera climbs out of the street (1 on the avenue, 0.42 over the roofs). */
export function fogLift(y: number): number {
  const k = THREE.MathUtils.smoothstep(y, 5, 14);
  return 1 - 0.58 * k;
}

// ---------------------------------------------------------------- shaders

/**
 * The city's walls. aWin: kind (0 no windows: iron, tanks, roofs' things; 1 a tenement's sashes; 2 an office's or a
 * tower's; 3 a crown's lit slits; 5 glowing as it is: the trains' windows), its seed, how many of its windows are lit,
 * the ground it stands on. aGrid: window spacing, floor height, the window's share of its bay, its top. The trains'
 * vertices (aMove.x 1 or -1: which way) slide along the El in the vertex shader.
 */
const CITY_VERT = /* glsl */ `
uniform float uTime;
attribute vec3 aCol;
attribute vec4 aWin;
attribute vec4 aGrid;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vCol;
varying vec4 vWin;
varying vec4 vGrid;
#include <fog_pars_vertex>
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normal;
  vCol = aCol;
  vWin = aWin;
  vGrid = aGrid;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const CITY_FRAG = /* glsl */ `
uniform float uTime;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vCol;
varying vec4 vWin;
varying vec4 vGrid;
${FOG_K}
void main() {
  vec3 n = normalize(vN);
  float kind = vWin.x;
  float seed = vWin.y;
  float litK = vWin.z;
  float y = vWorld.y - vWin.w;
  float top = vGrid.w - vWin.w;
  // The wall in the city's light: the overcast above (cool, dim), the street's lamps from below (warm, near the ground).
  float up = n.y;
  vec3 amb = mix(vec3(0.011, 0.012, 0.016), vec3(0.02, 0.019, 0.022), up * 0.5 + 0.5);
  float side = 1.0 - abs(up);
  float street = exp(-max(y, 0.0) / 6.0) * side;
  // Each face a touch lighter or darker (the light comes more from one side), the courses of brick by floor.
  float faceK = 0.85 + 0.3 * h21(floor(n.xz * 3.0 + 3.0));
  vec3 col = vCol * (amb * faceK + vec3(0.07, 0.04, 0.018) * street);
  // The cornice: a pale stone band under the top.
  float cornice = step(top - 0.9, y) * step(y, top - 0.35) * side * step(0.5, kind) * step(kind, 2.5);
  col *= 1.0 + 0.6 * cornice;
  vec3 glow = vec3(0.0);
  if (kind > 0.5 && kind < 4.5 && side > 0.5) {
    vec2 t = normalize(vec2(-n.z, n.x));
    float u = dot(vWorld.xz, t);
    float su = vGrid.x;
    float fh = vGrid.y;
    vec2 g = vec2(u / su, y / fh);
    vec2 cell = floor(g);
    vec2 f = fract(g) - 0.5;
    float ww = vGrid.z;
    float wh = kind > 2.5 ? 0.8 : (kind > 1.5 ? 0.5 : 0.56);
    if (kind > 2.5) ww = 0.18; // a crown's tall slits
    vec2 d = abs(f) - vec2(ww, wh) * 0.5;
    vec2 fw = max(fwidth(g), vec2(1e-4));
    float m = (1.0 - smoothstep(-fw.x, fw.x, d.x)) * (1.0 - smoothstep(-fw.y, fw.y, d.y));
    // No windows under the first floor's sill, nor in the cornice.
    m *= step(fh * 0.95, y) * step(y, top - 1.0);
    float h = h31(vec3(cell, seed));
    float slow = h31(vec3(cell, seed + 7.0));
    float lit = step(h, litK);
    // About one in ten goes on and off as the night goes on (each on its own long clock).
    if (slow < 0.1) {
      float period = 30.0 + slow * 900.0;
      float k = floor(uTime / period + slow * 13.0);
      lit = step(h31(vec3(cell, seed + k * 1.7)), litK + 0.1);
    }
    float flick = 1.0;
    // One in seventy flickers: a bad bulb, a fire in a grate.
    if (slow > 0.986) flick = 0.45 + 0.55 * step(0.35, h21(vec2(floor(uTime * 8.0 + h * 40.0), seed)));
    vec3 warm = mix(vec3(1.0, 0.5, 0.18), vec3(1.0, 0.74, 0.42), h31(vec3(cell, seed + 3.0)));
    if (kind > 1.5 && kind < 2.5 && h > litK * 0.6) warm = vec3(0.62, 0.78, 0.7); // the office's tubes
    if (kind > 2.5) warm = vec3(1.0, 0.86, 0.62);
    // A blind half down, the curtains drawn to the sides.
    float pane = 1.0;
    float shade = h31(vec3(cell, seed + 5.0));
    vec2 pf = clamp(f / vec2(ww, wh) + 0.5, 0.0, 1.0);
    if (shade < 0.35) pane = mix(0.25, 1.0, step(pf.y, 0.45 + shade));
    else if (shade < 0.6) pane = 0.55 + 0.45 * smoothstep(0.15, 0.4, min(pf.x, 1.0 - pf.x));
    float bright = (0.55 + 0.75 * h) * pane * flick;
    glow = warm * lit * m * bright;
    // The dark ones: black glass with a little of the sky in it.
    col = mix(col, vec3(0.004, 0.005, 0.008) + vec3(0.012, 0.012, 0.016) * pf.y, m * (1.0 - lit));
    // The ground floor of a tenement: its shops, a bay to two windows' width. The plate glass (lit in about one in three:
    // the all-night places, the bars; the rest dark, a night light at the back), its mullions, the sign board over it,
    // a door at one side of every other one.
    if (kind < 1.5 && y > 0.0 && y < fh * 0.95) {
      float bw = su * 2.0;
      float bi = floor(u / bw);
      float bf = fract(u / bw);
      float hb = h31(vec3(bi, seed, 9.0));
      float door = step(0.5, h31(vec3(bi, seed, 4.0)));
      float dx = abs(bf - (door > 0.5 ? 0.17 : 2.0));
      float inDoor = step(dx, 0.07) * step(y, 2.3);
      float pane = step(0.08, bf) * step(bf, 0.92) * step(0.6, y) * step(y, 2.45) * (1.0 - step(dx, 0.1));
      // The fine parts (the mullions, the letters) fade out as they get smaller than a pixel: no sparkle far off.
      float fine = 1.0 - clamp(fwidth(bf * 26.0) * 1.5, 0.0, 1.0);
      float mull = mix(0.85, step(abs(fract(bf * 4.0) - 0.5), 0.46) * step(abs(y - 1.9), 0.97), clamp(1.0 - fwidth(bf * 4.0) * 3.0, 0.0, 1.0));
      float board = step(0.05, bf) * step(bf, 0.95) * step(2.58, y) * step(y, 2.98);
      float shopLit = step(hb, 0.34);
      vec3 warm2 = hb < 0.12 ? vec3(0.8, 0.92, 0.85) : mix(vec3(1.0, 0.55, 0.22), vec3(1.0, 0.8, 0.5), hb * 3.0);
      float back = 0.15 + 0.85 * smoothstep(0.6, 2.4, y);
      glow += warm2 * pane * mull * shopLit * back * 0.95;
      glow += vec3(0.3, 0.18, 0.08) * pane * mull * (1.0 - shopLit) * step(0.7, h31(vec3(bi, seed, 2.0))) * 0.12;
      col = mix(col, vec3(0.004, 0.005, 0.007), pane * (1.0 - shopLit));
      col = mix(col, vec3(0.006, 0.005, 0.004), inDoor);
      glow += warm2 * inDoor * shopLit * 0.35;
      vec3 paint = mix(vec3(0.05, 0.012, 0.01), vec3(0.012, 0.03, 0.02), step(0.5, h31(vec3(bi, seed, 6.0))));
      col = mix(col, paint, board);
      // Its name, a line of light letters on the lit ones.
      float letters = step(0.35, h21(vec2(floor(bf * 26.0), bi + seed))) * step(abs(y - 2.78), 0.08) * step(0.15, bf) * step(bf, 0.85);
      glow += vec3(1.0, 0.85, 0.6) * board * mix(0.3, letters, fine) * shopLit * 0.55;
    }
  }
  if (kind > 4.5) glow = vCol;
  float fk = fogK();
  col = mix(col, fogTint(), fk);
  glow *= 1.0 - fk * 0.82;
  gl_FragColor = vec4(col + glow, 1.0);
}
`;

/**
 * The ring past the last blocks: the far city's skyline drawn on a cylinder. aUv.x the angle round (0..1), y the
 * height. Taller over the river (midtown), lower round the rest; its windows a fine grid, about one in six lit.
 */
const RING_VERT = /* glsl */ `
attribute vec2 aUv;
varying vec2 vUv;
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vUv = aUv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const RING_FRAG = /* glsl */ `
uniform float uTime;
uniform float uMid;
varying vec2 vUv;
varying vec3 vWorld;
${FOG_K}
void main() {
  // Round the ring in metres (its circumference), buildings 9..26 m wide.
  float s = vUv.x * ${(2 * Math.PI * RING).toFixed(1)};
  float y = vUv.y;
  float b = floor(s / 14.0);
  float w = h21(vec2(b, 3.0));
  float bs = floor((s + w * 9.0) / (9.0 + w * 17.0));
  float hb = h21(vec2(bs, 1.0));
  // Midtown's quarter (over the river, west): towers with setbacks and spires; elsewhere tenements and a few towers.
  float a = vUv.x * 6.2831853;
  float mid = smoothstep(0.55, 0.95, cos(a - uMid));
  float hBase = 4.0 + 14.0 * hb * hb + mid * (10.0 + 26.0 * pow(hb, 3.0));
  float lx = fract((s + w * 9.0) / (9.0 + w * 17.0));
  // Setbacks: the top narrows in steps; the tallest end in a spire.
  float step1 = step(abs(lx - 0.5), 0.32);
  float step2 = step(abs(lx - 0.5), 0.16);
  float hTop = hBase + step1 * hBase * 0.12 * mid + step2 * hBase * 0.1 * mid;
  float spire = mid * step(0.9, hb) * step(abs(lx - 0.5), 0.03) * 10.0;
  // A water tank here and there on the low roofs.
  float tank = (1.0 - mid) * step(0.7, h21(vec2(bs, 9.0))) * step(abs(lx - 0.3), 0.06) * 2.2;
  float sky = hTop + spire + tank;
  if (y > sky) discard;
  vec3 col = vec3(0.008, 0.008, 0.01);
  vec2 g = vec2(s / 2.1, y / 2.9);
  vec2 f = abs(fract(g) - 0.5);
  float win = step(f.x, 0.22) * step(f.y, 0.2) * step(y, hBase - 1.0) * step(1.5, y);
  float lit = step(h21(floor(g) + bs * 7.0), 0.16 + 0.1 * mid);
  float tw = 1.0;
  float hh = h21(floor(g) + 3.3);
  if (hh > 0.97) tw = step(0.5, h21(vec2(floor(uTime * 0.05 + hh * 30.0), hh)));
  vec3 glow = mix(vec3(1.0, 0.55, 0.22), vec3(1.0, 0.78, 0.5), hh) * win * lit * tw * 0.55;
  // A red lamp on the spires.
  glow += vec3(1.0, 0.08, 0.04) * step(sky - 0.9, y) * step(0.5, spire) * (0.6 + 0.4 * sin(uTime * 2.0)) * 2.0;
  float fk = fogK() * 0.9;
  col = mix(col, fogTint(), fk);
  glow *= 1.0 - fk * 0.75;
  gl_FragColor = vec4(col + glow, 1.0);
}
`;

/**
 * The cards: signs and washing (from the atlas), smoke and steam (drawn), birds; every glowing point; the searchlights.
 * aCard: kind (0 a sign or a lit neon, 1 washing: its foot sways, 2 smoke: a billboard turned to the camera, rising, 3 a
 * bird: wheeling round aDir, 4 a glow: a quad turned to the eye, its size in pixels; 5 a searchlight's beam), then per
 * kind: brightness / sway weight / height share / wing, or for a glow its size (m), what it does (0 still, 1 moving
 * along aDir over aCard.w seconds: the bridge's cars, 2 blinking: a tower's red lamp, 3 the El's sparks, carried with
 * the train) and its period; aMore: phase, a second number, the corner (x, y). Premultiplied: the cards are laid over,
 * the glows and the beams added (their alpha 0).
 */
const CARD_VERT = /* glsl */ `
uniform float uTime;
uniform vec2 uView;
uniform vec4 uOrigin[3];
uniform vec4 uSweep[3];
attribute vec4 aCard;
attribute vec4 aMore;
attribute vec3 aTint;
attribute vec3 aDir;
varying vec2 vUv;
varying vec3 vTint;
varying vec4 vCard;
varying vec2 vCorner;
varying float vOn;
varying float vRim;
#include <fog_pars_vertex>
void main() {
  vec3 p = position;
  float kind = aCard.x;
  vec2 corner = aMore.zw;
  vOn = 1.0;
  vRim = 0.0;
  vec4 mvPosition;
  if (kind > 0.5 && kind < 1.5) {
    // Washing on a line: the foot swings in the wind, gusting.
    float gust = 0.6 + 0.4 * sin(uTime * 0.37 + aMore.x * 3.0);
    p.x += aCard.y * sin(uTime * 1.9 + aMore.x * 6.28) * 0.12 * gust;
    p.z += aCard.y * cos(uTime * 1.3 + aMore.x * 6.28) * 0.18 * gust;
  } else if (kind > 1.5 && kind < 2.5) {
    // Smoke: a column turned to the camera about its own axis, leaning downwind as it rises.
    vec3 toCam = cameraPosition - p;
    vec2 side = normalize(vec2(toCam.z, -toCam.x));
    float hgt = aCard.z;
    float wdt = aCard.y * (0.6 + corner.y * 1.4);
    p.xz += side * corner.x * wdt;
    p.y += corner.y * hgt;
    p.xz += vec2(0.7, 0.35) * corner.y * corner.y * hgt * 0.6;
  } else if (kind > 2.5 && kind < 3.5) {
    // A pigeon: wheeling round its centre (aDir), its wings beating (aCard.w: -1, 1 the tips; 0 the body).
    float r = aMore.y;
    float a = uTime * (r > 0.01 ? 0.55 : 0.0) + aMore.x * 6.2831;
    vec3 c = aDir + vec3(cos(a) * r, sin(uTime * 0.4 + aMore.x * 5.0) * 1.5 * step(0.01, r), sin(a) * r);
    vec2 fwd = vec2(-sin(a), cos(a));
    if (r < 0.01) { fwd = vec2(cos(aMore.x * 6.2831), sin(aMore.x * 6.2831)); }
    vec2 rgt = vec2(fwd.y, -fwd.x);
    float flap = r > 0.01 ? sin(uTime * 14.0 + aMore.x * 30.0) : (0.0 + 0.2 * step(0.97, fract(uTime * 0.3 + aMore.x)));
    vec3 lp = position; // local: x along the body, z out along the wings, y up
    float bob = r < 0.01 ? 0.03 * step(0.6, fract(uTime * 0.5 + aMore.x)) : 0.0;
    lp.y += abs(lp.z) * flap * 0.9 - bob;
    p = c + vec3(fwd.x, 0.0, fwd.y) * lp.x + vec3(rgt.x, 0.0, rgt.y) * lp.z + vec3(0.0, lp.y, 0.0);
  } else if (kind > 3.5 && kind < 4.5) {
    float gk = aCard.z;
    if (gk > 0.5 && gk < 1.5) {
      p += aDir * fract(uTime / aCard.w + aMore.x);
    } else if (gk > 1.5 && gk < 2.5) {
      vOn = 0.25 + 0.75 * step(0.5, fract(uTime / aCard.w + aMore.x));
    } else if (gk > 2.5) {
      float s = mod(uTime * ${EL.speed.toFixed(1)} + aCard.w, ${EL.loop.toFixed(1)});
      p.z += aDir.x * s;
      float k = floor(uTime * 14.0 + aMore.x * 100.0);
      vOn = step(0.93, fract(sin(k * 12.9898 + aMore.x * 78.233) * 43758.5453));
    }
  } else if (kind > 4.5) {
    // A searchlight: the unit cone (y along it) swung about its origin.
    int i = int(aCard.y + 0.5);
    vec4 o = uOrigin[i];
    vec4 sw = uSweep[i];
    float az = sw.x + sw.y * sin(uTime * sw.z + sw.w);
    float el = 1.0 + 0.12 * sin(uTime * sw.z * 0.7 + sw.w * 2.0);
    vec3 dir = normalize(vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el)));
    vec3 rgt = normalize(cross(dir, vec3(0.0, 1.0, 0.0)));
    vec3 upv = cross(rgt, dir);
    p = o.xyz + dir * position.y * o.w + (rgt * position.x + upv * position.z) * (0.5 + position.y * o.w * 0.05);
    corner = vec2(0.0, position.y);
    vec3 nrm = normalize(mat3(viewMatrix) * (rgt * position.x + upv * position.z));
    vec4 mv = viewMatrix * vec4(p, 1.0);
    vRim = abs(dot(nrm, normalize(-mv.xyz)));
  }
  vUv = uv;
  vTint = aTint;
  vCard = aCard;
  vCorner = corner;
  mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  if (kind > 3.5 && kind < 4.5) {
    float px = vOn > 0.01 ? clamp(aCard.y * 600.0 / -mvPosition.z, 1.5, 40.0) : 0.0;
    gl_Position.xy += corner * px * 2.0 / uView * gl_Position.w;
  }
  #include <fog_vertex>
}
`;

const CARD_FRAG = /* glsl */ `
uniform float uTime;
uniform sampler2D uAtlas;
varying vec2 vUv;
varying vec3 vTint;
varying vec4 vCard;
varying vec2 vCorner;
varying float vOn;
varying float vRim;
${FOG_K}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float kind = vCard.x;
  vec3 col;
  float a;
  float fk = fogK();
  if (kind > 3.5 && kind < 4.5) {
    float r = length(vCorner) * 2.0;
    a = exp(-r * r * 4.0) * (1.0 - smoothstep(0.8, 1.0, r));
    gl_FragColor = vec4(vTint * a * vOn * (1.0 - fk * 0.7), 0.0);
    return;
  }
  if (kind > 4.5) {
    float v = vCorner.y;
    a = 0.05 * vRim * vRim * (1.0 - v) * smoothstep(0.0, 0.05, v) * (1.0 - fk * 0.6);
    gl_FragColor = vec4(vec3(0.75, 0.8, 1.0) * a, 0.0);
    return;
  }
  if (kind < 0.5) {
    vec4 t = texture2D(uAtlas, vUv);
    // aCard.y: lit brightness (neon; flickering when aCard.z > 0), 0 a painted sign lit faintly from under its lamps.
    float neon = vCard.y;
    if (neon > 0.0) {
      float fl = 1.0;
      if (vCard.z > 0.5) fl = step(0.22, h21(vec2(floor(uTime * 7.0 + vCard.w * 50.0), vCard.w)));
      col = t.rgb * neon * fl;
      a = t.a;
      col *= 1.0 - fk * 0.7;
      gl_FragColor = vec4(col * a, a);
      return;
    }
    col = t.rgb * vTint * (0.03 + 0.09 * vCorner.y);
    a = t.a;
  } else if (kind < 1.5) {
    vec4 t = texture2D(uAtlas, vUv);
    col = t.rgb * vTint * 0.035;
    a = step(0.5, t.a);
  } else if (kind < 2.5) {
    // Smoke: curling noise rising, thin at the foot, spreading and fading as it goes.
    vec2 q = vec2(vCorner.x * 1.6, vCorner.y * 3.0 - uTime * 0.35 * vCard.w);
    float n = noise(q * 2.0 + vCard.w * 13.0) * 0.6 + noise(q * 4.3 - vCard.w * 7.0) * 0.4;
    float edge = 1.0 - smoothstep(0.15, 0.5, abs(vCorner.x) + (n - 0.5) * 0.35);
    float life = smoothstep(0.0, 0.08, vCorner.y) * (1.0 - smoothstep(0.35, 1.0, vCorner.y));
    a = edge * life * smoothstep(0.35, 0.75, n) * 0.55;
    col = vTint;
  } else {
    col = vec3(0.012, 0.012, 0.014);
    a = 1.0;
  }
  col = mix(col, fogTint(), fk);
  gl_FragColor = vec4(col * a, a);
}
`;

// ---------------------------------------------------------------- building geometry

interface Win {
  kind: number;
  seed: number;
  lit: number;
  base: number;
  /** Window spacing, floor height, window share of its bay. */
  su: number;
  fh: number;
  ww: number;
  top: number;
}

const NO_WIN: Win = { kind: 0, seed: 0, lit: 0, base: 0, su: 3, fh: 3, ww: 0.5, top: 0 };

/** The map's middle and its corners (world), for which faces anybody on it could see. */
const EYES: readonly [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  for (const lx of [-1, 45, 89]) for (const z of [-38, -12, 18]) for (const y of [1.6, 19]) out.push([X(lx), y, z]);
  return out;
})();

/** Merged geometry for the city's walls: positions, normals, colours and the windows' settings per vertex. */
class Walls {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  readonly win: number[] = [];
  readonly grid: number[] = [];
  readonly idx: number[] = [];
  /** Faces culled as nobody on the map could see them. */
  culled = 0;

  /** A quad a-b-c-d (counter-clockwise seen from outside), facing n. */
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], colour: [number, number, number], w: Win, cull = true): void {
    if (cull && n[1] < 0.5) {
      const cx = (a[0] + c[0]) / 2;
      const cy = (a[1] + c[1]) / 2;
      const cz = (a[2] + c[2]) / 2;
      if (!EYES.some((e) => (e[0] - cx) * n[0] + (e[1] - cy) * n[1] + (e[2] - cz) * n[2] > 0)) {
        this.culled++;
        return;
      }
    }
    const i = this.pos.length / 3;
    for (const v of [a, b, c, d]) {
      this.pos.push(v[0], v[1], v[2]);
      this.nrm.push(n[0], n[1], n[2]);
      this.col.push(...colour);
      this.win.push(w.kind, w.seed, w.lit, w.base);
      this.grid.push(w.su, w.fh, w.ww, w.top);
    }
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  /** A box x0..x1 × y0..y1 × z0..z1 (world): its sides and its top (no bottom). */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, colour: [number, number, number], w: Win = NO_WIN, roof?: [number, number, number], cull = true): void {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], colour, w, cull);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], colour, w, cull);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], colour, w, cull);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], colour, w, cull);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], roof ?? colour, NO_WIN, cull);
  }

  /** An upright prism round (cx, cz), `sides` faces, from y0 to y1, and a lid (flat, or a cone up `cap` m). */
  prism(cx: number, cz: number, r: number, y0: number, y1: number, sides: number, colour: [number, number, number], cap = 0, w: Win = NO_WIN, r1 = r): void {
    const at = (k: number, rr: number, y: number): number[] => {
      const a = (k / sides) * Math.PI * 2;
      return [cx + Math.cos(a) * rr, y, cz + Math.sin(a) * rr];
    };
    for (let k = 0; k < sides; k++) {
      const am = ((k + 0.5) / sides) * Math.PI * 2;
      const n = [Math.cos(am), 0, Math.sin(am)];
      this.quad(at(k + 1, r, y0), at(k, r, y0), at(k, r1, y1), at(k + 1, r1, y1), n, colour, w);
      const top = [cx, y1 + cap, cz];
      // The lid: a fan of thin quads (two vertices at the apex), so it stays in the one quad list.
      const tn = cap > 0 ? [Math.cos(am) * 0.5, 0.85, Math.sin(am) * 0.5] : [0, 1, 0];
      this.quad(at(k + 1, r1, y1), at(k, r1, y1), top, top, tn, colour, NO_WIN, false);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aWin', new THREE.Float32BufferAttribute(this.win, 4));
    g.setAttribute('aGrid', new THREE.Float32BufferAttribute(this.grid, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const BRICKS = [0x8a4a3a, 0x7a5040, 0x9a7a62, 0x6a4a3e, 0xa08a70, 0x5e4038, 0x8e6a54, 0x74625a, 0xb0a088, 0x6a5650];
const STONE = [0xb8b0a0, 0xa8a090, 0x9a948a, 0xc8bca8];
const TAR = lin(0x3a3634);

/** Which quarter of the city a point is in (by its bearing from O), for the frustum to cull them apart. */
const quarter = (lx: number, z: number): number => {
  const a = Math.atan2(z - O.z, lx - O.x) + Math.PI; // 0..2π
  return Math.min(3, Math.floor((a / (Math.PI * 2)) * 4 + 0.5) % 4);
};

interface Lot {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** The blocks between the streets, cut into lots (local), none in what is already built, none past R. */
function lots(r: () => number): Lot[] {
  const out: Lot[] = [];
  const edges = (s: readonly [number, number][]): [number, number][] => {
    const c: [number, number][] = [];
    for (let i = 0; i < s.length - 1; i++) c.push([s[i][0] + s[i][1] / 2, s[i + 1][0] - s[i + 1][1] / 2]);
    return c;
  };
  const xs = edges(NS);
  const zs = edges(EW);
  // A lot into what is built already is cut back to the biggest piece left (no holes by the map: 2026-12-21).
  const trim = (l: Lot): Lot | null => {
    if (!TAKEN.some(([a0, a1, b0, b1]) => l.x1 > a0 && l.x0 < a1 && l.z1 > b0 && l.z0 < b1)) return l;
    let best: Lot | null = null;
    for (const [x0, x1, z0, z1] of subtract([l.x0, l.x1, l.z0, l.z1], TAKEN)) {
      if (x1 - x0 < 4 || z1 - z0 < 4) continue;
      if (!best || (x1 - x0) * (z1 - z0) > (best.x1 - best.x0) * (best.z1 - best.z0)) best = { x0, x1, z0, z1 };
    }
    return best;
  };
  const free = (l: Lot): boolean => {
    if (l.x1 > RIVER.x0 && l.x0 < RIVER.x1) return false;
    const dx = Math.max(Math.abs((l.x0 + l.x1) / 2 - O.x) - (l.x1 - l.x0) / 2, 0);
    const dz = Math.max(Math.abs((l.z0 + l.z1) / 2 - O.z) - (l.z1 - l.z0) / 2, 0);
    return Math.hypot(dx, dz) < R;
  };
  for (const [bx0, bx1] of xs) {
    // The river cuts the blocks it runs through: the bluff's side and the far bank's waterfront.
    for (const [cx0, cx1] of bx0 < RIVER.x1 && bx1 > RIVER.x0 ? ([[bx0, RIVER.x0 - 0.5], [RIVER.x1 + 0.5, bx1]] as [number, number][]) : ([[bx0, bx1]] as [number, number][])) {
      if (cx1 - cx0 < 4) continue;
      for (const [bz0, bz1] of zs) {
        // Along the long side, lots 7..20 m; across, one deep or two back to back.
        const alongX = cx1 - cx0 >= bz1 - bz0;
        const len = alongX ? cx1 - cx0 : bz1 - bz0;
        const dep = alongX ? bz1 - bz0 : cx1 - cx0;
        const rows = dep > 26 ? 2 : 1;
        let a = 0;
        while (a < len - 0.01) {
          let wdt = 7 + r() * 13;
          if (len - a - wdt < 6) wdt = len - a;
          for (let k = 0; k < rows; k++) {
            const d0 = (dep / rows) * k;
            const d1 = (dep / rows) * (k + 1);
            const l: Lot = alongX
              ? { x0: cx0 + a, x1: cx0 + a + wdt, z0: bz0 + d0, z1: bz0 + d1 }
              : { x0: cx0 + d0, x1: cx0 + d1, z0: bz0 + a, z1: bz0 + a + wdt };
            const t = trim(l);
            if (t && free(t)) out.push(t);
          }
          a += wdt;
        }
      }
    }
  }
  return out;
}

/** midtown's own towers across the river (local): where, how big, and what kind of top. */
const TOWERS: readonly { x: number; z: number; w: number; d: number; h: number; top: 'mast' | 'crown' | 'slab' | 'steps' }[] = [
  { x: -146, z: -12, w: 15, d: 12, h: 52, top: 'mast' },
  { x: -140, z: 30, w: 10, d: 10, h: 40, top: 'crown' },
  { x: -142, z: -58, w: 22, d: 8, h: 44, top: 'slab' },
  { x: -150, z: 8, w: 12, d: 12, h: 36, top: 'steps' },
  { x: -145, z: 58, w: 14, d: 11, h: 30, top: 'steps' },
  { x: -136, z: -34, w: 11, d: 11, h: 33, top: 'steps' },
  { x: -158, z: -36, w: 13, d: 10, h: 38, top: 'steps' },
];

// ---------------------------------------------------------------- the atlas (signs, washing)

/** Where each picture is in the atlas (pixels, 1024²): [x, y, w, h]. */
const ATLAS = {
  hotel: [0, 0, 128, 512],
  chopSuey: [128, 0, 512, 128],
  bar: [128, 128, 512, 128],
  loans: [128, 256, 384, 128],
  odeon: [640, 0, 384, 160],
  dancing: [640, 160, 384, 128],
  drugs: [512, 256, 256, 128],
  rooms: [768, 288, 256, 112],
  coffee: [0, 512, 512, 256],
  storage: [512, 400, 512, 192],
  tonic: [512, 592, 512, 176],
  cigars: [0, 768, 512, 256],
  shirt: [512, 768, 128, 128],
  sheet: [640, 768, 128, 128],
  trousers: [768, 768, 128, 128],
  dress: [896, 768, 128, 128],
  towel: [512, 896, 128, 128],
  socks: [640, 896, 128, 128],
} as const;
type AtlasKey = keyof typeof ATLAS;

/** The signs and the washing, drawn once on a canvas (null when there is no canvas: the tests' build). */
function atlasTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  if (!g) return null;
  g.clearRect(0, 0, 1024, 1024);
  const neon = (k: AtlasKey, text: string, colour: string, font: string, vertical = false): void => {
    const [x, y, w, h] = ATLAS[k];
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x + w / 2, y + h / 2);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    const draw = (t: string, tx: number, ty: number, size: number): void => {
      g.font = `${font.replace('$', String(size))}`;
      // The tube's glow, its own colour, a hot white core.
      g.shadowColor = colour;
      g.shadowBlur = size * 0.45;
      g.strokeStyle = colour;
      g.lineWidth = size * 0.11;
      g.strokeText(t, tx, ty);
      g.shadowBlur = size * 0.2;
      g.lineWidth = size * 0.05;
      g.strokeStyle = '#fff8ee';
      g.strokeText(t, tx, ty);
    };
    if (vertical) {
      const n = text.length;
      for (let i = 0; i < n; i++) draw(text[i], 0, -h / 2 + (h / n) * (i + 0.5), Math.min(w * 0.75, (h / n) * 0.8));
    } else {
      const size = Math.min(h * 0.62, (w / text.length) * 1.5);
      draw(text, 0, 0, size);
    }
    g.restore();
  };
  neon('hotel', 'HOTEL', '#ff3a2a', 'bold $px Arial', true);
  neon('chopSuey', 'CHOP SUEY', '#ff4466', 'bold $px Georgia');
  neon('bar', 'BAR & GRILL', '#46c8ff', 'bold $px Arial');
  neon('loans', 'LOANS', '#ffcc33', 'bold $px Arial');
  neon('odeon', 'ODEON', '#ff9a2a', 'bold italic $px Georgia');
  neon('dancing', 'DANCING', '#ff55cc', 'italic $px Georgia');
  neon('drugs', 'DRUGS', '#66ff88', 'bold $px Arial');
  neon('rooms', 'ROOMS', '#ff3a2a', 'bold $px Arial');
  // Painted signs on the brick, faded: a ground, a border, the words.
  const painted = (k: AtlasKey, ground: string, ink: string, lines: [string, number, string][]): void => {
    const [x, y, w, h] = ATLAS[k];
    g.save();
    g.fillStyle = ground;
    g.fillRect(x + 4, y + 4, w - 8, h - 8);
    g.strokeStyle = ink;
    g.lineWidth = 6;
    g.strokeRect(x + 14, y + 14, w - 28, h - 28);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const [t, ty, font] of lines) {
      g.font = font;
      g.fillText(t, x + w / 2, y + h * ty);
    }
    // Faded and flaking: blotches of the ground over it, a grain of brick through it.
    for (let i = 0; i < 1400; i++) {
      g.globalAlpha = Math.random() * 0.35;
      g.fillStyle = Math.random() < 0.5 ? ground : '#5a3a2e';
      const s = 2 + Math.random() * 10;
      g.fillRect(x + 6 + Math.random() * (w - 12), y + 6 + Math.random() * (h - 12), s, s * 0.6);
    }
    g.globalAlpha = 1;
    g.restore();
  };
  painted('coffee', '#d8cfb4', '#3a2a1e', [
    ['BEACON', 0.33, 'bold 92px Georgia'],
    ['COFFEE', 0.62, 'bold 74px Georgia'],
    ['FRESH ROASTED DAILY', 0.84, '28px Georgia'],
  ]);
  painted('storage', '#3a4a5a', '#e8e0cc', [
    ['ACME STORAGE', 0.42, 'bold 62px Arial'],
    ['FIREPROOF · MOVING', 0.75, '30px Arial'],
  ]);
  painted('tonic', '#8a2a20', '#f0e4c8', [
    ["DR. WELLS' TONIC", 0.42, 'bold 52px Georgia'],
    ['FOR THE NERVES', 0.75, 'italic 30px Georgia'],
  ]);
  painted('cigars', '#e0d4b0', '#6a1a14', [
    ['LUCKY STAR', 0.36, 'bold 76px Georgia'],
    ['CIGARS  5¢', 0.66, 'bold 58px Georgia'],
  ]);
  // The washing: shapes in white on clear (tinted per piece).
  const cloth = (k: AtlasKey, path: (x: number, y: number, s: number) => void): void => {
    const [x, y, s] = ATLAS[k];
    g.save();
    g.fillStyle = '#ffffff';
    g.beginPath();
    path(x, y, s);
    g.fill();
    // Creases.
    g.globalAlpha = 0.25;
    g.fillStyle = '#9a9a9a';
    for (let i = 0; i < 5; i++) g.fillRect(x + s * (0.2 + i * 0.14), y + s * 0.1, 3, s * 0.8);
    g.restore();
  };
  cloth('shirt', (x, y, s) => {
    g.moveTo(x + s * 0.3, y + 4);
    g.lineTo(x + s * 0.7, y + 4);
    g.lineTo(x + s * 0.98, y + s * 0.3);
    g.lineTo(x + s * 0.8, y + s * 0.42);
    g.lineTo(x + s * 0.76, y + s * 0.98);
    g.lineTo(x + s * 0.24, y + s * 0.98);
    g.lineTo(x + s * 0.2, y + s * 0.42);
    g.lineTo(x + s * 0.02, y + s * 0.3);
    g.closePath();
  });
  cloth('sheet', (x, y, s) => g.rect(x + 2, y + 2, s - 4, s - 6));
  cloth('trousers', (x, y, s) => {
    g.moveTo(x + s * 0.2, y + 4);
    g.lineTo(x + s * 0.8, y + 4);
    g.lineTo(x + s * 0.84, y + s * 0.98);
    g.lineTo(x + s * 0.56, y + s * 0.98);
    g.lineTo(x + s * 0.5, y + s * 0.35);
    g.lineTo(x + s * 0.44, y + s * 0.98);
    g.lineTo(x + s * 0.16, y + s * 0.98);
    g.closePath();
  });
  cloth('dress', (x, y, s) => {
    g.moveTo(x + s * 0.36, y + 4);
    g.lineTo(x + s * 0.64, y + 4);
    g.lineTo(x + s * 0.66, y + s * 0.4);
    g.lineTo(x + s * 0.92, y + s * 0.98);
    g.lineTo(x + s * 0.08, y + s * 0.98);
    g.lineTo(x + s * 0.34, y + s * 0.4);
    g.closePath();
  });
  cloth('towel', (x, y, s) => g.rect(x + s * 0.15, y + 2, s * 0.7, s * 0.6));
  cloth('socks', (x, y, s) => {
    g.rect(x + s * 0.2, y + 2, s * 0.18, s * 0.55);
    g.rect(x + s * 0.2, y + s * 0.45, s * 0.3, s * 0.15);
    g.rect(x + s * 0.6, y + 2, s * 0.18, s * 0.55);
    g.rect(x + s * 0.6, y + s * 0.45, s * 0.3, s * 0.15);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Cards: quads for the card shader (signs, washing, smoke, birds). */
class Cards {
  readonly pos: number[] = [];
  readonly uv: number[] = [];
  readonly card: number[] = [];
  readonly more: number[] = [];
  readonly tint: number[] = [];
  readonly dir: number[] = [];
  readonly idx: number[] = [];

  private push(p: number[][], uv: number[][], card: number[], phase: number, b: number, corners: number[][], tint: number[], dir: number[]): void {
    const i = this.pos.length / 3;
    for (let k = 0; k < 4; k++) {
      this.pos.push(...p[k]);
      this.uv.push(...uv[k]);
      this.card.push(...card);
      this.more.push(phase, b, corners[k][0], corners[k][1]);
      this.tint.push(...tint);
      this.dir.push(...dir);
    }
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  private uvs(k: AtlasKey): number[][] {
    const [x, y, w, h] = ATLAS[k];
    const u0 = x / 1024;
    const u1 = (x + w) / 1024;
    const v0 = 1 - (y + h) / 1024;
    const v1 = 1 - y / 1024;
    return [
      [u0, v0],
      [u1, v0],
      [u1, v1],
      [u0, v1],
    ];
  }

  /** A sign flat on a wall: centre (world), width × height, facing `ry` (0: +z). neon > 0 lit; flicker: a bad tube. */
  sign(k: AtlasKey, x: number, y: number, z: number, w: number, h: number, ry: number, neon = 0, flicker = false, tint = 0xffffff): void {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const at = (u: number, v: number): number[] => [x + u * c, y + v, z - u * s];
    const col = lin(tint);
    this.push(
      [at(-w / 2, -h / 2), at(w / 2, -h / 2), at(w / 2, h / 2), at(-w / 2, h / 2)],
      this.uvs(k),
      [0, neon, flicker ? 1 : 0, Math.random()],
      0,
      0,
      [
        [-0.5, 0],
        [0.5, 0],
        [0.5, 1],
        [-0.5, 1],
      ],
      col,
      [0, 0, 0],
    );
  }

  /** One piece of washing hanging from a line at (x, y, z), turned ry. */
  cloth(k: AtlasKey, x: number, y: number, z: number, w: number, h: number, ry: number, tint: number, phase: number): void {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const at = (u: number, v: number): number[] => [x + u * c, y + v, z - u * s];
    const sway = [1, 1, 0, 0];
    const uv = this.uvs(k);
    const p = [at(-w / 2, -h), at(w / 2, -h), at(w / 2, 0), at(-w / 2, 0)];
    const i = this.pos.length / 3;
    for (let q = 0; q < 4; q++) {
      this.pos.push(...p[q]);
      this.uv.push(...uv[q]);
      this.card.push(1, sway[q], 0, 0);
      this.more.push(phase, 0, 0, 0);
      this.tint.push(...lin(tint));
      this.dir.push(0, 0, 0);
    }
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  /** A column of smoke from (x, y, z): its width, height, how fast it rises. */
  smoke(x: number, y: number, z: number, w: number, h: number, speed: number, tint: number): void {
    const p = [x, y, z];
    this.push(
      [p, p, p, p],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      [2, w, h, speed],
      0,
      0,
      [
        [-0.5, 0],
        [0.5, 0],
        [0.5, 1],
        [-0.5, 1],
      ],
      lin(tint),
      [0, 0, 0],
    );
  }

  /** A pigeon round centre c: radius r (0 perched, facing `phase`), its phase. */
  bird(c: number[], r: number, phase: number): void {
    // Body (a thin diamond along x) and two wings (triangles out along ±z), in the bird's own frame.
    const L = 0.34;
    const quads: number[][][] = [
      [
        [L / 2, 0, 0],
        [0, 0.05, -0.05],
        [-L / 2, 0, 0],
        [0, 0.05, 0.05],
      ],
      [
        [0.06, 0.04, 0],
        [-0.08, 0.04, 0],
        [-0.1, 0.04, 0.32],
        [0.02, 0.04, 0.3],
      ],
      [
        [-0.08, 0.04, 0],
        [0.06, 0.04, 0],
        [0.02, 0.04, -0.3],
        [-0.1, 0.04, -0.32],
      ],
    ];
    for (const q of quads) {
      const i = this.pos.length / 3;
      for (const v of q) {
        this.pos.push(...v);
        this.uv.push(0, 0);
        this.card.push(3, 0, 0, 0);
        this.more.push(phase, r, 0, 0);
        this.tint.push(0, 0, 0);
        this.dir.push(...c);
      }
      this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
  }

  /** A glow: a quad round p turned to the eye (the shader's), `size` m (as seen from 600 m off, a pixel). */
  glow(p: readonly number[], colour: readonly number[], size: number, kind: number, period: number, phase: number, dir: readonly number[]): void {
    const i = this.pos.length / 3;
    for (const [cx, cy] of [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ]) {
      this.pos.push(p[0], p[1], p[2]);
      this.uv.push(0, 0);
      this.card.push(4, size, kind, period);
      this.more.push(phase, 0, cx, cy);
      this.tint.push(colour[0], colour[1], colour[2]);
      this.dir.push(dir[0], dir[1], dir[2]);
    }
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  /** A searchlight's beam: a unit cone (y along it, a radius of 0.5 round), swung by the shader (its uniforms' b). */
  beam(b: number): void {
    const sides = 10;
    const i0 = this.pos.length / 3;
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      for (const y of [0, 1]) {
        this.pos.push(Math.cos(a) * 0.5, y, Math.sin(a) * 0.5);
        this.uv.push(0, 0);
        this.card.push(5, b, 0, 0);
        this.more.push(0, 0, 0, y);
        this.tint.push(0, 0, 0);
        this.dir.push(0, 0, 0);
      }
    }
    for (let k = 0; k < sides; k++) {
      const a = i0 + k * 2;
      this.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  /** Another's cards after these (drawn in this order: the glows first, so the smoke over them dims them). */
  append(o: Cards): void {
    const base = this.pos.length / 3;
    this.pos.push(...o.pos);
    this.uv.push(...o.uv);
    this.card.push(...o.card);
    this.more.push(...o.more);
    this.tint.push(...o.tint);
    this.dir.push(...o.dir);
    for (const i of o.idx) this.idx.push(base + i);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aCard', new THREE.Float32BufferAttribute(this.card, 4));
    g.setAttribute('aMore', new THREE.Float32BufferAttribute(this.more, 4));
    g.setAttribute('aTint', new THREE.Float32BufferAttribute(this.tint, 3));
    g.setAttribute('aDir', new THREE.Float32BufferAttribute(this.dir, 3));
    g.setIndex(this.idx);
    return g;
  }
}

/** Glowing points: kind 0 still, 1 moving along dir over `period` s (cars' lamps), 2 blinking, 3 the El's sparks. */
class Glows {
  readonly cards = new Cards();

  add(p: number[], colour: [number, number, number], size: number, kind = 0, period = 1, phase = 0, dir: number[] = [0, 0, 0]): void {
    this.cards.glow(p, colour, size, kind, period, phase, dir);
  }
}

// ---------------------------------------------------------------- the build

export interface Skyline {
  group: THREE.Group;
  /** Its clock (and the trains with it); with the camera, the street level's LODs. */
  update(dt: number, camera?: THREE.Camera | null): void;
  /**
   * From the fire escape's landings (in among the walls, the view's budget already spent on the rooms and the alley):
   * the street level goes (nothing of it shows over the back row from there), the blocks and the rest stay.
   */
  setLanding(on: boolean): void;
  /** The streets and their life (whitlock-city-streets.ts). */
  streets: CityStreets;
}

export function buildSkyline(bag: ResourceBag, opts: { models?: boolean } = {}): Skyline {
  const group = new THREE.Group();
  group.name = 'whitlock-skyline';
  const r = rng(0x5ca1e);
  const quarters = [new Walls(), new Walls(), new Walls(), new Walls()];
  const cards = new Cards();
  const glows = new Glows();
  const signSpots: { x: number; y: number; z: number; ry: number; w: number; h: number; near: boolean }[] = [];
  const chimneys: [number, number, number][] = [];
  const time = { value: 0 };

  // ------------------------------------------------ the blocks
  let seed = 1;
  // The awnings' own dice (so the blocks' stay as they were).
  const ra = rng(0xa3e1);
  const walks = streetPieces().map((p) => p.rect);
  const onPavement = (x: number, z: number): boolean => walks.some((q) => x > q[0] && x < q[1] && z > q[2] && z < q[3]);
  for (const l of lots(r)) {
    const cx = (l.x0 + l.x1) / 2;
    const cz = (l.z0 + l.z1) / 2;
    const dist = Math.hypot(cx - O.x, cz - O.z);
    const base = groundAt(cx, cz);
    const farBank = cx < RIVER.x0;
    const near = dist < 95;
    // Storeys: four to six on the hill, more further out, the far bank's office blocks taller still.
    let floors = near ? 3 + Math.floor(r() * 4) : 4 + Math.floor(r() * (dist > 150 ? 9 : 7));
    if (!near && r() < 0.12) floors += 6 + Math.floor(r() * 8);
    if (farBank) floors = 6 + Math.floor(r() * 12);
    // The row just past the back row, and the riverside under the bluff, stay low so the view goes over them.
    if (cz < -45 && cz > -100 && cx > -2 && cx < 90) floors = Math.min(floors, 3 + Math.floor(r() * 3));
    const fh = farBank || floors > 9 ? 3.4 : 3.05;
    const h = floors * fh + 1.0;
    const q = quarter(cx, cz);
    const w = quarters[q];
    const brick = lin(BRICKS[Math.floor(r() * BRICKS.length)]);
    const inset = 0.15;
    const x0 = X(l.x0 + inset);
    const x1 = X(l.x1 - inset);
    const z0 = l.z0 + inset;
    const z1 = l.z1 - inset;
    const tall = floors > 9;
    const win: Win = { kind: tall || farBank ? 2 : 1, seed: seed++, lit: 0.22 + r() * 0.3, base, su: 2.4 + r() * 1.4, fh, ww: 0.4 + r() * 0.2, top: base + h };
    if (tall && l.x1 - l.x0 > 10 && l.z1 - l.z0 > 10) {
      // A setback apartment house: its body to two thirds, then stepped in, then a tower with a cap.
      const h1 = base + h * 0.62;
      const h2 = base + h * 0.86;
      const s1 = Math.min(l.x1 - l.x0, l.z1 - l.z0) * 0.14;
      w.box(x0, x1, base - 6, h1, z0, z1, brick, { ...win, top: h1 }, TAR);
      w.box(x0 + s1, x1 - s1, h1, h2, z0 + s1, z1 - s1, brick, { ...win, top: h2 }, TAR);
      w.box(x0 + s1 * 2.2, x1 - s1 * 2.2, h2, base + h, z0 + s1 * 2.2, z1 - s1 * 2.2, brick, { ...win, top: base + h }, TAR);
      if (r() < 0.5) w.prism((x0 + x1) / 2, cz, Math.min(x1 - x0, z1 - z0) * 0.2, base + h, base + h + 1.2, 4, lin(0x2a2a2c), 2.2);
    } else {
      w.box(x0, x1, base - 6, base + h, z0, z1, brick, win, TAR);
    }
    const top = base + h;
    // On the roof: a stair bulkhead, chimneys, now and then a water tank (on the old low ones), washing on the near ones.
    if (!tall || r() < 0.4) {
      const bx = X(l.x0 + 1.5 + r() * Math.max(0.1, l.x1 - l.x0 - 5));
      const bz = l.z0 + 1.5 + r() * Math.max(0.1, l.z1 - l.z0 - 4.5);
      if (near || r() < 0.5) w.box(bx, bx + 2.4, top, top + 2.5, bz, bz + 2.2, brick, NO_WIN, TAR);
      const nCh = near ? 1 + Math.floor(r() * 3) : Math.floor(r() * 2);
      for (let i = 0; i < nCh; i++) {
        const chx = X(l.x0 + 0.6 + r() * (l.x1 - l.x0 - 1.8));
        const chz = l.z0 + 0.6 + r() * (l.z1 - l.z0 - 1.8);
        const chh = 1.2 + r() * 1.6;
        w.box(chx, chx + 0.8, top, top + chh, chz, chz + 0.7, brick);
        if (r() < (near ? 0.45 : 0.25)) chimneys.push([chx + 0.4, top + chh, chz + 0.35]);
      }
      if (!farBank && floors <= 9 && r() < (near ? 0.3 : 0.35)) waterTank(w, X(l.x0 + 2.5 + r() * Math.max(0.1, l.x1 - l.x0 - 5)), l.z0 + 2.5 + r() * Math.max(0.1, l.z1 - l.z0 - 5), top, r);
      if (near && r() < 0.28) washing(cards, X(l.x0 + 1.2), X(l.x1 - 1.2), l.z0 + 1.5 + r() * (l.z1 - l.z0 - 3), top, r);
    }
    // Over the near tenements' shops, on the street sides, an awning out over one bay in three (the shader's bays).
    if (near && !farBank && !tall) {
      for (const [nx, nz, fx, fz, len] of [
        [0, 1, cx, z1, l.x1 - l.x0],
        [0, -1, cx, z0, l.x1 - l.x0],
        [1, 0, l.x1 - inset, cz, l.z1 - l.z0],
        [-1, 0, l.x0 + inset, cz, l.z1 - l.z0],
      ] as const) {
        if (!onPavement(fx + nx * 1.1, fz + nz * 1.1)) continue;
        awnings(w, X(fx), fz, nx, nz, len - 1, base, win.su * 2, ra);
      }
    }
    // A wall that faces the map and is near enough: room for a sign.
    if (dist < 130 && h > 9) {
      const faces: { x: number; z: number; ry: number; len: number }[] = [
        { x: cx, z: l.z1, ry: 0, len: l.x1 - l.x0 },
        { x: cx, z: l.z0, ry: Math.PI, len: l.x1 - l.x0 },
        { x: l.x1, z: cz, ry: Math.PI / 2, len: l.z1 - l.z0 },
        { x: l.x0, z: cz, ry: -Math.PI / 2, len: l.z1 - l.z0 },
      ];
      for (const f of faces) {
        const nx = Math.sin(f.ry);
        const nz = Math.cos(f.ry);
        const toMap = (O.x - f.x) * nx + (O.z - f.z) * nz;
        if (toMap > 25 && f.len > 9) signSpots.push({ x: X(f.x + nx * 0.2), y: base, z: f.z + nz * 0.2, ry: f.ry, w: f.len, h, near: dist < 85 });
      }
    }
  }

  // ------------------------------------------------ midtown, over the river
  for (const t of TOWERS) tower(quarters[quarter(t.x, t.z)], t, seed++, r, glows);

  // ------------------------------------------------ the El
  el(quarters, glows);
  sparks(glows);

  // ------------------------------------------------ the bridge
  bridge(quarters[quarter(BRIDGE.x0, BRIDGE.z)], glows, r);

  // ------------------------------------------------ the signs: the near walls facing the map get them
  const neonList: [AtlasKey, number, number][] = [
    ['chopSuey', 4, 1.0],
    ['bar', 4.5, 1.1],
    ['loans', 3, 1.0],
    ['odeon', 4.8, 2.0],
    ['dancing', 4, 1.3],
    ['drugs', 2.6, 1.3],
    ['rooms', 2.6, 1.15],
  ];
  const paintedList: [AtlasKey, number, number][] = [
    ['coffee', 9, 4.5],
    ['storage', 9, 3.4],
    ['tonic', 8, 2.8],
    ['cigars', 8, 4],
  ];
  signSpots.sort((a, b) => Math.hypot(a.x - X(O.x), a.z - O.z) - Math.hypot(b.x - X(O.x), b.z - O.z));
  let ni = 0;
  let pi = 0;
  for (const s of signSpots) {
    if (s.near && pi < paintedList.length && s.h > 12) {
      const [k, w, h] = paintedList[pi++];
      if (w > s.w - 1) continue;
      cards.sign(k, s.x, s.y + s.h - h - 1.6, s.z, w, h, s.ry, 0, false, 0xffffff);
      continue;
    }
    if (ni < neonList.length) {
      const [k, w, h] = neonList[ni];
      const flick = ni % 3 === 1;
      // High on the wall, where it carries over the roofs between; every other one low, over its shop.
      cards.sign(k, s.x, ni % 2 ? s.y + 3.8 : s.y + s.h - h - 2.2, s.z, w, h, s.ry, 1.6, flick);
      ni++;
      // A hotel's blade sign, upright, out from the corner.
      if (ni === 2) {
        const nx = Math.sin(s.ry);
        const nz = Math.cos(s.ry);
        const off = s.w / 2 - 1.2;
        cards.sign('hotel', s.x + Math.cos(s.ry) * off + nx * 0.8, s.y + 4.5, s.z - Math.sin(s.ry) * off + nz * 0.8, 1.1, 5, s.ry + Math.PI / 2, 1.8, true);
        cards.sign('hotel', s.x + Math.cos(s.ry) * off + nx * 0.8, s.y + 4.5, s.z - Math.sin(s.ry) * off + nz * 0.8, 1.1, 5, s.ry - Math.PI / 2, 1.8, true);
      }
    }
    if (ni >= neonList.length && pi >= paintedList.length) break;
  }

  // ------------------------------------------------ washing on the map's own nearest roofs (the back row, the far side)
  for (const [a, b, z, y] of [
    [33, 39.5, -35.6, 11.45],
    [33, 39.5, -27.2, 11.45],
    [63, 70, -27.6, 11.45],
    [24, 32, 8.2, 10.45],
    [76, 82, 16.2, 11.45],
  ] as const)
    washing(cards, X(a), X(b), z, y, r, true);

  // ------------------------------------------------ smoke and steam
  for (const [x, y, z] of chimneys.slice(0, 40)) cards.smoke(x, y, z, 1.4, 7 + r() * 5, 0.6 + r() * 0.6, 0x4a4644);
  // The map's own chimneys (the roofs' builder's: the back row, the far side, the Whitlock's).
  for (const [lx, y, z] of [
    [30, 13.15, -30],
    [61, 12.85, -34],
    [50, 15.15, 13],
    [8, 14.05, 12],
    [31.6, 16.2, -7.5],
    [84, 12.85, 11],
  ] as const)
    cards.smoke(X(lx), y, z, 1.2, 8 + r() * 4, 0.7 + r() * 0.4, 0x4a4644);
  // Steam out of the manholes: on the avenue, the cross streets, the streets beyond.
  for (const [lx, z] of [
    [19, 0.6],
    [67, -1.4],
    [-7.5, 22],
    [95.5, -32],
    [-38, -60],
    [44, 23],
    [128, 20],
  ] as const)
    cards.smoke(X(lx), groundAt(lx, z) + 0.05, z, 1.6, 4.5, 0.45, 0x8a8a90);

  // ------------------------------------------------ pigeons: a flock over the coop, a few on its roof and the parapets
  for (let i = 0; i < 14; i++) cards.bird([X(57 + r() * 2), 18.5 + r() * 2, -14 + r() * 2], 7 + r() * 6, r());
  for (const [lx, y, z] of [
    [52.0, 14.12, -17.2],
    [52.6, 14.12, -17.9],
    [53.4, 14.12, -17.0],
    [53.9, 14.12, -18.3],
    [36.2, 14.92, -6.15],
    [36.7, 14.92, -6.15],
    [44.9, 14.92, -19.85],
    [71.5, 16.42, -6.15],
  ] as const)
    cards.bird([X(lx), y, z], 0, r());

  // ------------------------------------------------ the lamps of the city: every street lamp's glow (the near ones' posts,
  // their pools and the streaks in the wet are whitlock-city-streets.ts's, the same lamps)
  const lampCol = lin(0xffb46a);
  for (const l of cityLamps()) glows.add([X(l.hx), groundAt(l.hx, l.hz) + LAMP_H - 0.05, l.hz], lampCol, 1.4);

  // ------------------------------------------------ meshes
  const cityMat = bag.track(
    new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
      vertexShader: CITY_VERT,
      fragmentShader: CITY_FRAG,
      fog: true,
    }),
  );
  cityMat.uniforms['uTime'] = time;
  quarters.forEach((q, i) => {
    const m = new THREE.Mesh(bag.track(q.geometry()), cityMat);
    m.name = `whitlock-city-${i}`;
    m.matrixAutoUpdate = false;
    group.add(m);
  });

  const ringMat = bag.track(
    new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uMid: { value: Math.PI } }]),
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
      fog: true,
      side: THREE.DoubleSide,
    }),
  );
  ringMat.uniforms['uTime'] = time;
  const ring = new THREE.Mesh(bag.track(ringGeometry()), ringMat);
  ring.name = 'whitlock-city-ring';
  group.add(ring);

  const atlas = atlasTexture();
  if (atlas) bag.track(atlas);
  const cardMat = bag.track(
    new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: 0 },
          uAtlas: { value: null },
          uView: { value: new THREE.Vector2(1600, 900) },
          uOrigin: { value: [new THREE.Vector4(X(-146), 34, -12, 170), new THREE.Vector4(X(-142), 24, -58, 160), new THREE.Vector4(X(190), 22, 60, 150)] },
          uSweep: { value: [new THREE.Vector4(0.2, 0.9, 0.11, 0), new THREE.Vector4(-0.4, 0.7, 0.08, 2.1), new THREE.Vector4(2.4, 0.8, 0.09, 4.0)] },
        },
      ]),
      vertexShader: CARD_VERT,
      fragmentShader: CARD_FRAG,
      fog: true,
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      side: THREE.DoubleSide,
    }),
  );
  cardMat.uniforms['uTime'] = time;
  cardMat.uniforms['uAtlas'].value = atlas;
  // The glows and the beams first, then the cards.
  const fx = glows.cards;
  for (let b = 0; b < 3; b++) fx.beam(b);
  fx.append(cards);
  const cardMesh = new THREE.Mesh(bag.track(fx.geometry()), cardMat);
  cardMesh.name = 'whitlock-city-cards';
  cardMesh.frustumCulled = false;
  const view = cardMat.uniforms['uView'].value as THREE.Vector2;
  cardMesh.onBeforeRender = (renderer) => {
    renderer.getDrawingBufferSize(view);
  };
  group.add(cardMesh);

  // ------------------------------------------------ the streets and their life
  const streets = buildCityStreets(bag, time, { models: opts.models ?? false });
  group.add(streets.mesh, streets.lights);

  for (const c of group.children) {
    c.castShadow = false;
    c.receiveShadow = false;
    c.userData['noBatch'] = true;
  }
  const cam = new THREE.Vector3();
  let eye: THREE.Camera | null = null;
  const place = (): void => {
    if (eye) eye.getWorldPosition(cam);
    streets.update(time.value, eye ? cam : null);
  };
  return {
    group,
    streets,
    update: (dt, camera) => {
      time.value = (time.value + dt) % 3600;
      eye = camera ?? null;
      if (group.visible) place();
    },
    // Back up on a roof: all of it put in place at once (not a frame late).
    setLanding: (on) => {
      if (streets.setStreetLevel(!on)) place();
    },
  };
}

// ---------------------------------------------------------------- pieces

const CANVAS = [0x5a1a16, 0x1f3a2a, 0x2a3448, 0x4a3a22, 0x3a1a2a].map((c) => lin(c));

/**
 * Awnings along a wall (its middle at world (x, z), facing (nx, nz), `len` long), over the bays of the shader's shops
 * (bw wide, by world position along the wall as the shader counts them): about one bay in three, the canvas sloping out
 * 1.1 m and down, its valance.
 */
function awnings(w: Walls, x: number, z: number, nx: number, nz: number, len: number, base: number, bw: number, r: () => number): void {
  // Along the wall, as the shader's u: t = (-nz, nx).
  const tx = -nz;
  const tz = nx;
  const uc = x * tx + z * tz;
  const d = x * nx + z * nz;
  // None on a wall nobody on the map can see.
  if (!EYES.some((e) => (e[0] - x) * nx + (e[2] - z) * nz > 0)) return;
  for (let k = Math.ceil((uc - len / 2) / bw); (k + 1) * bw <= uc + len / 2; k++) {
    if (r() > 0.36) continue;
    const u0 = k * bw + bw * 0.08;
    const u1 = (k + 1) * bw - bw * 0.08;
    const at = (u: number, out: number, y: number): number[] => [nx * (d + out) + tx * u, base + y, nz * (d + out) + tz * u];
    const col = CANVAS[Math.floor(r() * CANVAS.length)];
    const slope = [nx * 0.45, 1, nz * 0.45];
    facing(w, at(u0, 0, 3.0), at(u1, 0, 3.0), at(u1, 1.1, 2.55), at(u0, 1.1, 2.55), slope, col);
    facing(w, at(u0, 1.1, 2.55), at(u1, 1.1, 2.55), at(u1, 1.1, 2.3), at(u0, 1.1, 2.3), [nx, 0, nz], col);
  }
}

/** A quad wound to face n (the walls' material is one-sided). */
function facing(w: Walls, a: number[], b: number[], c: number[], d: number[], n: number[], col: [number, number, number]): void {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const ok = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] > 0;
  if (ok) w.quad(a, b, c, d, n, col, NO_WIN, false);
  else w.quad(a, d, c, b, n, col, NO_WIN, false);
}

/** A wooden water tank on its iron legs: the staves (8 sides), the conical lid, four legs and their cross ties. */
function waterTank(w: Walls, x: number, z: number, roof: number, r: () => number): void {
  const rad = 1.3 + r() * 0.6;
  const legs = 2.2 + r() * 1.4;
  const hgt = 2.6 + r() * 0.9;
  const wood = lin([0x4a3a2c, 0x3e342c, 0x56463a][Math.floor(r() * 3)]);
  const iron = lin(0x1c1c1e);
  for (const [sx, sz] of [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ])
    w.box(x + sx * rad * 0.62 - 0.1, x + sx * rad * 0.62 + 0.1, roof, roof + legs, z + sz * rad * 0.62 - 0.1, z + sz * rad * 0.62 + 0.1, iron);
  w.box(x - rad * 0.75, x + rad * 0.75, roof + legs - 0.15, roof + legs, z - rad * 0.75, z + rad * 0.75, iron);
  w.prism(x, z, rad, roof + legs, roof + legs + hgt, 8, wood, rad * 0.75);
}

/** A line of washing between two posts on a roof (x0..x1 world, at z), three to seven pieces. */
function washing(c: Cards, x0: number, x1: number, z: number, roof: number, r: () => number, many = false): void {
  const y = roof + 1.9;
  const len = x1 - x0;
  const n = Math.min(many ? 7 : 5, Math.max(2, Math.floor(len / 1.3)));
  const keys: AtlasKey[] = ['shirt', 'sheet', 'trousers', 'dress', 'towel', 'socks'];
  const tints = [0xf0ece0, 0xd8dce8, 0xe8d8c8, 0x9aa8c0, 0xc8b8a8, 0xffffff, 0xb8c8b0];
  for (let i = 0; i < n; i++) {
    const k = keys[Math.floor(r() * keys.length)];
    const x = x0 + (len * (i + 0.5)) / n;
    const s = k === 'sheet' ? 1.3 : k === 'socks' || k === 'towel' ? 0.55 : 0.85;
    c.cloth(k, x, y - 0.02, z, s, s * (k === 'trousers' || k === 'dress' ? 1.25 : 0.95), 0, tints[Math.floor(r() * tints.length)], r());
  }
  // The line itself and its two posts: thin dark cards that do not sway.
  const p = (x: number): void => c.sign('sheet', x, roof + 1.0, z, 0.06, 2.0, Math.PI / 4, 0, false, 0x080808);
  p(x0);
  p(x1);
  c.sign('sheet', (x0 + x1) / 2, y - 0.01, z, len, 0.025, 0, 0, false, 0x080808);
}

/** A midtown tower: its shaft with setbacks, and its top (a mast with a red lamp, a crown of lit arches, a slab). */
function tower(w: Walls, t: (typeof TOWERS)[number], seed: number, r: () => number, glows: Glows): void {
  const base = groundAt(t.x, t.z);
  const stone = lin(STONE[Math.floor(r() * STONE.length)]);
  const win = (top: number): Win => ({ kind: 2, seed, lit: 0.35 + r() * 0.15, base, su: 1.6, fh: 2.2, ww: 0.45, top });
  const cx = X(t.x);
  const cz = t.z;
  let hw = t.w / 2;
  let hd = t.d / 2;
  const tiers = t.top === 'slab' ? 2 : 4;
  let y = base - 6;
  let top = base + t.h * 0.5;
  for (let i = 0; i < tiers; i++) {
    w.box(cx - hw, cx + hw, y, top, cz - hd, cz + hd, stone, win(top), lin(0x2a2a2c), false);
    y = top;
    const k = t.top === 'slab' ? 0.92 : 0.78;
    hw *= t.top === 'slab' ? 0.7 : k;
    hd *= k;
    top = base + t.h * (0.5 + (0.5 * (i + 1)) / tiers);
  }
  const red = lin(0xff2a14);
  if (t.top === 'mast') {
    w.prism(cx, cz, hw * 0.7, y, y + 4, 8, stone, 0, win(y + 4));
    w.prism(cx, cz, 0.7, y + 4, y + 10, 6, lin(0x3a3a3c), 0, NO_WIN, 0.35);
    w.prism(cx, cz, 0.35, y + 10, y + 16, 4, lin(0x2a2a2c), 1.5, NO_WIN, 0.08);
    glows.add([cx, y + 17.6, cz], red, 3.2, 2, 2.2, 0);
  } else if (t.top === 'crown') {
    // Stacked rings stepping in, each with its slits lit; then the needle.
    let rr = hw * 1.15;
    for (let i = 0; i < 5; i++) {
      w.prism(cx, cz, rr, y, y + 1.8, 8, stone, 0, { kind: 3, seed: seed + i, lit: 0.9, base: y, su: 0.9, fh: 1.8, ww: 0.2, top: y + 3 }, rr * 0.82);
      y += 1.8;
      rr *= 0.8;
    }
    w.prism(cx, cz, rr, y, y + 1, 8, stone, 9, NO_WIN, rr * 0.4);
    glows.add([cx, y + 10.2, cz], red, 2.6, 2, 1.7, 0.4);
  } else {
    glows.add([cx - hw * 0.8, top + 0.4, cz], red, 2.2, 2, 2.6, 0.7);
  }
}

/** The El: its girders on their bents down the west avenue, the ties; the station's lamps. Its trains are trains(). */
function el(q: Walls[], glows: Glows): void {
  const iron = lin(0x1a1c1e);
  const deck = EL.deck;
  const lx = EL.x;
  for (let z = EL.z0; z < EL.z1; z += 20) {
    const w = q[quarter(lx, z + 10)];
    const z1 = Math.min(z + 20, EL.z1);
    // The two outer girders (deep plate girders), a floor of ties between them.
    for (const gx of [lx - 2.8, lx + 2.8]) w.box(X(gx - 0.3), X(gx + 0.3), deck - 1.5, deck, z, z1, iron);
    w.box(X(lx - 2.6), X(lx + 2.6), deck - 0.6, deck - 0.35, z, z1, iron);
    // A bent: two columns and their cross girder, down to the street.
    const g = groundAt(lx, z);
    for (const cx of [lx - 2.6, lx + 2.6]) w.box(X(cx - 0.25), X(cx + 0.25), g - 2, deck - 1.5, z - 0.25, z + 0.25, iron);
    w.box(X(lx - 2.8), X(lx + 2.8), deck - 2.3, deck - 1.5, z - 0.3, z + 0.3, iron);
  }
  // A station at the cross street north of the map: its platform roofs, lamps along them.
  const sz0 = -66;
  const sz1 = -30;
  const w = q[quarter(lx, -48)];
  for (const sx of [lx - 4.6, lx + 4.6]) {
    w.box(X(sx - 1.4), X(sx + 1.4), deck, deck + 0.25, sz0, sz1, lin(0x3a342e));
    w.box(X(sx - 1.6), X(sx + 1.6), deck + 3.2, deck + 3.4, sz0, sz1, lin(0x4a4038), NO_WIN, lin(0x2a2622));
    for (let z = sz0 + 2; z < sz1; z += 6) glows.add([X(sx), deck + 3, z], lin(0xffc88a), 1.1);
  }
  w.box(X(lx - 6), X(lx + 6), deck + 3.4, deck + 5.8, -50, -42, lin(0x5a4a3e), { kind: 1, seed: 991, lit: 0.8, base: deck, su: 1.6, fh: 3.2, ww: 0.5, top: deck + 5.8 }, lin(0x2a2622));
}

/**
 * The sparks under the El's trains' shoes (the trains themselves are whitlock-city-streets.ts's, carried by the same
 * clock): two trains of four cars, one each way, a spark at each end of each car.
 */
function sparks(glows: Glows): void {
  for (const [ti, tx] of EL.tracks.entries()) {
    const dir = ti === 0 ? 1 : -1;
    const start = dir > 0 ? EL.z0 - EL.loop / 2 : EL.z1 + EL.loop / 2;
    const phase = ti * 310;
    const zz = (k: number): number => start - dir * k;
    for (let c = 0; c < EL.cars; c++) {
      const a = zz(c * (EL.car + 0.8));
      const b = zz(c * (EL.car + 0.8) + EL.car);
      const z0 = Math.min(a, b);
      const z1 = Math.max(a, b);
      for (const sz of [z0 + 2.5, z1 - 2.5]) glows.add([X(tx + 1.1), EL.deck + 0.15, sz], [1.6, 1.8, 2.6], 1.6, 3, phase, Math.random(), [dir, 0, 0]);
    }
  }
}

/** The ring's cylinder: open, 96 sides, from under the bluff to over the towers. */
function ringGeometry(): THREE.BufferGeometry {
  const n = 96;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = X(O.x) + Math.cos(a) * RING;
    const z = O.z + Math.sin(a) * RING;
    pos.push(x, -30, z, x, 60, z);
    uv.push(i / n, -30, i / n, 60);
  }
  for (let i = 0; i < n; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** The high bridge: its two towers, the deck on its approach piers, the cables strung with lamps, the cars over it. */
function bridge(w: Walls, glows: Glows, r: () => number): void {
  const steel = lin(0x3a3e42);
  const z = BRIDGE.z;
  const half = 6;
  const d = BRIDGE.deck;
  const xa = Math.max(BRIDGE.x0, BRIDGE.x1);
  const xb = Math.min(BRIDGE.x0, BRIDGE.x1);
  // The deck (a deep truss seen as a dark band), its piers on the land either side.
  w.box(X(xb), X(xa), d - 2.2, d, z - half, z + half, steel, NO_WIN, lin(0x2a2a2a), false);
  for (let x = xb; x <= xa; x += 12) {
    if (x > RIVER.x0 && x < RIVER.x1) continue;
    w.box(X(x - 0.8), X(x + 0.8), groundAt(x, z) - 3, d - 2.2, z - half + 1, z + half - 1, steel);
  }
  // The towers: two legs each, braced, up past the deck.
  for (const tx of BRIDGE.towers) {
    for (const s of [-1, 1]) w.box(X(tx - 1.6), X(tx + 1.6), RIVER.y, BRIDGE.top, z + s * half - 1.2, z + s * half + 1.2, steel, NO_WIN, steel, false);
    for (const y of [d + 4, d + 14, BRIDGE.top - 2]) w.box(X(tx - 1.2), X(tx + 1.2), y, y + 1.6, z - half, z + half, steel, NO_WIN, steel, false);
    glows.add([X(tx), BRIDGE.top + 0.8, z - half], lin(0xff2a14), 2.4, 2, 1.9, r());
    glows.add([X(tx), BRIDGE.top + 0.8, z + half], lin(0xff2a14), 2.4, 2, 1.9, r());
  }
  // The main cables: from the anchorages on the land up over the towers and down to the middle, lamps all along.
  const [t0, t1] = BRIDGE.towers;
  const cable = (x: number): number => {
    if (x > t0) return THREE.MathUtils.lerp(BRIDGE.top, d + 1, (x - t0) / (xa - t0)) - 3 * Math.sin(((x - t0) / (xa - t0)) * Math.PI) * 0.4;
    if (x < t1) return THREE.MathUtils.lerp(BRIDGE.top, d + 1, (t1 - x) / (t1 - xb));
    const k = (x - t1) / (t0 - t1);
    return d + 3 + (BRIDGE.top - d - 3) * (2 * k - 1) * (2 * k - 1);
  };
  const lamp = lin(0xffd29a);
  for (const s of [-1, 1]) {
    const cz = z + s * half;
    for (let x = xb; x < xa; x += 3) {
      const y0 = cable(x);
      const y1 = cable(x + 3);
      w.quad([X(x), y0 - 0.25, cz], [X(x + 3), y1 - 0.25, cz], [X(x + 3), y1 + 0.25, cz], [X(x), y0 + 0.25, cz], [0, 0, s], steel, NO_WIN, false);
      glows.add([X(x), y0 + 0.4, cz], lamp, 1.2);
    }
    for (let x = xb; x < xa; x += 9) glows.add([X(x), d + 1.2, z + s * (half - 0.4)], lin(0xffc078), 1.0);
  }
  // The cars: white lamps coming, red going, two lanes each way, looping over the span every 9..14 s.
  const len = xa - xb;
  for (let i = 0; i < 26; i++) {
    const east = i % 2 === 0;
    const lane = z + (east ? 1.2 + (i % 4) * 0.6 : -1.2 - (i % 4) * 0.6);
    const period = 9 + r() * 5;
    const phase = r();
    const start = east ? X(xb) : X(xa);
    const dir = [east ? len : -len, 0, 0];
    // Seen from the map (north-east of it): those going east come towards it, white; those going west show red.
    const col = east ? lin(0xfff0d0).map((v) => v * 1.3) : lin(0xff2010);
    const yy = d + 0.7;
    glows.add([start, yy, lane - 0.4], col as [number, number, number], 0.7, 1, period, phase, dir);
    glows.add([start, yy, lane + 0.4], col as [number, number, number], 0.7, 1, period, phase, dir);
  }
}
