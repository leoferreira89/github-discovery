import * as THREE from 'three';
import { propLoader } from '../../prop-loader';
import { mergeStatic } from '../static-batch';
import type { DockKit } from './dock-kit';
import { type Foot, lorry } from './dock-yard';

/**
 * Dock Seven's lorries (2026-12-20, the user: "the trucks on dock seven are sloppy, do better"): two 1940s
 * long-nose trucks from ChatGPT turnaround sheets, through Hunyuan3D (shape, then paint) and car_painted.py, as
 * Draco GLBs in models/hy/dock (tools/blender/dock_trucks.sh): one under a canvas tilt, one with a stake bed and a
 * tarpaulin over crates. Each stands over its collision box (dock-layout's, made the truck's size). Until its model is
 * in, a slot holds only an unseen box of its size (so the far culling puts it in its zone's slab); if a model cannot
 * load, the old procedural lorry is built there instead.
 */

export type TruckKind = 'tilt' | 'stake';

export interface TruckSlot {
  kind: TruckKind;
  /** Its own group (kept whole by the batchers): the model goes in it. */
  group: THREE.Group;
  foot: Foot;
  /** Its cab to the east (+x), or the west. */
  cabEast: boolean;
}

const URL = (kind: TruckKind): string => `models/hy/dock/truck_${kind}.glb`;
/** The procedural stand-in's look, by kind (the old lorries'). */
const OLD = { tilt: { bed: 'tilt', colour: 0x26302a }, stake: { bed: 'stake', colour: 0x3a2523 } } as const;

/** A slot for a lorry over `f`. */
export function truckSlot(kit: DockKit, group: THREE.Object3D, kind: TruckKind, f: Foot, cabEast: boolean, bounds: THREE.Material): TruckSlot {
  const g = new THREE.Group();
  g.name = `dock-truck-${kind}`;
  group.add(g);
  // Unseen: it gives the slot its size until the model is in.
  const box = new THREE.Mesh(kit.unit, bounds);
  box.position.set(f.cx, f.h / 2, f.cz);
  box.scale.set(f.l, f.h, f.w);
  box.visible = false;
  box.name = 'bounds';
  g.add(box);
  return { kind, group: g, foot: f, cabEast };
}

/** Loads the two models once and puts a copy in each slot (front to the cab's end); the old lorry where one fails. */
export function loadTrucks(kit: DockKit, slots: readonly TruckSlot[]): Promise<void> {
  const fallback = (s: TruckSlot): void => {
    const box = s.group.getObjectByName('bounds');
    if (box) s.group.remove(box);
    lorry(kit, s.group, s.foot, { cabEast: s.cabEast, ...OLD[s.kind] });
    mergeStatic(s.group, { bag: kit.bag });
  };
  if (typeof window === 'undefined' || typeof document === 'undefined' || !('fetch' in window)) {
    for (const s of slots) fallback(s);
    return Promise.resolve();
  }
  const loader = propLoader();
  const kinds = [...new Set(slots.map((s) => s.kind))];
  const jobs = kinds.map((kind) =>
    loader
      .loadAsync(URL(kind))
      .then((gltf) => {
        // One worn material per kind: the painted albedo, no clear coat (they are not new), the dock's reflections.
        const mats = new Map<THREE.Material, THREE.MeshStandardMaterial>();
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          kit.bag.track(m.geometry);
          const old = m.material as THREE.MeshStandardMaterial;
          let mat = mats.get(old);
          if (!mat) {
            mat = kit.bag.track(new THREE.MeshStandardMaterial({ map: old.map, roughness: 0.66, metalness: 0.18, envMap: kit.envMap, envMapIntensity: 0.45 }));
            if (old.map) kit.bag.track(old.map);
            mats.set(old, mat);
            old.dispose();
          }
          m.material = mat;
          m.castShadow = m.receiveShadow = true;
        });
        for (const s of slots) {
          if (s.kind !== kind) continue;
          const model = gltf.scene.clone();
          // Its front is glTF −z: turned to +x for a cab to the east, −x for the west.
          model.rotation.y = s.cabEast ? -Math.PI / 2 : Math.PI / 2;
          model.position.set(s.foot.cx, 0, s.foot.cz);
          s.group.add(model);
        }
      })
      .catch(() => {
        console.warn(`Dock truck ${kind} failed to load; building the old lorry.`);
        for (const s of slots) if (s.kind === kind) fallback(s);
      }),
  );
  return Promise.all(jobs).then(() => undefined); // the shared loader's decoders stay up for the next props
}
