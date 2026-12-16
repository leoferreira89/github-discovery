import * as THREE from 'three';
import { PoseOffsets } from './street-dogs';

describe('street dogs: bends on top of the clips', () => {
  const bend = (b: THREE.Object3D) => 2 * Math.atan2(b.quaternion.x, b.quaternion.w);

  it('does not pile up a bend when the mixer leaves a held key alone (the Podengo eating)', () => {
    const neck = new THREE.Object3D();
    const pose = new PoseOffsets([neck]);
    for (let frame = 0; frame < 200; frame++) {
      pose.restore();
      // The mixer writes nothing: the clip's key is held.
      pose.capture();
      neck.rotateX(-0.75);
    }
    expect(bend(neck)).toBeCloseTo(-0.75);
  });

  it('puts the bend on top of whatever pose the clip writes', () => {
    const head = new THREE.Object3D();
    const pose = new PoseOffsets([head, head]);
    pose.restore();
    head.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.2); // the mixer's pose this frame
    pose.capture();
    head.rotateX(0.35);
    expect(bend(head)).toBeCloseTo(0.55);
    pose.restore();
    expect(bend(head)).toBeCloseTo(0.2);
  });
});
