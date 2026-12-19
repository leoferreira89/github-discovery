import * as THREE from 'three';
import { turn } from './foot-ik';

/**
 * A living man hit where he was hit (2026-12-19): the part of him nearest the bullet is knocked the way the bullet was
 * going (a shoulder thrown back, his head snapped round, a leg kicked from under him), carries on a little into the
 * rest of him, and springs back in under half a second. It goes on top of whatever clip he is playing (and of the
 * all-over `hit` flinch), by turning a few bones after the clip has posed them: no physics bodies.
 */
const REACT = {
  /** The spring that brings a bone back (per s^2) and its damping (per s): a quick throw, one small rebound. */
  stiffness: 150,
  damping: 15,
  /** Radians per second a hit of force 1 throws the struck bone at; the most a bone may be turned (rad). */
  kick: 6.5,
  max: 0.75,
  /** How much of it the bone's parent takes too. */
  carry: 0.45,
  /** Below this (rad, and rad/s) a bone is at rest again. */
  rest: 0.004,
};
/** The parts that can be thrown, by Mixamo bone: how easily each turns. */
const PARTS: readonly (readonly [string, number])[] = [
  ['Spine', 0.55],
  ['Spine1', 0.7],
  ['Spine2', 0.85],
  ['Neck', 1.2],
  ['Head', 1.3],
  ['LeftShoulder', 1],
  ['RightShoulder', 1],
  ['LeftArm', 1.5],
  ['RightArm', 1.5],
  ['LeftForeArm', 1.6],
  ['RightForeArm', 1.6],
  ['LeftUpLeg', 0.9],
  ['RightUpLeg', 0.9],
  ['LeftLeg', 1.1],
  ['RightLeg', 1.1],
];

interface Part {
  bone: THREE.Object3D;
  /** The next joint down, if any: the bone is the segment between them. */
  end: THREE.Object3D | undefined;
  give: number;
  /** How far it is turned (an axis times an angle, world) and how fast that is changing. */
  off: THREE.Vector3;
  vel: THREE.Vector3;
  /** The clip's own value, and what was last written here (the mixer only rewrites a bone when its clip changes it). */
  clean: THREE.Quaternion;
  wrote: THREE.Quaternion;
}

export interface HitReact {
  /** A hit at `point` going `dir` (unit), both world; `force` about 1 for a pistol round. */
  strike(point: THREE.Vector3, dir: THREE.Vector3, force: number): void;
  /** After the clip has posed him. */
  update(dt: number): void;
}

const a = new THREE.Vector3();
const b = new THREE.Vector3();
const near = new THREE.Vector3();
const lever = new THREE.Vector3();
const axis = new THREE.Vector3();
const q = new THREE.Quaternion();

/** Null if the figure hasn't Mixamo's bones. */
export function hitReact(model: THREE.Object3D): HitReact | null {
  const parts: Part[] = [];
  for (const [name, give] of PARTS) {
    const bone = model.getObjectByName(`mixamorig${name}`);
    if (!bone) continue;
    const end = bone.children.find((c) => (c as THREE.Bone).isBone && !c.name.includes('Shoulder'));
    parts.push({ bone, end, give, off: new THREE.Vector3(), vel: new THREE.Vector3(), clean: bone.quaternion.clone(), wrote: bone.quaternion.clone() });
  }
  if (!parts.length) return null;
  let live = false;

  return {
    strike(point, dir, force) {
      model.updateWorldMatrix(true, true);
      // The segment nearest the hit.
      let best: Part | undefined;
      let bestD = Infinity;
      for (const p of parts) {
        p.bone.getWorldPosition(a);
        if (p.end) p.end.getWorldPosition(b);
        else b.copy(a);
        b.sub(a);
        const t = b.lengthSq() > 1e-8 ? THREE.MathUtils.clamp(near.subVectors(point, a).dot(b) / b.lengthSq(), 0, 1) : 0;
        near.copy(a).addScaledVector(b, t);
        const d = near.distanceToSquared(point);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      if (!best) return;
      // It turns about its joint as a push at the hit would turn it; a hit dead on the joint line still throws it back.
      best.bone.getWorldPosition(a);
      lever.subVectors(point, a);
      axis.crossVectors(lever, dir);
      if (axis.lengthSq() < 1e-4) axis.set(dir.z, 0, -dir.x);
      if (axis.lengthSq() < 1e-6) return;
      axis.normalize();
      const kick = REACT.kick * force * best.give;
      best.vel.addScaledVector(axis, kick);
      const parent = parts.find((p) => p.bone === best.bone.parent);
      parent?.vel.addScaledVector(axis, kick * REACT.carry * (parent.give / best.give));
      live = true;
    },
    update(dt) {
      if (!live) return;
      const step = Math.min(dt, 1 / 20);
      let moving = false;
      for (const p of parts) {
        if (p.bone.quaternion.equals(p.wrote)) p.bone.quaternion.copy(p.clean);
        else p.clean.copy(p.bone.quaternion);
        p.vel.addScaledVector(p.off, -REACT.stiffness * step).multiplyScalar(Math.exp(-REACT.damping * step));
        p.off.addScaledVector(p.vel, step);
        const angle = p.off.length();
        if (angle > REACT.max) p.off.multiplyScalar(REACT.max / angle);
        if (angle > REACT.rest || p.vel.lengthSq() > REACT.rest * REACT.rest) moving = true;
        else p.off.set(0, 0, 0);
      }
      // Parents first (the list's order), each on the pose the last one left.
      for (const p of parts) {
        const angle = p.off.length();
        if (angle > 1e-5) turn(p.bone, q.setFromAxisAngle(axis.copy(p.off).divideScalar(angle), Math.min(angle, REACT.max)));
        p.wrote.copy(p.bone.quaternion);
      }
      live = moving;
    },
  };
}
