import * as THREE from 'three';
import { CameraBlur, easeBlur, faceInView, focusWanted, motionWanted, SLOW_ENTRY, type MotionMoment } from './camera-blur';

const still: MotionMoment = { playing: true, on: true, diving: false, takedown: false, sinceSlow: Infinity, sprinting: false, aim: 0 };

describe('motion blur (spec 0056 X4)', () => {
  it('is only in the action beats, lightest in a run', () => {
    expect(motionWanted(still)).toEqual({ amount: 0, push: 0 });
    const run = motionWanted({ ...still, sprinting: true });
    const dive = motionWanted({ ...still, diving: true });
    const down = motionWanted({ ...still, takedown: true });
    expect(run.amount).toBeGreaterThan(0);
    expect(run.amount).toBeLessThan(down.amount);
    expect(down.amount).toBeLessThan(dive.amount);
    expect(run.push).toBe(0);
  });

  it('marks slow motion coming on, not the whole of it', () => {
    expect(motionWanted({ ...still, sinceSlow: 0 }).push).toBe(1);
    expect(motionWanted({ ...still, sinceSlow: SLOW_ENTRY + 0.1 })).toEqual({ amount: 0, push: 0 });
  });

  it('is off when switched off, off Low, paused or in a talk; and less while he aims', () => {
    expect(motionWanted({ ...still, diving: true, on: false }).amount).toBe(0);
    expect(motionWanted({ ...still, diving: true, playing: false }).amount).toBe(0);
    expect(motionWanted({ ...still, diving: true, aim: 1 }).amount).toBeLessThan(0.4);
  });
});

describe('depth of field (spec 0056 X5)', () => {
  it('is for talks and flights, never in play, and gone before a flight ends', () => {
    expect(focusWanted({ on: true, talking: false, flight: null })).toBe(0);
    expect(focusWanted({ on: true, talking: true, flight: null })).toBe(1);
    expect(focusWanted({ on: true, talking: false, flight: 0.3 })).toBeCloseTo(0.5);
    expect(focusWanted({ on: true, talking: false, flight: 0.95 })).toBe(0);
    expect(focusWanted({ on: false, talking: true, flight: 0.3 })).toBe(0);
  });

  it('eases in and out, and ends at exactly nothing', () => {
    let v = 0;
    v = easeBlur(v, 1, 1 / 60);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(0.2);
    for (let i = 0; i < 90; i++) v = easeBlur(v, 1, 1 / 60);
    expect(v).toBeGreaterThan(0.95);
    let n = 0;
    while (v > 0 && n < 200) {
      v = easeBlur(v, 0, 1 / 60);
      n++;
    }
    expect(v).toBe(0);
    expect(n).toBeLessThan(40);
  });

  it('looks at whoever is in the middle of the view, never at Thomas, and at nobody if there is nobody', () => {
    const scene = new THREE.Scene();
    const person = (x: number, z: number): THREE.Object3D => {
      const root = new THREE.Group();
      const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
      const head = new THREE.Bone();
      head.name = 'mixamorigHead';
      head.position.y = 1.6;
      mesh.add(head);
      mesh.bind(new THREE.Skeleton([head]));
      root.add(mesh);
      root.position.set(x, 0, z);
      scene.add(root);
      return root;
    };
    const thomas = person(0, 0);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0.4, 1.8, 2.5);
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    expect(faceInView(scene, camera, thomas, thomas.position)).toBeNull();
    const talker = person(0.3, -2);
    person(-3, -2.5);
    person(0.3, -12);
    scene.updateMatrixWorld(true);
    const face = faceInView(scene, camera, thomas, thomas.position);
    expect(face?.parent?.parent).toBe(talker);
  });
});

describe('the blur pass', () => {
  it('has nothing to draw while both are off, and never both at once', () => {
    const b = new CameraBlur(new THREE.PerspectiveCamera());
    expect(b.kind).toBeNull();
    b.motion = 0.5;
    expect(b.kind).toBe('motion');
    b.focus = 0.5;
    expect(b.kind).toBe('focus');
    const draws = { count: 0, setRenderTarget: () => draws.count++, render: () => draws.count++ };
    b.focus = b.motion = 0;
    const rt = new THREE.WebGLRenderTarget(4, 4);
    b.render(draws as unknown as THREE.WebGLRenderer, rt, rt, 1 / 60);
    expect(draws.count).toBe(0);
    b.dispose();
  });
});
