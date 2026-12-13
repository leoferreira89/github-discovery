import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Pedestrians } from '../pedestrians';
import type { RoomPerson } from './bar';

interface Figure {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
}

/**
 * The people who stay inside a room (spec 0025): the street's own figures (ped GLBs), cloned and set at their places,
 * each playing one clip (standing, smoking, sitting at a table) from a different moment so nobody moves in step. They
 * are only drawn and animated while Thomas is in the room.
 */
export class RoomPeople {
  private readonly figures: Figure[] = [];
  private shown = false;

  constructor(
    private readonly scene: THREE.Scene,
    peds: Pedestrians,
    people: readonly RoomPerson[],
  ) {
    for (const p of people) {
      const fig = peds.figure(p.name, p.role);
      const clip = fig?.clips.get(p.clip);
      if (!fig || !clip) continue;
      const root = cloneSkinned(fig.scene);
      root.position.set(p.x, 0, p.z);
      root.rotation.y = p.yaw;
      root.visible = false;
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.castShadow = true;
        o.frustumCulled = false;
        if (p.tint === undefined) return;
        // Their clothes another colour; skin and hair stay.
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const tinted = mats.map((m) => {
          const s = m as THREE.MeshStandardMaterial;
          if (!/coat|jacket|suit|cloth|trouser|vest/i.test(s.name)) return s;
          const c = s.clone();
          c.color.setHex(p.tint ?? 0xffffff);
          return c;
        });
        o.material = Array.isArray(o.material) ? tinted : tinted[0];
      });
      const mixer = new THREE.AnimationMixer(root);
      const a = mixer.clipAction(clip);
      a.play();
      a.time = Math.random() * clip.duration;
      scene.add(root);
      this.figures.push({ root, mixer });
    }
  }

  show(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    for (const f of this.figures) f.root.visible = on;
  }

  update(dt: number): void {
    if (!this.shown) return;
    for (const f of this.figures) f.mixer.update(dt);
  }

  dispose(): void {
    for (const f of this.figures) {
      f.mixer.stopAllAction();
      this.scene.remove(f.root);
    }
    this.figures.length = 0;
  }
}
