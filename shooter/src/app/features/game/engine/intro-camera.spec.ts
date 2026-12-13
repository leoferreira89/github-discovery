import * as THREE from 'three';
import { easeInOut, IntroCamera } from './intro-camera';
import { INTRO_SHOT } from './map/layout';

describe('IntroCamera (spec 0007)', () => {
  function endCamera(): THREE.PerspectiveCamera {
    const c = new THREE.PerspectiveCamera();
    c.position.set(-64.1, 2.3, 6.1);
    c.rotation.set(-0.15, 0, 0, 'YXZ');
    c.updateMatrixWorld();
    return c;
  }

  it('eases from 0 to 1', () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBeCloseTo(0.5);
  });

  it('starts at the shot and lands exactly on the gameplay camera pose', () => {
    const end = endCamera();
    const intro = new IntroCamera();
    intro.start(INTRO_SHOT, end);
    const cam = new THREE.PerspectiveCamera();
    intro.update(0, cam);
    const [x, y, z] = INTRO_SHOT.path[0];
    expect(cam.position.distanceTo(new THREE.Vector3(x, y, z))).toBeLessThan(0.01);

    let done = false;
    let steps = 0;
    while (!done && steps < 2000) {
      done = intro.update(1 / 60, cam);
      steps++;
    }
    expect(done).toBe(true);
    expect(steps).toBeCloseTo(INTRO_SHOT.duration * 60, -1);
    expect(cam.position.distanceTo(end.position)).toBeLessThan(1e-6);
    expect(cam.quaternion.angleTo(end.quaternion)).toBeLessThan(1e-6);
    expect(intro.active).toBe(false);
  });

  it('is already close to the end pose just before landing (no snap)', () => {
    const end = endCamera();
    const intro = new IntroCamera();
    intro.start(INTRO_SHOT, end);
    const cam = new THREE.PerspectiveCamera();
    intro.update(INTRO_SHOT.duration - 1 / 60, cam);
    expect(cam.position.distanceTo(end.position)).toBeLessThan(0.05);
    expect(cam.quaternion.angleTo(end.quaternion)).toBeLessThan(0.02);
  });

  it('skips straight to the end pose', () => {
    const end = endCamera();
    const intro = new IntroCamera();
    intro.start(INTRO_SHOT, end);
    const cam = new THREE.PerspectiveCamera();
    intro.update(0.5, cam);
    intro.finish(cam);
    expect(cam.position.distanceTo(end.position)).toBeLessThan(1e-6);
    expect(intro.active).toBe(false);
  });
});
