import * as THREE from 'three';
import { collisionBoxes, LOOSE_PROPS, PROPS } from './map/layout';
import { Physics } from './physics';

const DT = 1 / 60;

/** A loose prop group standing at (x, z). */
function propRoot(x: number, z: number): THREE.Group {
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  root.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, 0.6)));
  return root;
}

describe('Physics (spec 0006)', () => {
  let physics: Physics;

  beforeEach(async () => {
    // A wall across x = 3..4.
    physics = await Physics.create([{ minX: 3, maxX: 4, minZ: -5, maxZ: 5, minY: 0, maxY: 3 }]);
  });

  afterEach(() => physics.dispose());

  it('stops a character at a wall and keeps it on the ground', () => {
    const c = physics.addCharacter(0.45, 1.8, 0, 0, 0);
    let res = c.move({ x: 0, y: 0, z: 0 });
    for (let i = 0; i < 120; i++) {
      res = c.move({ x: 0.1, y: -0.05, z: 0 });
      physics.step(DT);
    }
    expect(res.x).toBeLessThan(3 - 0.4);
    expect(res.x).toBeGreaterThan(2);
    expect(res.y).toBeCloseTo(0, 1);
    expect(res.grounded).toBe(true);
  });

  it('lets a walking character push a loose prop', () => {
    const root = propRoot(1.5, 0);
    physics.addLoose('crate', root);
    const c = physics.addCharacter(0.45, 1.8, 0, 0, 0);
    for (let i = 0; i < 60; i++) {
      c.move({ x: 0.05, y: -0.05, z: 0 });
      physics.step(DT);
    }
    expect(root.position.x).toBeGreaterThan(1.6);
  });

  it('knocks a prop along the shot when a bullet hits it', () => {
    const root = propRoot(-3, 0);
    physics.addLoose('trashCan', root);
    root.updateMatrixWorld();
    physics.shove(root, new THREE.Vector3(-3, 0.8, 0.3), new THREE.Vector3(0, 0, -1), 18);
    for (let i = 0; i < 60; i++) physics.step(DT);
    // It tips over its base, so follow its centre.
    root.updateMatrixWorld();
    const centre = root.localToWorld(new THREE.Vector3(0, 0.47, 0));
    expect(centre.z).toBeLessThan(-0.2);
    expect(root.userData['prop']).toBe(root);
  });

  it('gives loose props no static collision box', () => {
    const loose = PROPS.filter((p) => LOOSE_PROPS.has(p.kind));
    expect(loose.length).toBeGreaterThan(0);
    const boxes = collisionBoxes();
    for (const p of loose) {
      expect(boxes.some((b) => p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ && b.maxY < 1.5)).toBe(false);
    }
  });
});
