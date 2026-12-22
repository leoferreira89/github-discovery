import * as THREE from 'three';
import type { GlowLamp } from './halos';

/** A stretch of open water: its rectangle (world) and its level. */
export interface WaterRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y: number;
}

/** Lamps this near open water (m, from its rectangle) throw a streak on it. */
const NEAR_WATER = 18;
/** Past this far from all the water the streaks aren't drawn at all. */
const SHOWN_WITHIN = 160;

/**
 * Lamp streaks on the water (spec 0056 W1): the noir harbour's long broken reflection under each lamp, toward the eye.
 * One instanced draw for every lamp near open water (the dock's, the street river's): a quad lying on the water from
 * the lamp's mirror point toward the camera, as wide as a lamp's glint and as long as the swell smears it, broken into
 * moving bands of ripple, its colour and strength its lamp's (out when it is shot). Added light, faded by the fog; it
 * draws only on the water (clipped to its rectangle; land over the water level hides the rest).
 */
export class WaterStreaks {
  readonly mesh: THREE.Mesh;
  private readonly lamps: GlowLamp[] = [];
  private readonly strength: THREE.InstancedBufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private readonly lit: number[] = [];
  private readonly waters: readonly WaterRect[];
  private time = 0;

  constructor(lamps: readonly GlowLamp[], waters: readonly WaterRect[]) {
    this.waters = waters;
    const picked: { lamp: GlowLamp; water: WaterRect }[] = [];
    for (const l of lamps) {
      let best: WaterRect | null = null;
      let bestD = NEAR_WATER;
      for (const w of waters) {
        const d = Math.hypot(Math.max(w.x0 - l.at.x, 0, l.at.x - w.x1), Math.max(w.z0 - l.at.z, 0, l.at.z - w.z1));
        if (d < bestD && l.at.y > w.y) {
          best = w;
          bestD = d;
        }
      }
      if (best) picked.push({ lamp: l, water: best });
    }
    const n = picked.length;
    const base = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.instanceCount = n;
    const lampAt = new Float32Array(n * 4);
    const rect = new Float32Array(n * 4);
    const tint = new Float32Array(n * 3);
    picked.forEach(({ lamp, water }, i) => {
      lampAt.set([lamp.at.x, lamp.at.y, lamp.at.z, water.y], i * 4);
      rect.set([water.x0, water.x1, water.z0, water.z1], i * 4);
      const c = lamp.light.color;
      tint.set([c.r, c.g, c.b], i * 3);
      this.lamps.push(lamp);
      this.lit.push(-1);
    });
    geo.setAttribute('lamp', new THREE.InstancedBufferAttribute(lampAt, 4));
    geo.setAttribute('rect', new THREE.InstancedBufferAttribute(rect, 4));
    geo.setAttribute('tint', new THREE.InstancedBufferAttribute(tint, 3));
    this.strength = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    geo.setAttribute('strength', this.strength);
    this.material = new THREE.ShaderMaterial({
      uniforms: { eye: { value: new THREE.Vector3() }, time: { value: 0 }, density: { value: 0.016 }, gain: { value: 0.7 } },
      vertexShader: /* glsl */ `
        attribute vec4 lamp;
        attribute vec4 rect;
        attribute vec3 tint;
        attribute float strength;
        uniform vec3 eye;
        varying vec3 vTint;
        varying vec2 vQuad;
        varying vec3 vWorld;
        varying vec4 vRect;
        varying float vLen;
        void main() {
          vec2 foot = lamp.xz;
          vec2 toEye = eye.xz - foot;
          float D = max(length(toEye), 0.01);
          vec2 dir = toEye / D;
          vec2 side = vec2(-dir.y, dir.x);
          float h = max(lamp.y - lamp.w, 0.3);
          float H = max(eye.y - lamp.w, 0.3);
          // Where the lamp's mirror image lies on flat water, then smeared toward the eye by the swell.
          float mirror = D * h / (h + H);
          float len = clamp(D * 0.6, 3.0, 30.0);
          float w = 0.45 + h * 0.08;
          float along = mirror + (position.y - 0.25) * len;
          vec2 p = foot + dir * along + side * position.x * w;
          vWorld = vec3(p.x, lamp.w + 0.12, p.y); // over the dock's swell (spec 0056 W2: ±7.5 cm at most)
          vTint = tint * strength;
          vQuad = vec2(position.x, position.y);
          vRect = rect;
          vLen = len;
          gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 eye;
        uniform float time;
        uniform float density;
        uniform float gain;
        varying vec3 vTint;
        varying vec2 vQuad;
        varying vec3 vWorld;
        varying vec4 vRect;
        varying float vLen;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
        float noise(vec2 x) {
          vec2 i = floor(x);
          vec2 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          if (vWorld.x < vRect.x || vWorld.x > vRect.y || vWorld.z < vRect.z || vWorld.z > vRect.w) discard;
          // Brightest on its line and near the mirror point, fading at both ends.
          float across = exp(-vQuad.x * vQuad.x * 3.5);
          float ends = smoothstep(0.0, 0.18, vQuad.y) * (1.0 - smoothstep(0.45, 1.0, vQuad.y));
          // Broken by the swell: bands across it that drift, and a slower break-up.
          float m = vQuad.y * vLen;
          float bands = smoothstep(0.35, 0.85, noise(vec2(m * 1.9 - time * 0.9, vQuad.x * 2.2 + time * 0.2)));
          float breakup = 0.45 + 0.55 * noise(vec2(m * 0.35 + time * 0.25, vQuad.x * 0.8));
          float d = distance(eye, vWorld);
          float fog = exp(-density * density * d * d);
          gl_FragColor = vec4(vTint * across * ends * bands * breakup * fog * gain, 1.0);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false; // each streak moves with the eye; one draw
    this.mesh.renderOrder = 3;
    this.mesh.raycast = () => undefined;
    this.mesh.userData['noBatch'] = true;
    this.mesh.visible = n > 0;
  }

  /** Off on Low (the Graphics setting): the water keeps its own glints. */
  enabled = true;

  get count(): number {
    return this.enabled ? this.lamps.length : 0;
  }

  /** Each frame outdoors: the eye, the fog's density; each lamp's light (shot out, flickering). */
  update(dt: number, eye: THREE.Vector3, density: number): void {
    if (!this.count) {
      this.mesh.visible = false;
      return;
    }
    let near = Infinity;
    for (const w of this.waters) near = Math.min(near, Math.hypot(Math.max(w.x0 - eye.x, 0, eye.x - w.x1), Math.max(w.z0 - eye.z, 0, eye.z - w.z1)));
    this.mesh.visible = near < SHOWN_WITHIN;
    if (!this.mesh.visible) return;
    this.time = (this.time + dt) % 1000;
    const u = this.material.uniforms;
    u['eye'].value.copy(eye);
    u['time'].value = this.time;
    u['density'].value = density;
    let dirty = false;
    for (let i = 0; i < this.lamps.length; i++) {
      const l = this.lamps[i];
      const k = Math.min(1.5, l.light.intensity / (l.base || 1));
      if (Math.abs(k - this.lit[i]) < 0.02) continue;
      this.lit[i] = k;
      this.strength.setX(i, k);
      dirty = true;
    }
    if (dirty) this.strength.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
