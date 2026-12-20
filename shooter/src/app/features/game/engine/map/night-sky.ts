import * as THREE from 'three';
import type { ResourceBag } from './kit';

/**
 * The night sky over Delancey Street: a low, heavy overcast lit from under by the city, sodium-grey at the horizon
 * (the fog's own colour there, so the street's far ends go into it) and a dark blue-grey overhead, drifting slow, with
 * the moon a faint smudge behind it where the moon light comes from. No stars: it's raining.
 *
 * Cost: one draw, after the opaque scene and at the far plane, so only the sky's own pixels are shaded; procedural value
 * noise, no textures, no lights. Its values stay far under the bloom threshold (0.85, linear). On Low the clouds
 * keep still and use two octaves instead of four.
 */
export interface NightSky {
  readonly mesh: THREE.Mesh;
  update(dt: number): void;
  setDetail(drift: boolean): void;
  /** 0 night .. 1 the first grey of morning (spec 0043): the overcast pales, the city's glow goes cold. */
  setDawn(k: number): void;
  /** 0 .. 1: dense fog (the dock's): the horizon band deepens and the sky goes half into the fog's colour. */
  setFog(k: number): void;
}

/** The sky's colours (linear), for the fog to match: what the street's far end melts into. */
export const SKY_HORIZON = new THREE.Color(0x2e2722);
const SKY_GLOW = new THREE.Color(0x553c22);
const SKY_ZENITH = new THREE.Color(0x181c25);
const SKY_GAP = new THREE.Color(0x07090d);
/**
 * The same sky an hour before the sun (spec 0043), as the blue hour (2026-12-20): deep cobalt overhead, paler blue
 * low down where the light is coming, the breaks in the deck darker still.
 */
const DAWN_ZENITH = new THREE.Color(0x1c3878);
const DAWN_GLOW = new THREE.Color(0x4a66a8);
const DAWN_GAP = new THREE.Color(0x10275c);
/** Cloud speed (noise units per second) along the wind. */
const DRIFT = new THREE.Vector2(0.02, 0.008);

const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    // The view's rotation only: the dome goes wherever the camera does. At the far plane, so everything is in front.
    vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = p.xyww;
    gl_Position.z = p.w * 0.99999;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 horizon;
  uniform vec3 glow;
  uniform vec3 zenith;
  uniform vec3 gap;
  uniform vec3 moonDir;
  uniform vec2 drift;
  uniform float fogLift;
  varying vec3 vDir;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < OCTAVES; i++) {
      v += a * noise(p);
      p = p * 2.03 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v / (1.0 - pow(0.5, float(OCTAVES)));
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = max(d.y, 0.0);
    // The cloud deck as a plane overhead: near the horizon its noise is squeezed into long bands, the way low
    // cloud looks over a street.
    vec2 uv = d.xz / (h + 0.12) * 2.2 + drift;
    float n = fbm(uv);
    float n2 = fbm(uv * 0.35 + vec2(5.2, 1.3) - drift * 0.4);
    float cloud = smoothstep(0.38, 0.72, n * 0.6 + n2 * 0.45);
    // Lit from under by the city: warm low down, dying out overhead; the thick parts catch more of it.
    float lift = exp(-h * 5.0);
    vec3 under = mix(zenith, glow, lift);
    vec3 col = mix(gap, under, 0.4 + 0.6 * cloud);
    col += glow * lift * cloud * 0.35;
    // The moon behind it: a soft smudge, brightest where the deck thins.
    float m = max(dot(d, moonDir), 0.0);
    float thin = 1.0 - cloud * 0.7;
    col += vec3(0.11, 0.12, 0.15) * (pow(m, 90.0) * 0.9 + pow(m, 12.0) * 0.18) * thin;
    // Into the fog's colour at the horizon (and below it), so the street's far ends go into the sky.
    // In dense fog (fogLift) the band is deep and the whole sky is half fog: a far shape dissolves into what is behind it.
    col = mix(col, horizon, smoothstep(0.16 + 0.34 * fogLift, 0.0, d.y));
    col = mix(col, horizon, 0.35 * fogLift);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createNightSky(bag: ResourceBag, moonDir: THREE.Vector3, horizon: THREE.Color): NightSky {
  const uniforms = {
    horizon: { value: horizon },
    glow: { value: SKY_GLOW.clone() },
    zenith: { value: SKY_ZENITH.clone() },
    gap: { value: SKY_GAP.clone() },
    moonDir: { value: moonDir.clone().normalize() },
    drift: { value: new THREE.Vector2(0, 0) },
    fogLift: { value: 0 },
  };
  const mat = bag.track(
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      defines: { OCTAVES: 4 },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
  const mesh = new THREE.Mesh(bag.track(new THREE.SphereGeometry(10, 24, 12)), mat);
  mesh.name = 'nightSky';
  mesh.frustumCulled = false;
  // After the opaque scene (only the sky's own pixels pass the depth test), before the rain and the glows.
  mesh.renderOrder = 1000;
  mesh.userData['noBatch'] = true;
  let moving = true;
  return {
    mesh,
    update: (dt) => {
      if (moving) uniforms.drift.value.addScaledVector(DRIFT, dt);
      // Keep the offset small: the noise hash loses precision far out.
      if (uniforms.drift.value.x > 500) uniforms.drift.value.set(0, 0);
    },
    setFog: (k) => {
      uniforms.fogLift.value = k;
    },
    setDawn: (k) => {
      uniforms.zenith.value.copy(SKY_ZENITH).lerp(DAWN_ZENITH, k);
      uniforms.glow.value.copy(SKY_GLOW).lerp(DAWN_GLOW, k);
      uniforms.gap.value.copy(SKY_GAP).lerp(DAWN_GAP, k);
    },
    setDetail: (drift) => {
      moving = drift;
      const oct = drift ? 4 : 2;
      if (mat.defines['OCTAVES'] !== oct) {
        mat.defines['OCTAVES'] = oct;
        mat.needsUpdate = true;
      }
    },
  };
}
