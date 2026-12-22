import * as THREE from 'three';
import './height-fog';
import { softLayer, SOFT_GLSL, SOFT_UNIFORMS } from './soft-layer';

/**
 * Smoke, steam, muzzle flashes, sparks and tracers (spec 0056 P3, P4, P5): one instanced draw of quads for all of them,
 * moved on the GPU. A particle is written once, when it is born (where from, how fast, how long); the vertex shader
 * works out where it is from the clock, so the CPU does nothing for it after that. Each kind has its own fixed slots,
 * and nothing is made or freed while playing. Drawn after the scene (soft-layer.ts), so smoke fades into what it meets.
 *
 * The clock is the world's: slow motion slows them, a pause holds them.
 *
 * And the solid bits (`Debris`): shell casings and chips, two instanced draws, thrown on the CPU (there are few).
 *
 * All of it is only to be seen: nothing here is in the collision, the sight or the hearing of anybody.
 */

// ---------------------------------------------------------------- slots (pure)

/** Fixed slots that are taken for a while each. When all are taken: the oldest is taken over, or the new one is not made. */
export class Slots {
  private readonly until: Float64Array;
  private readonly born: Float64Array;
  /** How many may be live at once (the Graphics setting; at most the capacity). */
  limit: number;

  constructor(
    readonly capacity: number,
    private readonly whenFull: 'oldest' | 'drop',
  ) {
    this.until = new Float64Array(capacity).fill(-Infinity);
    this.born = new Float64Array(capacity);
    this.limit = capacity;
  }

  /** A slot from `now` until `until`, or -1. `spare`: leave this many free (what can wait for what can't). */
  take(now: number, until: number, spare = 0): number {
    const n = Math.min(this.limit, this.capacity);
    let free = -1;
    let live = 0;
    let oldest = 0;
    for (let i = 0; i < n; i++) {
      if (this.until[i] <= now) free = free < 0 ? i : free;
      else {
        live++;
        if (this.born[i] < this.born[oldest]) oldest = i;
      }
    }
    if (live + spare >= n || free < 0) {
      if (this.whenFull === 'drop' || !n) return -1;
      free = oldest;
    }
    this.until[free] = until;
    this.born[free] = now;
    return free;
  }

  live(now: number): number {
    let n = 0;
    for (const u of this.until) if (u > now) n++;
    return n;
  }

  /** When the last of them is gone. */
  get end(): number {
    let end = -Infinity;
    for (const u of this.until) if (u > end) end = u;
    return end;
  }

  clear(): void {
    this.until.fill(-Infinity);
  }
}

// ---------------------------------------------------------------- light

const LIGHTS = 6;

/** The real lights near the view, for what is lit by hand here and in the rain's splashes (shared by both). */
export const PARTICLE_LIGHT = {
  /** Where (world), and its reach. */
  litAt: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4(0, -1e4, 0, 1)) },
  /** Its colour × intensity, and its decay. */
  litBy: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4(0, 0, 0, 1.5)) },
  /** The night's own light on them. */
  litAmbient: { value: new THREE.Color(0.02, 0.022, 0.03) },
};

/** `litAtPoint(p)`: the light there, as three's point lights fall off, for something that scatters it every way. */
export const LIT_GLSL = /* glsl */ `
uniform vec4 litAt[${LIGHTS}];
uniform vec4 litBy[${LIGHTS}];
uniform vec3 litAmbient;
vec3 litAtPoint( vec3 p ) {
	vec3 sum = vec3( 0.0 );
	for ( int i = 0; i < ${LIGHTS}; i ++ ) {
		vec4 a = litAt[ i ];
		vec4 b = litBy[ i ];
		float d = distance( p, a.xyz );
		float q = d / a.w;
		q *= q;
		float cut = clamp( 1.0 - q * q, 0.0, 1.0 );
		sum += b.rgb * ( cut * cut / max( pow( d, b.w ), 0.6 ) );
	}
	return litAmbient + sum * 0.16;
}
`;

const nearest: { light: THREE.PointLight | THREE.SpotLight; d: number }[] = [];

const MOONLIT = new THREE.Color(0.03, 0.034, 0.045);

/** Each frame: the nearest lit of `lights` to `focus`, and the air's own colour (the fog's). */
export function lightParticles(lights: readonly THREE.Object3D[], focus: THREE.Vector3, air: THREE.Color): void {
  let n = 0;
  for (const o of lights) {
    const light = o as THREE.PointLight;
    if (!light.isLight || !(light.intensity > 0)) continue;
    const e = light.matrixWorld.elements;
    const d = Math.hypot(e[12] - focus.x, e[13] - focus.y, e[14] - focus.z);
    let k = Math.min(n, LIGHTS);
    if (k === LIGHTS && d >= nearest[LIGHTS - 1].d) continue;
    if (k === LIGHTS) k--;
    for (; k > 0 && nearest[k - 1].d > d; k--) {
      nearest[k] ??= { light, d };
      nearest[k].light = nearest[k - 1].light;
      nearest[k].d = nearest[k - 1].d;
    }
    nearest[k] ??= { light, d };
    nearest[k].light = light;
    nearest[k].d = d;
    n = Math.min(n + 1, LIGHTS);
  }
  for (let i = 0; i < LIGHTS; i++) {
    const at = PARTICLE_LIGHT.litAt.value[i];
    const by = PARTICLE_LIGHT.litBy.value[i];
    if (i >= n) {
      by.set(0, 0, 0, 1);
      continue;
    }
    const l = nearest[i].light;
    const e = l.matrixWorld.elements;
    at.set(e[12], e[13], e[14], l.distance || 30);
    // A spot's candela is all down its cone: off it, smoke sees little of that.
    const k = (l as THREE.SpotLight).isSpotLight ? Math.min(l.intensity, 6) : l.intensity;
    by.set(l.color.r * k, l.color.g * k, l.color.b * k, l.decay);
  }
  // The town's glow in the air, and a little of the moon's: steam on a dark roof is still there to see.
  PARTICLE_LIGHT.litAmbient.value.copy(air).multiplyScalar(1.6).add(MOONLIT);
}

// ---------------------------------------------------------------- the atlas

const ATLAS = 512;
const CELL = 128;
const GRID = ATLAS / CELL;
/** Which cells hold what (4 × 4). */
const TILE = { puffs: [0, 1, 2, 3], stars: [4, 5, 6], tongue: 7, streak: 8 } as const;

/** The pictures, worked out here (one byte a texel: how thick the smoke, how hot the flash). */
export function particleAtlas(): THREE.DataTexture {
  const data = new Uint8Array(ATLAS * ATLAS);
  let seed = 90127;
  const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const draw = (cell: number, f: (x: number, y: number) => number): void => {
    const x0 = (cell % GRID) * CELL;
    const y0 = Math.floor(cell / GRID) * CELL;
    for (let j = 0; j < CELL; j++)
      for (let i = 0; i < CELL; i++) {
        const x = ((i + 0.5) / CELL) * 2 - 1;
        const y = ((j + 0.5) / CELL) * 2 - 1;
        // Nothing at a cell's rim, so its neighbours never show in it.
        const rim = Math.min(1, (1 - Math.max(Math.abs(x), Math.abs(y))) * 12);
        data[(y0 + j) * ATLAS + x0 + i] = Math.round(255 * Math.max(0, Math.min(1, f(x, y) * rim)));
      }
  };
  for (const cell of TILE.puffs) {
    // A thin cloud: some round lobes, torn by noise, thinning all the way out (never a ball with an edge).
    const lobes = Array.from({ length: 6 }, () => ({ x: (rnd() - 0.5) * 0.75, y: (rnd() - 0.5) * 0.75, r: 0.3 + rnd() * 0.25 }));
    const n = lattice(rnd);
    draw(cell, (x, y) => {
      let a = 0;
      for (const l of lobes) a += Math.exp(-((x - l.x) ** 2 + (y - l.y) ** 2) / (l.r * l.r));
      const noise = n(x * 2.2 + 5, y * 2.2 + 5) * 0.55 + n(x * 4.6 + 9, y * 4.6 + 9) * 0.3 + n(x * 9.5 + 13, y * 9.5 + 13) * 0.15;
      const r = Math.hypot(x, y);
      const torn = smooth(0.25, 0.8, noise + 0.12 * a - 0.25 * r);
      return 0.95 * (1 - Math.exp(-a * 0.55)) * (0.12 + 0.88 * torn) * smooth(1, 0.25, r);
    });
  }
  for (const cell of TILE.stars) {
    // A torn star: a few long points and some short ones, uneven, round a small hot heart.
    const points = 5 + Math.floor(rnd() * 3);
    const turn = rnd() * 6.283;
    const spikes = Array.from({ length: points * 2 }, (_, i) => ({
      a: turn + ((i + (rnd() - 0.5) * 0.7) / (points * 2)) * 6.283,
      l: i % 2 ? 0.28 + rnd() * 0.22 : 0.6 + rnd() * 0.36,
      w: 0.075 + rnd() * 0.05,
    }));
    const n = lattice(rnd);
    draw(cell, (x, y) => {
      const r = Math.hypot(x, y);
      let v = Math.exp(-(r * r) / 0.03) + 0.45 * Math.exp(-(r * r) / 0.1);
      for (const s of spikes) {
        const along = x * Math.cos(s.a) + y * Math.sin(s.a);
        if (along <= 0) continue;
        const off = Math.abs(-x * Math.sin(s.a) + y * Math.cos(s.a));
        const left = 1 - along / s.l;
        if (left > 0) v = Math.max(v, Math.exp(-((off / (s.w * Math.sqrt(left))) ** 2)) * (0.35 + 0.65 * left));
      }
      return v * (0.7 + 0.45 * n(x * 5 + 3, y * 5 + 3)) * smooth(1, 0.8, r);
    });
  }
  {
    // A tongue of flame along x, from the left: narrow at the port, widest a third of the way, ragged to a point.
    const n = lattice(rnd);
    draw(TILE.tongue, (x, y) => {
      const u = (x + 1) / 2;
      const w = 0.62 * Math.sqrt(u) * (1 - u) * 1.9 + 0.05;
      const wob = (n(u * 6 + 2, 3) - 0.5) * 0.25 * u;
      return Math.exp(-(((y - wob) / w) ** 2) * 2.2) * (1 - u) * (0.65 + 0.6 * n(u * 5, y * 3 + 7)) * smooth(0, 0.06, u);
    });
  }
  // A streak along x: soft across, brightest at its head (the right).
  draw(TILE.streak, (x, y) => Math.exp(-(y * y) * 9) * (0.25 + 0.75 * ((x + 1) / 2) ** 2) * smooth(1, 0.85, x));

  const t = new THREE.DataTexture(data, ATLAS, ATLAS, THREE.RedFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

function smooth(a: number, b: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Value noise on a small lattice, 0..1. */
function lattice(rnd: () => number): (x: number, y: number) => number {
  const N = 32;
  const g = Float32Array.from({ length: N * N }, rnd);
  const at = (i: number, j: number): number => g[((j % N) + N) % N * N + (((i % N) + N) % N)];
  return (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = smooth(0, 1, x - i);
    const v = smooth(0, 1, y - j);
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
}

// ---------------------------------------------------------------- the quads

/** How each kind of smoke looks and moves: sizes across (m), life (s), thickness, how fast its push dies, its rise (m/s). */
interface PuffKind {
  size: readonly [number, number];
  life: number;
  alpha: number;
  drag: number;
  rise: number;
  tint: number;
}
export const PUFF = {
  /** Off the end of a cigarette. */
  cigarette: { size: [0.05, 0.36], life: 2.4, alpha: 0.24, drag: 2, rise: 0.26, tint: 0xc4c8d0 },
  /** Breathed out. */
  breath: { size: [0.12, 0.8], life: 2.8, alpha: 0.28, drag: 1.7, rise: 0.12, tint: 0xc8cad0 },
  /** The Marigold's funnel: coal smoke, greyer than the steam. */
  funnel: { size: [1.1, 5.6], life: 7.5, alpha: 0.7, drag: 0.05, rise: 0.62, tint: 0x64666c },
  /** Out of a manhole. */
  manhole: { size: [0.8, 2.7], life: 4.2, alpha: 0.33, drag: 0.9, rise: 0.42, tint: 0xb4bac4 },
  /** Out of a vent on a roof. */
  vent: { size: [0.45, 1.8], life: 3.2, alpha: 0.38, drag: 1.1, rise: 0.4, tint: 0xb4bac4 },
  /** Off a muzzle: at the shot, and curling off it after the last one. */
  shot: { size: [0.1, 0.62], life: 1.1, alpha: 0.26, drag: 5, rise: 0.22, tint: 0xb8b8b8 },
  wisp: { size: [0.045, 0.3], life: 1.5, alpha: 0.26, drag: 3, rise: 0.3, tint: 0xb8b8b8 },
  /** What a bullet knocks off a wall (its tint is the wall's). */
  dust: { size: [0.08, 0.55], life: 0.75, alpha: 0.34, drag: 6, rise: -0.05, tint: 0xffffff },
} as const satisfies Record<string, PuffKind>;
export type PuffName = keyof typeof PUFF;

export const CAPS = { puffs: 60, flashes: 10, sparks: 90, lines: 24 } as const;
/** Slots what only drifts about (steam, cigarettes) leaves for what a shot makes. */
const SPARE = 12;
const TOTAL = CAPS.puffs + CAPS.flashes + CAPS.sparks + CAPS.lines;
const FLOATS = 20;
/** How it is drawn (aHow.x). */
const MODE = { puff: 0, flash: 1, spark: 2, line: 3 } as const;
const GRAVITY = 9.8;
/** The night's wind (m/s), as the funnel's smoke and the city's chimneys lean. */
const WIND = new THREE.Vector3(0.16, 0, 0.08);

const VERTEX = /* glsl */ `
uniform float pTime;
uniform vec3 pWind;
uniform vec2 pView; // tan of half the view's height, and one pixel's height at a metre
attribute vec4 aFrom; // where, when
attribute vec4 aVel;  // how fast, how long it lives
attribute vec4 aLook; // size at first, at last, its picture, its turn
attribute vec4 aTint; // colour, strength
attribute vec4 aHow;  // mode, drag, rise, the floor under it
varying vec2 vUv;
varying vec4 vTint;
varying vec4 vDraw; // mode, how eaten away, how soft against the scene, view depth
#include <fog_pars_vertex>
${LIT_GLSL}

// A spark at \`t\`: thrown, falling, and off the floor once.
vec3 sparkAt( float t ) {
	const float g = ${GRAVITY.toFixed(1)};
	vec3 v = aVel.xyz;
	float h = max( aFrom.y - aHow.w, 0.0 );
	float hit = ( v.y + sqrt( v.y * v.y + 2.0 * g * h ) ) / g;
	if ( t < hit ) return aFrom.xyz + v * t - vec3( 0.0, 0.5 * g * t * t, 0.0 );
	float after = t - hit;
	float up = 0.35 * ( g * hit - v.y );
	vec3 p = aFrom.xyz + v * hit;
	p.xz += v.xz * 0.55 * after;
	p.y = aHow.w + max( 0.0, up * after - 0.5 * g * after * after );
	return p;
}

void main() {
	float age = pTime - aFrom.w;
	float k = age / max( aVel.w, 1e-4 );
	vUv = vec2( 0.0 );
	vTint = vec4( 0.0 );
	vDraw = vec4( 0.0 );
	vec4 mvPosition = vec4( 0.0, 0.0, 1.0, 1.0 );
	float mode = aHow.x;
	if ( age < 0.0 || k >= 1.0 ) {
		gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); // nobody in this slot
	} else {
		vec2 corner = position.xy; // -0.5 .. 0.5
		float cell = aLook.z;
		vUv = ( vec2( mod( cell, ${GRID.toFixed(1)} ), floor( cell / ${GRID.toFixed(1)} ) ) + 0.5 + corner * 0.98 ) / ${GRID.toFixed(1)};
		vDraw.x = mode;
		if ( mode < 1.5 ) {
			vec3 at = aFrom.xyz;
			float size = aLook.x;
			float strength = aTint.a;
			float turn = aLook.w;
			if ( mode < 0.5 ) {
				at += aVel.xyz * ( 1.0 - exp( - aHow.y * age ) ) / aHow.y + pWind * age;
				at.y += aHow.z * age;
				at.xz += vec2( sin( age * 1.3 + turn * 7.0 ), cos( age * 1.1 + turn * 5.0 ) ) * 0.06 * age * aLook.x;
				size = mix( aLook.x, aLook.y, 1.0 - ( 1.0 - k ) * ( 1.0 - k ) );
				turn += age * 0.25 * ( fract( turn * 3.7 ) - 0.5 );
				strength *= smoothstep( 0.0, 0.14, k ) * ( 1.0 - k );
			} else strength *= 1.0 - 0.6 * k;
			mvPosition = viewMatrix * vec4( at, 1.0 );
			float far = - mvPosition.z;
			if ( mode < 0.5 ) {
				// Never more than two fifths of the view's height (what big smoke costs is the pixels it covers), and gone at the eye.
				size = min( size, 0.8 * pView.x * max( far, 0.0 ) );
				strength *= smoothstep( 0.35, 1.6, far );
			}
			float c = cos( turn );
			float s = sin( turn );
			vec2 off = mat2( c, s, - s, c ) * corner * size;
			mvPosition.xy += off;
			vTint = vec4( aTint.rgb, strength );
			if ( mode < 0.5 ) vTint.rgb *= litAtPoint( at + transpose( mat3( viewMatrix ) ) * vec3( off * 0.8, 0.0 ) );
			vDraw.y = k;
			vDraw.z = mode < 0.5 ? max( 0.04, size * 0.35 ) : 0.06;
		} else {
			// A ribbon turned to the eye: a spark between where it was and where it is, a tracer or a tongue from end to end.
			vec3 a;
			vec3 b;
			if ( mode < 2.5 ) {
				b = sparkAt( age );
				a = sparkAt( max( 0.0, age - 0.022 ) );
			} else {
				a = aFrom.xyz;
				b = aFrom.xyz + aVel.xyz;
			}
			vec3 va = ( viewMatrix * vec4( a, 1.0 ) ).xyz;
			vec3 vb = ( viewMatrix * vec4( b, 1.0 ) ).xyz;
			vec3 mid = mix( va, vb, corner.x + 0.5 );
			vec3 side = cross( vb - va, mid );
			side = dot( side, side ) > 1e-12 ? normalize( side ) : vec3( 0.0, 1.0, 0.0 );
			// At least a pixel and a bit across: thinner, it would break up.
			float wide = max( aLook.x, 1.3 * pView.y * length( mid ) );
			mvPosition = vec4( mid + side * corner.y * wide, 1.0 );
			vTint = vec4( aTint.rgb, aTint.a * ( mode < 2.5 ? 1.0 - k * k : 1.0 - k ) );
			vDraw.y = mode < 2.5 ? k : 0.0;
			vDraw.z = 0.01;
		}
		vDraw.w = - mvPosition.z;
		gl_Position = projectionMatrix * mvPosition;
	}
	#include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D pAtlas;
varying vec2 vUv;
varying vec4 vTint;
varying vec4 vDraw;
#include <fog_pars_fragment>
${SOFT_GLSL}
void main() {
	float d = texture2D( pAtlas, vUv ).r;
	float a;
	if ( vDraw.x < 0.5 ) {
		// Smoke is eaten away from its thin parts as it ages, not only faded.
		float eaten = vDraw.y * 0.45;
		a = smoothstep( eaten, eaten + 0.6, d ) * vTint.a;
	} else a = d * vTint.a;
	if ( a < 0.004 ) discard;
	a *= softFade( vDraw.w, vDraw.z );
	vec3 col = vTint.rgb;
	// A flash is white-hot where it is thickest, orange at its points.
	if ( vDraw.x > 0.5 && vDraw.x < 1.5 ) col *= mix( vec3( 1.0, 0.42, 0.13 ), vec3( 1.0, 0.9, 0.7 ), smoothstep( 0.15, 0.85, d ) );
	// A spark cools from yellow to red.
	else if ( vDraw.x > 1.5 && vDraw.x < 2.5 ) col *= mix( vec3( 1.0 ), vec3( 1.0, 0.45, 0.2 ), vDraw.y );
	gl_FragColor = vec4( col, 1.0 );
	float clear = 1.0;
	#ifdef USE_FOG
		#include <fog_fragment>
		clear = 1.0 - fogFactor;
	#endif
	// Smoke covers what is behind it; the hot things only add to it.
	if ( vDraw.x < 0.5 ) gl_FragColor = vec4( gl_FragColor.rgb * a, a );
	else gl_FragColor = vec4( col * a * clear, 0.0 );
}
`;

const tmpC = new THREE.Color();

/** The quads: every puff, flash, spark and tracer in one draw. */
export class Quads {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly puffs = new Slots(CAPS.puffs, 'drop');
  readonly flashes = new Slots(CAPS.flashes, 'oldest');
  readonly sparks = new Slots(CAPS.sparks, 'oldest');
  readonly lines = new Slots(CAPS.lines, 'oldest');
  /** Low: puffs are this much smaller too. */
  puffScale = 1;
  now = 0;
  private readonly data = new Float32Array(TOTAL * FLOATS);
  private readonly buffer = new THREE.InstancedInterleavedBuffer(this.data, FLOATS, 1);
  private readonly atlas = particleAtlas();
  private end = -Infinity;

  constructor() {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    ['aFrom', 'aVel', 'aLook', 'aTint', 'aHow'].forEach((name, i) => geo.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    geo.instanceCount = TOTAL;
    const uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { pTime: { value: 0 }, pWind: { value: WIND }, pView: { value: new THREE.Vector2(0.5, 0.001) }, pAtlas: { value: null } },
    ]);
    Object.assign(uniforms, SOFT_UNIFORMS, PARTICLE_LIGHT); // shared, not copied
    uniforms['pAtlas'].value = this.atlas;
    const material = new THREE.ShaderMaterial({
      name: 'particles',
      uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      fog: true,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false, // against the scene's depth in the shader
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = 'particles';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10; // over the beams
    this.mesh.raycast = () => undefined;
    this.mesh.visible = false;
    const size = new THREE.Vector2();
    this.mesh.onBeforeRender = (renderer, _scene, camera) => {
      const rt = renderer.getRenderTarget();
      const h = rt ? rt.height : renderer.getDrawingBufferSize(size).y;
      const tan = 1 / camera.projectionMatrix.elements[5];
      (uniforms['pView'].value as THREE.Vector2).set(tan, (2 * tan) / h);
    };
    softLayer.add(this.mesh);
  }

  /** `drift`: steam and cigarettes, which give way when there is much smoke. `age`: born that long ago. */
  puff(kind: PuffName, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0, tint: number = PUFF[kind].tint, strength = 1, drift = false, age = 0): boolean {
    const k: PuffKind = PUFF[kind];
    const life = k.life * (0.8 + Math.random() * 0.4);
    if (age >= life) return false;
    const i = this.puffs.take(this.now, this.now + life - age, drift ? Math.min(SPARE, this.puffs.limit >> 2) : 0);
    if (i < 0) return false;
    const s = this.puffScale * (0.85 + Math.random() * 0.3);
    const cell = TILE.puffs[Math.floor(Math.random() * TILE.puffs.length)];
    this.write(i, x, y, z, age, vx, vy, vz, life, k.size[0] * s, k.size[1] * s, cell, Math.random() * 6.283, tint, k.alpha * strength, MODE.puff, k.drag, k.rise, 0);
    return true;
  }

  /** A star of flame, turned any way. */
  star(x: number, y: number, z: number, size: number, life: number, strength: number): void {
    const i = CAPS.puffs + this.flashes.take(this.now, this.now + life);
    const cell = TILE.stars[Math.floor(Math.random() * TILE.stars.length)];
    this.write(i, x, y, z, 0, 0, 0, 0, life, size * (0.8 + Math.random() * 0.45), 0, cell, Math.random() * 6.283, 0xffffff, strength, MODE.flash, 0, 0, 0);
  }

  /** A tongue of flame from a point along (dx, dy, dz), as long as that. */
  tongue(x: number, y: number, z: number, dx: number, dy: number, dz: number, wide: number, life: number, strength: number): void {
    const i = CAPS.puffs + this.flashes.take(this.now, this.now + life);
    this.write(i, x, y, z, 0, dx, dy, dz, life, wide, 0, TILE.tongue, 0, 0xffb060, strength, MODE.line, 0, 0, 0);
  }

  spark(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, floor: number, colour: number, strength: number): void {
    const i = CAPS.puffs + CAPS.flashes + this.sparks.take(this.now, this.now + life);
    this.write(i, x, y, z, 0, vx, vy, vz, life, 0.007, 0, TILE.streak, 0, colour, strength, MODE.spark, 0, 0, floor);
  }

  /** A bullet's path, for a blink. */
  line(a: THREE.Vector3, b: THREE.Vector3, life: number, colour: number, strength: number): void {
    const i = CAPS.puffs + CAPS.flashes + CAPS.sparks + this.lines.take(this.now, this.now + life);
    this.write(i, a.x, a.y, a.z, 0, b.x - a.x, b.y - a.y, b.z - a.z, life, 0.006, 0, TILE.streak, 0, colour, strength, MODE.line, 0, 0, 0);
  }

  /** The world's clock moves on. */
  update(dt: number): void {
    this.now += dt;
    this.mesh.visible = this.end > this.now;
    if (this.mesh.visible) this.mesh.material.uniforms['pTime'].value = this.now;
    // Nothing live: back to zero now and then, so the shader's floats stay fine all night.
    else if (this.now > 1800) this.clear();
  }

  clear(): void {
    for (const s of [this.puffs, this.flashes, this.sparks, this.lines]) s.clear();
    this.now = 0;
    this.end = -Infinity;
    this.mesh.visible = false;
    // Lives of nothing: a slot from before the clock was set back must not come to life again.
    this.data.fill(0);
    this.buffer.addUpdateRange(0, this.data.length); // (over any part waiting to go up)
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    softLayer.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.atlas.dispose();
  }

  private write(
    i: number, x: number, y: number, z: number, age: number, vx: number, vy: number, vz: number, life: number,
    s0: number, s1: number, cell: number, turn: number, tint: number, strength: number, mode: number, drag: number, rise: number, floor: number,
  ): void {
    const o = i * FLOATS;
    const d = this.data;
    tmpC.set(tint);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = this.now - age;
    d[o + 4] = vx;
    d[o + 5] = vy;
    d[o + 6] = vz;
    d[o + 7] = life;
    d[o + 8] = s0;
    d[o + 9] = s1;
    d[o + 10] = cell;
    d[o + 11] = turn;
    d[o + 12] = tmpC.r;
    d[o + 13] = tmpC.g;
    d[o + 14] = tmpC.b;
    d[o + 15] = strength;
    d[o + 16] = mode;
    d[o + 17] = drag;
    d[o + 18] = rise;
    d[o + 19] = floor;
    this.buffer.addUpdateRange(o, FLOATS);
    this.buffer.needsUpdate = true;
    this.end = Math.max(this.end, this.now - age + life);
    this.mesh.visible = true;
    this.mesh.material.uniforms['pTime'].value = this.now;
  }
}

// ---------------------------------------------------------------- casings and chips

interface Bit {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  axis: THREE.Vector3;
  spin: number;
  angle: number;
  scale: THREE.Vector3;
  floor: number;
  life: number;
  /** 0 in the air, 1 bounced, 2 lying. */
  state: number;
  rings: boolean;
}

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

/** One instanced set of small solid things thrown about: each falls, bounces once, lies a while and is gone. */
export class Debris {
  readonly mesh: THREE.InstancedMesh;
  readonly bits: Bit[];
  /** One comes down for the first time (a casing's tink). */
  onLand?: (x: number, y: number, z: number, speed: number) => void;
  private next = 0;
  private used = 0;
  private dirty = false;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number, private readonly liesFlat: boolean) {
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = false;
    this.mesh.raycast = () => undefined;
    this.mesh.visible = false;
    this.bits = Array.from({ length: capacity }, () => ({
      pos: new THREE.Vector3(), vel: new THREE.Vector3(), axis: new THREE.Vector3(1, 0, 0), spin: 0, angle: 0,
      scale: new THREE.Vector3(1, 1, 1), floor: 0, life: 0, state: 2, rings: false,
    }));
    this.clear();
  }

  get live(): number {
    let n = 0;
    for (const b of this.bits) if (b.life > 0) n++;
    return n;
  }

  /** The next slot (the oldest's), thrown from (x, y, z). Set its scale through the returned bit. */
  throw(x: number, y: number, z: number, vx: number, vy: number, vz: number, floor: number, life: number, colour: number, rings = false): Bit {
    const i = this.next;
    const b = this.bits[i];
    this.next = (i + 1) % this.bits.length;
    this.used = Math.max(this.used, i + 1);
    b.pos.set(x, y, z);
    b.vel.set(vx, vy, vz);
    b.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    b.spin = (Math.random() < 0.5 ? -1 : 1) * (14 + Math.random() * 16);
    b.angle = Math.random() * 6.283;
    b.scale.setScalar(1);
    b.floor = Math.min(floor, y);
    b.life = life;
    b.state = 0;
    b.rings = rings;
    this.mesh.setColorAt(i, tmpC.set(colour));
    (this.mesh.instanceColor as THREE.InstancedBufferAttribute).needsUpdate = true;
    this.mesh.visible = true;
    this.dirty = true;
    return b;
  }

  update(dt: number): void {
    if (!this.mesh.visible || dt <= 0) return;
    let live = 0;
    for (let i = 0; i < this.used; i++) {
      const b = this.bits[i];
      if (b.life <= 0) continue;
      b.life -= dt;
      const going = b.life < 0.25; // it shrinks away at the end
      if (b.state === 2 && !going) {
        live++;
        continue;
      }
      if (b.state < 2) this.fly(b, dt);
      if (b.life > 0) live++;
      this.place(i, b);
    }
    if (this.dirty) this.mesh.instanceMatrix.needsUpdate = true;
    this.dirty = false;
    this.mesh.count = this.used;
    this.mesh.visible = live > 0;
    if (!live) this.used = this.next = 0;
  }

  clear(): void {
    for (const b of this.bits) b.life = 0;
    this.used = this.next = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }

  private fly(b: Bit, dt: number): void {
    b.vel.y -= GRAVITY * dt;
    b.pos.addScaledVector(b.vel, dt);
    b.angle += b.spin * dt;
    const rest = b.floor + 0.5 * Math.min(b.scale.x, b.scale.z) * (this.liesFlat ? 0.012 : 1);
    if (b.pos.y > rest || b.vel.y > 0) return;
    b.pos.y = rest;
    if (b.state === 0) {
      if (b.rings) this.onLand?.(b.pos.x, b.pos.y, b.pos.z, -b.vel.y);
      b.state = 1;
      b.vel.set(b.vel.x * 0.45, -b.vel.y * 0.32, b.vel.z * 0.45);
      b.spin *= 0.6;
      return;
    }
    b.state = 2;
    // A casing lies on its side, whichever way it was turning.
    if (this.liesFlat) {
      b.axis.set(Math.cos(b.angle), 0, Math.sin(b.angle));
      b.angle = Math.PI / 2;
    }
  }

  private place(i: number, b: Bit): void {
    const k = b.life <= 0 ? 0 : Math.min(1, b.life / 0.25);
    if (this.liesFlat && b.state === 2) tmpQ.setFromAxisAngle(b.axis, Math.PI / 2);
    else tmpQ.setFromAxisAngle(b.axis, b.angle);
    this.mesh.setMatrixAt(i, tmpM.compose(b.pos, tmpQ, tmpS.copy(b.scale).multiplyScalar(k)));
    this.dirty = true;
  }
}

/** A spent .45 case, a little over life size so it reads: open at one end, its rim at the other, along y. */
export function casingGeometry(): THREE.BufferGeometry {
  const r = 0.0072;
  const h = 0.03;
  const p = [new THREE.Vector2(0, 0), new THREE.Vector2(r * 1.08, 0), new THREE.Vector2(r * 1.08, h * 0.07), new THREE.Vector2(r * 0.92, h * 0.12), new THREE.Vector2(r, h * 0.2), new THREE.Vector2(r, h), new THREE.Vector2(r * 0.8, h), new THREE.Vector2(r * 0.7, h * 0.35)];
  return new THREE.LatheGeometry(p, 7).translate(0, -h / 2, 0);
}

/** A chip: a broken corner of something, about a metre across (scaled down). */
export function chipGeometry(): THREE.BufferGeometry {
  const g = new THREE.TetrahedronGeometry(0.6, 0);
  g.scale(1, 0.7, 0.85).rotateY(0.4).applyQuaternion(tmpQ.setFromAxisAngle(Y, 0.3));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- what smokes by itself

export interface SmokeSource {
  kind: 'manhole' | 'vent' | 'funnel';
  /** World; read each time, so it may move (the boat). */
  at: { readonly x: number; readonly y: number; readonly z: number };
}

/** How often each breathes (s), how near the eye must be, how wide its mouth is, the push it gives. */
const SOURCE = {
  manhole: { every: 0.5, near: 32, spread: 0.22, push: [0, 0.35, 0] },
  vent: { every: 0.6, near: 26, spread: 0.08, push: [0, 0.5, 0] },
  funnel: { every: 0.95, near: 95, spread: 0.15, push: [-0.95, 0.5, 0.05] },
} as const;

/** The steam and the funnel: each source near the view sends up a puff now and then; one just come near is under way already. */
export class SmokeSources {
  private readonly wait: number[];
  private readonly on: boolean[];

  constructor(
    private readonly quads: Quads,
    private readonly sources: readonly SmokeSource[],
  ) {
    this.wait = sources.map(() => 0);
    this.on = sources.map(() => false);
  }

  update(dt: number, eye: { x: number; y: number; z: number }): void {
    if (dt <= 0) return;
    for (let i = 0; i < this.sources.length; i++) {
      const s = this.sources[i];
      const how = SOURCE[s.kind];
      const near = Math.hypot(s.at.x - eye.x, s.at.y - eye.y, s.at.z - eye.z) < how.near;
      if (!near) {
        this.on[i] = false;
        continue;
      }
      if (!this.on[i]) {
        this.on[i] = true;
        for (let age = how.every; age < PUFF[s.kind].life; age += how.every) this.breathe(s, age);
      }
      this.wait[i] -= dt;
      if (this.wait[i] > 0) continue;
      this.wait[i] = how.every * (0.7 + Math.random() * 0.6);
      this.breathe(s, 0);
    }
  }

  clear(): void {
    this.on.fill(false);
  }

  private breathe(s: SmokeSource, age: number): void {
    const { spread, push } = SOURCE[s.kind];
    const r = (): number => (Math.random() - 0.5) * 2;
    this.quads.puff(s.kind, s.at.x + r() * spread, s.at.y, s.at.z + r() * spread, push[0] + r() * 0.06, push[1] * (0.8 + Math.random() * 0.4), push[2] + r() * 0.06, undefined, 0.75 + Math.random() * 0.5, true, age);
  }
}
