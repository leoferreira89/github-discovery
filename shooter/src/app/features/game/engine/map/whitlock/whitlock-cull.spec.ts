import * as THREE from 'three';
import { MOON_CASTERS } from '../moon-shadow';
import { castersOnly, flatSight, insideFlat, throughFlat } from './whitlock-cull';
import { HER_WINDOWS } from './whitlock-kit';
import { HER_FLOOR, wx } from './whitlock-layout';

const eyeY = HER_FLOOR + 1.6;

function look(x: number, z: number, at: THREE.Vector3): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 250);
  cam.position.set(wx(x), eyeY, z);
  cam.lookAt(at);
  cam.updateMatrixWorld();
  return cam;
}

describe('what is seen from inside her flat (spec 0056 E4)', () => {
  it('never drops a side while any corner of one of its windows is on the screen', () => {
    const p = new THREE.Vector3();
    for (let x = 31; x <= 49; x += 3) {
      for (let z = -19; z <= -7; z += 2) {
        for (let a = 0; a < 24; a++) {
          const t = (a / 24) * Math.PI * 2;
          const cam = look(x, z, new THREE.Vector3(wx(x) + Math.sin(t) * 5, eyeY + ((a % 3) - 1) * 1.5, z + Math.cos(t) * 5));
          const s = flatSight(cam, cam.position);
          expect(s.inside).toBe(true);
          const onScreen = (wxx: number, y: number, zz: number): boolean => {
            p.set(wxx, y, zz).applyMatrix4(cam.matrixWorldInverse);
            if (p.z > -0.05) return false;
            p.applyMatrix4(cam.projectionMatrix);
            return Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1;
          };
          const f = HER_WINDOWS.front;
          const front = f.bays.some((b) => [-1, 1].some((k) => [0, 1].some((v) => onScreen(wx(b) + (k * f.w) / 2, f.y + v * f.h, -6))));
          const back = HER_WINDOWS.back.some((b) => [-1, 1].some((k) => [0, 1].some((v) => onScreen(wx(b.x) + (k * b.w) / 2, b.y + v * b.h, -20))));
          if (front) expect(s.front, `front from ${x},${z} turn ${a}`).toBe(true);
          if (back) expect(s.back, `back from ${x},${z} turn ${a}`).toBe(true);
        }
      }
    }
  });

  it('drops the side he has his back to', () => {
    const south = flatSight(look(40, -12, new THREE.Vector3(wx(40), eyeY, 0)), new THREE.Vector3(wx(40), eyeY, -12));
    expect([south.front, south.back]).toEqual([true, false]);
    const north = flatSight(look(40, -12, new THREE.Vector3(wx(40), eyeY, -30)), new THREE.Vector3(wx(40), eyeY, -12));
    expect([north.front, north.back]).toEqual([false, true]);
  });

  it('says nothing once the eye is in a wall, outside or above', () => {
    for (const [x, y, z] of [[40, eyeY, -20.5], [40, eyeY, -5.9], [30.1, eyeY, -12], [40, 15, -12], [40, 2, 0]] as const) {
      const eye = new THREE.Vector3(wx(x), y, z);
      expect(insideFlat(eye)).toBe(false);
      const s = flatSight(look(x, z, new THREE.Vector3(wx(x), y, z - 5)), eye);
      expect([s.front, s.back]).toEqual([true, true]);
    }
  });

  it('from the fire escape: the avenue only through a back window and a front one in line', () => {
    const bed = HER_WINDOWS.back[1].x;
    expect(throughFlat(new THREE.Vector3(wx(bed), eyeY, -21.5))).toBe(true);
    // At the landing's far end every line in by a window runs into the flat's side walls.
    expect(throughFlat(new THREE.Vector3(wx(43), eyeY, -20.5))).toBe(false);
    expect(throughFlat(new THREE.Vector3(wx(43), eyeY, -20))).toBe(true);
  });

  it('a group out of view still casts, is still met by rays where it must be, and comes back as it was', () => {
    const g = new THREE.Group();
    const wall = new THREE.Mesh();
    wall.castShadow = true;
    const sign = new THREE.Mesh();
    const floor = new THREE.Mesh();
    const lamp = new THREE.PointLight();
    g.add(wall, sign, floor, lamp);
    const was = [wall, sign, floor, lamp].map((o) => o.layers.mask);
    castersOnly(g, true, new Set([floor]));
    expect(wall.layers.mask).toBe(1 << MOON_CASTERS);
    expect(sign.layers.mask).toBe(0);
    expect(floor.layers.mask).toBe(1);
    expect(lamp.layers.mask).toBe(1);
    castersOnly(g, false, new Set([floor]));
    expect([wall, sign, floor, lamp].map((o) => o.layers.mask)).toEqual(was);
  });
});
