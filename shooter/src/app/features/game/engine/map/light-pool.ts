import * as THREE from 'three';

/**
 * A fixed pool of real point lights (spec 0035 #2, #3): the street has ~25 lamps, and three.js shades every visible
 * light for every lit fragment. The lamps keep their PointLight objects (the flicker and the shot-out lamps still write
 * their intensity), but those are never drawn: each frame the pool's few lights take the place of the lamps that
 * matter most (near the point of view, their reach in the frustum). A lamp coming in or going out fades over a few
 * frames, so nothing pops. The pool's size never changes during play, so no shader is rebuilt.
 */
export interface PoolSource {
  /** World position. */
  x: number;
  y: number;
  z: number;
  /** Its reach (m): the light's `distance`. */
  reach: number;
  /** Working intensity now (0 when shot out). */
  intensity: number;
}

/** How a source scores: lower is better. Out of view (its reach outside the frustum) counts as far away. */
export function sourceScore(s: PoolSource, focus: { x: number; y: number; z: number }, inView: boolean): number {
  if (s.intensity <= 0) return Infinity;
  const d = Math.hypot(s.x - focus.x, s.y - focus.y, s.z - focus.z);
  return inView ? d : d + OUT_OF_VIEW;
}

const OUT_OF_VIEW = 1000;
/** How fast a light fades in or out (weight per second). */
export const POOL_FADE_RATE = 4;

/**
 * Which source each slot shows and how strongly (pure state, no three.js lights): the `size` best-scoring sources are
 * wanted; a wanted source without a slot takes a free one and fades in; an unwanted one fades out and frees its slot
 * at zero.
 */
export class PoolAssigner {
  /** Per slot: the source index it shows (-1 none) and its weight 0..1. */
  readonly slots: { source: number; weight: number }[];

  constructor(size: number) {
    this.slots = Array.from({ length: size }, () => ({ source: -1, weight: 0 }));
  }

  get size(): number {
    return this.slots.length;
  }

  /** `scores[i]` for source i (Infinity: never). */
  update(scores: readonly number[], dt: number): void {
    const n = this.slots.length;
    const order = scores
      .map((s, i) => [s, i] as const)
      .filter(([s]) => Number.isFinite(s))
      .sort((a, b) => a[0] - b[0])
      .slice(0, n)
      .map(([, i]) => i);
    const wanted = new Set(order);
    const step = dt * POOL_FADE_RATE;
    const held = new Set<number>();
    for (const slot of this.slots) {
      if (slot.source < 0) continue;
      if (wanted.has(slot.source)) slot.weight = Math.min(1, slot.weight + step);
      else slot.weight = Math.max(0, slot.weight - step);
      if (slot.weight <= 0 && !wanted.has(slot.source)) slot.source = -1;
      else held.add(slot.source);
    }
    for (const i of order) {
      if (held.has(i)) continue;
      const free = this.slots.find((s) => s.source < 0);
      if (!free) break;
      free.source = i;
      free.weight = Math.min(1, step);
      held.add(i);
    }
  }

  /** Lets go of everything at once (indoors, a new game). */
  clear(): void {
    for (const s of this.slots) {
      s.source = -1;
      s.weight = 0;
    }
  }
}

const tmp = new THREE.Vector3();
const sphere = new THREE.Sphere();

/** The pool's lights in the scene, driven by a `PoolAssigner` over the street's lamp lights. */
export class LightPool {
  readonly group = new THREE.Group();
  private lights: THREE.PointLight[] = [];
  private assigner: PoolAssigner;
  private readonly sources: { light: THREE.PointLight; pos: THREE.Vector3 }[];
  private readonly scores: number[];
  private readonly index = new Map<THREE.PointLight, number>();
  /** The next update takes the wanted lights at full strength (the first frame, back out of a door). */
  private snap = true;

  /** `sources` are hidden for good; their intensity, colour, distance and decay are read each frame. */
  constructor(sources: readonly THREE.PointLight[], size: number) {
    this.sources = sources.map((light) => {
      light.updateWorldMatrix(true, false);
      const pos = light.getWorldPosition(new THREE.Vector3());
      light.visible = false;
      return { light, pos };
    });
    this.scores = this.sources.map(() => Infinity);
    this.sources.forEach((s, i) => this.index.set(s.light, i));
    this.assigner = new PoolAssigner(size);
    this.resize(size);
  }

  get size(): number {
    return this.lights.length;
  }

  /** A different pool size (the Graphics setting): the shaders are rebuilt once. */
  resize(size: number): void {
    for (const l of this.lights) {
      this.group.remove(l);
      l.dispose();
    }
    this.lights = Array.from({ length: size }, () => {
      const l = new THREE.PointLight(0xffffff, 0, 1, 1.5);
      l.castShadow = false;
      this.group.add(l);
      return l;
    });
    this.assigner = new PoolAssigner(size);
    this.snap = true;
  }

  update(dt: number, focus: THREE.Vector3, frustum: THREE.Frustum | null): void {
    for (let i = 0; i < this.sources.length; i++) {
      const s = this.sources[i];
      sphere.set(s.pos, s.light.distance || 30);
      const inView = !frustum || frustum.intersectsSphere(sphere);
      this.scores[i] = sourceScore({ x: s.pos.x, y: s.pos.y, z: s.pos.z, reach: s.light.distance, intensity: s.light.intensity }, focus, inView);
    }
    this.assigner.update(this.scores, this.snap ? 1 / POOL_FADE_RATE : dt);
    this.snap = false;
    this.assigner.slots.forEach((slot, k) => {
      const l = this.lights[k];
      if (slot.source < 0) {
        l.intensity = 0;
        return;
      }
      const src = this.sources[slot.source].light;
      l.position.copy(this.group.parent ? this.group.parent.worldToLocal(tmp.copy(this.sources[slot.source].pos)) : this.sources[slot.source].pos);
      l.color.copy(src.color);
      l.distance = src.distance;
      l.decay = src.decay;
      l.intensity = src.intensity * slot.weight;
    });
  }

  /** How much of a source's light the pool is showing now (0: none of it, 1: a slot at full), for the light cards. */
  weightOf(light: THREE.PointLight): number {
    const i = this.index.get(light);
    if (i === undefined) return 0;
    for (const s of this.assigner.slots) if (s.source === i) return s.weight;
    return 0;
  }

  /** A source that moves (the dock's searchlight, spec 0043): where it is now, in world coordinates. */
  move(light: THREE.PointLight, x: number, y: number, z: number): void {
    for (const s of this.sources) {
      if (s.light !== light) continue;
      s.pos.set(x, y, z);
      return;
    }
  }

  /** Indoors the pool is off (the street can't be seen from a room). */
  set enabled(on: boolean) {
    this.group.visible = on;
    this.snap = true;
    if (!on) {
      this.assigner.clear();
      for (const l of this.lights) l.intensity = 0;
    }
  }

  dispose(): void {
    for (const l of this.lights) l.dispose();
  }
}
