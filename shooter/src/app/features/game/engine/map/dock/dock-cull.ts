import * as THREE from 'three';
import type { ResourceBag } from '../kit';
import { mergeStatic } from '../static-batch';

/**
 * Dock Seven's far culling (spec 0043, performance): the strip is 205 m long and its fog (FogExp2 at 0.024) has
 * everything past about 110 m of view depth, but the camera sees 250 m, so from the gate road the whole dock was drawn
 * into the mist. Here the scenery is sorted into slabs across the strip's length, one per zone (each thing into the
 * slab its middle is in), each slab is batched on its own, and a slab is hidden while all of it lies deeper in the view
 * than the fog lets anything through. Zones, as they are what a gate shuts off: in the street's 60 m cells, split at
 * z = 0 too, a material came to up to eight draws over the dock where a zone's slab has one.
 *
 * The test is the fog's own measure: three fogs by view depth (the distance along the camera's forward axis), not by
 * distance, so a slab is hidden only when the nearest corner of its box is past HIDE_DEPTH along the view. Behind the
 * camera the depth is negative, so what is behind him stays (the frustum drops it, and its shadow may still fall in
 * view). Shown again under SHOW_DEPTH, so it does not flicker at the edge. It runs every frame, as the camera can turn
 * half round between two frames: a slab is one dot product, cheaper than the frustum test three runs anyway.
 *
 * Not sorted into slabs:
 * - what is longer than LONG (the ground, the north wall, the water, the puddles): one batch per material, always drawn;
 * - what the fog does not touch (the far shore, the skyline: meant to be seen through the mist): one batch, always;
 * - lights (the pool reads them, where they are) and `never` (the boat, the beam, the gulls: they move far). The boat
 *   and the mist are tested with `shows` on their own (dock.ts).
 */

/** Past this view depth (m) a slab is hidden: the fog lets 0.03% through (exp(-(0.024 · 120)²)). */
export const HIDE_DEPTH = 120;
/** Under this it is shown again. */
export const SHOW_DEPTH = 112;
/** Longer than this (m along the strip), a thing is not sorted into a slab but always drawn. */
export const LONG = 50;

export interface Slab {
  group: THREE.Group;
  /** World bounds of all it holds (what moves, at both ends of its travel). */
  box: THREE.Box3;
  /** The box as centre and half-size, for the depth test. */
  centre: THREE.Vector3;
  half: THREE.Vector3;
}

const tmpBox = new THREE.Box3();

export class DockCull {
  readonly slabs: Slab[] = [];
  /** What is never hidden: the long things, and the fogless far ones (each batched as one). */
  readonly long = new THREE.Group();
  readonly far = new THREE.Group();
  private readonly byObject = new Map<THREE.Object3D, Slab>();
  private readonly dir = new THREE.Vector3();
  private readonly pos = new THREE.Vector3();
  private live = false;

  /**
   * Sorts `root`'s children (built in world space, `root` at the origin) into slabs between `edges` (world x), then
   * batches each: `keep` is left as it is (it moves, hides, or is looked up), small things stop casting as on the street.
   */
  constructor(
    root: THREE.Group,
    opts: { edges: readonly number[]; never: ReadonlySet<THREE.Object3D>; keep: ReadonlySet<THREE.Object3D>; shadowMinRadius: number; bag: ResourceBag },
  ) {
    root.updateMatrixWorld(true);
    this.long.name = 'dock-long';
    this.far.name = 'dock-far';
    const byIndex = new Map<number, Slab>();
    for (const c of [...root.children]) {
      if (opts.never.has(c)) continue;
      const kind = sort(c);
      if (kind === 'stay') continue;
      if (kind === 'far') {
        this.far.attach(c);
        continue;
      }
      tmpBox.setFromObject(c);
      if (tmpBox.isEmpty()) continue;
      if (tmpBox.max.x - tmpBox.min.x > LONG) {
        this.long.attach(c);
        continue;
      }
      const mid = (tmpBox.min.x + tmpBox.max.x) / 2;
      const i = opts.edges.filter((e) => e <= mid).length;
      let slab = byIndex.get(i);
      if (!slab) {
        const group = new THREE.Group();
        group.name = `dock-slab ${i}`;
        slab = { group, box: new THREE.Box3(), centre: new THREE.Vector3(), half: new THREE.Vector3() };
        byIndex.set(i, slab);
        this.slabs.push(slab);
      }
      slab.box.union(tmpBox);
      slab.group.attach(c);
      this.byObject.set(c, slab);
    }
    root.add(this.long, this.far, ...this.slabs.map((s) => s.group));
    const batch = { keep: opts.keep, shadowMinRadius: opts.shadowMinRadius, bag: opts.bag };
    mergeStatic(this.long, batch);
    mergeStatic(this.far, batch);
    for (const s of this.slabs) {
      mergeStatic(s.group, batch);
      this.fit(s);
    }
  }

  /** Every group this made (the street's batching is to leave them be: they are batched already). */
  get groups(): THREE.Object3D[] {
    return [this.long, this.far, ...this.slabs.map((s) => s.group)];
  }

  /** The slab holding `o` (one of the root's children as built), if it was sorted into one. */
  slabOf(o: THREE.Object3D): Slab | undefined {
    return this.byObject.get(o);
  }

  /** Grows `o`'s slab by `o`'s bounds as they are now (call with a moving thing at the other end of its travel). */
  cover(o: THREE.Object3D): void {
    const s = this.byObject.get(o);
    if (!s) return;
    o.updateMatrixWorld(true);
    s.box.union(tmpBox.setFromObject(o));
    this.fit(s);
  }

  /** Hides the slabs wholly past the fog for this camera; with no camera, shows them all. */
  update(camera: THREE.Camera | null | undefined): void {
    this.live = !!camera;
    if (!camera) {
      for (const s of this.slabs) s.group.visible = true;
      return;
    }
    camera.getWorldDirection(this.dir);
    camera.getWorldPosition(this.pos);
    for (const s of this.slabs) s.group.visible = this.shows(s.centre, s.half, s.group.visible);
  }

  /**
   * Whether a box (centre, half-size) is to be drawn for the camera of the last update, given whether it is now:
   * hidden past HIDE_DEPTH, shown again under SHOW_DEPTH. Without a camera, yes.
   */
  shows(centre: THREE.Vector3, half: THREE.Vector3, shown: boolean): boolean {
    if (!this.live) return true;
    const d = this.dir;
    const p = this.pos;
    // The nearest corner's depth: the centre's, less the box's reach along the view.
    const depth = (centre.x - p.x) * d.x + (centre.y - p.y) * d.y + (centre.z - p.z) * d.z - (half.x * Math.abs(d.x) + half.y * Math.abs(d.y) + half.z * Math.abs(d.z));
    return shown ? depth <= HIDE_DEPTH : depth < SHOW_DEPTH;
  }

  private fit(s: Slab): void {
    // A metre round it: the searchlight's head turns, the hook swings.
    s.box.expandByScalar(1);
    s.box.getCenter(s.centre);
    s.box.getSize(s.half).multiplyScalar(0.5);
  }
}

/** A subtree: one that stays where it is (a light in it, or half of it out of the fog), all out of the fog, or plain. */
function sort(root: THREE.Object3D): 'stay' | 'far' | 'plain' {
  let light = false;
  let fogged = false;
  let fogless = false;
  root.traverse((o) => {
    if ((o as THREE.Light).isLight) light = true;
    const mat = (o as THREE.Mesh).material;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      if ((m as { fog?: boolean }).fog === false) fogless = true;
      else fogged = true;
    }
  });
  if (light) return 'stay';
  if (fogless) return fogged ? 'stay' : 'far';
  return 'plain';
}
