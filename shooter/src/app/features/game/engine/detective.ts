import * as THREE from 'three';
import type { Aabb } from './collision';
import { type Enemy, hasLineOfSight } from './enemy';

/**
 * Detective mode (spec 0052): Thomas stops and looks. While the key is held the grade drains (noir-post) and what a
 * detective would notice is drawn in flat marks, three kinds:
 * - people (amber): men he has a line of sight to (or, a rank up, has just heard), with which way they face;
 * - traces (chalk white): what someone left, a mission's own list (Chapter.traces);
 * - uses (blue): rock piles and working lamps.
 * Things to examine show a gold mark when he is close and looking at them.
 * Light on purpose: flat sprites and planes from a small pool, no outline pass; nothing is updated while it is off.
 */

export type TraceKind = 'footprints' | 'door' | 'smoke' | 'drag' | 'wire' | 'board';

/** Something someone left, for a mission to place. It is not drawn at all until he looks. */
export interface Trace {
  id: string;
  kind: TraceKind;
  /** What the HUD says when he has read it ("FRESH MUD, GOING IN"). */
  label: string;
  x: number;
  z: number;
  /** Floor height there (0 if left out). */
  y?: number;
  /** Where it leads: chevrons run that way. */
  to?: { x: number; z: number };
  /** The mission's one "read" beat (the way forward is clear only with this). */
  required?: boolean;
  /** Old, or put there to be found: it looks like any other. */
  planted?: boolean;
}

export const DETECTIVE = {
  /** How far traces and uses show at level 0 (m), at level 1 and up, and what each rank past the third adds. */
  reach: 12,
  reachRanked: 20,
  reachPerRank: 1,
  /** Men are made out this far in the open (m). */
  sight: 45,
  /** A man moving within this (m) is heard (level 1+), and stays marked this long after (s). */
  hearing: 10,
  heardFor: 4,
  /** A man who goes out of sight stays marked where he was this long (s). */
  seenFor: 2.5,
  /** A thing to examine shows inside this (m), within this of the middle of the view (cosine). */
  clueNear: 5,
  clueLook: 0.75,
  /** Looked at this long (s), a trace is read. */
  readTime: 0.6,
  /** Watched walking (level 2+): a crumb every this far (m), kept this long (s), no more than this many a man. */
  crumbEvery: 1.2,
  crumbFor: 8,
  crumbs: 14,
} as const;

/** The mode's level: 0 with no skill, then the skill's rank + 1. */
export function detectiveLevel(has: boolean, rank: number): number {
  return has ? rank + 1 : 0;
}

/** How far traces and uses show at a level (m). */
export function detectiveReach(level: number): number {
  if (level <= 0) return DETECTIVE.reach;
  return DETECTIVE.reachRanked + Math.max(0, level - 3) * DETECTIVE.reachPerRank;
}

export interface DetectiveScene {
  /** Thomas's eyes. */
  head: THREE.Vector3;
  camera: THREE.Camera;
  enemies: readonly Enemy[];
  boxes: readonly Aabb[];
  uses: readonly { x: number; y: number; z: number }[];
  clues: readonly { x: number; z: number }[];
  traces: readonly Trace[];
  level: number;
  /** Is he carrying something worth taking (level 3+)? */
  rich(e: Enemy): boolean;
}

const AMBER = 0xffa51f;
const CHALK = 0xf4f1e6;
const BLUE = 0x2fb4ff;
const GOLD = 0xffd21a;

interface Known {
  sight: boolean;
  seenAge: number;
  heardAge: number;
  x: number;
  y: number;
  z: number;
  facing: number;
  lastX: number;
  lastZ: number;
  crumbs: { x: number; y: number; z: number; age: number }[];
}

type Shape = 'ring' | 'chevron' | 'diamond' | 'dot' | 'target';

/** A handful of marks of one shape, reused every frame. */
class Pool {
  private readonly items: (THREE.Mesh | THREE.Sprite)[] = [];
  private next = 0;

  constructor(
    private readonly group: THREE.Group,
    private readonly texture: THREE.Texture,
    private readonly flat: boolean,
    private readonly geo: THREE.BufferGeometry,
  ) {}

  begin(): void {
    this.next = 0;
  }

  /** The next free mark, coloured and faded; the caller places it. */
  take(colour: number, alpha: number, size: number): THREE.Object3D {
    let o = this.items[this.next];
    if (!o) {
      const common = { map: this.texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false };
      o = this.flat
        ? new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ ...common, side: THREE.DoubleSide }))
        : new THREE.Sprite(new THREE.SpriteMaterial(common));
      o.renderOrder = 20;
      o.frustumCulled = false;
      this.items.push(o);
      this.group.add(o);
    }
    this.next++;
    const m = o.material as THREE.MeshBasicMaterial | THREE.SpriteMaterial;
    m.color.setHex(colour);
    m.opacity = alpha;
    o.visible = alpha > 0.01;
    o.scale.setScalar(size);
    return o;
  }

  end(): void {
    for (let i = this.next; i < this.items.length; i++) this.items[i].visible = false;
  }

  dispose(): void {
    for (const o of this.items) (o.material as THREE.Material).dispose();
    this.texture.dispose();
  }
}

function draw(shape: Shape): THREE.Texture {
  const s = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const g = canvas.getContext('2d');
  if (g) {
    g.strokeStyle = g.fillStyle = '#fff';
    g.lineCap = g.lineJoin = 'round';
    const c = s / 2;
    if (shape === 'ring') {
      g.lineWidth = 6;
      g.beginPath();
      g.arc(c, c, 26, 0, Math.PI * 2);
      g.stroke();
    } else if (shape === 'target') {
      g.lineWidth = 3;
      g.beginPath();
      g.arc(c, c, 22, 0, Math.PI * 2);
      g.stroke();
      for (const [x, y] of [[c, 2], [c, s - 2], [2, c], [s - 2, c]]) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(c + (x - c) * 0.55, c + (y - c) * 0.55);
        g.stroke();
      }
    } else if (shape === 'chevron') {
      g.lineWidth = 8;
      g.beginPath();
      g.moveTo(12, 46);
      g.lineTo(c, 18);
      g.lineTo(s - 12, 46);
      g.stroke();
    } else if (shape === 'diamond') {
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(c, 6);
      g.lineTo(s - 14, c);
      g.lineTo(c, s - 6);
      g.lineTo(14, c);
      g.closePath();
      g.stroke();
      g.beginPath();
      g.arc(c, c, 5, 0, Math.PI * 2);
      g.fill();
    } else {
      g.beginPath();
      g.arc(c, c, 14, 0, Math.PI * 2);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class DetectiveView {
  /** 0..1: how far into the look he is (the grade follows it). */
  strength = 0;
  private readonly group = new THREE.Group();
  private readonly geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private readonly rings: Pool;
  private readonly chevrons: Pool;
  private readonly diamonds: Pool;
  private readonly dots: Pool;
  private readonly targets: Pool;
  private known = new WeakMap<Enemy, Known>();
  private readonly looked = new Map<string, number>();
  private readonly read = new Set<string>();
  private turn = 0;
  private time = 0;
  private readonly chest = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  private readonly at = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.group.name = 'detective';
    this.group.visible = false;
    scene.add(this.group);
    this.rings = new Pool(this.group, draw('ring'), true, this.geo);
    this.chevrons = new Pool(this.group, draw('chevron'), true, this.geo);
    this.dots = new Pool(this.group, draw('dot'), true, this.geo);
    this.diamonds = new Pool(this.group, draw('diamond'), false, this.geo);
    this.targets = new Pool(this.group, draw('target'), false, this.geo);
  }

  /** A new game, or another chapter: he knows nobody, and has read nothing. */
  reset(): void {
    this.known = new WeakMap();
    this.looked.clear();
    this.read.clear();
    this.strength = 0;
    this.group.visible = false;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const p of [this.rings, this.chevrons, this.dots, this.diamonds, this.targets]) p.dispose();
    this.geo.dispose();
  }

  /** Eases in or out, and (while any of it shows) draws the marks. Returns the traces he has just read. */
  update(dt: number, on: boolean, s: DetectiveScene): Trace[] {
    this.strength = THREE.MathUtils.damp(this.strength, on ? 1 : 0, on ? 7 : 10, dt);
    const show = this.strength > 0.02;
    this.group.visible = show;
    if (!show) return [];
    this.time += dt;
    const a = this.strength;
    const pools = [this.rings, this.chevrons, this.dots, this.diamonds, this.targets];
    for (const p of pools) p.begin();
    this.people(dt, on, s, a);
    const reach = detectiveReach(s.level);
    const pulse = 0.75 + 0.25 * Math.sin(this.time * 3);
    for (const u of s.uses) {
      const d = Math.hypot(u.x - s.head.x, u.z - s.head.z);
      if (d > reach) continue;
      const fade = a * Math.min(1, (reach - d) / 2);
      if (u.y < 0.6) this.rings.take(BLUE, fade * 0.9, 0.7).position.set(u.x, u.y + 0.03, u.z);
      this.diamonds.take(BLUE, fade * pulse, 0.32).position.set(u.x, u.y + (u.y < 0.6 ? 0.55 : 0), u.z);
    }
    s.camera.getWorldDirection(this.ahead);
    for (const c of s.clues) {
      const dx = c.x - s.head.x;
      const dz = c.z - s.head.z;
      const d = Math.hypot(dx, dz);
      if (d > DETECTIVE.clueNear || d < 0.01) continue;
      const flat = Math.hypot(this.ahead.x, this.ahead.z) || 1;
      if ((dx * this.ahead.x + dz * this.ahead.z) / (d * flat) < DETECTIVE.clueLook) continue;
      this.diamonds.take(GOLD, a * pulse, 0.3).position.set(c.x, s.head.y - 0.45, c.z);
    }
    const fresh: Trace[] = [];
    for (const t of s.traces) {
      const d = Math.hypot(t.x - s.head.x, t.z - s.head.z);
      if (d > reach) continue;
      const y = (t.y ?? 0) + 0.03;
      const fade = a * Math.min(1, (reach - d) / 2);
      this.rings.take(CHALK, fade, t.required ? 1.1 : 0.8).position.set(t.x, y, t.z);
      if (t.to) {
        const tx = t.to.x - t.x;
        const tz = t.to.z - t.z;
        const len = Math.hypot(tx, tz) || 1;
        const n = Math.min(6, Math.floor(len / 0.9));
        const slide = (this.time * 0.6) % 0.9;
        for (let i = 0; i < n; i++) {
          const along = 0.7 + i * 0.9 + slide;
          const m = this.chevrons.take(CHALK, fade * (1 - i / (n + 1)) * 0.9, 0.42);
          m.position.set(t.x + (tx / len) * along, y, t.z + (tz / len) * along);
          m.rotation.y = Math.atan2(-tx, -tz);
        }
      }
      if (on && !this.read.has(t.id)) {
        const looked = (this.looked.get(t.id) ?? 0) + dt;
        this.looked.set(t.id, looked);
        if (looked >= DETECTIVE.readTime) {
          this.read.add(t.id);
          fresh.push(t);
        }
      }
    }
    for (const p of pools) p.end();
    return fresh;
  }

  private people(dt: number, on: boolean, s: DetectiveScene, a: number): void {
    const living = s.enemies.filter((e) => e.alive);
    // A line of sight costs a walk through the map's boxes: two men a frame, in turn.
    for (let k = 0; k < Math.min(2, living.length); k++) {
      const e = living[this.turn++ % living.length];
      const d = Math.hypot(e.position.x - s.head.x, e.position.z - s.head.z);
      this.chest.set(e.position.x, e.position.y + 1.2, e.position.z);
      this.know(e).sight = d < DETECTIVE.sight && hasLineOfSight(s.head, this.chest, s.boxes);
    }
    for (const e of living) {
      const k = this.know(e);
      const moved = Math.hypot(e.position.x - k.lastX, e.position.z - k.lastZ);
      k.lastX = e.position.x;
      k.lastZ = e.position.z;
      k.seenAge += dt;
      k.heardAge += dt;
      const d = Math.hypot(e.position.x - s.head.x, e.position.z - s.head.z);
      if (on && k.sight) k.seenAge = 0;
      if (on && s.level >= 1 && d < DETECTIVE.hearing && dt > 0 && moved / dt > 0.6) k.heardAge = 0;
      if (k.seenAge === 0 || k.heardAge === 0) {
        k.x = e.position.x;
        k.y = e.position.y;
        k.z = e.position.z;
        k.facing = e.facing;
      }
      if (s.level >= 2) {
        const last = k.crumbs[k.crumbs.length - 1];
        if (k.seenAge === 0 && (!last || Math.hypot(last.x - k.x, last.z - k.z) > DETECTIVE.crumbEvery)) {
          k.crumbs.push({ x: k.x, y: k.y, z: k.z, age: 0 });
          if (k.crumbs.length > DETECTIVE.crumbs) k.crumbs.shift();
        }
        for (const c of k.crumbs) {
          c.age += dt;
          const left = 1 - c.age / DETECTIVE.crumbFor;
          if (left > 0) this.dots.take(AMBER, a * left * 0.7, 0.16).position.set(c.x, c.y + 0.03, c.z);
        }
        while (k.crumbs.length && k.crumbs[0].age > DETECTIVE.crumbFor) k.crumbs.shift();
      }
      const shown = Math.max(1 - k.seenAge / DETECTIVE.seenFor, s.level >= 1 ? 1 - k.heardAge / DETECTIVE.heardFor : 0);
      if (shown <= 0) continue;
      const fade = a * shown;
      this.rings.take(AMBER, fade, 1.15).position.set(k.x, k.y + 0.03, k.z);
      // Which way he faces: a chevron a step ahead of him (his facing is the yaw his model turns to).
      const fx = -Math.sin(k.facing);
      const fz = -Math.cos(k.facing);
      const m = this.chevrons.take(AMBER, fade, 0.6);
      m.position.set(k.x + fx * 0.85, k.y + 0.03, k.z + fz * 0.85);
      m.rotation.y = k.facing;
      const gun = e.model.gun;
      if (k.seenAge === 0 && gun?.visible && !e.disarmed) {
        gun.getWorldPosition(this.at);
        // The gun in his hand; at level 3 the mark is the size of what a disarm shot must find.
        if (s.level >= 3) this.targets.take(AMBER, fade, 0.34).position.copy(this.at);
        else this.diamonds.take(AMBER, fade, 0.16).position.copy(this.at);
      }
      if (s.level >= 3 && k.seenAge === 0 && s.rich(e)) this.diamonds.take(GOLD, fade, 0.2).position.set(k.x, k.y + 2.05, k.z);
    }
  }

  private know(e: Enemy): Known {
    let k = this.known.get(e);
    if (!k) {
      k = { sight: false, seenAge: 99, heardAge: 99, x: 0, y: 0, z: 0, facing: 0, lastX: e.position.x, lastZ: e.position.z, crumbs: [] };
      this.known.set(e, k);
    }
    return k;
  }
}
