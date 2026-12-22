import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG } from './config';

/**
 * Collision groups (memberships << 16 | filter). The scenery and the loose props keep Rapier's default (everything).
 * A limp body's parts touch those but not each other, nor anyone's capsule: nobody trips on the dead, or kicks them.
 */
const GROUP_WORLD = 0x0001;
const GROUP_RAGDOLL = 0x0002;
const GROUP_CHARACTER = 0x0004;
export const RAGDOLL_GROUPS = (GROUP_RAGDOLL << 16) | GROUP_WORLD;
export const CHARACTER_GROUPS = (GROUP_CHARACTER << 16) | (0xffff & ~GROUP_RAGDOLL);

/** A shot (or a blow) that ends him: where it landed, which way it was going, and how hard (N·s). */
export interface Blow {
  point: THREE.Vector3;
  dir: THREE.Vector3;
  impulse: number;
}

/** One part of the body: from a bone to the next, as a capsule. `parent` is the index of the part it hangs from. */
interface PartSpec {
  bone: string;
  end: string;
  radius: number;
  mass: number;
  parent: number;
  /**
   * A hinge across his body instead of a ball joint, and how far it turns each way (rad). Positive carries a part that
   * hangs down backwards (a knee folding), and one that stands up forwards (a bow).
   */
  hinge?: readonly [number, number];
  /** For a part with no usable end bone (the head): this far along the parent's direction. */
  length?: number;
  /**
   * What is left of his strength in that joint as he dies (a hinge's motor): `fade` seconds for it to go, and the way
   * it gives as it goes (`give` rad on the hinge: the knee folds, the hip bends, the back bows, the chin drops).
   */
  tone?: { fade: number; give: number };
}

/** A Mixamo skeleton (bone names without the `mixamorig` prefix), parents before children. About 75 kg. */
const PARTS: readonly PartSpec[] = [
  { bone: 'Hips', end: 'Spine1', radius: 0.13, mass: 13, parent: -1 },
  { bone: 'Spine1', end: 'Neck', radius: 0.14, mass: 22, parent: 0, hinge: [-0.45, 0.9], tone: { fade: 0.8, give: 0.7 } },
  { bone: 'Head', end: 'HeadTop_End', radius: 0.1, mass: 5, parent: 1, length: 0.16, hinge: [-0.6, 0.7], tone: { fade: 0.7, give: 0.6 } },
  { bone: 'LeftArm', end: 'LeftForeArm', radius: 0.05, mass: 2.5, parent: 1 },
  { bone: 'LeftForeArm', end: 'LeftHand', radius: 0.045, mass: 2, parent: 3 },
  { bone: 'RightArm', end: 'RightForeArm', radius: 0.05, mass: 2.5, parent: 1 },
  { bone: 'RightForeArm', end: 'RightHand', radius: 0.045, mass: 2, parent: 5 },
  { bone: 'LeftUpLeg', end: 'LeftLeg', radius: 0.075, mass: 8, parent: 0, hinge: [-1.7, 0.35], tone: { fade: 0.85, give: -0.95 } },
  { bone: 'LeftLeg', end: 'LeftFoot', radius: 0.06, mass: 5, parent: 7, hinge: [-0.05, 2.2], tone: { fade: 0.8, give: 1.5 } },
  { bone: 'RightUpLeg', end: 'RightLeg', radius: 0.075, mass: 8, parent: 0, hinge: [-1.7, 0.35], tone: { fade: 0.85, give: -0.95 } },
  { bone: 'RightLeg', end: 'RightFoot', radius: 0.06, mass: 5, parent: 9, hinge: [-0.05, 2.2], tone: { fade: 0.8, give: 1.5 } },
];

/**
 * A man shot dead doesn't drop like a sack (the user, 2026-12-20: "bodies still drop too fast"): his legs go first, at
 * the knees, and he folds over in about a second. Each hinge starts holding the pose he died in, with `stiffness`
 * (acceleration-based: the same for any mass) and `damping`, and lets go over its tone's `fade`, giving as it goes; after
 * that he is limp. A body made limp again (to drag it) has no tone.
 */
const TONE = { stiffness: 120, damping: 18 };
/**
 * And what still holds him up as his legs go: at first `share` of his weight is borne (on his chest and hips, as if he
 * were still trying to stand), none after `fade` seconds. So he sinks, at the knees, rather than topples like a plank.
 */
const SUPPORT = { share: 0.85, fade: 1.0, chest: 0.6 };

/** Lying still: every part slower than this (m/s) after at least `after` seconds; or `max` seconds, whatever it's doing. */
const SETTLED = { speed: 0.12, after: 1.2, max: 8 };
/**
 * The world falls at CONFIG.gravity (24 m/s^2: jumps feel snappy). A dead man falls at the real 9.8 (the user,
 * 2026-12-20: "dropping too fast... doesn't seem real"), so his knees go before he hits the ground.
 */
const RAGDOLL_GRAVITY = 9.8 / CONFIG.gravity;

interface Part {
  bone: THREE.Bone;
  body: RAPIER.RigidBody;
  /** The bone's world rotation when it went limp (the body started unrotated), and its world scale. */
  rest: THREE.Quaternion;
  scale: THREE.Vector3;
}

const findBone = (model: THREE.Object3D, name: string): THREE.Bone | undefined => {
  let found: THREE.Bone | undefined;
  model.traverse((o) => {
    if (!found && (o as THREE.Bone).isBone && (o.name === name || o.name === `mixamorig${name}` || o.name === `mixamorig:${name}`)) found = o as THREE.Bone;
  });
  return found;
};

const UP = new THREE.Vector3(0, 1, 0);
const m = new THREE.Matrix4();
const inv = new THREE.Matrix4();
const q = new THREE.Quaternion();
const v = new THREE.Vector3();

/**
 * A dead man's body, limp (2026-12-19): a capsule per limb on joints (hinges down his spine and legs, ball joints at the arms), which Rapier drops where
 * the shot throws it; every frame the skeleton's bones are put where their capsules are. Once it lies still the capsules
 * are taken away and the bones stay as they fell.
 */
export class Ragdoll {
  private parts: Part[] = [];
  /** The hinges with some strength left in them as he dies (TONE). */
  private toned: { joint: RAPIER.RevoluteImpulseJoint; fade: number; give: number }[] = [];
  /** All of him (kg). */
  private readonly mass = PARTS.reduce((m, p) => m + p.mass, 0);
  private age = 0;
  private live = true;
  /** Held by the collar (body-drag.ts): a kinematic handle, joined to his chest at the neck. */
  private handle: RAPIER.RigidBody | null = null;

  private constructor(private readonly world: RAPIER.World) {}

  /**
   * Makes `model` (a skinned Mixamo figure, in the pose it is in now) limp. `velocity` is how he was moving (m/s).
   * Null when the skeleton isn't one we know.
   */
  static create(world: RAPIER.World, model: THREE.Object3D, velocity: { x: number; z: number }, blow?: Blow, toned = true): Ragdoll | null {
    model.updateWorldMatrix(true, true);
    const bones = PARTS.map((s) => findBone(model, s.bone));
    if (bones.some((b) => !b)) return null;
    const doll = new Ragdoll(world);
    const at = (b: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);

    // Which way he faces, from a foot (heel to toe), for the knees' hinges.
    const foot = findBone(model, 'LeftFoot');
    const toe = findBone(model, 'LeftToeBase');
    const fwd = foot && toe ? at(toe).sub(at(foot)).setY(0) : new THREE.Vector3(0, 0, -1);
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    const kneeAxis = new THREE.Vector3().crossVectors(UP, fwd).normalize();

    const starts: THREE.Vector3[] = [];
    PARTS.forEach((spec, i) => {
      const bone = bones[i] as THREE.Bone;
      const from = at(bone);
      const endBone = findBone(model, spec.end);
      let to = endBone ? at(endBone) : null;
      if (!to || to.distanceTo(from) < 0.03) {
        const up = bone.parent ? from.clone().sub(at(bone.parent)).normalize() : UP.clone();
        to = from.clone().addScaledVector(up.lengthSq() > 0.5 ? up : UP, spec.length ?? 0.15);
      }
      const along = to.clone().sub(from);
      const len = along.length();
      along.normalize();
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(from.x, from.y, from.z)
          .setLinvel(velocity.x, 0, velocity.z)
          .setGravityScale(RAGDOLL_GRAVITY)
          .setLinearDamping(0.35)
          .setAngularDamping(i === 2 ? 4 : 2.2)
          .setCcdEnabled(i < 2),
      );
      const r = Math.min(spec.radius, len * 0.45);
      const rot = new THREE.Quaternion().setFromUnitVectors(UP, along);
      const mid = along.clone().multiplyScalar(len / 2);
      world.createCollider(
        RAPIER.ColliderDesc.capsule(Math.max(0.01, len / 2 - r * 0.6), r)
          .setTranslation(mid.x, mid.y, mid.z)
          .setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w })
          .setMass(spec.mass)
          .setFriction(0.9)
          .setRestitution(0.02)
          .setCollisionGroups(RAGDOLL_GROUPS),
        body,
      );
      const rest = new THREE.Quaternion();
      const scale = new THREE.Vector3();
      bone.matrixWorld.decompose(v, rest, scale);
      doll.parts.push({ bone, body, rest, scale });
      starts.push(from);

      if (spec.parent >= 0) {
        // Both bodies start unrotated, so a joint's anchors are just offsets from each one's own start.
        const a = from.clone().sub(starts[spec.parent]);
        const data = spec.hinge ? RAPIER.JointData.revolute(a, { x: 0, y: 0, z: 0 }, kneeAxis) : RAPIER.JointData.spherical(a, { x: 0, y: 0, z: 0 });
        if (spec.hinge) {
          data.limitsEnabled = true;
          data.limits = [spec.hinge[0], spec.hinge[1]];
        }
        const joint = world.createImpulseJoint(data, doll.parts[spec.parent].body, body, true);
        if (spec.hinge && spec.tone && toned) {
          const j = joint as RAPIER.RevoluteImpulseJoint;
          j.configureMotorModel(RAPIER.MotorModel.AccelerationBased);
          j.configureMotorPosition(0, TONE.stiffness, TONE.damping);
          doll.toned.push({ joint: j, fade: spec.tone.fade, give: spec.tone.give });
        }
      }
    });

    if (blow) {
      // Into the part it hit, and a share into his chest so the whole of him goes that way.
      let nearest = 0;
      let best = Infinity;
      starts.forEach((p, i) => {
        const d = p.distanceToSquared(blow.point);
        if (d < best) {
          best = d;
          nearest = i;
        }
      });
      const push = (i: number, share: number) => {
        const k = blow.impulse * share;
        doll.parts[i].body.applyImpulseAtPoint({ x: blow.dir.x * k, y: blow.dir.y * k + k * 0.12, z: blow.dir.z * k }, blow.point, true);
      };
      push(nearest, 0.5);
      doll.parts[1].body.applyImpulse({ x: blow.dir.x * blow.impulse * 0.5, y: 0, z: blow.dir.z * blow.impulse * 0.5 }, true);
    }
    return doll;
  }

  /** Still falling (its capsules are in the world). */
  get falling(): boolean {
    return this.live;
  }

  /** Where his hips are (the body's place, to find and search). */
  place(out: THREE.Vector3): THREE.Vector3 {
    return this.parts[0].bone.getWorldPosition(out);
  }

  /** After the world's step: bones to their capsules. Returns false once he lies still (and the capsules are gone). */
  sync(dt: number): boolean {
    if (!this.live) return false;
    this.age += dt;
    this.slacken(dt);
    let moving = false;
    for (const p of this.parts) {
      const t = p.body.translation();
      const r = p.body.rotation();
      const lv = p.body.linvel();
      if (lv.x * lv.x + lv.y * lv.y + lv.z * lv.z > SETTLED.speed * SETTLED.speed) moving = true;
      // World = the body's turn, then the bone's own rotation from when it went limp.
      q.set(r.x, r.y, r.z, r.w).multiply(p.rest);
      m.compose(v.set(t.x, t.y, t.z), q, p.scale);
      const parent = p.bone.parent;
      if (parent) {
        parent.updateWorldMatrix(true, false);
        m.premultiply(inv.copy(parent.matrixWorld).invert());
      }
      m.decompose(p.bone.position, p.bone.quaternion, p.bone.scale);
    }
    if (this.handle) this.age = 0; // held: he never settles
    if ((!moving && this.age > SETTLED.after) || this.age > SETTLED.max) this.release();
    return this.live;
  }

  /** The strength going out of him (TONE): each hinge holds less and gives more, until it holds nothing. */
  private slacken(dt: number): void {
    if (!this.toned.length) return;
    const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    const borne = SUPPORT.share * (1 - smooth(this.age / SUPPORT.fade));
    if (borne > 0 && this.parts.length > 1 && !this.handle) {
      const up = this.mass * 9.8 * borne * dt;
      this.parts[1].body.applyImpulse({ x: 0, y: up * SUPPORT.chest, z: 0 }, true);
      this.parts[0].body.applyImpulse({ x: 0, y: up * (1 - SUPPORT.chest), z: 0 }, true);
    }
    let left = false;
    for (const t of this.toned) {
      const k = smooth(this.age / t.fade);
      const hold = 1 - k;
      if (hold > 0) left = true;
      t.joint.configureMotorPosition(t.give * smooth(this.age / (t.fade * 0.75)), TONE.stiffness * hold, TONE.damping * Math.max(hold, 0.15));
    }
    if (left) return;
    for (const t of this.toned) t.joint.configureMotorPosition(0, 0, 0);
    this.toned = [];
  }

  /** Takes him by the collar: from now the handle goes where `hold` puts it, and his chest with it. */
  grab(): boolean {
    if (!this.live || this.handle || this.parts.length < 3) return false;
    const chest = this.parts[1].body;
    const neck = this.parts[2].body.translation();
    const c = chest.translation();
    const r = chest.rotation();
    // The neck in the chest's own frame.
    const local = v.set(neck.x - c.x, neck.y - c.y, neck.z - c.z).applyQuaternion(q.set(r.x, r.y, r.z, r.w).invert());
    this.handle = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(neck.x, neck.y, neck.z));
    this.world.createImpulseJoint(RAPIER.JointData.spherical({ x: 0, y: 0, z: 0 }, { x: local.x, y: local.y, z: local.z }), this.handle, chest, true);
    for (const p of this.parts) p.body.wakeUp();
    return true;
  }

  /** Where the hand that holds him is now (world). */
  hold(x: number, y: number, z: number): void {
    const h = this.handle;
    if (!h) return;
    // Eased toward the hand, never yanked (the first pull lifts him off the ground, it doesn't throw him).
    const t = h.translation();
    const k = 0.22;
    h.setNextKinematicTranslation({ x: t.x + (x - t.x) * k, y: t.y + (y - t.y) * k, z: t.z + (z - t.z) * k });
  }

  /** Where he is held (world): the collar, where the hands that drag him go (thomas-model.ts). False if nobody holds him. */
  collar(out: THREE.Vector3): boolean {
    if (!this.handle) return false;
    const t = this.handle.translation();
    out.set(t.x, t.y, t.z);
    return true;
  }

  /** Lets go: he settles where he is dropped. */
  letGo(): void {
    if (!this.handle) return;
    this.world.removeRigidBody(this.handle); // its joint goes with it
    this.handle = null;
    this.age = 0;
  }

  /** Being dragged. */
  get held(): boolean {
    return this.handle !== null;
  }

  private release(): void {
    if (!this.live) return;
    this.letGo();
    this.live = false;
    for (const p of this.parts) this.world.removeRigidBody(p.body); // its collider and joints go with it
  }

  dispose(): void {
    this.release();
    this.parts = [];
  }
}
