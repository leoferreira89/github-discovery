import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Humanoid } from './humanoid';
import { WEAPON_ORDER, WEAPONS, WeaponId } from './weapon';

/** Built by tools/blender/guns.py (pnpm model guns). */
export const GUNS_MODEL_URL = 'models/guns.glb';

interface GunModel {
  root: THREE.Object3D;
  muzzle: THREE.Object3D;
}

/**
 * The four gun models (spec 0008). Each one's origin is its rear grip, so it hangs on Thomas's `gun_mount` (his right
 * hand) with no offset; its `muzzle_<id>` empty is where shots leave.
 */
export class GunModels {
  private readonly guns = new Map<WeaponId, GunModel>();
  private mounted: { id: WeaponId | null; mount: THREE.Object3D } | null = null;
  private disposed = false;

  load(url = GUNS_MODEL_URL): Promise<void> {
    const draco = new DRACOLoader().setDecoderPath('draco/');
    return new GLTFLoader()
      .setDRACOLoader(draco)
      .loadAsync(url)
      .then((gltf) => {
        if (this.disposed) return;
        for (const id of WEAPON_ORDER) {
          const root = gltf.scene.getObjectByName(id);
          const muzzle = root?.getObjectByName(`muzzle_${id}`);
          if (!root || !muzzle) continue;
          root.removeFromParent();
          root.position.set(0, 0, 0);
          root.quaternion.identity();
          root.traverse((o) => {
            if (o instanceof THREE.Mesh) {
              o.castShadow = true;
              o.frustumCulled = false; // it rides a skinned hand
            }
          });
          this.guns.set(id, { root, muzzle });
        }
      })
      .catch((err: unknown) => console.warn('Gun models failed to load; keeping the built-in gun.', err))
      .finally(() => draco.dispose());
  }

  /**
   * Puts gun `id` in the hand (once both the guns and the rigged Thomas are in) and points the muzzle and grip at it.
   * Cheap when nothing changed: call it every frame.
   */
  equip(h: Humanoid, id: WeaponId | null): void {
    const mount = id && WEAPONS[id].grip === 'pistol' ? (h.pistolMount ?? h.gunMount) : h.gunMount;
    if (!mount || (this.mounted?.id === id && this.mounted.mount === mount)) return;
    if (id === null) {
      // Bare hands (spec 0023): the gun's away, the arms hang loose.
      if (this.mounted?.id) this.guns.get(this.mounted.id)?.root.removeFromParent();
      h.setGrip?.('none');
      this.mounted = { id: null, mount };
      return;
    }
    const gun = this.guns.get(id);
    if (!gun) return;
    if (this.mounted?.id) this.guns.get(this.mounted.id)?.root.removeFromParent();
    mount.add(gun.root);
    h.muzzle = gun.muzzle;
    h.setGrip?.(WEAPONS[id].grip);
    this.mounted = { id, mount };
  }

  /**
   * Where the gun in his hand throws its spent cases (world), the way it points and its right: false with no gun in it.
   * (Worked out from its grip and its muzzle: every gun here ejects to the right, just ahead of the grip.)
   */
  ejectPort(at: THREE.Vector3, along: THREE.Vector3, right: THREE.Vector3): boolean {
    const id = this.mounted?.id;
    const gun = id ? this.guns.get(id) : undefined;
    if (!id || !gun) return false;
    gun.root.getWorldPosition(at);
    gun.muzzle.getWorldPosition(along).sub(at);
    const length = along.length();
    if (length < 1e-3) return false;
    along.divideScalar(length);
    right.set(-along.z, 0, along.x).normalize();
    at.addScaledVector(along, Math.min(0.16, length * 0.4)).addScaledVector(right, 0.03);
    at.y += 0.04;
    return true;
  }

  dispose(): void {
    this.disposed = true;
    for (const { root } of this.guns.values()) {
      root.removeFromParent();
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
      });
    }
    this.guns.clear();
  }
}
