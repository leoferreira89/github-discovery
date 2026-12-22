import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { dressCharacter } from '../../character-look';
import { drawnFar, lowOf } from '../../index-lod';
import type { ResourceBag } from '../kit';
import type { PedRole } from '../pedestrians';
import { addFloor, addLight, falloff, newSh, type PersonLight } from '../probes';
import { WET_UNIFORMS } from '../wetness';
import { cityLamps, groundAt, LAMP_H, X, type Rect } from './whitlock-city-plan';
import type { CityStreets, Mover, TrafficKind } from './whitlock-city-streets';
import { WX } from './whitlock-layout';

/**
 * The life at Linden Avenue's two ends, up close (2026-12-22; the user: "you can see people and cars, but the detailing
 * is really weak. I understand that from the rooftop, but up close the detail should be good"). The city streets' one
 * batch (whitlock-city-streets.ts) draws everyone out there as a low shape; while the eye is down on the avenue near one
 * of its ends, the nearest of them are handed over to the game's real models, standing exactly where the batch had them:
 * Delancey's painted, rigged people, walking, and the 1940s fleet. Farther off, and from the roofs, the batch keeps them.
 *
 * - A walker's step comes from how far along his round he is, not from a clock: his feet never slide, and he can be
 *   taken or let go at any moment in the right pose.
 * - Each figure is one person: nobody is met twice at once. An umbrella goes to someone with an umbrella.
 * - Who has a model is settled a few times a second: the nearest first, those behind the corners last; whoever has one
 *   keeps it unless someone is clearly nearer, and it changes hands far off or out of view where it can.
 * - Light: the batch's lamps are no real lights, so each figure and car is lit by the ones near it as the batch lit them
 *   (nine numbers a person, the glow of its own paint a car). The cars' lamps and their light on the wet road stay the
 *   batch's own draw. A soft shadow under everyone (one instanced draw).
 * - Nothing is loaded for it: the models are Delancey's, already in. Nothing of it runs or is drawn from anywhere else.
 */

/** What it takes its models from (the game's; the tests give their own). */
export interface LifeSources {
  figure(name: string, role: PedRole): { scene: THREE.Object3D; clips: Map<string, THREE.AnimationClip>; stride: { walk: number } } | null;
  /** The fleet, by name (map/cars.ts). */
  cars: Promise<THREE.Object3D | null>;
}

/** Everyone who may be met there (umbrella cloth, linear of these). */
const PEOPLE: readonly { name: string; role: 'umbrella' | 'walker'; cloth?: number }[] = [
  { name: 'secretary', role: 'umbrella', cloth: 0x24432c },
  { name: 'gent', role: 'umbrella', cloth: 0x2c2c32 },
  { name: 'matron', role: 'umbrella', cloth: 0x6e1c1c },
  { name: 'nurse', role: 'umbrella', cloth: 0x23305a },
  { name: 'waitress', role: 'umbrella', cloth: 0x6a5a40 },
  { name: 'pensioner', role: 'umbrella', cloth: 0x3a3a40 },
  { name: 'commuter', role: 'walker' },
  { name: 'newsboy', role: 'walker' },
  { name: 'sailor', role: 'walker' },
  { name: 'courier', role: 'walker' },
  { name: 'welder', role: 'walker' },
];
/** How many of each of the fleet there are to hand out. */
const FLEET: Readonly<Record<TrafficKind, number>> = { sedan40: 3, coupe40: 3, taxi40: 2, truck40: 2, van40: 1 };

/** Taken within this of the eye (m), and let go this much farther out. */
const PED_IN = 34;
const CAR_IN = 50;
const OUT = 5;
/** Drawn with the far twin (index-lod.ts) past this: a person, a car. */
const PED_FAR = 11;
const CAR_FAR = 16;
/** Seconds between settling who has a model. */
const SETTLE = 0.12;
/** Who has one is counted this much nearer (m); behind a corner, or out of view, this much farther. */
const KEEP = 7;
const HIDDEN = 60;
const BEHIND = 14;
/** At most this many given out at a time once the street is running (each one's first frame uploads its textures). */
const GIVE = 2;

/** The two rows' blocks (local x, z), what stands between the avenue and the cross streets; a little inside their walls. */
const ROWS: readonly Rect[] = [
  [-0.6, 25.7, -38, -6.4],
  [30.3, 88.6, -38, -6.4],
  [-0.6, 88.6, 6.4, 18],
];

/** Whether a row stands between two points (local). */
export function behindRow(ax: number, az: number, bx: number, bz: number): boolean {
  for (const [x0, x1, z0, z1] of ROWS) {
    let t0 = 0;
    let t1 = 1;
    const dx = bx - ax;
    const dz = bz - az;
    if (Math.abs(dx) < 1e-6) {
      if (ax < x0 || ax > x1) continue;
    } else {
      const p = (x0 - ax) / dx;
      const q = (x1 - ax) / dx;
      t0 = Math.max(t0, Math.min(p, q));
      t1 = Math.min(t1, Math.max(p, q));
    }
    if (Math.abs(dz) < 1e-6) {
      if (az < z0 || az > z1) continue;
    } else {
      const p = (z0 - az) / dz;
      const q = (z1 - az) / dz;
      t0 = Math.max(t0, Math.min(p, q));
      t1 = Math.min(t1, Math.max(p, q));
    }
    if (t0 < t1) return true;
  }
  return false;
}

interface Slot {
  root: THREE.Object3D;
  mesh: THREE.Mesh;
  near: THREE.BufferGeometry;
  mover: Mover | null;
  /** When it was last let go (the longest gone is met next). */
  since: number;
  /** Someone walking. */
  walk?: { mixer: THREE.AnimationMixer; action: THREE.AnimationAction; duration: number; stride: number; umbrella: boolean; light: PersonLight };
  /** One of the fleet: its own paint, glowing as the lamps round it light it. */
  car?: { kind: TrafficKind; material: THREE.MeshStandardMaterial; length: number; width: number };
}

export interface StreetLife {
  group: THREE.Group;
  /** Once a frame, after the streets have placed everyone. `on`: the eye is on the avenue near one of its ends. */
  update(dt: number, time: number, camera: THREE.Camera, on: boolean): void;
  /** Everything there is shown, for the shader warm-up; the next update puts it right. */
  warm(): void;
  /** Where its models come from. */
  use(sources: LifeSources): void;
  /** How many people, and how many cars, may have a model at once (the Graphics setting). */
  setSize(people: number, cars: number): void;
  /** Whoever has a model now (the tests, the console). */
  readonly taken: readonly Mover[];
}

const LAMP = new THREE.Color(1.0, 0.7, 0.42);
/** A street lamp's strength on a person: the avenue's own posts' (whitlock.ts), and its reach. */
const LAMP_K = 20;
const LAMP_D = 16;

export function buildStreetLife(bag: ResourceBag, streets: CityStreets): StreetLife {
  const group = new THREE.Group();
  group.name = 'whitlock-street-life';
  group.visible = false;
  const slots: Slot[] = [];
  let sources: LifeSources | null = null;
  let fleet: THREE.Object3D | null = null;
  let people = 10;
  let cars = 7;

  // The lamps down the two cross streets and round their ends (local x, z).
  const lamps = cityLamps().filter((l) => Math.abs(l.z) < 70 && ((l.x > -20 && l.x < 6) || (l.x > 82 && l.x < 110)));

  // ------------------------------------------------ the shadows under them
  const shadeGeo = bag.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const shadeMat = bag.track(
    new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: bag.track(softSquare()), transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
  );
  const shades = new THREE.InstancedMesh(shadeGeo, shadeMat, PEOPLE.length + Object.values(FLEET).reduce((a, n) => a + n, 0));
  shades.name = 'whitlock-street-life-shades';
  shades.frustumCulled = false;
  shades.renderOrder = 1;
  shades.count = 0;
  group.add(shades);

  // ------------------------------------------------ the models, once they are in
  let built = false;
  let tries = 0;
  const build = (): boolean => {
    if (built) return true;
    const from = sources;
    if (!from || !fleet) return false;
    const found = PEOPLE.map((p) => ({ p, f: from.figure(p.name, p.role) }));
    // (All of them, or after a while whoever came: one may never load.)
    if (found.some((q) => !q.f) && ++tries < 900) return false;
    built = true;
    for (const { p, f } of found) {
      const slot = f && person(f, p.role === 'umbrella', p.cloth ?? 0x3a3a40);
      if (slot) slots.push(slot);
    }
    for (const kind of Object.keys(FLEET) as TrafficKind[]) {
      const src = meshOf(fleet.getObjectByName(`car_${kind}`));
      if (src) for (let i = 0; i < FLEET[kind]; i++) slots.push(car(kind, src));
    }
    for (const s of slots) {
      s.root.visible = false;
      group.add(s.root);
    }
    return true;
  };

  const person = (f: NonNullable<ReturnType<LifeSources['figure']>>, umbrella: boolean, cloth: number): Slot | null => {
    const clip = f.clips.get('walk');
    if (!clip) return null;
    const root = cloneSkinned(f.scene);
    const mesh = meshOf(root, true);
    if (!mesh) return null;
    // His own light and the street's rain on copies of the materials (the same textures, the same programs).
    const light: PersonLight = { sh: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) }, sky: { value: 1 } };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => bag.track(m.clone())) : bag.track(mesh.material.clone());
    dressCharacter(root, {
      get value() {
        return WET_UNIFORMS.wetness.value;
      },
      light,
    });
    if (umbrella) betterUmbrella(root, cloth, bag);
    root.traverse((o) => {
      o.castShadow = o.receiveShadow = false;
      o.frustumCulled = false; // (seen or not is settled for the whole of him, below)
    });
    const mixer = new THREE.AnimationMixer(root);
    const action = mixer.clipAction(clip);
    action.play();
    return { root, mesh, near: mesh.geometry, mover: null, since: -slots.length, walk: { mixer, action, duration: clip.duration, stride: f.stride.walk, umbrella, light } };
  };

  const car = (kind: TrafficKind, src: THREE.Mesh): Slot => {
    const material = bag.track((src.material as THREE.MeshStandardMaterial).clone());
    material.emissive.set(LAMP);
    material.emissiveMap = material.map;
    material.emissiveIntensity = 0;
    const mesh = new THREE.Mesh(src.geometry, material);
    mesh.name = `whitlock-street-life-${kind}`;
    mesh.frustumCulled = false;
    mesh.rotation.order = 'YXZ';
    if (!src.geometry.boundingBox) src.geometry.computeBoundingBox();
    const b = src.geometry.boundingBox as THREE.Box3;
    return { root: mesh, mesh, near: src.geometry, mover: null, since: -slots.length, car: { kind, material, length: b.max.z - b.min.z, width: b.max.x - b.min.x } };
  };

  // ------------------------------------------------ who has one
  const eye = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  const proj = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  const seen = (m: Mover): boolean => {
    sphere.center.set(m.x, m.y + 0.9, m.z);
    sphere.radius = m.car ? 3 : 1.5;
    return frustum.intersectsSphere(sphere);
  };
  /** Whether any of it shows past the rows' corners: its middle, either end or either side (`half` its length). */
  const inSight = (m: Mover, half: number): boolean => {
    const ex = eye.x - WX;
    const x = m.x - WX;
    if (!behindRow(ex, eye.z, x, m.z)) return true;
    for (const s of [-half, half]) if (!behindRow(ex, eye.z, x + s, m.z) || !behindRow(ex, eye.z, x, m.z + s)) return true;
    return false;
  };
  const score = new Map<Mover, number>();
  const wanted: Mover[] = [];
  const byScore = (a: Mover, b: Mover): number => (score.get(a) as number) - (score.get(b) as number);
  const fits = (s: Slot, m: Mover): boolean => !s.mover && (m.car ? s.car?.kind === m.kind : s.walk?.umbrella === m.umbrella);
  const letGo = (s: Slot, time: number): void => {
    if (!s.mover) return;
    streets.take(s.mover, false);
    s.mover = null;
    s.since = time;
    s.root.visible = false;
  };
  const settle = (time: number, walking: boolean, most: number, all: boolean): void => {
    score.clear();
    wanted.length = 0;
    const reach = walking ? PED_IN : CAR_IN;
    for (const m of streets.movers) {
      if (m.car === walking || (m.car && !m.kind)) continue;
      if (m.dist > reach + (m.taken ? OUT : 0)) continue;
      // (With some metres in hand: he is given his model before he comes round the corner.)
      const hidden = !inSight(m, m.car ? 6.5 : 2);
      score.set(m, m.dist - (m.taken ? KEEP : 0) + (hidden ? HIDDEN : seen(m) ? 0 : BEHIND));
      wanted.push(m);
    }
    wanted.sort(byScore);
    // Those out of reach, or outdone by someone nearer, first; then the free ones to who wants one.
    const n = Math.min(most, wanted.length);
    for (const s of slots) if (s.mover && !!s.walk === walking && wanted.indexOf(s.mover) < 0) letGo(s, time);
    let given = 0;
    let held = 0;
    for (const s of slots) if (s.mover && !!s.walk === walking) held++;
    for (let i = 0; i < n; i++) {
      const m = wanted[i];
      if (m.taken) continue;
      let best = pick(m);
      if (!best || held >= most) {
        // None free: the least wanted holder of one that would do, if he is less wanted than this one.
        let worst: Slot | null = null;
        for (const s of slots) {
          if (!s.mover || !!s.walk !== walking || !(best || (m.car ? s.car?.kind === m.kind : s.walk?.umbrella === m.umbrella))) continue;
          if (!worst || byScore(s.mover, worst.mover as Mover) > 0) worst = s;
        }
        if (!worst || byScore(worst.mover as Mover, m) <= 0) continue;
        letGo(worst, time);
        held--;
        best ??= worst;
      }
      best.mover = m;
      streets.take(m, true);
      held++;
      if (!all && ++given >= GIVE) break;
    }
  };
  /** The free model that would do for him: a walker's by whose own pace is nearest his, then the longest not met. */
  const pick = (m: Mover): Slot | null => {
    let best: Slot | null = null;
    let bestK = Infinity;
    for (const s of slots) {
      if (!fits(s, m)) continue;
      const k = s.walk ? Math.abs(m.speed - (s.walk.stride / s.walk.duration) * 1.2) * 60 + s.since * 0.2 : s.since;
      if (k < bestK) {
        bestK = k;
        best = s;
      }
    }
    return best;
  };

  // ------------------------------------------------ per frame
  const sum = newSh();
  const lightAt = (m: Mover, light: PersonLight): void => {
    sum.fill(0);
    const chest = m.y + 1.2;
    let ground = 0;
    for (const l of lamps) {
      const dx = X(l.hx) - m.x;
      const dz = l.hz - m.z;
      if (dx * dx + dz * dz > LAMP_D * LAMP_D) continue;
      const dy = groundAt(l.x, l.z) + LAMP_H - chest;
      const d = Math.hypot(dx, dy, dz) || 1;
      const k = LAMP_K * falloff(d, LAMP_D, 1.6);
      addLight(sum, dx / d, dy / d, dz / d, k * LAMP.r, k * LAMP.g, k * LAMP.b);
      ground += k * 0.14 * (dy / d);
    }
    addFloor(sum, ground * LAMP.r, ground * LAMP.g, ground * LAMP.b);
    light.sh.value.forEach((v, i) => v.fromArray(sum, i * 3));
  };
  const mtx = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'YXZ');
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const place = (s: Slot, time: number, k: number): void => {
    const m = s.mover as Mover;
    s.root.visible = seen(m) && inSight(m, s.car ? s.car.length / 2 : 0.7);
    e.set(m.pitch, m.yaw, 0);
    if (s.car) sc.set(s.car.width * 1.3, 1, s.car.length * 1.12);
    else sc.set(0.95, 1, 0.95);
    shades.setMatrixAt(k, mtx.compose(p.set(m.x, m.y + 0.012, m.z), q.setFromEuler(e), sc));
    if (!s.root.visible) return;
    s.root.position.set(m.x, m.y, m.z);
    if (s.walk) s.root.rotation.y = m.yaw;
    else s.root.rotation.set(m.pitch, m.yaw, 0);
    const low = lowOf(s.near);
    const geo = low && drawnFar(s.mesh.geometry === low, m.dist, s.walk ? PED_FAR : CAR_FAR) ? low : s.near;
    if (s.mesh.geometry !== geo) s.mesh.geometry = geo;
    if (s.walk) {
      // His step is where he is along his round.
      const steps = (m.phase + time * m.speed) / s.walk.stride;
      s.walk.action.time = (steps - Math.floor(steps)) * s.walk.duration;
      s.walk.mixer.update(0);
      lightAt(m, s.walk.light);
    } else if (s.car) s.car.material.emissiveIntensity = 0.03 + 0.16 * m.lamp;
  };

  let since = SETTLE;
  let was = false;
  const taken: Mover[] = [];
  return {
    group,
    get taken() {
      taken.length = 0;
      for (const s of slots) if (s.mover) taken.push(s.mover);
      return taken;
    },
    use: (s) => {
      sources = s;
      void s.cars.then((c) => (fleet = c));
    },
    setSize: (a, b) => {
      people = a;
      cars = b;
      for (const s of slots) letGo(s, 0);
      was = false;
    },
    warm: () => {
      if (!build()) return;
      group.visible = true;
      for (const s of slots) s.root.visible = true;
      was = false;
    },
    update: (dt, time, camera, on) => {
      if (!on || !build()) {
        if (group.visible || was) for (const s of slots) letGo(s, time);
        group.visible = was = false;
        return;
      }
      camera.getWorldPosition(eye);
      frustum.setFromProjectionMatrix(proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      // (Just come on: everyone at once.)
      const first = !was;
      if (first) for (const s of slots) if (!s.mover) s.root.visible = false;
      since += dt;
      if (first || since >= SETTLE) {
        since = 0;
        settle(time, true, people, first);
        settle(time, false, cars, first);
      }
      group.visible = was = true;
      let k = 0;
      for (const s of slots) if (s.mover) place(s, time, k++);
      shades.count = k;
      shades.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------- the pieces

/** The first mesh of a model (skinned only, if asked). */
function meshOf(o: THREE.Object3D | undefined, skinned = false): THREE.Mesh | null {
  let out: THREE.Mesh | null = null;
  o?.traverse((c) => {
    const m = c as THREE.SkinnedMesh;
    if (!out && m.isMesh && (!skinned || m.isSkinnedMesh)) out = m;
  });
  return out;
}

/** A soft black square for the shadows (bright in the middle: an alpha map). */
function softSquare(): THREE.DataTexture {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const u = Math.abs((i + 0.5) / n - 0.5) * 2;
      const v = Math.abs((j + 0.5) / n - 0.5) * 2;
      const d = (u ** 3 + v ** 3) ** (1 / 3);
      const k = THREE.MathUtils.smoothstep(1 - d, 0, 0.55);
      data.set([255 * k, 255 * k, 255 * k, 255], (j * n + i) * 4);
    }
  }
  const t = new THREE.DataTexture(data, n, n);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * The model's umbrella (three meshes, its cloth an eight-sided cone) as one: the cloth bellied and scalloped between its
 * ribs, the ribs under it, the shaft and its tip, the crook. In its place and size, one draw.
 */
function betterUmbrella(root: THREE.Object3D, cloth: number, bag: ResourceBag): void {
  const parts: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh) parts.push(m);
  });
  const top = parts.find((m) => (m.material as THREE.Material).name === 'UmbrellaCloth');
  const shaft = parts.find((m) => (m.material as THREE.Material).name === 'UmbrellaShaft');
  if (!top?.parent || !shaft) return;
  const box = (m: THREE.Mesh): THREE.Box3 => new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute('position') as THREE.BufferAttribute);
  const b = box(top);
  const sb = box(shaft);
  const geo = bag.track(umbrellaGeometry((b.max.x - b.min.x) / 2, b.min.y, b.max.y, sb.min.y, cloth));
  geo.translate((b.max.x + b.min.x) / 2, 0, (b.max.z + b.min.z) / 2);
  const src = top.material as THREE.MeshStandardMaterial;
  const mat = bag.track(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.4, metalness: 0, envMap: src.envMap }));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'umbrella';
  top.parent.add(mesh);
  for (const m of parts) if (m.parent === top.parent && m !== mesh) m.removeFromParent();
}

/** An open umbrella about the y axis: rim radius `r`, its rim at y0, its top at y1, the hand's end of its shaft at foot. */
export function umbrellaGeometry(r: number, y0: number, y1: number, foot: number, cloth: number): THREE.BufferGeometry {
  const ribs = 8;
  const per = 4;
  const rings = 6;
  const pos: number[] = [];
  const idx: number[] = [];
  const h = y1 - y0;
  const at = (a: number, t: number): [number, number, number] => {
    // t from the top (0) to the rim (1); between the ribs the cloth pulls in and down.
    const k = (a * ribs) / (Math.PI * 2);
    const mid = Math.sin((k - Math.floor(k)) * Math.PI);
    const q = r * Math.sin(t * 1.36) * (1.02 - 0.075 * mid * t * t);
    const y = y0 + h * ((Math.cos(t * 1.36) - Math.cos(1.36)) / (1 - Math.cos(1.36))) * 0.92 - 0.02 * mid * t;
    return [Math.cos(a) * q, y, Math.sin(a) * q];
  };
  const n = ribs * per;
  for (let j = 0; j <= rings; j++) for (let i = 0; i <= n; i++) pos.push(...at((i / n) * Math.PI * 2, j / rings));
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      if (j) idx.push(a, a + 1, a + n + 1);
      idx.push(a + 1, a + n + 2, a + n + 1);
    }
  }
  const canopy = new THREE.BufferGeometry();
  canopy.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  canopy.setIndex(idx);
  canopy.computeVertexNormals();
  const out: THREE.BufferGeometry[] = [paint(canopy, cloth)];
  const tube = (points: readonly THREE.Vector3[], rad: number, segs: number, sides: number, colour: number): void => {
    out.push(paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([...points]), segs, rad, sides), colour));
  };
  // The ribs, just under the cloth, and their stretchers down to the runner.
  for (let i = 0; i < ribs; i++) {
    const a = (i / ribs) * Math.PI * 2;
    const under = (t: number): THREE.Vector3 => new THREE.Vector3(...at(a + 1e-4, t)).add(new THREE.Vector3(0, -0.012, 0));
    tube([under(0.05), under(0.4), under(0.72), under(1.0)], 0.0035, 5, 3, 0x8a8a90);
    tube([under(0.5), new THREE.Vector3(Math.cos(a) * 0.015, y0 - 0.02, Math.sin(a) * 0.015)], 0.003, 1, 3, 0x8a8a90);
  }
  tube([new THREE.Vector3(0, foot + 0.05, 0), new THREE.Vector3(0, y1 + 0.05, 0)], 0.0075, 1, 6, 0x55555a);
  tube([new THREE.Vector3(0, foot + 0.13, 0), new THREE.Vector3(0, foot, 0), new THREE.Vector3(0, foot - 0.05, 0.03), new THREE.Vector3(0, foot - 0.045, 0.075), new THREE.Vector3(0, foot - 0.01, 0.09)], 0.013, 10, 6, 0x5a3a20);
  const g = mergeGeometries(out) ?? new THREE.BufferGeometry();
  for (const o of out) o.dispose();
  return g;
}

/** A geometry as position, normal and one colour. */
function paint(g: THREE.BufferGeometry, colour: number): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  const c = new THREE.Color(colour);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
