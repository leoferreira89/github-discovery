import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { WKit } from './whitlock-kit';
import { wx, type WhitlockSolid } from './whitlock-layout';

/**
 * Linden Avenue's cars (map 3, 2026-12-21): four of the 1940s fleet (spec 0010), in two LODs, each on one atlas
 * (tools/blender/linden_cars.py): the full models while the camera is down on the avenue, cut-down ones for the
 * Whitlock's budget from the landings and roofs. The parked ones of a zone are baked into one mesh a LOD (one draw);
 * the patrol car is a group of its own with both LODs in it (it goes when he is up on the roofs: Whitlock.setPolice).
 */

export const LINDEN_CARS_URL = 'models/hy/linden_cars.glb';
export const LINDEN_CARS_NEAR_URL = 'models/hy/linden_cars_near.glb';
export type CarLod = 'far' | 'near';
export type LindenKind = 'sedan40' | 'coupe40' | 'van40' | 'police40';
const KINDS: readonly LindenKind[] = ['sedan40', 'coupe40', 'van40', 'police40'];
/**
 * Each car's triangles (linden_cars.glb's: tools/blender/cars40.sh linden cuts them so), counted into its zone as the
 * facade kit's are (whitlock.spec.ts). The prowl car, which he talks beside at the cordon, gets the most.
 */
export const LINDEN_TRIS: Readonly<Record<LindenKind, number>> = { sedan40: 1500, coupe40: 1500, van40: 1500, police40: 2100 };
/** The near LOD's (linden_cars_near.glb: the fleet's own 12k models). */
export const LINDEN_NEAR_TRIS: Readonly<Record<LindenKind, number>> = { sedan40: 12000, coupe40: 12000, van40: 12000, police40: 12000 };
/** Its size (length, width, height): the GLB's, and the solids' in whitlock-layout.ts. */
export const LINDEN_SIZE: Readonly<Record<LindenKind, readonly [number, number, number]>> = {
  sedan40: [5.2, 1.93, 1.75],
  coupe40: [5.1, 1.94, 1.72],
  van40: [5.3, 1.97, 1.91],
  police40: [5.2, 1.97, 2.08],
};

/** A car's geometry by kind (position, normal, uv), front at −z, centred on the ground. */
export type CarSource = Map<LindenKind, THREE.BufferGeometry>;

interface Placed {
  kind: LindenKind;
  /** The car's matrix in its zone (or in its own group). */
  matrix: THREE.Matrix4;
  zone: THREE.Group;
  own?: THREE.Group;
}

export class LindenCars {
  private readonly placed: Placed[] = [];
  private readonly material: Record<CarLod, THREE.MeshStandardMaterial>;
  /** Each LOD's meshes (the zones' parked ones and the patrol car's), shown one LOD at a time. */
  private readonly meshes: Record<CarLod, THREE.Mesh[]> = { far: [], near: [] };
  private near = false;

  constructor(private readonly w: WKit) {
    const mat = (): THREE.MeshStandardMaterial =>
      w.bag.track(new THREE.MeshStandardMaterial({ color: 0x3a3a3c, roughness: 0.35, metalness: 0.3, envMap: w.k.envMap, envMapIntensity: 1 }));
    this.material = { far: mat(), near: mat() };
  }

  /**
   * The full models (the camera down on the avenue) or the cut ones. The triangles counted (tris) follow; the meshes
   * too once the near LOD is in (until then, or if it failed to load, the cut ones stay).
   */
  setNear(near: boolean): void {
    this.near = near;
    const show = near && this.meshes.near.length > 0;
    for (const m of this.meshes.far) m.visible = !show;
    for (const m of this.meshes.near) m.visible = show;
  }

  /** A car standing on a solid, nose east (facing 1) or west (−1), baked into its zone's car mesh. */
  park(zone: THREE.Group, s: WhitlockSolid, kind: LindenKind, facing: 1 | -1): void {
    this.placed.push({ kind, zone, matrix: carMatrix(s, facing) });
  }

  /** A car in a group of its own (kept out of the batches), at the solid's centre and turned its way. */
  own(zone: THREE.Group, s: WhitlockSolid, kind: LindenKind, facing: 1 | -1, name: string): THREE.Group {
    const g = new THREE.Group();
    g.name = name;
    carMatrix(s, facing).decompose(g.position, g.quaternion, g.scale);
    zone.add(g);
    this.w.keep.push(g);
    this.placed.push({ kind, zone, matrix: new THREE.Matrix4(), own: g });
    return g;
  }

  /** The triangles the cars put in a zone (all of them, as if in view), in the LOD shown. */
  tris(zone: THREE.Object3D): number {
    const per = this.near ? LINDEN_NEAR_TRIS : LINDEN_TRIS;
    let n = 0;
    for (const p of this.placed) if (p.zone === zone) n += per[p.kind];
    return n;
  }

  /**
   * Loads both LODs' GLBs and bakes them in, the cut ones first (the near one is the bigger file). If the cut ones cannot
   * load each car stands in as a dark box of its size; if the near ones cannot, the cut ones stay up close too.
   */
  load(): Promise<void> {
    const draco = new DRACOLoader().setDecoderPath('draco/');
    const loader = new GLTFLoader().setDRACOLoader(draco);
    return this.loadLod(loader, 'far', LINDEN_CARS_URL)
      .catch((err: unknown) => {
        console.warn("Linden Avenue's cars did not load; they stand in as boxes.", err);
        this.bake(boxCars());
      })
      .then(() => this.loadLod(loader, 'near', LINDEN_CARS_NEAR_URL))
      .catch((err: unknown) => console.warn("Linden Avenue's near cars did not load; the cut ones stay.", err))
      .finally(() => draco.dispose());
  }

  private loadLod(loader: GLTFLoader, lod: CarLod, url: string): Promise<void> {
    const material = this.material[lod];
    return loader
      .loadAsync(url)
      .then((gltf) => {
        const src: CarSource = new Map();
        for (const kind of KINDS) {
          const m = gltf.scene.getObjectByName(`linden_${kind}`) as THREE.Mesh | undefined;
          if (!m?.isMesh) continue;
          m.updateWorldMatrix(true, false);
          src.set(kind, m.geometry.clone().applyMatrix4(m.matrixWorld));
          const mat = m.material as THREE.MeshStandardMaterial;
          if (mat.map && !material.map) {
            material.map = this.w.bag.track(mat.map);
            material.color.set(0xffffff);
            material.needsUpdate = true;
          }
        }
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.geometry.dispose();
          (m.material as THREE.Material).dispose();
        });
        this.bake(src, lod);
      });
  }

  /** A LOD: one mesh of each zone's parked cars, one in each car's own group. */
  bake(src: CarSource, lod: CarLod = 'far'): void {
    const material = this.material[lod];
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, name: string): void => {
      const m = new THREE.Mesh(this.w.bag.track(geo), material);
      m.name = name;
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      this.meshes[lod].push(m);
    };
    const byZone = new Map<THREE.Group, THREE.BufferGeometry[]>();
    for (const p of this.placed) {
      const g = src.get(p.kind) ?? src.get('sedan40');
      if (!g) continue;
      if (p.own) {
        add(p.own, g.clone(), `whitlock-car-${p.kind}${lod === 'near' ? '-near' : ''}`);
        continue;
      }
      const list = byZone.get(p.zone) ?? [];
      list.push(g.clone().applyMatrix4(p.matrix));
      byZone.set(p.zone, list);
    }
    for (const [zone, list] of byZone) {
      const geo = mergeGeometries(list);
      for (const g of list) g.dispose();
      if (geo) add(zone, geo, `${zone.name}-cars${lod === 'near' ? '-near' : ''}`);
    }
    for (const g of src.values()) g.dispose();
    this.setNear(this.near);
  }
}

/** The car's place on its solid: centred, on the ground, its nose (−z) east or west. */
function carMatrix(s: WhitlockSolid, facing: 1 | -1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(wx((s.x0 + s.x1) / 2), s.y0, (s.z0 + s.z1) / 2),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (facing > 0 ? -1 : 1) * (Math.PI / 2)),
    new THREE.Vector3(1, 1, 1),
  );
}

/** Stand-ins (the tests, or a failed load): each car a box of its size. */
export function boxCars(): CarSource {
  const out: CarSource = new Map();
  for (const kind of KINDS) {
    const [l, w, h] = LINDEN_SIZE[kind];
    out.set(kind, new THREE.BoxGeometry(w, h * 0.8, l).translate(0, h * 0.4 + 0.1, 0));
  }
  return out;
}
