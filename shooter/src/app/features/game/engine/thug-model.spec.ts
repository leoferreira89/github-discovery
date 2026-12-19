import * as THREE from 'three';
import { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { Enemy } from './enemy';
import { attachThugModel, RUN_FROM, ThugLibrary, thugGait } from './thug-model';
import { buildHumanoid } from './humanoid';

/**
 * Minimal stand-in for a thug_<name>.glb: one bone, a mesh, a muzzle (gunners), stride extras on the rig, and a 1 s
 * clip per motion that moves the bone; the overlays (punch/shoot, hit) turn it a quarter turn by their end.
 */
function fakeThug(attack: 'punch' | 'shoot'): GLTF {
  const scene = new THREE.Group();
  const rig = new THREE.Group();
  rig.userData = { stride_walk: 1, stride_run: 3 };
  const hips = new THREE.Bone();
  hips.name = 'hips';
  rig.add(hips);
  scene.add(rig);
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  if (attack === 'shoot') {
    const muzzle = new THREE.Object3D();
    muzzle.name = 'muzzle';
    scene.add(muzzle);
  }
  const still = ['idle', 'death'];
  const animations = ['idle', 'walk', 'run', 'death'].map((name, i) => {
    const values = still.includes(name) ? [i, i] : [0, 1];
    return new THREE.AnimationClip(name, 1, [new THREE.NumberKeyframeTrack('hips.position[x]', [0, 1], values)]);
  });
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  for (const name of [attack, 'hit']) {
    animations.push(
      new THREE.AnimationClip(name, 1, [
        new THREE.QuaternionKeyframeTrack('hips.quaternion', [0, 1], [0, 0, 0, 1, ...turn.toArray()]),
        new THREE.NumberKeyframeTrack('hips.position[x]', [0, 1], [7, 7]), // overlays carry rotations only
      ]),
    );
  }
  return { scene, animations } as unknown as GLTF;
}

function library(): ThugLibrary {
  const lib = new ThugLibrary();
  lib.add('bruiser', fakeThug('punch'));
  lib.add('torpedo', fakeThug('shoot'));
  return lib;
}

function hipsOf(root: THREE.Object3D): THREE.Bone {
  return root.getObjectByName('hips') as THREE.Bone;
}

describe('ThugLibrary', () => {
  it('picks only loaded models of the asked kind', () => {
    const lib = library();
    expect(lib.pick('grunt')?.clips.has('punch')).toBe(true);
    expect(lib.pick('gunner')?.clips.has('shoot')).toBe(true);
    expect(new ThugLibrary().pick('grunt')).toBeUndefined();
  });
});

describe('attachThugModel', () => {
  it('gives each enemy its own skeleton and materials, hiding the primitives but keeping them as hit volumes', () => {
    const lib = library();
    const a = buildHumanoid({ color: 0xff0000, height: 1.8 });
    const b = buildHumanoid({ color: 0xff0000, height: 1.8 });
    const hitMeshes = [...a.hitMeshes];
    attachThugModel(a, lib.pick('gunner') as NonNullable<ReturnType<ThugLibrary['pick']>>);
    attachThugModel(b, lib.pick('gunner') as NonNullable<ReturnType<ThugLibrary['pick']>>);
    expect(a.root.children.filter((c) => c.visible)).toHaveLength(1);
    expect(a.hitMeshes).toEqual(hitMeshes);
    expect(a.muzzle?.name).toBe('muzzle');
    expect(hipsOf(a.root)).not.toBe(hipsOf(b.root));
    expect(a.materials).toHaveLength(1);
    expect(a.materials[0]).not.toBe(b.materials[0]);
    a.animate?.(0.5, { state: 'death', speed: 0 });
    expect(hipsOf(a.root).position.x).toBeCloseTo(3, 5);
    expect(hipsOf(b.root).position.x).toBe(0);
    a.dispose();
    b.dispose();
  });

  it('plays gaits at the speed the enemy moves, from the strides stored on the rig', () => {
    const h = buildHumanoid({ color: 0, height: 1.8 });
    attachThugModel(h, library().pick('grunt') as NonNullable<ReturnType<ThugLibrary['pick']>>);
    h.animate?.(0.25, { state: 'run', speed: 3 }); // stride 3 m per 1 s cycle: 1x
    expect(hipsOf(h.root).position.x).toBeCloseTo(0.25, 3);
    h.animate?.(0.1, { state: 'run', speed: 4.5 }); // 1.5x (the rate is kept under 1.7x)
    expect(hipsOf(h.root).position.x).toBeCloseTo(0.4, 3);
    h.dispose();
  });

  it('layers the attack and the flinch as rotations over the current clip', () => {
    const h = buildHumanoid({ color: 0, height: 1.8 });
    attachThugModel(h, library().pick('grunt') as NonNullable<ReturnType<ThugLibrary['pick']>>);
    h.animate?.(1, { state: 'idle', speed: 0 });
    h.attack?.();
    h.animate?.(0.5, { state: 'idle', speed: 0 });
    const hips = hipsOf(h.root);
    expect(hips.position.x).toBeCloseTo(0, 3);
    expect(hips.quaternion.angleTo(new THREE.Quaternion())).toBeCloseTo(Math.PI / 4, 3);
    h.flinch?.();
    h.animate?.(0.25, { state: 'idle', speed: 0 }); // attack 3/4 through (67.5°) + flinch 1/4 through (22.5°)
    expect(hips.quaternion.angleTo(new THREE.Quaternion())).toBeCloseTo(Math.PI / 2, 3);
    h.dispose();
  });
});

describe('thugGait', () => {
  it('stands, walks or runs by ground speed', () => {
    expect(thugGait(0)).toBe('idle');
    expect(thugGait(1.5)).toBe('walk');
    expect(thugGait(RUN_FROM + 0.5)).toBe('run');
  });
});

describe('Enemy with a thug model', () => {
  it('plays the death clip, then fades and is finished', () => {
    const scene = new THREE.Scene();
    const e = new Enemy('gunner', scene, 0, 0, library().pick('gunner'));
    e.hit(1000);
    e.updateVisuals(1.5, 0);
    expect(hipsOf(e.model.root).position.x).toBeCloseTo(3, 5);
    expect(e.model.materials[0].opacity).toBe(1);
    expect(e.finished).toBe(false);
    e.updateVisuals(2, 0);
    expect(e.model.materials[0].opacity).toBe(0);
    expect(e.model.materials[0].transparent).toBe(true);
    expect(e.finished).toBe(true);
    e.dispose(scene);
  });
});
