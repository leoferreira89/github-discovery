import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { Humanoid, Motion, MotionState } from './humanoid';
import type { Grip } from './weapon';

/** Built by tools/blender/thomas_rigged.py (pnpm model:thomas). */
export const THOMAS_MODEL_URL = 'models/thomas_rigged.glb';

/** Metres covered by one cycle of each gait clip (printed by thomas_rigged.py as STRIDE); sets playback speed. */
export const STRIDE: Partial<Record<MotionState, number>> = { walk: 1.269, run: 2.127, crouch_walk: 1.0 };
const LOOPS: readonly MotionState[] = ['idle', 'walk', 'run', 'crouch', 'crouch_walk'];
const GAITS: readonly MotionState[] = ['walk', 'run', 'crouch_walk'];
/** Bare-handed versions of some loops, arms included (spec 0024): `<state>_free`, played instead when no gun is out. */
const FREE = '_free';
const FADE = 0.2;
/** Seconds to move the arms between the long-gun and pistol holds. */
const GRIP_BLEND = 0.25;
/** Clips authored as poses over the rest pose (or, the punch, over its first frame) and played additively. */
const ADDITIVE = ['shoot', 'pistol', 'unarmed', 'punch'];
/** Of those, the arm holds: blended in and out by weight. */
const HOLDS = ['pistol', 'unarmed'];

/**
 * Swaps the primitive Thomas for the rigged, animated Blender model once it has loaded. The primitive body stays as
 * the fallback (and until the file arrives).
 */
export function loadThomasModel(h: Humanoid, renderer: THREE.WebGLRenderer, url = THOMAS_MODEL_URL): Promise<void> {
  const draco = new DRACOLoader().setDecoderPath('draco/');
  const ktx2 = new KTX2Loader().setTranscoderPath('basis/').detectSupport(renderer);
  const loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2);
  let disposed = false;
  const baseDispose = h.dispose;
  h.dispose = () => {
    disposed = true;
    baseDispose();
  };
  return loader
    .loadAsync(url)
    .then((gltf) => {
      if (!disposed) attachThomasModel(h, gltf);
    })
    .catch((err: unknown) => console.warn('Thomas model failed to load; keeping the primitive model.', err))
    .finally(() => {
      draco.dispose();
      ktx2.dispose();
    });
}

export function attachThomasModel(h: Humanoid, gltf: GLTF): void {
  const model = gltf.scene;
  const meshes: THREE.Mesh[] = [];
  model.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false; // skinned bounds don't follow the bones
      meshes.push(o);
    }
  });
  const muzzle = model.getObjectByName('muzzle');
  const gunMount = model.getObjectByName('gun_mount');

  // Hide the whole primitive Thomas (body and the hip-pivot legs, which hang off the root).
  for (const child of h.root.children) child.visible = false;
  h.root.add(model);
  h.sway = undefined;
  if (muzzle) h.muzzle = muzzle;
  if (gunMount) h.gunMount = gunMount;

  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const clip of gltf.animations) {
    if (ADDITIVE.includes(clip.name)) {
      // Recoil and the pistol hold are authored from the rest pose: make them deltas (rotations only) that land on top
      // of any clip. Work on copies: clips can share keyframe arrays (the exporter dedupes identical data), and this
      // rewrites them.
      const recoil = new THREE.AnimationClip(
        clip.name,
        clip.duration,
        clip.tracks.filter((t) => t.name.endsWith('.quaternion')).map((t) => t.clone()),
      );
      THREE.AnimationUtils.makeClipAdditive(recoil);
      const a = mixer.clipAction(recoil);
      a.blendMode = THREE.AdditiveAnimationBlendMode;
      a.setLoop(THREE.LoopOnce, 1);
      if (HOLDS.includes(clip.name)) {
        a.clampWhenFinished = true; // holds the pose; its weight blends it in and out
        a.setEffectiveWeight(0).play();
      }
      actions.set(clip.name, a);
      continue;
    }
    const a = mixer.clipAction(clip);
    if (LOOPS.includes(clip.name.replace(FREE, '') as MotionState)) a.setLoop(THREE.LoopRepeat, Infinity);
    else {
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
    }
    actions.set(clip.name, a);
  }

  // The pistol hold and the bare-handed hang, each blended toward its target weight.
  const holds = HOLDS.map((n) => ({ name: n, action: actions.get(n), target: 0 }));
  let current: THREE.AnimationAction | undefined;
  let state: MotionState | undefined;
  let clipName = '';
  let grip: Grip = 'long';
  const clipFor = (s: MotionState) => (grip === 'none' && actions.has(s + FREE) ? s + FREE : s);
  h.animate = (dt: number, m: Motion) => {
    const want = clipFor(m.state);
    if (want !== clipName) {
      const next = actions.get(want) ?? actions.get('idle');
      if (next && next !== current) {
        const fade = m.state === 'dive' ? 0.08 : FADE;
        // Walk <-> run <-> crouch walk keep the step phase, so feet don't skip.
        const phase = current && state && GAITS.includes(state) && GAITS.includes(m.state) ? current.time / current.getClip().duration : 0;
        next.reset();
        next.time = phase * next.getClip().duration;
        next.fadeIn(fade).play();
        current?.fadeOut(fade);
        current = next;
      }
      state = m.state;
      clipName = want;
    }
    // The bare-handed hang only where there is no clip with its own free arms.
    const unarmed = holds.find((x) => x.name === 'unarmed');
    if (unarmed) unarmed.target = grip === 'none' && !actions.has(m.state + FREE) ? 1 : 0;
    const stride = STRIDE[m.state];
    if (current && stride) current.timeScale = m.speed / (stride / current.getClip().duration);
    else if (current) current.timeScale = 1;
    for (const { action: hold, target } of holds) {
      if (!hold || hold.weight === target) continue;
      const step = dt / GRIP_BLEND;
      hold.setEffectiveWeight(target > hold.weight ? Math.min(target, hold.weight + step) : Math.max(target, hold.weight - step));
    }
    mixer.update(dt);
  };
  h.recoil = () => actions.get('shoot')?.reset().play();
  h.setGrip = (g: Grip) => {
    grip = g;
    for (const hold of holds) if (hold.name === 'pistol') hold.target = g === 'pistol' ? 1 : 0;
  };
  // Bare hands: a right cross (spec 0023).
  h.attack = () => actions.get('punch')?.reset().play();

  const baseDispose = h.dispose;
  h.dispose = () => {
    baseDispose();
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
    for (const m of meshes) {
      m.geometry.dispose();
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    }
  };
}
