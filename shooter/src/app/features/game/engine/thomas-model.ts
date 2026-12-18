import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { Humanoid, Motion, MotionState } from './humanoid';
import type { Grip } from './weapon';

/** Built by tools/blender/thomas_rigged.py (pnpm model:thomas). */
export const THOMAS_MODEL_URL = 'models/thomas_rigged.glb';

/** Metres covered by one cycle of each gait clip; sets playback speed. The model carries its own (the rig's
 * `strides` extra, written by thomas_rigged.py, keyed by clip name); these are the fallback. */
export const STRIDE: Record<string, number> = { walk: 1.269, run: 2.127, crouch_walk: 1.0, strafe_r: 0.844, strafe_l: 0.844, climb: 0.583 };
const LOOPS: readonly MotionState[] = [
  'idle', 'walk', 'run', 'crouch', 'crouch_walk', 'strafe_l', 'strafe_r', 'crouch_strafe_l', 'crouch_strafe_r', 'climb',
];
const isStrafe = (s: MotionState) => s.includes('strafe');
/** Each gun's own firing clip (spec 0031, Mixamo), by weapon id; others use the hand-keyed `shoot`. */
const SHOT: Record<string, string> = { pistol: 'shoot_pistol', silenced: 'shoot_pistol', thompson: 'shoot_auto', shotgun: 'shoot_shotgun' };
/** Sidesteps play at most this fast (times their authored pace): beyond it the feet slide rather than blur. */
const STRAFE_MAX_RATE = 3.3;
/** Sidesteps start at the top of their cycle: feet apart, then the trailing foot comes in first (spec 0030). */
const STRAFE_START = 0;
const GAITS: readonly MotionState[] = ['walk', 'run', 'crouch_walk'];
/** Bare-handed versions of some loops, arms included (spec 0024): `<state>_free`, played instead when no gun is out. */
const FREE = '_free';
/** Pistol versions (spec 0031): `<state>_pistol`, the body only; the pistol hold still sets the arms. */
const PISTOL = '_pistol';
/** Moving backwards (spec 0031): `<state>_back[_grip]`, played forward; without one the gait plays in reverse. */
const BACK = '_back';
/** A clip name without its variant suffixes: the motion state. */
const stateOf = (clip: string) => clip.replace(/_(back|pistol|free)/g, '');
const FADE = 0.2;
/** Seconds to move the arms between the long-gun and pistol holds. */
const GRIP_BLEND = 0.25;
/** Clips authored as poses over the rest pose (or, the shots, over their first frame) and played additively. */
const isAdditive = (n: string) => n === 'pistol' || n === 'unarmed' || n.startsWith('shoot');
/** A punch's weight against the clip under it (blends are weighted averages): it all but replaces it (spec 0031). */
const PUNCH_WEIGHT = 20;
/** Seconds a punch takes to blend in and back out. */
const PUNCH_IN = 0.05;
const PUNCH_OUT = 0.05;
/** Punches play this many times their exported pace (the user's call). */
const PUNCH_RATE = 2;
/** Seconds to swing the gun to point straight ahead as a dive starts (and back after). */
const DIVE_GUN_BLEND = 0.15;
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
  // Two bodies on one skeleton (thomas_rigged.py): "Thomas" in the trench coat, "ThomasShirt" in shirt sleeves.
  const coatBody = model.getObjectByName('Thomas');
  const shirtBody = model.getObjectByName('ThomasShirt');
  if (coatBody && shirtBody) {
    h.setCoat = (on: boolean) => {
      h.coat = on;
      coatBody.visible = on;
      shirtBody.visible = !on;
    };
    h.setCoat(h.coat ?? true);
  }
  const muzzle = model.getObjectByName('muzzle');
  const gunMount = model.getObjectByName('gun_mount');

  // Hide the whole primitive Thomas (body and the hip-pivot legs, which hang off the root).
  for (const child of h.root.children) child.visible = false;
  h.root.add(model);
  h.sway = undefined;
  if (muzzle) h.muzzle = muzzle;
  if (gunMount) h.gunMount = gunMount;
  const pistolMount = model.getObjectByName('gun_mount_pistol');
  if (pistolMount) h.pistolMount = pistolMount;

  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const clip of gltf.animations) {
    if (isAdditive(clip.name)) {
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
    if (clip.name.startsWith('punch')) {
      // The whole body, as exported from Mixamo.
      const a = mixer.clipAction(clip);
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
      actions.set(clip.name, a);
      continue;
    }
    const a = mixer.clipAction(clip);
    if (LOOPS.includes(stateOf(clip.name) as MotionState)) a.setLoop(THREE.LoopRepeat, Infinity);
    else {
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
    }
    actions.set(clip.name, a);
  }

  // In the dives the hand turns every which way: the gun is pointed straight ahead (where he faces, which is where he
  // aims) instead of following the hand (spec 0031).
  const mounts = [gunMount, model.getObjectByName('gun_mount_pistol')]
    .filter((o): o is THREE.Object3D => !!o)
    .map((o) => ({ o, rest: o.quaternion.clone() }));
  let gunAhead = 0;
  const qParent = new THREE.Quaternion();
  const qAhead = new THREE.Quaternion();

  let strides: Record<string, number> = STRIDE;
  model.traverse((o) => {
    const raw: unknown = o.userData['strides'];
    if (typeof raw === 'string') strides = { ...STRIDE, ...(JSON.parse(raw) as Record<string, number>) };
  });

  // The pistol hold and the bare-handed hang, each blended toward its target weight.
  const holds = HOLDS.map((n) => ({ name: n, action: actions.get(n), target: 0 }));
  let current: THREE.AnimationAction | undefined;
  let state: MotionState | undefined;
  let clipName = '';
  /** The punch being thrown, if any: its weight is ramped in and out by hand (see PUNCH_WEIGHT). */
  let punching: THREE.AnimationAction | undefined;
  let grip: Grip = 'long';
  /** The clip for a state: its backward version when backing up, then its grip's version, else the plain one. */
  const clipFor = (s: MotionState, back: boolean) => {
    const g = grip === 'none' ? FREE : grip === 'pistol' ? PISTOL : '';
    const bases = back && actions.has(s + BACK) ? [s + BACK] : [s];
    for (const b of bases) if (g && actions.has(b + g)) return b + g;
    return bases[0];
  };
  h.animate = (dt: number, m: Motion) => {
    const want = clipFor(m.state, m.speed < 0);
    if (want !== clipName) {
      const next = actions.get(want) ?? actions.get('idle');
      if (next && next !== current) {
        const strafe = isStrafe(m.state);
        // Sidesteps cut in quickly: a slow blend drags the planted foot along with the body.
        const fade = m.state.startsWith('dive') || strafe ? 0.08 : FADE;
        // Walk <-> run <-> crouch walk keep the step phase, so feet don't skip.
        const phase = current && state && GAITS.includes(state) && GAITS.includes(m.state) ? current.time / current.getClip().duration : 0;
        next.reset();
        next.time = (strafe ? STRAFE_START : phase) * next.getClip().duration;
        next.fadeIn(fade).play();
        current?.fadeOut(fade);
        current = next;
      }
      state = m.state;
      clipName = want;
    }
    // The bare-handed hang only where there is no clip with its own free arms.
    const unarmed = holds.find((x) => x.name === 'unarmed');
    if (unarmed) unarmed.target = grip === 'none' && !clipName.endsWith(FREE) ? 1 : 0;
    const stride = strides[clipName] ?? strides[m.state];
    if (current && stride) {
      // A backward clip plays forward; a forward one plays in reverse when backing up.
      const speed = clipName.includes(BACK) ? Math.abs(m.speed) : m.speed;
      current.timeScale = speed / (stride / current.getClip().duration);
      if (isStrafe(m.state)) current.timeScale = Math.min(current.timeScale, STRAFE_MAX_RATE);
    }
    else if (current) current.timeScale = m.rate ?? 1;
    // On a ladder both hands are on the rungs, and a takedown (spec 0040) needs them both: no arm holds, gun away.
    const climbing = m.state === 'climb' || m.state.startsWith('takedown');
    for (const { o } of mounts) o.visible = !climbing;
    for (const { action: hold, target: held } of holds) {
      const target = climbing ? 0 : held;
      if (!hold || hold.weight === target) continue;
      const step = dt / GRIP_BLEND;
      hold.setEffectiveWeight(target > hold.weight ? Math.min(target, hold.weight + step) : Math.max(target, hold.weight - step));
    }
    if (punching) {
      const d = punching.getClip().duration;
      // In and out in seconds of play: the clip's time runs at PUNCH_RATE.
      const w = Math.min(punching.time / (PUNCH_IN * PUNCH_RATE), (d - punching.time) / (PUNCH_OUT * PUNCH_RATE), 1);
      if (w <= 0 && punching.time > 0) {
        punching.stop();
        punching = undefined;
      } else punching.setEffectiveWeight(Math.max(w, 0) * PUNCH_WEIGHT);
    }
    mixer.update(dt);
    const diving = m.state.startsWith('dive');
    gunAhead = diving ? Math.min(1, gunAhead + dt / DIVE_GUN_BLEND) : Math.max(0, gunAhead - dt / DIVE_GUN_BLEND);
    if (gunAhead > 0) {
      model.updateWorldMatrix(true, true);
      model.getWorldQuaternion(qAhead);
      for (const { o, rest } of mounts) {
        o.parent?.getWorldQuaternion(qParent);
        o.quaternion.slerpQuaternions(rest, qParent.invert().multiply(qAhead), gunAhead);
      }
    } else for (const { o, rest } of mounts) o.quaternion.copy(rest);
  };
  h.clipName = () => clipName;
  h.recoil = (weapon?: string) => (actions.get(SHOT[weapon ?? ''] ?? '') ?? actions.get('shoot'))?.reset().play();
  h.setGrip = (g: Grip) => {
    grip = g;
    h.grip = g;
    for (const hold of holds) if (hold.name === 'pistol') hold.target = g === 'pistol' ? 1 : 0;
  };
  // Bare hands: a right cross (spec 0023).
  let left = false; // alternates right and left
  h.attack = () => {
    left = !left && actions.has('punch_l');
    const a = actions.get(left ? 'punch_l' : 'punch');
    if (!a) return;
    punching?.stop();
    punching = a;
    a.reset().setEffectiveWeight(0).play();
    a.timeScale = PUNCH_RATE;
  };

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
