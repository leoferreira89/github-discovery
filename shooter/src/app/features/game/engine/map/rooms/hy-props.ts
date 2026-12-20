import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ResourceBag } from '../kit';
import type { RoomKit } from './room-kit';

/** One model on its own (spec 0054: the back room's crates, drawn instanced): its scene, or a rejection. */
export function loadProp(dir: string, name: string): Promise<THREE.Object3D> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !('fetch' in window)) return Promise.reject(new Error('no browser'));
  const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('draco/'));
  return loader.loadAsync(`models/hy/${dir}/prop_${name}.glb`).then((gltf) => gltf.scene);
}

/** Width × depth × height (metres) of each model, for its stand-in box and its collision. */
export type PropSizes<N extends string> = Readonly<Record<N, readonly [number, number, number]>>;

/**
 * Places Hunyuan props (models/hy/<dir>/prop_<name>.glb, front to +z) in a room: each starts as a box of its size and
 * becomes the model once that loads; a model that fails to load leaves its boxes.
 */
export function hyProps<N extends string>(k: RoomKit, bag: ResourceBag, dir: string, sizes: PropSizes<N>) {
  const slots: { name: N; at: THREE.Group }[] = [];
  const standIn = k.std(0x3a2a1e, 0.8);
  /** Puts `name` at (x, z), turned rotY, standing at height y; solid: Thomas can't walk through it. `parent`: the room
   * by default (spec 0054: the back room keeps its props in a group of their own, merged once they have loaded). */
  const prop = (name: N, x: number, z: number, rotY: number, y = 0, solid = true, parent: THREE.Object3D = k.group) => {
    const p = k.piece(x, z, rotY, parent);
    p.position.y = y;
    const [w, d, h] = sizes[name];
    const box = k.block(p, standIn, w, h, d, 0, 0, 0);
    box.name = 'standIn';
    slots.push({ name, at: p });
    if (solid) k.solidAt(x, z, w, d, y + h, Math.abs(Math.sin(rotY)) > 0.5);
    return p;
  };
  /** Puts `name` inside `parent` (a wall's frame, a piece) at its local (x, y, z), turned rotY. Never solid. */
  const attach = (name: N, parent: THREE.Object3D, x: number, y: number, z: number, rotY = 0) => {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    p.rotation.y = rotY;
    parent.add(p);
    const [w, d, h] = sizes[name];
    const box = k.block(p, standIn, w, h, d, 0, 0, 0);
    box.name = 'standIn';
    slots.push({ name, at: p });
    return p;
  };
  /** Loads the models; `onLoad` sees each placed copy (its named nodes: a drawer to slide, a picture to re-map). Settles
   * once every model has loaded or failed. */
  const load = (onLoad?: (name: N, model: THREE.Object3D, at: THREE.Group) => void): Promise<void> => {
    if (typeof window === 'undefined' || typeof document === 'undefined' || !('fetch' in window)) return Promise.resolve();
    const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('draco/'));
    const all: Promise<void>[] = [];
    for (const name of new Set(slots.map((s) => s.name))) {
      const one = loader
        .loadAsync(`models/hy/${dir}/prop_${name}.glb`)
        .then((gltf) => {
          gltf.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            m.castShadow = m.receiveShadow = true;
            bag.track(m.geometry);
            for (const mat of Array.isArray(m.material) ? m.material : [m.material]) bag.track(mat);
          });
          for (const s of slots) {
            if (s.name !== name) continue;
            const old = s.at.getObjectByName('standIn');
            if (old) s.at.remove(old);
            const model = gltf.scene.clone();
            s.at.add(model);
            onLoad?.(name, model, s.at);
          }
        })
        .catch(() => console.warn(`Prop ${dir}/${name} failed to load; keeping its stand-in.`));
      all.push(one);
    }
    return Promise.all(all).then(() => undefined);
  };
  return { prop, attach, load };
}
