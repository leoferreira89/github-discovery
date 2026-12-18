import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { characterView, cullSkinned } from './character-lod';
import { Humanoid, Motion, MotionState } from './humanoid';
import { EnemyKind } from './waves';

/** One rigged thug (built by tools/blender/thug_rigged.py, `pnpm model:thugs`) and the enemy kind it plays. */
export interface ThugSpec {
  name: string;
  kind: EnemyKind;
  url: string;
}

export const THUGS: readonly ThugSpec[] = [
  { name: 'bruiser', kind: 'grunt', url: 'models/thug_bruiser.glb' },
  { name: 'dockrat', kind: 'grunt', url: 'models/thug_dockrat.glb' },
  { name: 'torpedo', kind: 'gunner', url: 'models/thug_torpedo.glb' },
  { name: 'undertaker', kind: 'gunner', url: 'models/thug_undertaker.glb' },
];

/** Above this ground speed (m/s) a thug runs rather than walks. */
export const RUN_FROM = 2.2;
/** Fallback metres per gait cycle when the file carries none (the rig stores its own as extras). */
const DEFAULT_STRIDE: Record<'walk' | 'run', number> = { walk: 1.24, run: 3.0 };
/** One-shots layered over whatever the body is doing, as rotation deltas from the rest pose. */
const OVERLAYS = ['punch', 'shoot', 'hit', 'relaxed'];
/** Mixamo rigs: the overlays leave the legs and hips to the gait underneath (a recoil must not stop his walk). */
const LOWER_BODY = /^mixamorig\w*?(Hips|UpLeg|Leg|Foot|ToeBase|Toe_End)\./;
/** Seconds to draw the gun, or put it away. */
const DRAW_TIME = 0.35;
const FADE = 0.2;

export interface Prepared {
  gltf: GLTF;
  clips: Map<string, THREE.AnimationClip>;
  stride: Record<'walk' | 'run', number>;
  /** Metres per cycle of every travelling loop (Mixamo builds), by clip name. */
  strides: Record<string, number>;
}

/** Loads every thug once; enemies then take cheap clones (skeleton, materials and mixer of their own). */
export class ThugLibrary {
  private readonly ready = new Map<string, Prepared>();

  load(renderer: THREE.WebGLRenderer, specs: readonly ThugSpec[] = THUGS): Promise<void> {
    const draco = new DRACOLoader().setDecoderPath('draco/');
    const ktx2 = new KTX2Loader().setTranscoderPath('basis/').detectSupport(renderer);
    const loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2);
    return Promise.all(
      specs.map((s) =>
        loader
          .loadAsync(s.url)
          .then((gltf) => this.add(s.name, gltf))
          .catch((err: unknown) => console.warn(`Thug model ${s.name} failed to load; that variant stays primitive.`, err)),
      ),
    ).then(() => {
      draco.dispose();
      ktx2.dispose();
    });
  }

  /** Registers a loaded model (also used by tests). */
  add(name: string, gltf: GLTF): void {
    this.ready.set(name, prepare(gltf));
  }

  /** A random loaded model for this kind of enemy, if any has loaded. */
  pick(kind: EnemyKind, random: () => number = Math.random, specs: readonly ThugSpec[] = THUGS): Prepared | undefined {
    const options = specs.filter((s) => s.kind === kind && this.ready.has(s.name)).map((s) => this.ready.get(s.name) as Prepared);
    return options.length ? options[Math.floor(random() * options.length) % options.length] : undefined;
  }

  dispose(): void {
    for (const { gltf } of this.ready.values()) {
      gltf.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
            for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
            mat.dispose();
          }
        }
      });
    }
    this.ready.clear();
  }
}

function prepare(gltf: GLTF): Prepared {
  const clips = new Map<string, THREE.AnimationClip>();
  for (const clip of gltf.animations) {
    if (OVERLAYS.includes(clip.name)) {
      // Rotation deltas only, on copies: clips can share keyframe arrays (the exporter dedupes identical data).
      const delta = new THREE.AnimationClip(
        clip.name,
        clip.duration,
        clip.tracks.filter((t) => t.name.endsWith('.quaternion') && !LOWER_BODY.test(t.name)).map((t) => t.clone()),
      );
      THREE.AnimationUtils.makeClipAdditive(delta);
      clips.set(clip.name, delta);
    } else {
      clips.set(clip.name, clip);
    }
  }
  let stride = { ...DEFAULT_STRIDE };
  let strides: Record<string, number> = {};
  gltf.scene.traverse((o) => {
    const d = o.userData as Record<string, unknown>;
    if (typeof d['stride_walk'] === 'number' && typeof d['stride_run'] === 'number') {
      stride = { walk: d['stride_walk'], run: d['stride_run'] };
    }
    if (typeof d['strides'] === 'string') strides = JSON.parse(d['strides']) as Record<string, number>;
  });
  return { gltf, clips, stride, strides };
}

/**
 * Puts a clone of a thug on an enemy's primitive body: the primitives are hidden (their meshes stay as the hit
 * volumes), the clone's materials become the enemy's (for hit flash and the death fade), and the Humanoid gains
 * `animate` (idle/walk/run/death), `attack` (punch or recoil) and `flinch`.
 */
export function attachThugModel(h: Humanoid, thug: Prepared): void {
  const model = cloneSkinned(thug.gltf.scene);
  const materials: THREE.MeshStandardMaterial[] = [];
  const own = new Map<THREE.Material, THREE.Material>();
  model.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      // Culled on a sphere that holds every pose (character-lod.ts), set once the model is on its root.
      const swap = (m: THREE.Material): THREE.Material => {
        let c = own.get(m);
        if (!c) {
          c = m.clone();
          own.set(m, c);
          if (c instanceof THREE.MeshStandardMaterial) materials.push(c);
        }
        return c;
      };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    }
  });
  for (const child of h.root.children) child.visible = false;
  h.root.add(model);
  cullSkinned(model);
  h.sway = undefined;
  const muzzle = model.getObjectByName('muzzle');
  if (muzzle) h.muzzle = muzzle;
  const baseMaterials = h.materials;
  h.materials = materials;

  const mixer = new THREE.AnimationMixer(model);
  const action = (name: string): THREE.AnimationAction | undefined => {
    const clip = thug.clips.get(name);
    if (!clip) return undefined;
    const a = mixer.clipAction(clip);
    if (OVERLAYS.includes(name)) {
      a.blendMode = THREE.AdditiveAnimationBlendMode;
      a.setLoop(THREE.LoopOnce, 1);
      if (name === 'relaxed') a.clampWhenFinished = true; // a hold: its weight blends it in and out
    } else if (name === 'death' || name === fallClip) {
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
    } else {
      a.setLoop(THREE.LoopRepeat, Infinity);
    }
    return a;
  };
  const base = new Map<string, THREE.AnimationAction | undefined>();
  const baseAction = (s: string) => {
    if (!base.has(s)) base.set(s, action(s));
    return base.get(s);
  };
  const overlay = (name: string) => () => {
    const a = action(name);
    a?.reset().play();
  };

  // Gun away (arms hanging) or out (spec 0024). Gunmen start with it out until the game says otherwise.
  // Hand-rigged models blend a `relaxed` overlay in; Mixamo ones have whole relaxed clips (idle_relaxed,
  // walk_relaxed) that stand in for their armed twins.
  const relaxed = action('relaxed');
  relaxed?.setEffectiveWeight(0).play();
  const calmClips = thug.clips.has('idle_relaxed');
  const gun = model.getObjectByName('gun');
  let relaxedTarget = 0;
  let calm = false;
  let calmFor = 0;
  h.setArmed = relaxed
    ? (armed: boolean) => {
        relaxedTarget = armed ? 0 : 1;
        // Out of sight as soon as he puts it away; back in his hand as he starts to draw.
        if (gun && armed) gun.visible = true;
      }
    : calmClips
      ? (armed: boolean) => {
          calm = !armed;
          calmFor = 0;
          if (gun && armed) gun.visible = true;
        }
      : undefined;

  /** A takedown's fall (spec 0040), played for his death after a wait (standing) so the blow lands with it. */
  let fallClip: string | undefined;
  let fallWait = 0;
  let fallRate = 1;
  h.fall = (clip: string, wait: number, rate = 1) => {
    if (!thug.clips.has(clip)) return; // an older build: the plain death
    fallClip = clip;
    fallWait = wait;
    fallRate = rate;
    // The fall carries him past the sphere he's culled by (up to 4 m): the body is drawn wherever it lands.
    model.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false;
    });
  };

  let current: THREE.AnimationAction | undefined;
  /** Time the mixer skipped while far off or out of view (spec 0035 #4): run on the next frame it animates. */
  let pending = 0;
  let state: MotionState | undefined;
  let playingCalm = false;
  const strideOf = (clip: string, s: 'walk' | 'run') => thug.strides[clip] ?? thug.stride[s];
  h.animate = (dt: number, motion: Motion) => {
    let m = motion;
    if (m.state === 'death' && fallClip) {
      fallWait -= dt;
      m = { state: fallWait > 0 ? 'idle' : (fallClip as MotionState), speed: 0, rate: fallRate };
    }
    if (relaxed && relaxed.weight !== relaxedTarget) {
      const step = dt / DRAW_TIME;
      relaxed.setEffectiveWeight(relaxedTarget > relaxed.weight ? Math.min(1, relaxed.weight + step) : Math.max(0, relaxed.weight - step));
      if (gun && relaxed.weight > 0.5) gun.visible = false;
    }
    if (calm) {
      calmFor += dt;
      if (gun && calmFor > DRAW_TIME / 2) gun.visible = false;
    }
    if (m.state !== state || calm !== playingCalm) {
      const relaxedClip = calm && m.state !== 'death' ? baseAction(`${m.state}_relaxed` as MotionState) : undefined;
      const next = relaxedClip ?? baseAction(m.state) ?? baseAction('idle');
      if (next && next !== current) {
        const gaits: MotionState[] = ['walk', 'run'];
        const phase = current && state && gaits.includes(state) && gaits.includes(m.state) ? current.time / current.getClip().duration : 0;
        next.reset();
        next.time = phase * next.getClip().duration;
        next.fadeIn(m.state !== state ? FADE : DRAW_TIME).play();
        current?.fadeOut(m.state !== state ? FADE : DRAW_TIME);
        current = next;
      }
      state = m.state;
      playingCalm = calm;
    }
    if (current && (m.state === 'walk' || m.state === 'run')) {
      current.timeScale = m.speed / (strideOf(current.getClip().name, m.state) / current.getClip().duration);
    } else if (current) {
      current.timeScale = m.rate ?? 1;
    }
    pending += dt;
    if (!characterView.animates(model, model.id) && motion.state !== 'death') return;
    mixer.update(pending);
    pending = 0;
  };
  h.attack = overlay(thug.clips.has('punch') ? 'punch' : 'shoot');
  h.flinch = overlay('hit');

  const baseDispose = h.dispose;
  h.dispose = () => {
    h.materials = baseMaterials;
    baseDispose();
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    for (const m of materials) m.dispose(); // textures and geometry belong to the library
  };
}

/** Gait for a ground speed (m/s). */
export function thugGait(speed: number): MotionState {
  if (speed < 0.15) return 'idle';
  return speed > RUN_FROM ? 'run' : 'walk';
}
