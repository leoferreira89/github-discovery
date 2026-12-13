import * as THREE from 'three';
import { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { buildThomas } from './thomas';
import { attachThomasModel, STRIDE } from './thomas-model';

const CLIPS = ['idle', 'walk', 'run', 'crouch', 'crouch_walk', 'jump', 'dive', 'shoot'];
const MOVING = ['walk', 'run', 'crouch_walk'];

/**
 * Minimal stand-in for thomas_rigged.glb: one bone, a mesh, a muzzle, and a 1 s clip per motion that moves the bone.
 * Still clips hold x at their index; gaits run x from 0 to 1.
 */
function fakeGltf(): GLTF {
  const scene = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = 'hips';
  scene.add(hips);
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzle';
  scene.add(muzzle);
  // Like the real file, every clip also carries the (identical) scale keys, sharing one array.
  const scale = new Float32Array([1, 1, 1, 1, 1, 1]);
  const animations = CLIPS.map((name, i) => {
    const values = MOVING.includes(name) ? [0, 1] : [i, i];
    return new THREE.AnimationClip(name, 1, [
      new THREE.NumberKeyframeTrack('hips.position[x]', [0, 1], values),
      new THREE.VectorKeyframeTrack('hips.scale', [0, 1], scale),
    ]);
  });
  // The recoil turns the bone (a quarter turn at its peak, end of the 1 s clip).
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  animations[CLIPS.indexOf('shoot')].tracks.push(new THREE.QuaternionKeyframeTrack('hips.quaternion', [0, 1], [0, 0, 0, 1, ...turn.toArray()]));
  return { scene, animations } as unknown as GLTF;
}

function setup() {
  const h = buildThomas();
  const gltf = fakeGltf();
  attachThomasModel(h, gltf);
  return { h, hips: gltf.scene.getObjectByName('hips') as THREE.Bone };
}

describe('attachThomasModel', () => {
  it('replaces the primitive body and muzzle with the skinned model', () => {
    const { h } = setup();
    expect(h.body.visible).toBe(false);
    // Only the skinned model is left visible under the root (no leftover primitive legs).
    expect(h.root.children.filter((c) => c.visible)).toHaveLength(1);
    expect(h.muzzle?.name).toBe('muzzle');
    expect(h.animate).toBeTypeOf('function');
    h.dispose();
  });

  it('plays the clip for each motion state, crossfading between them', () => {
    const { h, hips } = setup();
    h.animate?.(0.5, { state: 'crouch', speed: 0 });
    expect(hips.position.x).toBeCloseTo(CLIPS.indexOf('crouch'), 5);
    h.animate?.(0.04, { state: 'dive', speed: 0 }); // mid-fade
    expect(hips.position.x).toBeGreaterThan(CLIPS.indexOf('crouch'));
    expect(hips.position.x).toBeLessThan(CLIPS.indexOf('dive'));
    h.animate?.(0.5, { state: 'dive', speed: 0 });
    expect(hips.position.x).toBeCloseTo(CLIPS.indexOf('dive'), 5);
    h.dispose();
  });

  it('sets gait playback speed from ground speed, reversed when backing up', () => {
    const { h, hips } = setup();
    const stride = STRIDE.run as number; // metres per 1 s cycle in the fake, so speed = stride plays at 1x
    h.animate?.(0.25, { state: 'run', speed: stride });
    expect(hips.position.x).toBeCloseTo(0.25, 3);
    h.animate?.(0.1, { state: 'run', speed: 2 * stride });
    expect(hips.position.x).toBeCloseTo(0.45, 3);
    h.animate?.(0.1, { state: 'run', speed: -stride });
    expect(hips.position.x).toBeCloseTo(0.35, 3);
    h.dispose();
  });

  it('adds the recoil rotation on top of the current clip', () => {
    const { h, hips } = setup();
    h.animate?.(1, { state: 'crouch', speed: 0 });
    h.recoil?.();
    h.animate?.(0.5, { state: 'crouch', speed: 0 });
    expect(hips.position.x).toBeCloseTo(CLIPS.indexOf('crouch'), 3); // only rotations are added
    expect(hips.quaternion.angleTo(new THREE.Quaternion())).toBeCloseTo(Math.PI / 4, 3); // half way through
    expect(hips.scale.toArray()).toEqual([1, 1, 1]); // shared scale keys left intact
    h.dispose();
  });
});
