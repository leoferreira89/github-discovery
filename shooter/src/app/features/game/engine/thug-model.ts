import * as THREE from 'three';
import { footIk } from './foot-ik';
import { lookTwist } from './look-twist';
import { hitReact } from './hit-react';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { BODY_FAR, characterView, cullSkinned } from './character-lod';
import { farModels, loadLods, lodName } from './index-lod';
import { dressCharacter, forgetWet, wetAt } from './character-look';
import { Humanoid, Motion, MotionState } from './humanoid';
import { EnemyKind } from './waves';

/** One rigged thug (built by tools/blender/thug_rigged.py, `pnpm model:thugs`) and the enemy kind it plays. */
export interface ThugSpec {
  name: string;
  kind: EnemyKind;
  url: string;
  /** Rigged facing +z, the wrong way round (the game's front is −z): turned about on load, clips and all. */
  turned?: boolean;
}

export const THUGS: readonly ThugSpec[] = [
  { name: 'bruiser', kind: 'grunt', url: 'models/thug_bruiser.glb' },
  { name: 'dockrat', kind: 'grunt', url: 'models/thug_dockrat.glb' },
  { name: 'torpedo', kind: 'gunner', url: 'models/thug_torpedo.glb' },
  { name: 'undertaker', kind: 'gunner', url: 'models/thug_undertaker.glb' },
];

/** The police (2026-12-20): a 1946 patrolman, cap, overcoat and holstered gun all in the mesh, on the dockrat's
 * Mixamo skeleton (tools/blender/patrolman_rig.py). Not in THUGS: `pick` never puts him among the Eye's men. */
// His rig faces backwards (his toes point +z, the dockrat's −z), so he walked backwards (the user, 2026-12-21).
export const POLICE: readonly ThugSpec[] = [{ name: 'patrolman', kind: 'grunt', url: 'models/police_patrolman.glb', turned: true }];

/** Above this ground speed (m/s) a thug runs rather than walks. */
export const RUN_FROM = 2.2;
/** Fallback metres per gait cycle when the file carries none (the rig stores its own as extras). */
const DEFAULT_STRIDE: Record<'walk' | 'run', number> = { walk: 1.24, run: 3.0 };
/** One-shots layered over whatever the body is doing, as rotation deltas from the rest pose. */
const OVERLAYS = ['punch', 'shoot', 'hit', 'relaxed'];
/** Mixamo rigs: the overlays leave the legs and hips to the gait underneath (a recoil must not stop his walk). */
/** The legs below the hips: what steps when he turns on the spot. */
const TURN_LEGS = /^mixamorig\w*?(UpLeg|Leg|Foot|ToeBase|Toe_End)\.quaternion$/;
/** How hard the turning steps are laid over his standing legs (1: half and half, so they stay small steps), and how fast they come and go. */
const TURN_STEP = { weight: 1, fade: 0.18, rate: 1.25 } as const;
const LOWER_BODY = /^mixamorig\w*?(Hips|UpLeg|Leg|Foot|ToeBase|Toe_End)\./;
/** Seconds to draw the gun, or put it away. */
const DRAW_TIME = 0.35;
/** Travelling loops: each has a `legs:` twin (hips and legs only) for a gunman who keeps his aim while he moves. */
const GAITS = ['walk', 'run', 'strafe_l', 'strafe_r', 'walk_back'];
/** The gait plays between these rates of its clip: past them his feet slide a little rather than blur or crawl. */
const GAIT_RATE = { min: 0.55, max: 1.7 } as const;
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
          .then((gltf) => {
            if (s.turned) gltf.scene.rotation.y += Math.PI;
            this.add(s.name, gltf);
            return loadLods(gltf.scene, lodName(s.url));
          })
          .catch((err: unknown) => console.warn(`Thug model ${s.name} failed to load; that variant stays primitive.`, err)),
      ),
    ).then(() => {
      draco.dispose();
      ktx2.dispose();
      this.lendRuns(specs);
    });
  }

  /**
   * A gunman's run carries his gun; with it shot out of his hand (spec 0051) he needs a run with empty hands. The
   * fist-fighters have one, on the same skeleton (Mixamo's), so he borrows it: the same turns of every bone, and the
   * hips' travel scaled to his own height.
   */
  private lendRuns(specs: readonly ThugSpec[]): void {
    const donor = specs.map((s) => (s.kind === 'grunt' ? this.ready.get(s.name) : undefined)).find((p) => p?.clips.has('run') && !p.clips.has('shoot'));
    const lent = donor?.clips.get('run');
    if (!donor || !lent) return;
    const HIPS = /Hips\.position$/;
    // How high his hips ride: the largest part of their first key (the rigs stand along their own z, in centimetres).
    const hipsY = (c: THREE.AnimationClip) => {
      const v = c.tracks.find((t) => HIPS.test(t.name))?.values;
      return v ? Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])) : 0;
    };
    // Only to this load's own men: another set (the police) loading alongside lends nothing to the thugs.
    for (const p of specs.map((s) => this.ready.get(s.name))) {
      if (!p) continue;
      const own = p.clips.get('run');
      if (!own || !p.clips.has('shoot') || p.clips.has('run_unarmed')) continue;
      const bones = new Set(own.tracks.map((t) => t.name));
      const a = hipsY(lent);
      const b = hipsY(own);
      const scale = a && b ? b / a : 1;
      const tracks = lent.tracks
        // Every bone's turn, and the hips' travel; the other bones keep their own lengths.
        .filter((t) => bones.has(t.name) && (t.name.endsWith('.quaternion') || HIPS.test(t.name)))
        .map((t) => {
          const c = t.clone();
          if (HIPS.test(t.name)) for (let i = 0; i < c.values.length; i++) c.values[i] *= scale;
          return c;
        });
      p.clips.set('run_unarmed', new THREE.AnimationClip('run_unarmed', lent.duration, tracks));
      p.strides['run_unarmed'] = (donor.strides['run'] ?? donor.stride.run) * scale;
    }
  }

  /** Registers a loaded model (also used by tests). */
  add(name: string, gltf: GLTF): void {
    this.ready.set(name, prepare(gltf));
  }

  /** One model by its name (a ThugSpec's), once it has loaded. */
  named(name: string): Prepared | undefined {
    return this.ready.get(name);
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
  // A gunman (he has a `shoot`) aiming on the move: his legs from the gait, everything above the hips from the idle,
  // which is his aiming stance. Without this the walk and the run carry the gun across his chest, pointing left.
  const idle = clips.get('idle');
  if (idle && clips.has('shoot')) {
    clips.set('aim', new THREE.AnimationClip('aim', idle.duration, idle.tracks.filter((t) => !LOWER_BODY.test(t.name))));
    for (const g of GAITS) {
      const c = clips.get(g);
      if (c) clips.set(`legs:${g}`, new THREE.AnimationClip(`legs:${g}`, c.duration, c.tracks.filter((t) => LOWER_BODY.test(t.name))));
    }
  }
  // Stepping round on the spot (Motion.turn): the walk's legs alone (not the hips, which would carry his chest with
  // them), under whatever the rest of him is doing. The walk, not the sidesteps: those are crouched, and he would dip.
  const steps = clips.get('walk_relaxed') ?? clips.get('walk');
  if (steps) clips.set('turn', new THREE.AnimationClip('turn', steps.duration, steps.tracks.filter((t) => TURN_LEGS.test(t.name))));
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
  // Skin, cloth, rain, eyes (spec 0056 C1–C4), on his own copies of the materials.
  const wet = wetAt(h.root);
  dressCharacter(model, wet);
  for (const child of h.root.children) child.visible = false;
  h.root.add(model);
  cullSkinned(model);
  farModels.add(model, BODY_FAR);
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
  h.gun = gun;
  let gunGone = false;
  h.dropGun = () => {
    gunGone = true;
    if (gun) gun.visible = false;
  };
  h.takeGun = () => {
    gunGone = false;
    if (gun) gun.visible = true;
  };
  let relaxedTarget = 0;
  let calm = false;
  let calmFor = 0;
  h.setArmed = relaxed
    ? (armed: boolean) => {
        relaxedTarget = armed ? 0 : 1;
        // Out of sight as soon as he puts it away; back in his hand as he starts to draw.
        if (gun && armed && !gunGone) gun.visible = true;
      }
    : calmClips
      ? (armed: boolean) => {
          calm = !armed;
          calmFor = 0;
          if (gun && armed && !gunGone) gun.visible = true;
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

  // Gun up on his man: the aim holds his arms, chest and head; the gait under it is its legs-only twin.
  const aim = action('aim');
  aim?.setEffectiveWeight(0).play();
  let aiming = false;
  let playingAim = false;
  if (aim) h.setAiming = (on: boolean) => (aiming = on);

  // His feet stepping round on the spot, laid over the legs of whatever stance he stands in.
  const turnSteps = action('turn');
  let turnWeight = 0;
  const stepRound = (dt: number, turn: number): void => {
    if (!turnSteps) return;
    const was = turnWeight;
    turnWeight = turn ? Math.min(1, was + dt / TURN_STEP.fade) : Math.max(0, was - dt / TURN_STEP.fade);
    if (turnWeight > 0 && was <= 0) turnSteps.reset().play();
    if (turnWeight <= 0 && was > 0) turnSteps.stop();
    else if (turnWeight > 0) {
      turnSteps.timeScale = TURN_STEP.rate;
      turnSteps.setEffectiveWeight(turnWeight * TURN_STEP.weight);
    }
  };

  const plant = footIk(model);
  const react = hitReact(model);
  const look = lookTwist(model);
  h.struck = (point, dir, force) => react?.strike(point, dir, force);
  let limp = false;
  h.figure = model;
  h.goLimp = () => {
    limp = true;
    mixer.stopAllAction();
    // He may land outside the sphere he's culled by.
    model.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false;
    });
  };

  let current: THREE.AnimationAction | undefined;
  // The gaits as one blend (2026-12-19): each clip weighted by how much of his movement is its direction, all on one
  // stride phase so the feet fall together. `locoFade` brings the whole blend in and out against the other states.
  const canBlend = GAITS.every((g) => thug.clips.has(g));
  const loco = new Map<string, { action: THREE.AnimationAction; weight: number; on: boolean }>();
  const locoTargets: Record<string, number> = { walk: 1, run: 0, strafe_l: 0, strafe_r: 0, walk_back: 0 };
  let locoFade = 0;
  let runningNow = false;
  let locoPhase = 0;
  let locoLegs = false;
  let inLoco = false;
  const locoAction = (key: string) => {
    let l = loco.get(key);
    if (!l) {
      const a = action(key);
      if (!a) return undefined;
      a.timeScale = 0; // its time is set from the shared phase
      l = { action: a, weight: 0, on: false };
      loco.set(key, l);
    }
    return l;
  };
  const blendGaits = (dt: number, blending: boolean, m: Motion, legsOnly: boolean): void => {
    const step = dt / FADE;
    locoFade = blending ? Math.min(1, locoFade + step) : Math.max(0, locoFade - step);
    if (blending && m.move) {
      const { ahead, right } = m.move;
      const l = Math.hypot(ahead, right) || 1;
      const f = Math.max(0, ahead / l);
      const b = Math.max(0, -ahead / l);
      const r = Math.max(0, right / l);
      const lf = Math.max(0, -right / l);
      const sum = f + b + r + lf || 1;
      // Walk or run, decided with a margin (2026-12-20, "still shaking when running"): the two clips' footfalls don't
      // line up on the shared phase, so a man held between them (a search at 2.4 m/s sat in the old blend band, and his
      // speed jitters frame to frame) had his legs pulled two ways. Now he is one or the other; the switch fades.
      // (The man's own gait decides, with its margin: enemy.ts.)
      if (m.state === 'run') runningNow = true;
      else if (m.state === 'walk') runningNow = false;
      const running = runningNow ? 1 : 0;
      locoTargets['walk'] = (f / sum) * (1 - running);
      locoTargets['run'] = (f / sum) * running;
      locoTargets['walk_back'] = b / sum;
      locoTargets['strafe_r'] = r / sum;
      locoTargets['strafe_l'] = lf / sum;
      locoLegs = legsOnly && thug.clips.has('legs:walk');
    }
    if (locoFade <= 0 && !blending) {
      for (const l of loco.values()) {
        if (l.on) l.action.stop();
        l.on = false;
        l.weight = 0;
      }
      return;
    }
    const k = 1 - Math.exp(-9 * dt);
    let cycles = 0;
    for (const g of GAITS) {
      for (const legs of [false, true]) {
        if (legs && !thug.clips.has('legs:walk')) continue;
        const want = legs === locoLegs ? locoTargets[g] : 0;
        if (want <= 0 && !loco.has((legs ? 'legs:' : '') + g)) continue;
        const l = locoAction((legs ? 'legs:' : '') + g);
        if (!l) continue;
        l.weight += (want - l.weight) * k;
        const w = l.weight * locoFade;
        const dur = l.action.getClip().duration;
        if (w > 0.002) {
          if (!l.on) l.action.reset().play();
          l.on = true;
          l.action.timeScale = 0;
          l.action.setEffectiveWeight(w);
          l.action.time = locoPhase * dur;
          cycles += (l.weight * THREE.MathUtils.clamp(Math.abs(m.speed) / (strideOf(g) / dur), GAIT_RATE.min, GAIT_RATE.max)) / dur;
        } else if (l.on) {
          l.action.stop();
          l.on = false;
        }
      }
    }
    if (blending) locoPhase = (locoPhase + cycles * dt) % 1;
  };
  /** Time the mixer skipped while far off or out of view (spec 0035 #4): run on the next frame it animates. */
  let pending = 0;
  let state: MotionState | undefined;
  let playingCalm = false;
  const strideOf = (clip: string): number => {
    const name = clip.replace('legs:', '');
    return thug.strides[name] ?? thug.stride[name === 'run' ? 'run' : 'walk'];
  };
  h.animate = (dt: number, motion: Motion) => {
    if (limp) return;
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
    // A sidestep or a back step this build doesn't have (an older file): the plain walk or run.
    if (GAITS.includes(m.state) && !thug.clips.has(m.state)) m = { ...m, state: m.speed > RUN_FROM ? 'run' : 'walk' };
    // His gun shot away (spec 0051): empty hands, as a calm man's, and a run with his arms pumping.
    const unarmed = gunGone && thug.clips.has('shoot');
    const loose = calm || unarmed;
    const aimNow = aiming && !loose && m.state !== 'death' && !fallClip;
    stepRound(dt, m.state === 'idle' && !fallClip ? (m.turn ?? 0) : 0);
    if (aim && aimNow !== playingAim) {
      if (aimNow) aim.reset().setEffectiveWeight(1).fadeIn(FADE).play();
      else aim.fadeOut(FADE);
    }
    const blending = canBlend && !!m.move && !loose && GAITS.includes(m.state);
    if (blending !== inLoco) {
      inLoco = blending;
      if (blending) {
        current?.fadeOut(FADE);
        current = undefined;
        state = undefined;
      }
    }
    blendGaits(dt, blending, m, aimNow);
    if (blending) playingAim = aimNow;
    else if (m.state !== state || loose !== playingCalm || aimNow !== playingAim) {
      const relaxedClip = loose && m.state !== 'death' ? baseAction(m.state === 'run' ? 'run_unarmed' : `${m.state}_relaxed`) : undefined;
      const legs = aimNow ? baseAction(`legs:${m.state}`) : undefined;
      const next = relaxedClip ?? legs ?? baseAction(m.state) ?? baseAction('idle');
      if (next && next !== current) {
        const gaits = GAITS as string[];
        const phase = current && state && gaits.includes(state) && gaits.includes(m.state) ? current.time / current.getClip().duration : 0;
        next.reset();
        next.time = phase * next.getClip().duration;
        next.setEffectiveWeight(1).fadeIn(m.state !== state ? FADE : DRAW_TIME).play();
        current?.fadeOut(m.state !== state ? FADE : DRAW_TIME);
        current = next;
      }
      state = m.state;
      playingCalm = loose;
      playingAim = aimNow;
    }
    if (blending) {
      // (the blend keeps its own time)
    } else if (current && GAITS.includes(m.state)) {
      const rate = Math.abs(m.speed) / (strideOf(current.getClip().name) / current.getClip().duration);
      current.timeScale = THREE.MathUtils.clamp(rate, GAIT_RATE.min, GAIT_RATE.max);
    } else if (current) {
      current.timeScale = m.rate ?? 1;
    }
    pending += dt;
    if (!characterView.animates(model, model.id) && motion.state !== 'death') return;
    mixer.update(pending);
    if (plant && h.floorAt && motion.state !== 'death') plant(pending, h.root.position.y, h.floorAt);
    if (motion.state !== 'death') look?.apply(motion.twist ?? 0);
    if (motion.state !== 'death') react?.update(pending);
    pending = 0;
  };
  h.attack = overlay(thug.clips.has('punch') ? 'punch' : 'shoot');
  h.flinch = overlay('hit');

  const baseDispose = h.dispose;
  h.dispose = () => {
    h.materials = baseMaterials;
    farModels.remove(model);
    baseDispose();
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    for (const m of materials) m.dispose(); // textures and geometry belong to the library
    forgetWet(wet);
  };
}

/** Gait for a ground speed (m/s). */
export function thugGait(speed: number): MotionState {
  if (speed < 0.15) return 'idle';
  return speed > RUN_FROM ? 'run' : 'walk';
}
