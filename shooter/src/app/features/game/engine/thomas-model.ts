import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { dressCharacter, wetAt } from './character-look';
import { coatSim } from './coat-sim';
import { turn } from './foot-ik';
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
/**
 * The dive's aim (2026-12-19). His arms come from the standing aim instead of the dive clip (ARMS: the tracks that are
 * an arm's), and his spine turns his chest toward the crosshair; what the spine can't reach (AIM_REACH), his arms and
 * his head make up: diving backwards and aiming behind him, he leans back, tips his head back and points over it.
 */
const ARMS = /(Shoulder|Arm|Hand)[^.]*\.(quaternion|position|scale)$/;
const NO_ARMS = ':body';
/** How far each part goes toward the aim (rad): his spine first, then his arms from the shoulders, and his head. */
const AIM_REACH = { spine: 1.0, arms: 1.35, head: 0.45 };
/** The same when the turn is a bend backwards or forwards instead of a twist: a spine bends far less than it twists, and
 * his arms go up over his head instead. */
const AIM_BEND = { spine: 0.3, arms: 2.5 };
/** On his back the bend depends on which way: aiming down past his feet he sits up into it (curl); aiming back over his
 * head he lies straight (arch), and his arms do it all. */
const AIM_BACK = { curl: 0.6, arch: 0.04 };
const AIM_BLEND = 0.12;
/**
 * A long gun on the move (the user, 2026-12-22: "the player doesn't have an animation for the thompson when fire
 * walking"). The forward walk carries it low across him; every other gait already has it at his shoulder. Aiming or
 * shooting, his back, arms and head come from the standing aim over the walk's legs (UPPER, by a weight that all but
 * replaces the walk's own), and his spine turns so the gun points dead ahead whatever his hips are doing.
 */
const UPPER = /(Spine\d?|Neck|Head|Shoulder|Arm|Hand)[^.]*\.quaternion$/;
const GUN_UP = 'up:idle';
const UP_WEIGHT = 30;
/** Seconds to bring it up and to let it down, and how long it stays up after the last shot. */
const UP_BLEND = 0.12;
const DOWN_BLEND = 0.3;
const UP_HOLD = 0.6;
/** Of those, the arm holds: blended in and out by weight. */
const HOLDS = ['pistol', 'unarmed'];
/** His hands against the model's (the user: "a bit too big, they could decrease 20%"). */
const HAND_SCALE = 0.8;
/** Empty hands: how much of the clips' finger curl is taken off (0 none, 1 dead straight). */
const OPEN_HAND = 0.6;
/** Dragging a body: how far his back bows to it (rad, all told), how far apart his hands are on its collar (m, each side), seconds to bend in or out. */
const DRAG_POSE = { bow: 0.55, hands: 0.11, blend: 0.3 };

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
  // Skin, cloth, rain, eyes (spec 0056 C1–C4): his shader only.
  dressCharacter(model, wetAt(h.root));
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

  // The dives without their arms, and each standing aim's arms alone, to play together (see ARMS).
  for (const clip of gltf.animations) {
    if (clip.name.startsWith('dive')) {
      const body = new THREE.AnimationClip(clip.name + NO_ARMS, clip.duration, clip.tracks.filter((t) => !ARMS.test(t.name)));
      const a = mixer.clipAction(body);
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
      actions.set(body.name, a);
    } else if (clip.name === 'idle' || clip.name === 'idle_pistol') {
      const arms = new THREE.AnimationClip('arms:' + clip.name, clip.duration, clip.tracks.filter((t) => ARMS.test(t.name)));
      const a = mixer.clipAction(arms);
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.setEffectiveWeight(0);
      actions.set(arms.name, a);
    }
    if (clip.name === 'idle') {
      const up = new THREE.AnimationClip(GUN_UP, clip.duration, clip.tracks.filter((t) => UPPER.test(t.name)));
      const a = mixer.clipAction(up);
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.setEffectiveWeight(0);
      actions.set(GUN_UP, a);
    }
  }
  const spine = ['Spine', 'Spine1', 'Spine2'].map((n) => model.getObjectByName(`mixamorig${n}`)).filter((o): o is THREE.Object3D => !!o);
  const chest = spine[spine.length - 1] as THREE.Object3D | undefined;
  // Which way his chest faces, in the chest bone's own frame: from the rest pose, where it faces as his body does.
  const chestAhead = new THREE.Vector3(0, 0, 1);
  if (chest) {
    model.updateWorldMatrix(true, true);
    // Ahead is across his shoulders, turned a quarter (up x right), whichever way the file has him standing.
    const l = model.getObjectByName('mixamorigLeftArm');
    const r = model.getObjectByName('mixamorigRightArm');
    if (l && r) {
      const across = r.getWorldPosition(new THREE.Vector3()).sub(l.getWorldPosition(new THREE.Vector3())).setY(0).normalize();
      chestAhead.crossVectors(new THREE.Vector3(0, 1, 0), across).normalize();
    }
    chestAhead.applyQuaternion(chest.getWorldQuaternion(new THREE.Quaternion()).invert());
  }
  const shoulders = ['LeftShoulder', 'RightShoulder'].map((n) => model.getObjectByName(`mixamorig${n}`)).filter((o): o is THREE.Object3D => !!o);
  const head = model.getObjectByName('mixamorigHead');
  const hips = model.getObjectByName('mixamorigHips');
  const aimBones = [...spine, ...shoulders, ...(head ? [head] : [])].map((bone) => ({
    bone,
    clean: bone.quaternion.clone(),
    wrote: bone.quaternion.clone(),
  }));
  const coat = coatSim(model);

  // His hands (the user, 2026-12-19). A fifth smaller than the model's: the hand bones are scaled, and what he holds
  // scaled back. And empty, they hang open: the clips curl his fingers in at a right angle (made to hold a grip),
  // which reads as an L at the end of his arm, so with no gun out most of that curl is taken off.
  const hands = ['Left', 'Right'].map((s) => model.getObjectByName(`mixamorig${s}Hand`)).filter((b): b is THREE.Object3D => !!b);
  for (const hand of hands) for (const c of hand.children) if (!(c as THREE.Bone).isBone) c.scale.multiplyScalar(1 / HAND_SCALE);
  const fingers = ['Left', 'Right']
    .flatMap((s) => [1, 2, 3].map((i) => model.getObjectByName(`mixamorig${s}HandIndex${i}`)))
    .filter((b): b is THREE.Object3D => !!b)
    .map((bone) => ({ bone, clean: bone.quaternion.clone(), wrote: bone.quaternion.clone() }));
  let openHands = 0;
  const STRAIGHT = new THREE.Quaternion();
  let aimWeight = 0;
  /** The long gun up at his shoulder over the walk: how far (0..1), and seconds it still stays there. */
  let upWeight = 0;
  let upHold = 0;
  const vGun = new THREE.Vector3();
  const vAhead = new THREE.Vector3();
  let armsOn: THREE.AnimationAction | undefined;
  const qChest = new THREE.Quaternion();
  const qTurn = new THREE.Quaternion();
  const qNone = new THREE.Quaternion();
  const qPart = new THREE.Quaternion();
  const vChest = new THREE.Vector3();
  const vAcross = new THREE.Vector3();
  const vTmp = new THREE.Vector3();
  /** Turns his chest (and so his arms and head) onto `aim`, by `weight`. */
  const aimChest = (aim: THREE.Vector3, weight: number): void => {
    if (!chest) return;
    model.updateWorldMatrix(true, true);
    /** The turn still wanted from his chest to the aim (into qTurn), and its angle. */
    const left = (): number => {
      vChest.copy(chestAhead).applyQuaternion(chest.getWorldQuaternion(qChest));
      qTurn.setFromUnitVectors(vChest.normalize(), aim);
      return 2 * Math.acos(Math.min(1, Math.abs(qTurn.w)));
    };
    // How much of the turn is a bend (about the line across his shoulders) and not a twist.
    const whole = left();
    let bend = 0;
    if (shoulders.length === 2 && whole > 1e-3) {
      vAcross.subVectors(shoulders[1].getWorldPosition(vAcross), shoulders[0].getWorldPosition(vTmp)).normalize();
      const s = Math.sqrt(Math.max(1e-9, 1 - qTurn.w * qTurn.w));
      bend = Math.abs((qTurn.x * vAcross.x + qTurn.y * vAcross.y + qTurn.z * vAcross.z) / s);
    }
    // Lying chest up (the backward dive): how much his spine may bend goes by whether the aim is toward his feet.
    let bendReach = AIM_BEND.spine;
    if (vChest.y > 0.5 && hips) {
      vTmp.subVectors(chest.getWorldPosition(vTmp), hips.getWorldPosition(vAcross)).normalize();
      const toFeet = THREE.MathUtils.clamp(0.5 - 0.5 * aim.dot(vTmp) * 1.4, 0, 1);
      const onBack = THREE.MathUtils.clamp((vChest.y - 0.5) / 0.3, 0, 1);
      bendReach = THREE.MathUtils.lerp(bendReach, THREE.MathUtils.lerp(AIM_BACK.arch, AIM_BACK.curl, toFeet), onBack);
    }
    const spineReach = THREE.MathUtils.lerp(AIM_REACH.spine, bendReach, bend);
    const armsReach = THREE.MathUtils.lerp(AIM_REACH.arms, AIM_BEND.arms, bend);
    const each = Math.min(whole, spineReach) / spine.length;
    for (const bone of spine) {
      const angle = left();
      if (angle > 1e-3) turn(bone, qPart.slerpQuaternions(qNone, qTurn, Math.min(1, each / angle) * weight));
    }
    // What is left: his arms swing to it from the shoulders, and his head goes some of the way.
    const rest = left();
    if (rest < 0.02) return;
    qPart.slerpQuaternions(qNone, qTurn, (Math.min(rest, armsReach) / rest) * weight);
    for (const s of shoulders) turn(s, qPart);
    if (head) turn(head, qPart.slerpQuaternions(qNone, qTurn, (Math.min(rest, AIM_REACH.head) / rest) * weight));
  };

  // Dragging a body (the user, 2026-12-20: "he should have an animation/position for that"): over the crouch, walked
  // forwards or back, his back bows toward the body, and each arm reaches (a two-bone solve, elbows out and down) to his
  // side of its collar. Blended in and out by weight.
  const arms = ['Left', 'Right'].map((s) => {
    const upper = model.getObjectByName(`mixamorig${s}Arm`);
    const lower = model.getObjectByName(`mixamorig${s}ForeArm`);
    const end = model.getObjectByName(`mixamorig${s}Hand`);
    return upper && lower && end ? { upper, lower, end } : null;
  }).filter((a) => a !== null);
  const armBones = arms.flatMap((a) => [a.upper, a.lower]).map((bone) => ({ bone, clean: bone.quaternion.clone(), wrote: bone.quaternion.clone() }));
  let dragWeight = 0;
  const dragAt = new THREE.Vector3();
  const vFwd = new THREE.Vector3();
  const vSide = new THREE.Vector3();
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const vT = new THREE.Vector3();
  const vPole = new THREE.Vector3();
  const vElbow = new THREE.Vector3();
  const qBend = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  /** Turns `bone` so its child at `from` points toward `to` (world), by `weight`. */
  const aimBone = (bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, weight: number): void => {
    bone.getWorldPosition(vB);
    const a = vC.subVectors(from, vB);
    const b = vT.subVectors(to, vB);
    if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) return;
    qBend.setFromUnitVectors(a.normalize(), b.normalize());
    turn(bone, qPart.slerpQuaternions(qNone, qBend, weight));
  };
  const bendToCollar = (collar: THREE.Vector3, weight: number): void => {
    if (!hips || !chest) return;
    model.updateWorldMatrix(true, true);
    hips.getWorldPosition(vA);
    vFwd.set(collar.x - vA.x, 0, collar.z - vA.z);
    if (vFwd.lengthSq() < 1e-4) return;
    vFwd.normalize();
    vSide.crossVectors(UP, vFwd); // turning about it tips his chest toward the body
    // His back: a bow shared down the spine, deeper the lower the collar is against his chest.
    chest.getWorldPosition(vB);
    const low = THREE.MathUtils.clamp((vB.y - collar.y) / 0.7, 0, 1);
    const bow = DRAG_POSE.bow * (0.5 + 0.5 * low) * weight;
    for (const bone of spine) turn(bone, qBend.setFromAxisAngle(vSide, bow / spine.length));
    // His arms: each hand to its own side of the collar.
    for (const arm of arms) {
      arm.upper.getWorldPosition(vA);
      const side = Math.sign(vA.clone().sub(vB).dot(vSide)) || 1;
      const target = new THREE.Vector3().copy(collar).addScaledVector(vSide, side * DRAG_POSE.hands);
      arm.lower.getWorldPosition(vB);
      arm.end.getWorldPosition(vC);
      const l1 = vA.distanceTo(vB);
      const l2 = vB.distanceTo(vC);
      const toT = target.clone().sub(vA);
      const d = THREE.MathUtils.clamp(toT.length(), 0.05, (l1 + l2) * 0.999);
      toT.normalize();
      // The elbow: out to his side and down, a little back.
      vPole.copy(vSide).multiplyScalar(side * 0.7).addScaledVector(UP, -0.6).addScaledVector(vFwd, -0.2);
      vPole.addScaledVector(toT, -vPole.dot(toT)).normalize();
      const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
      vElbow.copy(vA).addScaledVector(toT, l1 * cosA).addScaledVector(vPole, l1 * Math.sqrt(1 - cosA * cosA));
      aimBone(arm.upper, vB.clone(), vElbow, weight);
      arm.end.getWorldPosition(vC);
      aimBone(arm.lower, vC.clone(), target, weight);
    }
  };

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

  // Clips that travel (the get-ups): [seconds, metres right, metres ahead] samples, the rig's `motions` extra.
  let motions: Record<string, number[][]> = {};
  model.traverse((o) => {
    const raw: unknown = o.userData['motions'];
    if (typeof raw === 'string') motions = JSON.parse(raw) as Record<string, number[][]>;
  });
  h.clipSeconds = (clip) => actions.get(clip)?.getClip().duration;
  h.rootMotion = (clip, t, out) => {
    const s = motions[clip];
    if (!s?.length) return false;
    let i = 1;
    while (i < s.length - 1 && s[i][0] < t) i++;
    const a = s[i - 1] ?? s[0];
    const b = s[i] ?? a;
    const k = b[0] > a[0] ? THREE.MathUtils.clamp((t - a[0]) / (b[0] - a[0]), 0, 1) : 1;
    out.set(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
    return true;
  };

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
    // A dive with a gun out: the body only, his arms are the aim's.
    if (s.startsWith('dive')) return grip !== 'none' && actions.has(s + NO_ARMS) ? s + NO_ARMS : s;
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
        const fade = m.fade ?? (m.state.startsWith('dive') || strafe ? 0.08 : FADE);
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
    if (current && m.clipTime !== undefined && (m.state.startsWith('dive') || m.state.startsWith('getup'))) {
      current.timeScale = 0;
      current.time = Math.min(m.clipTime, current.getClip().duration);
    }
    // The aim's arms over a dive, while there is a gun in them.
    const armed = m.state.startsWith('dive') && grip !== 'none';
    const arms = armed ? (actions.get(grip === 'pistol' ? 'arms:idle_pistol' : 'arms:idle') ?? actions.get('arms:idle')) : undefined;
    if (arms !== armsOn) {
      armsOn?.fadeOut(AIM_BLEND);
      arms?.reset().setEffectiveWeight(1).fadeIn(AIM_BLEND).play();
      armsOn = arms;
    }
    // The long gun up while he shoots or aims on the walk.
    upHold = m.gunUp ? UP_HOLD : Math.max(0, upHold - dt);
    const gunUp = actions.get(GUN_UP);
    const wantUp = upHold > 0 && grip === 'long' && clipName === 'walk';
    upWeight = wantUp ? Math.min(1, upWeight + dt / UP_BLEND) : Math.max(0, upWeight - dt / (clipName === 'walk' ? DOWN_BLEND : FADE));
    if (gunUp) {
      if (upWeight > 0 && !gunUp.isRunning()) gunUp.play();
      if (upWeight > 0) {
        // Its share against the walk's 1: even steps of the blend, not of the weight.
        const s = upWeight * upWeight * (3 - 2 * upWeight);
        gunUp.setEffectiveWeight(Math.min(UP_WEIGHT, s / Math.max(1e-3, 1 - s)));
      } else if (gunUp.isRunning()) gunUp.stop();
    }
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
    const aimed = !!m.aim && armed;
    aimWeight = aimed ? Math.min(1, aimWeight + dt / AIM_BLEND) : Math.max(0, aimWeight - dt / AIM_BLEND);
    // The mixer only writes a bone when its clip's value changes: on a held pose (lying there) last frame's turn would
    // still be on it, and this one would add to it. So each bone goes back to the clip's own value first.
    for (const k of aimBones) {
      if (k.bone.quaternion.equals(k.wrote)) k.bone.quaternion.copy(k.clean);
      else k.clean.copy(k.bone.quaternion);
    }
    if (aimWeight > 0 && m.aim) aimChest(m.aim, aimWeight);
    if (upWeight > 0 && gunMount && spine.length) {
      model.updateWorldMatrix(true, true);
      vGun.set(0, 0, -1).applyQuaternion(gunMount.getWorldQuaternion(qChest));
      vAhead.set(0, 0, -1).applyQuaternion(model.getWorldQuaternion(qAhead));
      qTurn.setFromUnitVectors(vGun, vAhead);
      qPart.slerpQuaternions(qNone, qTurn, upWeight / spine.length);
      for (const bone of spine) turn(bone, qPart);
    }
    // Over a body he drags: bent to its collar, both hands on it (as the aim, his arms back to the clip's own first).
    for (const k of armBones) {
      if (k.bone.quaternion.equals(k.wrote)) k.bone.quaternion.copy(k.clean);
      else k.clean.copy(k.bone.quaternion);
    }
    if (m.drag) dragAt.copy(m.drag);
    dragWeight = m.drag ? Math.min(1, dragWeight + dt / DRAG_POSE.blend) : Math.max(0, dragWeight - dt / DRAG_POSE.blend);
    if (dragWeight > 0) bendToCollar(dragAt, dragWeight);
    for (const k of armBones) k.wrote.copy(k.bone.quaternion);
    for (const k of aimBones) k.wrote.copy(k.bone.quaternion);
    // Bare-handed he keeps the dive's own arms, and the old trick (nothing to point).
    const diving = m.state.startsWith('dive') && !armed;
    gunAhead = diving ? Math.min(1, gunAhead + dt / DIVE_GUN_BLEND) : Math.max(0, gunAhead - dt / DIVE_GUN_BLEND);
    if (gunAhead > 0) {
      model.updateWorldMatrix(true, true);
      model.getWorldQuaternion(qAhead);
      for (const { o, rest } of mounts) {
        o.parent?.getWorldQuaternion(qParent);
        o.quaternion.slerpQuaternions(rest, qParent.invert().multiply(qAhead), gunAhead);
      }
    } else for (const { o, rest } of mounts) o.quaternion.copy(rest);
    for (const hand of hands) hand.scale.setScalar(HAND_SCALE);
    // (As the aim above: each finger back to its clip's own value first, so the opening never adds up.)
    const open = grip === 'none' && !punching && !climbing && !m.drag; // a fistful of collar
    openHands = open ? Math.min(1, openHands + dt / GRIP_BLEND) : Math.max(0, openHands - dt / GRIP_BLEND);
    for (const k of fingers) {
      if (k.bone.quaternion.equals(k.wrote)) k.bone.quaternion.copy(k.clean);
      else k.clean.copy(k.bone.quaternion);
      if (openHands > 0) k.bone.quaternion.slerp(STRAIGHT, OPEN_HAND * openHands);
      k.wrote.copy(k.bone.quaternion);
    }
    // Last, on the finished pose: the skirt of his coat (coat-sim.ts).
    coat?.update(dt, h.root.position.y);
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
