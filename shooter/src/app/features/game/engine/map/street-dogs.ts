import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Aabb, Vec2 } from '../collision';
import { characterView, cullSkinned } from '../character-lod';
import type { ResourceBag } from './kit';
import { collisionBoxes, CURB, FRONT } from './layout';
import { STORY_SPOTS } from './story-dressing';

/**
 * Two dogs on the street (2026-12-16; Hunyuan models from ChatGPT sheets of real photos, models/hy/dogs): the man in
 * the diner's doorway's company. Each has a food bowl by the wall, one either side of him. They potter about the
 * pavement near the doorway, stopping for whatever stands there (lamps, props, his signs, him) and for people, and every
 * so often walk back to their own bowl to eat. A gunshot sets them barking: they start, turn to it and bark a while
 * (a silenced shot only close by).
 *
 * Both are rigged by tools/blender/dog_rig.py with CC0 Quaternius skeletons and clips (Jack: Shiba Inu; Podengo:
 * Husky). Each model faces +z in its own frame and is built to size (Jack 0.42 m, Podengo 0.74 m tall).
 */
interface DogSpec {
  name: string;
  /** Where the bowl is, from the doorway. */
  bowlDx: number;
  bowlR: number;
  /** The dog's body as a circle on the ground. */
  radius: number;
  /** The walk clip's own speed (its feet don't slide at this pace), m/s. */
  walk: number;
  /** From the dog's middle to its mouth with the head down, m: where it stands to eat. */
  reach: number;
  /** Where it starts, from the doorway. */
  dx: number;
  dz: number;
  /** Extra bend of the neck and head bones while eating (rad about each bone's x): the Husky's clip is made for a
   * shorter dog, so the tall Podengo's mouth would stop short of the food. */
  dip?: Readonly<Record<string, number>>;
  /** Seconds between barks: the Jack yaps, the Podengo barks slower. */
  barkGap: readonly [number, number];
}

const DOGS: readonly DogSpec[] = [
  {
    name: 'jack',
    bowlDx: 1.9,
    bowlR: 0.1,
    radius: 0.2,
    walk: 0.5,
    reach: 0.27,
    dx: 1.25,
    dz: -1.05,
    barkGap: [0.28, 0.55],
  },
  {
    name: 'podengo',
    bowlDx: -2.15,
    bowlR: 0.12,
    radius: 0.28,
    walk: 0.57,
    reach: 0.25,
    dx: -1.4,
    dz: -1.2,
    dip: { Neck1: -0.75, Neck2: -0.1, Head: 0.35 },
    barkGap: [0.5, 0.95],
  },
];

/** How far from the doorway (along the walk) they go. */
const ROAM = 5.5;
/** Seconds between meals. */
const HUNGER: readonly [number, number] = [35, 70];
const MEAL: readonly [number, number] = [7, 12];
/** Standing about between strolls. */
const LOITER: readonly [number, number] = [3, 9];
/** A person counts as this wide (on top of the dog's own radius). */
const PERSON_R = 0.4;
const FIDGETS = ['Idle_2', 'Idle_2_HeadLow'];
/** The path grid's cell, m. */
const CELL = 0.15;
/** How far a shot is heard, m: a gun, and a silenced one. */
const SHOT_HEARD = 45;
const SILENCED_HEARD = 7;
/** How long they keep barking after the last shot, s. */
const ALARM: readonly [number, number] = [3.5, 6];

type Mode = 'idle' | 'walk' | 'eat' | 'bark';

interface Dog {
  spec: DogSpec;
  root: THREE.Object3D;
  pos: Vec2;
  yaw: number;
  bowl: Vec2;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  current: THREE.AnimationAction | null;
  dips: { bone: THREE.Object3D; angle: number }[];
  mode: Mode;
  /** Idle: until it moves on. Eat: until it's done. */
  timer: number;
  hunger: number;
  /** Walking: where to (the path's corners, the last is the goal), and whether it's to the bowl. */
  path: Vec2[];
  toBowl: boolean;
  /** Seconds stuck behind something. */
  stuck: number;
  fidget: number;
  /** Barking: for how long yet, until the next bark, where the shot came from, and the last bark's head jerk (1 → 0). */
  alarm: number;
  barkIn: number;
  heard: Vec2;
  kick: number;
  /** Time its mixer skipped (far off or out of view, spec 0035 #4). */
  pending: number;
  neck?: THREE.Object3D;
  head?: THREE.Object3D;
  /** The neck and head bones' clip pose, kept clean of the bends added on top of it. */
  pose: PoseOffsets;
}

/**
 * Bends added on top of the clips (the eating dip, the bark's head jerk) without piling up. The mixer only writes a
 * bone when its mixed value changed since the last frame, so a held key (the Podengo's Husky eating clip holds the
 * head down) would leave last frame's bend in place for the next to add to: the head spun. So the clip's own pose
 * is put back before the mixer runs and kept after it, and each frame's bend goes on top of that.
 */
export class PoseOffsets {
  private readonly base = new Map<THREE.Object3D, THREE.Quaternion>();

  constructor(bones: readonly (THREE.Object3D | undefined)[]) {
    for (const b of bones) if (b && !this.base.has(b)) this.base.set(b, b.quaternion.clone());
  }

  /** Before the mixer: the bones back to the clip's pose, last frame's bends gone. */
  restore(): void {
    for (const [b, q] of this.base) b.quaternion.copy(q);
  }

  /** After the mixer: this frame's clip pose, before any bend. */
  capture(): void {
    for (const [b, q] of this.base) q.copy(b.quaternion);
  }
}

export interface StreetDogs {
  /** `people`: Thomas, the street's people, anyone else on foot. */
  update(dt: number, people: readonly Vec2[]): void;
  /** Where the dogs are (for people to stop for them). */
  positions(out: Vec2[]): void;
  /** What each is doing (for debugging). */
  state(): { name: string; mode: string; clip: string; x: number; z: number; yaw: number }[];
  /** A gunshot at (x, z): the dogs in earshot bark. */
  hear(x: number, z: number, silenced: boolean): void;
  /** One bark, from a dog at (x, z): the engine plays it. */
  onBark?: (dog: string, x: number, z: number) => void;
}

const rand = (r: readonly [number, number]): number => r[0] + Math.random() * (r[1] - r[0]);

function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function turnToward(from: number, to: number, step: number): number {
  const d = wrap(to - from);
  return from + Math.max(-step, Math.min(step, d));
}

/** A steel bowl of kibble. */
function makeBowl(bag: ResourceBag, r: number): THREE.Group {
  const g = new THREE.Group();
  const h = r * 0.5;
  const profile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(r * 0.72, 0),
    new THREE.Vector2(r * 0.8, h * 0.08),
    new THREE.Vector2(r, h),
    new THREE.Vector2(r * 1.06, h * 1.02),
    new THREE.Vector2(r * 1.04, h * 1.08),
    new THREE.Vector2(r * 0.92, h * 0.98),
    new THREE.Vector2(r * 0.7, h * 0.2),
    new THREE.Vector2(0, h * 0.14),
  ];
  const steel = bag.track(
    new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.85, roughness: 0.38 }),
  );
  const bowl = new THREE.Mesh(bag.track(new THREE.LatheGeometry(profile, 28)), steel);
  bowl.castShadow = bowl.receiveShadow = true;
  g.add(bowl);
  // A heap of kibble: little lumps on a low mound.
  const food = bag.track(new THREE.MeshStandardMaterial({ color: 0x5a3a1e, roughness: 0.85 }));
  const mound = new THREE.Mesh(
    bag.track(new THREE.SphereGeometry(r * 0.86, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2)),
    food,
  );
  mound.scale.y = 0.35;
  mound.position.y = h * 0.55;
  g.add(mound);
  const lump = bag.track(new THREE.DodecahedronGeometry(r * 0.09, 0));
  const lumps = new THREE.InstancedMesh(lump, food, 26);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (let i = 0; i < 26; i++) {
    const a = i * 2.39996;
    const d = Math.sqrt((i + 0.5) / 26) * r * 0.78;
    const y = h * 0.55 + Math.sqrt(Math.max(0, 1 - (d / (r * 0.86)) ** 2)) * r * 0.86 * 0.35;
    q.setFromEuler(e.set(a, a * 1.7, a * 0.6));
    m.compose(
      new THREE.Vector3(Math.cos(a) * d, y, Math.sin(a) * d),
      q,
      new THREE.Vector3(1, 0.7, 1),
    );
    lumps.setMatrixAt(i, m);
  }
  lumps.castShadow = true;
  g.add(lumps);
  return g;
}

/** sidewalkY: the pavement's height above the road (the dogs stand on it). */
export function addStreetDogs(group: THREE.Group, bag: ResourceBag, sidewalkY: number): StreetDogs {
  const door = STORY_SPOTS.vagrantDoor;
  const area = { x0: door.x - ROAM, x1: door.x + ROAM, z0: CURB + 0.45, z1: FRONT - 0.25 };
  const bowls: Vec2[] = DOGS.map((d) => ({ x: door.x + d.bowlDx, z: FRONT - 0.32 }));
  // What stands on the walk here: the street's props and lamps, the man in the doorway (legs out) and his two signs.
  const near = (b: Aabb): boolean =>
    b.maxX > area.x0 - 1 && b.minX < area.x1 + 1 && b.maxZ > area.z0 - 1 && b.minZ < area.z1 + 1;
  const boxes: Aabb[] = collisionBoxes()
    .filter((b) => b.maxX - b.minX < 8 && b.maxZ - b.minZ < 8 && near(b))
    .concat([
      {
        minX: door.x - 0.55,
        maxX: door.x + 0.55,
        minZ: FRONT - 1.35,
        maxZ: FRONT,
        minY: 0,
        maxY: 1,
      },
      {
        minX: door.x + 0.65,
        maxX: door.x + 1.25,
        minZ: FRONT - 0.4,
        maxZ: FRONT,
        minY: 0,
        maxY: 1,
      },
      { minX: door.x - 1.4, maxX: door.x - 0.6, minZ: FRONT - 0.45, maxZ: FRONT, minY: 0, maxY: 1 },
    ]);
  bowls.forEach((b, i) => {
    const bowl = makeBowl(bag, DOGS[i].bowlR);
    bowl.position.set(b.x, sidewalkY, b.z);
    bowl.name = `dog_bowl_${DOGS[i].name}`;
    group.add(bowl);
  });

  const live: Dog[] = [];

  /** Clear of what stands still: the walk's edges, the props, the man in the doorway, the bowls (its own only underfoot). */
  const staticFree = (s: DogSpec, x: number, z: number): boolean => {
    const r = s.radius;
    if (x < area.x0 + r || x > area.x1 - r || z < area.z0 + r || z > area.z1 - r) return false;
    for (const b of boxes)
      if (x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r) return false;
    for (let i = 0; i < bowls.length; i++) {
      const own = DOGS[i] === s;
      if (Math.hypot(x - bowls[i].x, z - bowls[i].z) < (own ? 0.08 : r + 0.05) + DOGS[i].bowlR)
        return false;
    }
    return true;
  };
  /** Clear of people and the other dog (a step that backs away from someone too close is fine). */
  const dynFree = (d: Dog, x: number, z: number, people: readonly Vec2[]): boolean => {
    const r = d.spec.radius;
    const near = (q: Vec2, lim: number): boolean => {
      const nd = Math.hypot(x - q.x, z - q.z);
      return nd < lim && nd < Math.hypot(d.pos.x - q.x, d.pos.z - q.z);
    };
    for (const p of people) if (near(p, r + PERSON_R)) return false;
    for (const o of live) if (o !== d && near(o.pos, r + o.spec.radius + 0.1)) return false;
    return true;
  };

  // A grid over the stretch of walk, per dog (a wider dog fits through less): A* round the props, then the corners cut
  // where the straight line is clear.
  const nx = Math.ceil((area.x1 - area.x0) / CELL);
  const nz = Math.ceil((area.z1 - area.z0) / CELL);
  const cx = (i: number): number => area.x0 + (i + 0.5) * CELL;
  const cz = (j: number): number => area.z0 + (j + 0.5) * CELL;
  const grids = new Map(
    DOGS.map((s) => {
      const g = new Uint8Array(nx * nz);
      for (let j = 0; j < nz; j++)
        for (let i = 0; i < nx; i++) g[j * nx + i] = staticFree(s, cx(i), cz(j)) ? 1 : 0;
      return [s, g] as const;
    }),
  );
  const cellOf = (s: DogSpec, x: number, z: number): number => {
    const g = grids.get(s)!;
    const i0 = Math.min(nx - 1, Math.max(0, Math.floor((x - area.x0) / CELL)));
    const j0 = Math.min(nz - 1, Math.max(0, Math.floor((z - area.z0) / CELL)));
    // The nearest open cell (the dog may stand a hair inside a blocked one).
    for (let r = 0; r < 6; r++)
      for (let j = j0 - r; j <= j0 + r; j++)
        for (let i = i0 - r; i <= i0 + r; i++)
          if (i >= 0 && j >= 0 && i < nx && j < nz && g[j * nx + i]) return j * nx + i;
    return -1;
  };
  const clearLine = (s: DogSpec, a: Vec2, b: Vec2): boolean => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.07);
    for (let k = 1; k <= n; k++)
      if (!staticFree(s, a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n)) return false;
    return true;
  };
  const findPath = (s: DogSpec, from: Vec2, to: Vec2): Vec2[] | null => {
    const g = grids.get(s)!;
    const a = cellOf(s, from.x, from.z);
    const b = cellOf(s, to.x, to.z);
    if (a < 0 || b < 0) return null;
    const cost = new Float32Array(nx * nz).fill(Infinity);
    const prev = new Int32Array(nx * nz).fill(-1);
    const open: number[] = [a];
    cost[a] = 0;
    const h = (c: number): number =>
      Math.hypot((c % nx) - (b % nx), Math.floor(c / nx) - Math.floor(b / nx));
    while (open.length) {
      // Small grid: a plain scan for the best open cell is quick enough.
      let bi = 0;
      for (let k = 1; k < open.length; k++)
        if (cost[open[k]] + h(open[k]) < cost[open[bi]] + h(open[bi])) bi = k;
      const c = open.splice(bi, 1)[0];
      if (c === b) break;
      const i = c % nx;
      const j = Math.floor(c / nx);
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ii = i + di;
          const jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
          const n = jj * nx + ii;
          // No cutting a blocked corner.
          if (!g[n] || (di && dj && (!g[j * nx + ii] || !g[jj * nx + i]))) continue;
          const c2 = cost[c] + (di && dj ? Math.SQRT2 : 1);
          if (c2 < cost[n]) {
            if (cost[n] === Infinity) open.push(n);
            cost[n] = c2;
            prev[n] = c;
          }
        }
    }
    if (prev[b] < 0 && a !== b) return null;
    const cells: Vec2[] = [];
    for (let c = b; c !== a && c >= 0; c = prev[c])
      cells.unshift({ x: cx(c % nx), z: cz(Math.floor(c / nx)) });
    cells.push({ x: to.x, z: to.z });
    // Keep only the corners: from each point, the furthest one in a clear line.
    const out: Vec2[] = [];
    let at: Vec2 = from;
    let k = 0;
    while (k < cells.length) {
      let far = k;
      for (let m = cells.length - 1; m > k; m--)
        if (clearLine(s, at, cells[m])) {
          far = m;
          break;
        }
      out.push(cells[far]);
      at = cells[far];
      k = far + 1;
    }
    return out;
  };

  const play = (d: Dog, name: string, fade = 0.3, once = false): void => {
    const a = d.actions.get(name);
    if (!a || (a === d.current && !once)) return;
    a.reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    a.clampWhenFinished = once;
    a.timeScale = 1;
    a.play();
    if (d.current && d.current !== a) d.current.crossFadeTo(a, fade, false);
    d.current = a;
  };

  /** Somewhere to stroll to: a free spot on the walk, not too far, not by a bowl, with a way there. */
  const pickTarget = (d: Dog, people: readonly Vec2[]): boolean => {
    d.toBowl = false;
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = 1 + Math.random() * 3;
      const x = d.pos.x + Math.sin(a) * dist;
      const z = d.pos.z + Math.cos(a) * dist;
      if (!staticFree(d.spec, x, z) || !dynFree(d, x, z, people)) continue;
      if (bowls.some((b) => Math.hypot(x - b.x, z - b.z) < 0.7)) continue;
      const path = findPath(d.spec, d.pos, { x, z });
      if (!path) continue;
      d.path = path;
      return true;
    }
    return false;
  };

  const startWalk = (d: Dog): void => {
    d.mode = 'walk';
    d.stuck = 0;
    play(d, 'Walk', 0.25);
  };

  const idle = (d: Dog, time: number): void => {
    d.mode = 'idle';
    d.toBowl = false;
    d.timer = time;
    d.fidget = rand([2, 5]);
    play(d, 'Idle', 0.3);
  };

  const step = (d: Dog, dt: number, people: readonly Vec2[]): void => {
    const s = d.spec;
    if (d.mode === 'bark') {
      d.alarm -= dt;
      // Face the shot, and bark at it.
      d.yaw = turnToward(d.yaw, Math.atan2(d.heard.x - d.pos.x, d.heard.z - d.pos.z), dt * 4);
      const clip = d.current?.getClip();
      if (d.current && clip && clip.name !== 'Idle' && d.current.time > clip.duration - 0.3)
        play(d, 'Idle', 0.25);
      if ((d.barkIn -= dt) <= 0) {
        d.barkIn = rand(s.barkGap);
        d.kick = 1;
        api.onBark?.(s.name, d.pos.x, d.pos.z);
      }
      if (d.alarm <= 0) idle(d, rand(LOITER));
      return;
    }
    if (d.mode === 'eat') {
      d.timer -= dt;
      if (d.timer <= 0) {
        d.hunger = rand(HUNGER);
        idle(d, rand(LOITER));
      }
      return;
    }
    if (d.mode === 'idle') {
      d.timer -= dt;
      const clip = d.current?.getClip();
      if (clip?.name === 'Idle' && (d.fidget -= dt) <= 0) {
        d.fidget = rand([4, 9]);
        play(d, FIDGETS[Math.floor(Math.random() * FIDGETS.length)], 0.3, true);
      } else if (
        d.current &&
        clip &&
        clip.name !== 'Idle' &&
        d.current.time > clip.duration - 0.3
      ) {
        play(d, 'Idle', 0.3);
      }
      // Someone walks right up: move off.
      const crowded = people.some(
        (p) => Math.hypot(p.x - d.pos.x, p.z - d.pos.z) < s.radius + PERSON_R + 0.15,
      );
      if (d.timer > 0 && !crowded) return;
      const path =
        d.hunger <= 0 && !crowded
          ? findPath(s, d.pos, { x: d.bowl.x, z: d.bowl.z - s.reach })
          : null;
      if (path) {
        d.path = path;
        d.toBowl = true;
        startWalk(d);
      } else if (pickTarget(d, people)) startWalk(d);
      else idle(d, 1.5);
      return;
    }
    // Walking: along the path, corner by corner.
    const goal = d.path[0];
    const final = d.path.length === 1;
    const dx = goal.x - d.pos.x;
    const dz = goal.z - d.pos.z;
    const dist = Math.hypot(dx, dz);
    if (!final && dist < 0.15) {
      d.path.shift();
      return;
    }
    if (dist < 0.06) {
      if (!d.toBowl) return idle(d, rand(LOITER));
      // Square up to the bowl, then eat.
      if (d.current) d.current.timeScale = 0.6;
      const want = Math.atan2(d.bowl.x - d.pos.x, d.bowl.z - d.pos.z);
      d.yaw = turnToward(d.yaw, want, dt * 2.5);
      if (Math.abs(wrap(want - d.yaw)) < 0.05) {
        d.mode = 'eat';
        d.timer = rand(MEAL);
        play(d, 'Eating', 0.35);
      }
      return;
    }
    // Head for the next corner; someone in the way: round them if the walk allows, else wait.
    const want = Math.atan2(dx, dz);
    const ahead = Math.max(s.radius, 0.25);
    let heading: number | null = null;
    for (const off of [0, 0.45, -0.45, 0.9, -0.9]) {
      const h = want + off;
      const x = d.pos.x + Math.sin(h) * ahead;
      const z = d.pos.z + Math.cos(h) * ahead;
      if ((off === 0 || staticFree(s, x, z)) && dynFree(d, x, z, people)) {
        heading = h;
        break;
      }
    }
    if (heading === null) {
      d.stuck += dt;
      if (d.current) d.current.timeScale = Math.max(0, d.current.timeScale - dt * 4);
      d.yaw = turnToward(d.yaw, want, dt * 1.5);
      // Blocked a while: give up on this one (a meal waits), stand a moment.
      if (d.stuck > 2.5) idle(d, rand([1, 2.5]));
      return;
    }
    d.stuck = 0;
    d.yaw = turnToward(d.yaw, heading, dt * 3.2);
    const speed = s.walk * (final ? Math.min(1, dist / 0.25 + 0.35) : 1);
    const v = speed * Math.max(0.15, Math.cos(wrap(heading - d.yaw)));
    const mx = d.pos.x + Math.sin(d.yaw) * v * dt;
    const mz = d.pos.z + Math.cos(d.yaw) * v * dt;
    if (dynFree(d, mx, mz, people)) {
      d.pos.x = mx;
      d.pos.z = mz;
    }
    // The feet keep pace with the ground.
    if (d.current) d.current.timeScale = v / s.walk;
  };

  const update = (dt: number, people: readonly Vec2[]): void => {
    for (const d of live) {
      d.hunger -= dt;
      step(d, dt, people);
      d.root.position.set(d.pos.x, sidewalkY, d.pos.z);
      d.root.rotation.y = d.yaw;
      // Far off or out of view, the pose holds and the time is saved for the next frame it animates (spec 0035 #4).
      d.pending += dt;
      if (!characterView.animates(d.root, d.root.id, 1)) continue;
      const adt = d.pending;
      d.pending = 0;
      d.pose.restore();
      d.mixer.update(adt);
      d.pose.capture();
      // The neck bends a little further while it eats (as much as the eating clip is faded in).
      const eat = d.actions.get('Eating');
      const w = eat?.isRunning() ? eat.getEffectiveWeight() : 0;
      if (w > 0) for (const b of d.dips) b.bone.rotateX(b.angle * w);
      // Each bark jerks the head up, the muzzle lifting.
      if (d.kick > 0) {
        d.kick = Math.max(0, d.kick - adt * 6);
        const k = Math.sin(d.kick * Math.PI);
        d.neck?.rotateX(0.25 * k);
        d.head?.rotateX(-0.3 * k);
      }
    }
  };

  const hear = (x: number, z: number, silenced: boolean): void => {
    for (const d of live) {
      const dist = Math.hypot(x - d.pos.x, z - d.pos.z);
      if (dist > (silenced ? SILENCED_HEARD : SHOT_HEARD)) continue;
      d.heard = { x, z };
      d.alarm = Math.max(d.alarm, rand(ALARM));
      if (d.mode === 'bark') continue;
      // It starts at the bang, then barks: the first a moment later (and later still when the shot was far off).
      d.mode = 'bark';
      d.toBowl = false;
      d.barkIn = rand([0.25, 0.5]) + dist / 340;
      play(d, 'Idle_HitReact1', 0.12, true);
    }
  };
  const positions = (out: Vec2[]): void => {
    for (const d of live) out.push(d.pos);
  };

  const state = (): ReturnType<StreetDogs['state']> =>
    live.map((d) => ({
      name: d.spec.name,
      mode: d.mode,
      clip: d.current?.getClip().name ?? '',
      x: d.pos.x,
      z: d.pos.z,
      yaw: d.yaw,
    }));

  const api: StreetDogs = { update, positions, state, hear };
  if (typeof window === 'undefined' || typeof document === 'undefined' || !('fetch' in window))
    return api;
  const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('draco/'));
  DOGS.forEach((s, i) => {
    loader
      .loadAsync(`models/hy/dogs/prop_${s.name}.glb`)
      .then((gltf) => {
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.castShadow = m.receiveShadow = true;
          bag.track(m.geometry);
          for (const mat of Array.isArray(m.material) ? m.material : [m.material]) bag.track(mat);
        });
        gltf.scene.name = `dog_${s.name}`;
        group.add(gltf.scene);
        cullSkinned(gltf.scene); // its sphere holds every pose (character-lod.ts)
        const mixer = new THREE.AnimationMixer(gltf.scene);
        const actions = new Map(gltf.animations.map((c) => [c.name, mixer.clipAction(c)] as const));
        const d: Dog = {
          spec: s,
          root: gltf.scene,
          pos: { x: door.x + s.dx, z: door.z + s.dz },
          yaw: Math.random() * Math.PI * 2,
          bowl: bowls[i],
          mixer,
          actions,
          current: null,
          dips: Object.entries(s.dip ?? {}).flatMap(([n, angle]) => {
            const bone = gltf.scene.getObjectByName(n);
            return bone ? [{ bone, angle }] : [];
          }),
          mode: 'idle',
          timer: 0,
          // The first meal comes soon, so it's seen.
          hunger: rand([8, 25]),
          path: [],
          toBowl: false,
          stuck: 0,
          fidget: 3,
          alarm: 0,
          barkIn: 0,
          heard: { x: 0, z: 0 },
          kick: 0,
          pending: 0,
          neck: gltf.scene.getObjectByName('Neck1'),
          head: gltf.scene.getObjectByName('Head'),
          pose: new PoseOffsets([]),
        };
        d.pose = new PoseOffsets([...d.dips.map((b) => b.bone), d.neck, d.head]);
        live.push(d);
        idle(d, rand(LOITER));
        // Each dog starts at a different point of its breath.
        if (d.current) d.current.time = Math.random() * d.current.getClip().duration;
      })
      .catch(() => console.warn(`Dog ${s.name} failed to load.`));
  });
  return api;
}
