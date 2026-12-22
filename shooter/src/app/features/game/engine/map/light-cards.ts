import * as THREE from 'three';
import type { Aabb } from '../collision';
import type { GlowLamp } from './halos';

/** A lamp's wall: where its card goes, which way the wall faces, and how far the lamp stands off it. */
export interface CardPlace {
  /** The card's centre on the wall (world), just off it. */
  x: number;
  y: number;
  z: number;
  /** The wall's way along (unit, xz) and its outward normal (unit, xz). */
  ux: number;
  uz: number;
  nx: number;
  nz: number;
  /** The lamp's distance from the wall (m). */
  d: number;
  /** The card's half-size (m). */
  r: number;
  /** The wall face's extent along u (from the centre) and its foot and top (world y). */
  u0: number;
  u1: number;
  y0: number;
  y1: number;
}

/** A wall farther than this from a lamp gets no card. */
export const CARD_REACH = 6;
/** Only walls this wide and tall (a building, a shed: not a post, a crate). */
const MIN_FACE = 2;
const MIN_HEIGHT = 2.6;

/**
 * Where a lamp's light lands on the nearest wall (spec 0056 L6): rays from the lamp along ±x and ±z against the
 * collision boxes (the maps' walls are boxes), the nearest face of a wide, tall box within CARD_REACH. Null: no wall.
 */
export function placeCard(at: { x: number; y: number; z: number }, boxes: readonly Aabb[]): CardPlace | null {
  let best: CardPlace | null = null;
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    for (const b of boxes) {
      if (b.unseen || b.sky) continue;
      if (b.maxY - b.minY < MIN_HEIGHT || b.maxY < at.y - 0.5 || b.minY > at.y) continue;
      // The face the ray meets, and how far.
      let t: number;
      let across0: number;
      let across1: number;
      let along: number;
      if (dx !== 0) {
        if (at.z < b.minZ || at.z > b.maxZ) continue;
        t = dx > 0 ? b.minX - at.x : at.x - b.maxX;
        [across0, across1, along] = [b.minZ, b.maxZ, at.z];
      } else {
        if (at.x < b.minX || at.x > b.maxX) continue;
        t = dz > 0 ? b.minZ - at.z : at.z - b.maxZ;
        [across0, across1, along] = [b.minX, b.maxX, at.x];
      }
      if (t < 0.05 || t > CARD_REACH || across1 - across0 < MIN_FACE) continue;
      if (best && t >= best.d) continue;
      const off = 0.03;
      const hx = at.x + dx * (t - off);
      const hz = at.z + dz * (t - off);
      const r = Math.min(8, Math.max(2.4, 2 + t * 1.3));
      // u runs along the face (right-handed with the outward normal -d).
      const ux = dz !== 0 ? 1 : 0;
      const uz = dx !== 0 ? 1 : 0;
      best = { x: hx, y: at.y - 0.3, z: hz, ux, uz, nx: -dx, nz: -dz, d: t, r, u0: across0 - along, u1: across1 - along, y0: Math.max(b.minY, 0.02), y1: b.maxY };
    }
  }
  return best;
}

/** What the cards read each frame: a lamp's light now, and how much of it the light pool is showing for real. */
export interface CardLamp extends GlowLamp {
  /** 0..1: the pool's real light on this lamp (the card gives way to it). */
  real: () => number;
}

/**
 * Light cards (spec 0056 L6): each lamp near a wall throws a soft splash of its light on it, so a far lamp still lights
 * its wall while only the few nearest have a real light (the pool: 6 on High, 3 on Low). One instanced draw. Each card
 * is a quad on the wall that multiplies what is drawn there by (1 + its light): the brick under it brightens by its own
 * colour, as lit things do, and nothing in front of it is touched. Its shape is a point light's on a wall at the
 * lamp's distance; its strength its lamp's (out when shot), less what the pool lights for real there, faded by the
 * fog between it and the eye (the wall's colour is already fogged).
 */
export class LightCards {
  readonly mesh: THREE.Mesh;
  private readonly lamps: CardLamp[] = [];
  private readonly strength: THREE.InstancedBufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private readonly lit: number[] = [];

  constructor(lamps: readonly CardLamp[], boxes: readonly Aabb[]) {
    const placed: { lamp: CardLamp; at: CardPlace }[] = [];
    for (const l of lamps) {
      const at = placeCard(l.at, boxes);
      if (at) placed.push({ lamp: l, at });
    }
    const n = placed.length;
    const base = new THREE.PlaneGeometry(2, 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.instanceCount = n;
    const centre = new Float32Array(n * 4);
    const axis = new Float32Array(n * 4);
    const span = new Float32Array(n * 4);
    const tint = new Float32Array(n * 3);
    placed.forEach(({ lamp, at }, i) => {
      centre.set([at.x, at.y, at.z, at.r], i * 4);
      axis.set([at.ux, at.uz, at.d, 0], i * 4);
      span.set([at.u0, at.u1, at.y0, at.y1], i * 4);
      const c = lamp.light.color;
      tint.set([c.r, c.g, c.b], i * 3);
      this.lamps.push(lamp);
      this.lit.push(-1);
    });
    geo.setAttribute('centre', new THREE.InstancedBufferAttribute(centre, 4));
    geo.setAttribute('axis', new THREE.InstancedBufferAttribute(axis, 4));
    geo.setAttribute('span', new THREE.InstancedBufferAttribute(span, 4));
    geo.setAttribute('tint', new THREE.InstancedBufferAttribute(tint, 3));
    this.strength = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    geo.setAttribute('strength', this.strength);
    this.material = new THREE.ShaderMaterial({
      uniforms: { eye: { value: new THREE.Vector3() }, density: { value: 0.016 }, gain: { value: 2 } },
      vertexShader: /* glsl */ `
        attribute vec4 centre;
        attribute vec4 axis;
        attribute vec4 span;
        attribute vec3 tint;
        attribute float strength;
        uniform vec3 eye;
        uniform float density;
        varying vec3 vTint;
        varying vec2 vAt;
        varying vec4 vSpan;
        varying float vY;
        varying float vD;
        varying float vR;
        void main() {
          float R = centre.w;
          vec2 at = position.xy * R;
          vec3 u = vec3(axis.x, 0.0, axis.y);
          vec3 p = centre.xyz + u * at.x + vec3(0.0, at.y, 0.0);
          // Gone in the fog, or out: nothing to draw.
          float d = distance(eye, centre.xyz);
          float fog = exp(-density * density * d * d);
          float k = strength * fog;
          vTint = tint * k;
          vAt = at;
          vSpan = span;
          vY = p.y;
          vD = max(axis.z, 0.25);
          vR = R;
          gl_Position = k < 0.004 ? vec4(0.0, 0.0, -2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float gain;
        varying vec3 vTint;
        varying vec2 vAt;
        varying vec4 vSpan;
        varying float vY;
        varying float vD;
        varying float vR;
        void main() {
          // Only on its wall: not past its corners, not under the ground, not over its top.
          if (vAt.x < vSpan.x || vAt.x > vSpan.y || vY < vSpan.z || vY > vSpan.w) discard;
          // A point light on a wall at distance d: (d² / (d² + r²))^1.5, cut off softly at the card's edge.
          float r2 = dot(vAt, vAt);
          float d2 = vD * vD;
          float e = pow(d2 / (d2 + r2), 1.5);
          float edge = 1.0 - smoothstep(0.55, 1.0, sqrt(r2) / vR);
          // A lantern throws more down than up.
          float down = mix(1.0, 0.55, smoothstep(0.0, 2.5, vAt.y));
          gl_FragColor = vec4(vTint * (gain * e * edge * down), 1.0);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide, // the far side's walls face the other way
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false; // one draw; the far ones collapse in the vertex shader
    this.mesh.renderOrder = 1;
    this.mesh.raycast = () => undefined;
    this.mesh.userData['noBatch'] = true;
    this.mesh.visible = n > 0;
  }

  get count(): number {
    return this.lamps.length;
  }

  /** Each frame outdoors: the eye and the fog; each lamp's light and the pool's share of it. */
  update(eye: THREE.Vector3, density: number): void {
    if (!this.lamps.length) return;
    const u = this.material.uniforms;
    u['eye'].value.copy(eye);
    u['density'].value = density;
    let dirty = false;
    for (let i = 0; i < this.lamps.length; i++) {
      const l = this.lamps[i];
      const k = Math.min(1.5, l.light.intensity / (l.base || 1)) * (1 - l.real());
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
