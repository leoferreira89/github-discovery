import * as THREE from 'three';
import { Physics } from './physics';

const DT = 1 / 60;

/** A standing Mixamo-named skeleton, 1.8 m, facing -z (toes ahead of the heels), arms at his sides. */
function standingMan(): { root: THREE.Group; head: THREE.Bone; hips: THREE.Bone } {
  const root = new THREE.Group();
  const bones = new Map<string, THREE.Bone>();
  const add = (name: string, parent: string | null, x: number, y: number, z: number) => {
    const b = new THREE.Bone();
    b.name = `mixamorig${name}`;
    const p = parent ? bones.get(parent)! : null;
    // Positions given in world: made local to the parent (no rotations in this rest pose).
    const pw = p ? p.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
    b.position.set(x - pw.x, y - pw.y, z - pw.z);
    (p ?? root).add(b);
    b.updateWorldMatrix(true, false);
    bones.set(name, b);
  };
  add('Hips', null, 0, 1.0, 0);
  add('Spine', 'Hips', 0, 1.1, 0);
  add('Spine1', 'Spine', 0, 1.22, 0);
  add('Spine2', 'Spine1', 0, 1.34, 0);
  add('Neck', 'Spine2', 0, 1.52, 0);
  add('Head', 'Neck', 0, 1.6, 0);
  add('HeadTop_End', 'Head', 0, 1.8, 0);
  for (const [s, x] of [['Left', 1], ['Right', -1]] as const) {
    add(`${s}Shoulder`, 'Spine2', 0.06 * x, 1.46, 0);
    add(`${s}Arm`, `${s}Shoulder`, 0.19 * x, 1.44, 0);
    add(`${s}ForeArm`, `${s}Arm`, 0.22 * x, 1.16, 0);
    add(`${s}Hand`, `${s}ForeArm`, 0.24 * x, 0.9, 0);
    add(`${s}UpLeg`, 'Hips', 0.1 * x, 0.94, 0);
    add(`${s}Leg`, `${s}UpLeg`, 0.1 * x, 0.5, 0);
    add(`${s}Foot`, `${s}Leg`, 0.1 * x, 0.08, 0.03);
    add(`${s}ToeBase`, `${s}Foot`, 0.1 * x, 0.02, -0.12);
  }
  root.updateWorldMatrix(true, true);
  return { root, head: bones.get('Head')!, hips: bones.get('Hips')! };
}

describe('Ragdoll (a dead man falling)', () => {
  let physics: Physics;

  beforeEach(async () => {
    physics = await Physics.create([]);
  });

  afterEach(() => physics.dispose());

  /**
   * Shot in the chest from in front: seconds until his head is below 0.6 m, where his head is in the end, and how high his
   * head still was when his hips had sunk to 0.55 m (a man going down at the knees, not toppling like a plank).
   */
  const fall = (impulse: number): { at: number; end: number; headAtKnees: number; rebound: number } => {
    const man = standingMan();
    const doll = physics.ragdoll(man.root, { x: 0, z: 0 }, { point: new THREE.Vector3(0, 1.3, -0.1), dir: new THREE.Vector3(0, 0, 1), impulse });
    expect(doll).not.toBeNull();
    const p = new THREE.Vector3();
    let at = Infinity;
    let headAtKnees = NaN;
    let low = Infinity;
    let rebound = 0;
    for (let i = 1; i <= 180; i++) {
      physics.step(DT);
      man.root.updateWorldMatrix(true, true);
      const h = man.head.getWorldPosition(p).y;
      if (Number.isNaN(headAtKnees) && man.hips.getWorldPosition(p).y < 0.55) headAtKnees = h;
      if (h < 0.6 && at === Infinity) at = i * DT;
      if (at !== Infinity) {
        low = Math.min(low, h);
        rebound = Math.max(rebound, h - low);
      }
    }
    return { at, end: man.head.getWorldPosition(p).y, headAtKnees, rebound };
  };

  it('crumples at the knees and folds over in about a second, not dropped like a sack (the user, 2026-12-20)', () => {
    // A pistol round (KILL_IMPULSE.bullet); a shotgun's load throws him down a little quicker.
    for (const [impulse, soonest] of [[45, 0.75], [140, 0.6]]) {
      const f = fall(impulse);
      expect(f.at).toBeGreaterThan(soonest);
      expect(f.at).toBeLessThan(1.4);
      expect(f.headAtKnees).toBeGreaterThan(0.9);
      expect(f.end).toBeLessThan(0.45);
      expect(f.rebound).toBeLessThan(0.15); // down, he stays down: nothing sits him back up
    }
  });

  it('still goes down when nothing pushes him', () => {
    const f = fall(0);
    expect(f.at).toBeLessThan(1.8);
    expect(f.end).toBeLessThan(0.5);
  });

  it('a body made limp again (to drag) has no strength left: it lies as it is', () => {
    const man = standingMan();
    const doll = physics.ragdoll(man.root, { x: 0, z: 0 }, undefined, false);
    const p = new THREE.Vector3();
    for (let i = 0; i < 30; i++) physics.step(DT);
    man.root.updateWorldMatrix(true, true);
    expect(doll).not.toBeNull();
    expect(man.head.getWorldPosition(p).y).toBeLessThan(1.2); // half a second: already well down
  });
});
