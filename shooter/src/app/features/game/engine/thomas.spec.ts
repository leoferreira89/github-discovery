import * as THREE from 'three';
import { animateLegs } from './humanoid';
import { buildThomas } from './thomas';

describe('buildThomas', () => {
  it('fulfils the Humanoid contract', () => {
    const t = buildThomas();
    expect(t.muzzle).toBeDefined();
    expect(t.leftLeg.position.y).toBeCloseTo(0.92);
    expect(t.rightLeg.position.y).toBeCloseTo(0.92);
    expect(t.hitMeshes.length).toBeGreaterThan(10);
    expect(t.sway).toBeDefined();
  });

  it('stands on the ground at about 1.85 m and faces -Z', () => {
    const t = buildThomas();
    const box = new THREE.Box3().setFromObject(t.root);
    expect(box.min.y).toBeGreaterThan(-0.05);
    expect(box.min.y).toBeLessThan(0.05);
    expect(box.max.y).toBeGreaterThan(1.8);
    expect(box.max.y).toBeLessThan(1.95);
    t.root.updateMatrixWorld(true);
    const muzzle = t.muzzle?.getWorldPosition(new THREE.Vector3());
    expect(muzzle?.z).toBeLessThan(-0.5);
  });

  it('animates legs and coat, and disposes cleanly', () => {
    const t = buildThomas();
    animateLegs(t, Math.PI / 2, 1);
    expect(t.leftLeg.rotation.x).toBeGreaterThan(0);
    expect(t.sway?.rotation.x).toBeGreaterThan(0);
    expect(() => t.dispose()).not.toThrow();
  });
});
