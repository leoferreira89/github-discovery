import * as THREE from 'three';

/**
 * A man looking round without turning his feet (2026-12-19): the twist is shared up his spine to his head, each bone
 * turned about the world's up after the clip has posed it, so his head goes furthest and his hips not at all. The way
 * a standing man watches someone: eyes and head first, the chest after, the feet only when it gets too far
 * (enemy.ts steps them round).
 */
const SHARE: readonly (readonly [string, number])[] = [
  ['Spine', 0.12],
  ['Spine1', 0.16],
  ['Spine2', 0.2],
  ['Neck', 0.24],
  ['Head', 0.28],
];

export interface LookTwist {
  /** Turns him `yaw` radians (positive: to his left) from the hips up. Call after the clip has posed him. */
  apply(yaw: number): void;
}

const up = new THREE.Vector3(0, 1, 0);
const parentQ = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const local = new THREE.Quaternion();

/** Null if the figure hasn't Mixamo's spine. */
export function lookTwist(model: THREE.Object3D): LookTwist | null {
  const bones = SHARE.map(([name, share]) => {
    const bone = model.getObjectByName(`mixamorig${name}`);
    return bone ? { bone, share, clean: bone.quaternion.clone(), wrote: bone.quaternion.clone() } : null;
  }).filter((b) => b !== null);
  if (!bones.length) return null;
  let twisted = false;
  return {
    apply(yaw) {
      // The mixer rewrites a bone only while a clip moves it: one it left alone still holds last frame's twist.
      for (const b of bones) {
        if (b.bone.quaternion.equals(b.wrote)) b.bone.quaternion.copy(b.clean);
        else b.clean.copy(b.bone.quaternion);
      }
      if (Math.abs(yaw) < 0.005) {
        if (twisted) for (const b of bones) b.wrote.copy(b.bone.quaternion);
        twisted = false;
        return;
      }
      twisted = true;
      for (const b of bones) {
        const parent = b.bone.parent;
        if (!parent) continue;
        parent.updateWorldMatrix(true, false);
        parent.getWorldQuaternion(parentQ);
        // A turn about world up, said in the parent's frame, put before the bone's own rotation.
        turn.setFromAxisAngle(up, yaw * b.share);
        local.copy(parentQ).invert().multiply(turn).multiply(parentQ);
        b.bone.quaternion.premultiply(local);
        b.wrote.copy(b.bone.quaternion);
      }
    },
  };
}
