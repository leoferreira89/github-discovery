import * as THREE from 'three';
import { ANIM_FAR, ANIM_NEAR, animatesOn, animInterval, CharacterView, cullSkinned } from './character-lod';

/** A 1.8 m figure: a box skinned to two bones, hips and chest. */
function figure(unit = 1): { root: THREE.Group; mesh: THREE.SkinnedMesh } {
  const geo = new THREE.BoxGeometry(0.5 * unit, 1.8 * unit, 0.3 * unit, 1, 4, 1).translate(0, 0.9 * unit, 0);
  const n = geo.getAttribute('position').count;
  const idx: number[] = [];
  const w: number[] = [];
  for (let i = 0; i < n; i++) {
    const up = geo.getAttribute('position').getY(i) > 0.9 * unit;
    idx.push(up ? 1 : 0, 0, 0, 0);
    w.push(1, 0, 0, 0);
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
  const hips = new THREE.Bone();
  const chest = new THREE.Bone();
  chest.position.y = 0.9 * unit;
  hips.add(chest);
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
  mesh.add(hips);
  mesh.bind(new THREE.Skeleton([hips, chest]));
  mesh.frustumCulled = false;
  const root = new THREE.Group();
  root.add(mesh);
  return { root, mesh };
}

describe('character LOD (spec 0035 #4)', () => {
  it('animates every frame close in view, less far off, frozen far out of view', () => {
    expect(animInterval(5, true)).toBe(1);
    expect(animInterval(ANIM_NEAR + 1, true)).toBe(2);
    expect(animInterval(ANIM_FAR + 1, true)).toBe(8);
    expect(animInterval(10, false)).toBe(4);
    expect(animInterval(ANIM_FAR + 1, false)).toBe(0);
  });

  it('staggers who animates on which frame, and never runs a frozen one', () => {
    expect([0, 1, 2, 3].map((f) => animatesOn(2, f, 7))).toEqual([false, true, false, true]);
    expect([0, 1, 2, 3, 4, 5, 6, 7].filter((f) => animatesOn(4, f, 1)).length).toBe(2);
    expect(animatesOn(0, 0, 0)).toBe(false);
  });

  it('asks the camera: near and in view each frame; behind and far, never', () => {
    const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 250);
    cam.position.set(0, 1.7, 0);
    cam.lookAt(0, 1.7, -10); // looking down -z
    cam.updateMatrixWorld();
    const view = new CharacterView();
    const near = new THREE.Group();
    near.position.set(0, 0, -6);
    const behindFar = new THREE.Group();
    behindFar.position.set(0, 0, 90);
    near.updateMatrixWorld();
    behindFar.updateMatrixWorld();
    expect(view.animates(behindFar, 0), 'before the first frame, everyone').toBe(true);
    let n = 0;
    let m = 0;
    for (let f = 0; f < 16; f++) {
      view.update(cam);
      if (view.animates(near, 3)) n++;
      if (view.animates(behindFar, 3)) m++;
    }
    expect(n).toBe(16);
    expect(m).toBe(0);
  });

  it('culls a skinned figure on a sphere round its whole pose, with room to move', () => {
    const { root, mesh } = figure();
    cullSkinned(root);
    expect(mesh.frustumCulled).toBe(true);
    const s = mesh.boundingSphere as THREE.Sphere;
    expect(s.center.y).toBeGreaterThan(0.5);
    expect(s.center.y).toBeLessThan(1.3);
    // The box reaches ~0.93 m from its middle; the sphere holds that, and an arm or a fall past it.
    expect(s.radius).toBeGreaterThan(0.93 + 1);
    expect(s.radius).toBeLessThan(4);
  });

  it('scales its margin with the model (a centimetre rig stays a sensible size)', () => {
    const { root, mesh } = figure(100); // the same figure, modelled in cm
    root.scale.setScalar(0.01);
    cullSkinned(root);
    const s = mesh.boundingSphere as THREE.Sphere;
    expect(s.radius * 0.01).toBeGreaterThan(1.9);
    expect(s.radius * 0.01).toBeLessThan(4);
  });

  it('leaves a figure it cannot measure unculled', () => {
    const { root, mesh } = figure();
    mesh.geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Array(mesh.geometry.getAttribute('position').count * 4).fill(0), 4));
    cullSkinned(root);
    expect(mesh.frustumCulled).toBe(false);
  });
});
