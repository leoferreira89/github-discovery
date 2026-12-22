import * as THREE from 'three';
import { mulberry32 } from './layout';
import { ROOF_DEPTH, ROOF_SPAN } from './rain';
import { DETAIL_FRAGMENT, DETAIL_PARS, DETAIL_UNIFORMS, detailTexture } from './detail-normal';

/**
 * Wet surfaces, rain rings and moving water (spec 0056 M5, W6, W2, W3): one shader patch, put on the existing
 * materials by onBeforeCompile (no new material, no pass).
 *
 * - The ground ('ground'): how wet it is follows the rain, up fast, drying slowly once it stops; wet is darker and
 *   glossier, and in a downpour a world-space puddle mask pools water in the low spots, its rings in it.
 * - The puddles ('puddle'): the maps' own puddle decals shrink as the ground dries and ring in the rain.
 * - The water ('water'): two normal maps at different angles and scales flowing apart (no more one sliding texture),
 *   rings when it rains, and on the dock's a slow swell by the quay and foam at what stands in it (a mask baked from
 *   the piles, the hull and the quay's edge).
 *
 * The rings are Lagarde's rain ripples: one 256² texture holds, per texel, how far into its drop it is, the way out
 * and the drop's own start time, and the shader runs the rings from that. One fetch a layer, two layers; a 4×4
 * flipbook would be sixteen times the memory for the same thing.
 *
 * Low: wet and dry stay; the rings, the second flow map and the swell are off (uniforms: no shader change).
 */

/** Shared by every patched material (one object each: setting one sets them all). */
export const WET_UNIFORMS = {
  /** The rain now, 0..1. */
  wetRain: { value: 0 },
  /** How wet the ground is, 0..1 (eased after the rain). */
  wetness: { value: 1 },
  /** Seconds (wrapped). */
  wetTime: { value: 0 },
  /** 1: rings, the second flow map and the swell (High); 0: none (Low). */
  wetHigh: { value: 1 },
  wetRipple: { value: null as THREE.Texture | null },
  wetPuddleMask: { value: null as THREE.Texture | null },
  wetFlow: { value: null as THREE.Texture | null },
  /** The rain's roof map (rain.ts): what is overhead round him, so the ground under a roof stays dry. */
  wetRoof: { value: null as THREE.Texture | null },
  wetRoofAt: { value: new THREE.Vector3(0, 0, -1e4) },
};

/** How a material is patched. */
export interface SurfaceSpec {
  wet?: 'ground' | 'puddle' | 'water';
  /** Ground: how much the world mask pools water on it in a downpour (0: never, the sidewalks; 1: the road). */
  pools?: number;
  /** Detail normals close up (M3): world metres a tile, and strength. */
  detail?: { tile: number; strength: number };
  /** Water: its ripples' strength (the old normalScale). */
  ripple?: number;
  /** Water: the dock's foam mask. */
  foam?: FoamMask;
  /** Water: where the swell runs (world x0, z0, x1, z1; faded 8 m in from its edges). The mesh must be fine there. */
  swell?: THREE.Vector4;
}

/** Marks a material for `applySurfaces` (done once the map is merged: a patched material isn't batched). */
export function markSurface<T extends THREE.Material>(mat: T, spec: SurfaceSpec): T {
  mat.userData['surface'] = spec;
  return mat;
}

/** Patches every marked material under `root`, once. Returns how many. */
export function applySurfaces(root: THREE.Object3D): number {
  const done = new Set<THREE.Material>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      const spec = mat.userData['surface'] as SurfaceSpec | undefined;
      if (!spec || done.has(mat) || mat.userData['surfaced']) continue;
      done.add(mat);
      patchSurface(mat as THREE.MeshStandardMaterial, spec);
    }
  });
  return done.size;
}

// ---------------------------------------------------------------- the state

/** Wetting up (per second) and drying (per second): soaked in a few seconds of a downpour, dry in a minute and a half. */
export const WET_RATE = 0.25;
export const DRY_RATE = 1 / 90;
/** Even a dry night street keeps some damp. */
export const DAMP = 0.12;

/** How wet the rain makes the ground at most: a light rain (0.35, the Whitlock) is already most of the way. */
export function wetTarget(rain: number): number {
  return Math.max(DAMP, Math.min(1, rain * 2.5));
}

/** One step of the ground's wetness toward the rain's. */
export function easeWetness(wet: number, rain: number, dt: number): number {
  const t = wetTarget(rain);
  return t > wet ? Math.min(t, wet + WET_RATE * dt) : Math.max(t, wet - DRY_RATE * dt);
}

/** The rain's level, the ground's wetness and the clock for the rings and the flow. */
export class Wetness {
  private rain = 1;
  private fresh = true;
  private time = 0;

  constructor() {
    WET_UNIFORMS.wetRipple.value ??= rippleTexture();
    WET_UNIFORMS.wetPuddleMask.value ??= puddleNoiseTexture();
  }

  /** The water's flow map (the dock's ripples, shared). */
  setFlow(t: THREE.Texture): void {
    WET_UNIFORMS.wetFlow.value = t;
  }

  setRain(level: number): void {
    this.rain = THREE.MathUtils.clamp(level, 0, 1);
    // The first rain of a night is how the ground is already: no drying out as the map loads.
    if (this.fresh) WET_UNIFORMS.wetness.value = wetTarget(this.rain);
    this.fresh = false;
  }

  setDetail(high: boolean): void {
    WET_UNIFORMS.wetHigh.value = high ? 1 : 0;
    DETAIL_UNIFORMS.detailOn.value = high ? 1 : 0;
  }

  update(dt: number, roof?: { map: THREE.Texture | null; at: THREE.Vector3 }): void {
    if (roof) {
      WET_UNIFORMS.wetRoof.value = roof.map;
      WET_UNIFORMS.wetRoofAt.value.copy(roof.at);
    }
    this.time = (this.time + dt) % 600;
    WET_UNIFORMS.wetTime.value = this.time;
    WET_UNIFORMS.wetRain.value = this.rain;
    WET_UNIFORMS.wetness.value = easeWetness(WET_UNIFORMS.wetness.value, this.rain, dt);
  }

  dispose(): void {
    WET_UNIFORMS.wetRipple.value?.dispose();
    WET_UNIFORMS.wetPuddleMask.value?.dispose();
    WET_UNIFORMS.wetRipple.value = null;
    WET_UNIFORMS.wetPuddleMask.value = null;
  }
}

// ---------------------------------------------------------------- textures

const RIPPLE_SIZE = 256;
/** The ripple tile, metres. */
const RIPPLE_TILE = 0.9;

/**
 * The rain-ripple tile: per texel, R how near its drop's centre (1 there, 0 at its edge), GB the way out from the centre,
 * A the drop's start (0..1 of its cycle). Drops 4–10 cm across at most; the texture wraps.
 */
export function rippleData(size = RIPPLE_SIZE, drops = 70, seed = 7): Uint8Array {
  const rnd = mulberry32(seed);
  const out = new Uint8Array(size * size * 4);
  const best = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) out.set([0, 128, 128, 0], i * 4);
  for (let d = 0; d < drops; d++) {
    const cx = rnd() * size;
    const cy = rnd() * size;
    const r = size * (0.045 + rnd() * 0.065);
    const phase = Math.floor(rnd() * 255);
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.hypot(dx, dy);
        const k = 1 - dist / r;
        if (k <= 0) continue;
        const i = ((y + size) % size) * size + ((x + size) % size);
        if (k <= best[i]) continue;
        best[i] = k;
        const nx = dist > 1e-3 ? dx / dist : 0;
        const ny = dist > 1e-3 ? dy / dist : 0;
        out.set([Math.round(k * 255), Math.round(nx * 127.5 + 127.5), Math.round(ny * 127.5 + 127.5), phase], i * 4);
      }
    }
  }
  return out;
}

function rippleTexture(): THREE.DataTexture {
  const t = new THREE.DataTexture(rippleData(), RIPPLE_SIZE, RIPPLE_SIZE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

const MASK_SIZE = 256;
/** The world puddle mask's tile, metres. */
const MASK_TILE = 18;

/** Tileable value noise, octaves summed: R where water pools (the low spots), G how wet a patch stays. */
export function puddleNoiseData(size = MASK_SIZE, seed = 41): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const layer = (s: number, cells: number[]): Float32Array => {
    const rnd = mulberry32(s);
    const f = new Float32Array(size * size);
    let amp = 1;
    let sum = 0;
    for (const c of cells) {
      const g = Array.from({ length: c * c }, () => rnd());
      const at = (x: number, y: number): number => g[((y + c) % c) * c + ((x + c) % c)];
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const u = (x / size) * c;
          const v = (y / size) * c;
          const x0 = Math.floor(u);
          const y0 = Math.floor(v);
          let fx = u - x0;
          let fy = v - y0;
          fx = fx * fx * (3 - 2 * fx);
          fy = fy * fy * (3 - 2 * fy);
          const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
          const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
          f[y * size + x] += (a + (b - a) * fy) * amp;
        }
      }
      sum += amp;
      amp *= 0.5;
    }
    for (let i = 0; i < f.length; i++) f[i] /= sum;
    return f;
  };
  const pools = layer(seed, [4, 8, 16, 32]);
  const patch = layer(seed + 1, [3, 6, 12]);
  for (let i = 0; i < size * size; i++) out.set([Math.round(pools[i] * 255), Math.round(patch[i] * 255), 0, 255], i * 4);
  return out;
}

function puddleNoiseTexture(): THREE.DataTexture {
  const t = new THREE.DataTexture(puddleNoiseData(), MASK_SIZE, MASK_SIZE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- the dock's foam (W3)

/** A rectangle of the world (x0, z0 .. x1, z1) and what stands in the water there. */
export interface FoamMask {
  texture: THREE.Texture;
  rect: THREE.Vector4;
  /** How far (m, along x) the boat has sailed: her foam goes with her. */
  hullX: { value: number };
}

export interface FoamSources {
  rect: { x0: number; z0: number; x1: number; z1: number };
  /** The quay's edges (segments, world xz). */
  edges: [number, number, number, number][];
  /** Piles (x, z, radius). */
  piles: [number, number, number][];
  /** The hull's waterline outline (closed, world xz, as moored). */
  hull: [number, number][];
}

/** Texels a metre of the foam mask. */
const FOAM_PX = 4;

/**
 * The foam mask, drawn once from what stands in the water: R the lace at the quay's edge and round the piles, G the
 * shade (water by the wall and under the pier: darker, less sky in it), B the lace at the hull's waterline.
 */
export function foamData(src: FoamSources, seed = 3): { data: Uint8Array; w: number; h: number } {
  const { x0, z0, x1, z1 } = src.rect;
  const w = Math.max(4, Math.round((x1 - x0) * FOAM_PX));
  const h = Math.max(4, Math.round((z1 - z0) * FOAM_PX));
  const rnd = mulberry32(seed);
  const lace = new Float32Array(w * h);
  const shade = new Float32Array(w * h);
  const hull = new Float32Array(w * h);
  // Ragged widths: a slow random walk along each edge.
  const wobble = (n: number): Float32Array => {
    const a = new Float32Array(n);
    let v = 0.5;
    for (let i = 0; i < n; i++) {
      v = Math.min(1, Math.max(0, v + (rnd() - 0.5) * 0.25));
      a[i] = v;
    }
    return a;
  };
  const stamp = (buf: Float32Array, px: number, pz: number, r: number, k: number, soft = 1): void => {
    const cx = (px - x0) * FOAM_PX;
    const cy = (pz - z0) * FOAM_PX;
    const R = r * FOAM_PX;
    for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(h - 1, Math.ceil(cy + R)); y++) {
      for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(w - 1, Math.ceil(cx + R)); x++) {
        const d = Math.hypot(x - cx, y - cy) / R;
        if (d >= 1) continue;
        const i = y * w + x;
        const v = k * Math.pow(1 - d, soft);
        if (v > buf[i]) buf[i] = v;
      }
    }
  };
  const segment = (buf: Float32Array, ax: number, az: number, bx: number, bz: number, r0: number, r1: number, k: number, soft = 1): void => {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(2, Math.ceil(len * FOAM_PX));
    const wob = wobble(n);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      stamp(buf, ax + (bx - ax) * t, az + (bz - az) * t, r0 + (r1 - r0) * wob[Math.min(n - 1, i)], k * (0.6 + 0.4 * wob[Math.min(n - 1, i)]), soft);
    }
  };
  for (const [ax, az, bx, bz] of src.edges) {
    segment(lace, ax, az, bx, bz, 0.3, 1.0, 1);
    segment(shade, ax, az, bx, bz, 3.5, 5, 0.75, 2);
  }
  for (const [px, pz, r] of src.piles) {
    stamp(lace, px, pz, r + 0.5 + rnd() * 0.4, 1);
    stamp(shade, px, pz, r + 2.5, 0.5, 2);
  }
  for (let i = 0; i < src.hull.length; i++) {
    const [ax, az] = src.hull[i];
    const [bx, bz] = src.hull[(i + 1) % src.hull.length];
    segment(hull, ax, az, bx, bz, 0.3, 0.9, 1);
  }
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([Math.round(lace[i] * 255), Math.round(shade[i] * 255), Math.round(hull[i] * 255), 255], i * 4);
  return { data, w, h };
}

export function foamMask(src: FoamSources): FoamMask {
  const { data, w, h } = foamData(src);
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  const { x0, z0, x1, z1 } = src.rect;
  return { texture: t, rect: new THREE.Vector4(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)), hullX: { value: 0 } };
}

// ---------------------------------------------------------------- the shader

const VERTEX_PARS = /* glsl */ `
varying vec3 vWetWorld;
#ifdef WET_WATER
	uniform float wetTime;
	uniform float wetHigh;
	uniform vec4 wetSwellRect;
#endif
`;

// The swell (W2): two long, slow waves, only inside its rectangle (faded 8 m in from its edges, so the coarse water
// past it never moves and nothing cracks), with their normal.
const VERTEX_NORMAL = /* glsl */ `
vec3 objectNormal = vec3( normal );
float wetSwellH = 0.0;
#ifdef WET_WATER
{
	vec2 sw = ( modelMatrix * vec4( position, 1.0 ) ).xz;
	vec4 r = wetSwellRect;
	float k = smoothstep( r.x, r.x + 8.0, sw.x ) * ( 1.0 - smoothstep( r.z - 8.0, r.z, sw.x ) )
		* smoothstep( r.y, r.y + 8.0, sw.y ) * ( 1.0 - smoothstep( r.w - 8.0, r.w, sw.y ) ) * wetHigh;
	vec2 d1 = vec2( 0.8, 0.6 );
	vec2 d2 = vec2( -0.42, 0.91 );
	float k1 = 6.2832 / 14.0;
	float k2 = 6.2832 / 8.5;
	float p1 = dot( d1, sw ) * k1 - wetTime * 0.85;
	float p2 = dot( d2, sw ) * k2 - wetTime * 1.2;
	float a1 = 0.05 * k;
	float a2 = 0.025 * k;
	wetSwellH = a1 * sin( p1 ) + a2 * sin( p2 );
	vec2 g = a1 * k1 * cos( p1 ) * d1 + a2 * k2 * cos( p2 ) * d2;
	objectNormal = normalize( vec3( - g.x, 1.0, - g.y ) );
}
#endif
`;

const VERTEX_BEGIN = /* glsl */ `
vec3 transformed = vec3( position );
transformed.y += wetSwellH;
`;

const VERTEX_WORLD = /* glsl */ `
#include <fog_vertex>
vWetWorld = transpose( mat3( viewMatrix ) ) * mvPosition.xyz + cameraPosition;
`;

const FRAGMENT_PARS = /* glsl */ `
varying vec3 vWetWorld;
uniform float wetRain;
uniform float wetness;
uniform float wetTime;
uniform float wetHigh;
uniform sampler2D wetRipple;
uniform sampler2D wetPuddleMask;
uniform float wetPools;
#ifdef WET_WATER
	uniform sampler2D wetFlow;
	uniform float wetFlowK;
#endif
#ifdef WET_FOAM
	uniform sampler2D wetFoam;
	uniform vec4 wetFoamRect;
	uniform float wetHullX;
#endif
${DETAIL_PARS}
// One layer of rain rings (Lagarde): the tilt of the surface they make, in the tile's axes.
vec2 wetRing( vec2 uv, float t, float weight ) {
	vec4 s = texture2D( wetRipple, uv );
	float life = fract( s.a + t );
	float front = life - 1.0 + s.r;
	float drop = clamp( 0.2 + weight * 0.8 - life, 0.0, 1.0 );
	return ( s.gb * 2.0 - 1.0 ) * drop * s.r * sin( clamp( front * 9.0, 0.0, 3.0 ) * 3.14159265 );
}
// Both layers, faded out past 25 m (a ring is a few pixels there), world xz tilt.
vec2 wetRings( vec3 p ) {
	float fade = 1.0 - smoothstep( 14.0, 26.0, distance( p, cameraPosition ) );
	vec2 uv = p.xz * ${(1 / RIPPLE_TILE).toFixed(4)};
	vec2 a = wetRing( uv, wetTime * 1.3, wetRain );
	vec2 b = wetRing( uv * 1.37 + vec2( 0.37, 0.61 ), wetTime * 1.3 + 0.5, wetRain * 0.8 - 0.2 );
	return ( a + b ) * fade * smoothstep( 0.02, 0.15, wetRain );
}
// Open to the sky (1) or under a roof (0), from the rain's roof map round him; past it, open.
uniform sampler2D wetRoof;
uniform vec3 wetRoofAt;
float wetOpen( vec3 p ) {
	vec2 uv = ( p.xz - wetRoofAt.xy ) * ${(1 / ROOF_SPAN).toFixed(5)};
	if ( wetRoofAt.z < -1e3 || uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0 ) return 1.0;
	float d = textureLod( wetRoof, vec2( uv.x, 1.0 - uv.y ), 0.0 ).r;
	if ( d >= 0.9999 ) return 1.0;
	float top = wetRoofAt.z - mix( 0.1, ${ROOF_DEPTH.toFixed(1)}, d );
	return 1.0 - smoothstep( p.y + 0.5, p.y + 1.5, top );
}
vec3 wetToView( vec3 n ) {
	return normalize( ( viewMatrix * vec4( n, 0.0 ) ).xyz );
}
vec3 wetToWorld( vec3 n ) {
	return normalize( ( vec4( n, 0.0 ) * viewMatrix ).xyz );
}
`;

const GROUND = /* glsl */ `
#ifdef WET_GROUND
{
	vec3 wN = wetToWorld( normal );
	float up = smoothstep( 0.7, 0.95, wN.y );
	vec4 m = texture2D( wetPuddleMask, vWetWorld.xz * ${(1 / MASK_TILE).toFixed(4)} );
	// Patchy: some of the ground holds the wet longer.
	float open = wetOpen( vWetWorld );
	float wet = clamp( wetness * ( 0.8 + 0.4 * m.g ), 0.0, 1.0 ) * mix( 0.55, 1.0, up ) * mix( 0.35, 1.0, open );
	// Pools in the low spots in a downpour (and only on the flat, open to the sky).
	float pool = up * open * wetPools * smoothstep( 0.0, 0.05, m.r - mix( 1.0, 0.64, smoothstep( 0.55, 1.0, wetness ) ) );
	// Dry: dull and a shade lighter; soaked: dark and glossy (the old look is about 0.9).
	diffuseColor.rgb *= mix( 1.12, 0.94, wet ) * mix( 1.0, 0.45, pool );
	roughnessFactor = mix( min( 1.0, roughnessFactor * 1.45 + 0.12 ), roughnessFactor * 0.88, wet );
	roughnessFactor = mix( roughnessFactor, 0.035, pool );
	metalnessFactor *= 1.0 - pool;
	vec3 nW = normalize( mix( wN, vec3( 0.0, 1.0, 0.0 ), pool ) );
	if ( wetHigh > 0.5 ) {
		vec2 r = wetRings( vWetWorld ) * pool;
		nW = normalize( nW + vec3( r.x, 0.0, r.y ) );
	}
	normal = wetToView( nW );
}
#endif
#ifdef WET_PUDDLE
	if ( wetHigh > 0.5 ) {
		vec2 r = wetRings( vWetWorld ) * wetOpen( vWetWorld );
		normal = wetToView( normalize( vec3( r.x, 1.0, r.y ) ) );
	}
#endif
`;

// The puddles shrink as it dries: their mask cut higher (the old look at the wettest).
const PUDDLE_ALPHA = /* glsl */ `
#ifdef USE_ALPHAMAP
	float wetCut = 1.0 - smoothstep( 0.25, 1.0, wetness );
	diffuseColor.a *= smoothstep( wetCut * 0.85, wetCut * 0.85 + 0.35, texture2D( alphaMap, vAlphaMapUv ).g );
#endif
`;

const WATER = /* glsl */ `
#ifdef WET_WATER
{
	// The swell's normal (from the vertices), in the world.
	vec3 nW = wetToWorld( normal );
	// Two flows (W2): the same ripples at two scales and angles, sliding apart; Low has the first only.
	vec2 q = vec2( vWetWorld.x, - vWetWorld.z );
	vec2 uvA = mat2( 0.966, 0.259, -0.259, 0.966 ) * q * 0.25 + vec2( wetTime * 0.044, wetTime * 0.024 );
	vec3 a = texture2D( wetFlow, uvA ).xyz * 2.0 - 1.0;
	vec2 tilt = mat2( 0.966, -0.259, 0.259, 0.966 ) * a.xy;
	if ( wetHigh > 0.5 ) {
		vec2 uvB = mat2( 0.5, -0.866, 0.866, 0.5 ) * q * 0.117 + vec2( - wetTime * 0.017, wetTime * 0.031 );
		vec3 b = texture2D( wetFlow, uvB ).xyz * 2.0 - 1.0;
		tilt = tilt * 0.65 + ( mat2( 0.5, 0.866, -0.866, 0.5 ) * b.xy ) * 0.6;
	}
	tilt *= wetFlowK;
	nW = normalize( nW + vec3( tilt.x, 0.0, - tilt.y ) );
	if ( wetHigh > 0.5 ) {
		vec2 r = wetRings( vWetWorld ) * 0.55 * wetOpen( vWetWorld );
		nW = normalize( nW + vec3( r.x, 0.0, r.y ) );
	}
	#ifdef WET_FOAM
	{
		vec2 fuv = ( vWetWorld.xz - wetFoamRect.xy ) * wetFoamRect.zw;
		vec4 f = texture2D( wetFoam, fuv );
		vec4 fh = texture2D( wetFoam, fuv - vec2( wetHullX * wetFoamRect.z, 0.0 ) );
		float lace = max( f.r, fh.b );
		// Lace, not a line: cut by a fine copy of the ripples drifting along, and by the flow, breathing with the swell.
		float cut = texture2D( wetFlow, vWetWorld.xz * 0.83 + vec2( wetTime * 0.05, - wetTime * 0.03 ) ).x;
		float br = smoothstep( 0.5, 0.85, lace * 0.85 + ( cut - 0.5 ) * 1.1 + ( a.x + a.y ) * 0.25 + sin( wetTime * 0.9 + vWetWorld.x * 0.3 ) * 0.06 );
		float foam = br * smoothstep( 0.08, 0.5, lace );
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.3, 0.31, 0.32 ), foam * 0.8 );
		metalnessFactor = mix( metalnessFactor, 0.0, foam );
		roughnessFactor = mix( roughnessFactor, 0.75, foam );
		wetShade = f.g;
		nW = normalize( mix( nW, vec3( 0.0, 1.0, 0.0 ), foam * 0.5 ) );
	}
	#endif
	normal = wetToView( nW );
}
#endif
`;

const WATER_SHADE = /* glsl */ `
#include <aomap_fragment>
#ifdef WET_FOAM
	// By the wall and under the pier the water holds less sky.
	reflectedLight.indirectSpecular *= 1.0 - 0.55 * wetShade;
	reflectedLight.indirectDiffuse *= 1.0 - 0.4 * wetShade;
#endif
`;

/** Puts the patch on one material (keeps the fog's shared uniforms, and any earlier patch). */
export function patchSurface(mat: THREE.MeshStandardMaterial, spec: SurfaceSpec): void {
  if (mat.userData['surfaced']) return;
  mat.userData['surfaced'] = true;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  const tag = `surf:${spec.wet ?? '-'}:${spec.detail ? 'd' : '-'}:${spec.foam ? 'f' : '-'}`;
  const own = {
    wetPools: { value: spec.pools ?? 0 },
    wetFlowK: { value: spec.ripple ?? 0.35 },
    wetSwellRect: { value: spec.swell ?? new THREE.Vector4(0, 0, 0, 0) },
    wetFoam: { value: spec.foam?.texture ?? null },
    wetFoamRect: { value: spec.foam?.rect ?? new THREE.Vector4() },
    wetHullX: spec.foam?.hullX ?? { value: 0 },
    detailTile: { value: spec.detail ? 1 / spec.detail.tile : 1 },
    detailStrength: { value: spec.detail?.strength ?? 0 },
  };
  if (spec.detail) detailTexture();
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    Object.assign(shader.uniforms, WET_UNIFORMS, DETAIL_UNIFORMS, own);
    const defs: string[] = [];
    if (spec.wet === 'ground') defs.push('#define WET_GROUND');
    if (spec.wet === 'puddle') defs.push('#define WET_PUDDLE');
    if (spec.wet === 'water') defs.push('#define WET_WATER');
    if (spec.foam) defs.push('#define WET_FOAM');
    if (spec.detail) defs.push('#define SURF_DETAIL');
    const head = defs.join('\n') + '\n';
    shader.vertexShader =
      head +
      shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
        .replace('#include <beginnormal_vertex>', VERTEX_NORMAL)
        .replace('#include <begin_vertex>', VERTEX_BEGIN)
        .replace('#include <fog_vertex>', VERTEX_WORLD);
    let frag = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${DETAIL_FRAGMENT}\n${spec.wet === 'water' ? WATER : GROUND}`);
    if (spec.wet === 'puddle') frag = frag.replace('#include <alphamap_fragment>', PUDDLE_ALPHA);
    if (spec.foam) frag = frag.replace('#include <aomap_fragment>', WATER_SHADE).replace('void main() {', 'float wetShade = 0.0;\nvoid main() {');
    shader.fragmentShader = head + frag;
  };
  mat.customProgramCacheKey = () => `${prevKey()}|${tag}`;
  mat.needsUpdate = true;
}

/**
 * A level water plane over x0..x1 × z0..z1 (world, y = 0), cut fine (every `step` m, on world multiples of it, so two
 * such planes meet vertex to vertex) inside `fine` and coarse outside it, where the swell is still. `cutsX`/`cutsZ`:
 * lines it must also have (where another plane meets it). UVs every `tile` metres, as the dock's ground.
 */
export function swellGrid(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  fine: { x0: number; x1: number; z0: number; z1: number },
  step: number,
  tile: number,
  cutsX: readonly number[] = [],
  cutsZ: readonly number[] = [],
): THREE.BufferGeometry {
  const lines = (a: number, b: number, f0: number, f1: number, cuts: readonly number[]): number[] => {
    const s = new Set<number>([a, b]);
    for (let v = Math.ceil(Math.max(a, f0) / step) * step; v < Math.min(b, f1); v += step) s.add(+v.toFixed(3));
    for (const c of cuts) if (c > a && c < b) s.add(c);
    return [...s].sort((p, q) => p - q);
  };
  const xs = lines(x0, x1, fine.x0, fine.x1, cutsX);
  const zs = lines(z0, z1, fine.z0, fine.z1, cutsZ);
  const pos: number[] = [];
  const uv: number[] = [];
  for (const z of zs) {
    for (const x of xs) {
      pos.push(x, 0, z);
      uv.push(x / tile, -z / tile);
    }
  }
  const index: number[] = [];
  const n = xs.length;
  for (let j = 0; j < zs.length - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}
