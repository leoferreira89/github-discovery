import * as THREE from 'three';
import { markSurface } from '../wetness';
import { mulberry32 } from '../layout';
import type { ResourceBag } from '../kit';
import {
  ATLAS,
  brickTexture,
  concreteTextures,
  corrugatedTextures,
  crateTexture,
  frostTexture,
  glowTexture,
  hullTexture,
  latticeTexture,
  mistTexture,
  PAINT,
  paintAtlas,
  planksTexture,
  puddleMask,
  quayStoneTexture,
  type Rect,
  SIGN,
  signAtlas,
  waterNormalTexture,
  wireTexture,
} from './dock-textures';

/**
 * The shared stuff Dock Seven is built from (spec 0043): every material and texture once, and a cache of unit
 * geometries baked with a vertex colour, so a red drum and a green one share a material (and a static batch) and
 * differ only in their geometry's colour. Plain things are placed as unnamed meshes, which the static batcher merges.
 */

/**
 * The unit shapes: a box, cylinders (12, 6 and 20 sides, and a rod lying along z), a ball, a cone, a disc facing +z, a
 * ring, a drum's hoop (a ring of 12 sides, on the 12-sided cylinder's corners) and a quarter bend.
 */
export type Shape = 'box' | 'cyl' | 'cyl6' | 'cyl20' | 'rod' | 'ball' | 'cone' | 'disc' | 'ring' | 'hoop' | 'bend';

/** Which coloured material: paint (dull), metal (wet steel, reflects the env map), glow (unlit, for lit glass). */
export type Finish = 'paint' | 'metal' | 'glow';

export interface PlaceOpts {
  rx?: number;
  ry?: number;
  rz?: number;
  /** Casts a shadow (default: when it is a metre or more across). */
  shadow?: boolean;
}

export type Vec3 = readonly [number, number, number];

export class DockKit {
  readonly rnd = mulberry32(7007);
  readonly m;
  readonly t;
  /** Plain (uncoloured) unit geometries, for the textured materials. */
  readonly unit: THREE.BoxGeometry;
  readonly plane: THREE.PlaneGeometry;
  private readonly cache = new Map<string, THREE.BufferGeometry>();
  private readonly decals = new Map<string, THREE.BufferGeometry>();
  private readonly bases: Record<Shape, THREE.BufferGeometry>;

  constructor(
    readonly bag: ResourceBag,
    readonly envMap: THREE.Texture | null,
    chainLink: THREE.Texture,
  ) {
    const t = <T extends { dispose(): void }>(x: T): T => bag.track(x);
    const concrete = concreteTextures();
    const corr = corrugatedTextures();
    this.t = {
      concrete: t(concrete.map),
      concreteRough: t(concrete.rough),
      brick: t(brickTexture()),
      quay: t(quayStoneTexture()),
      planks: t(planksTexture()),
      corr: t(corr.map),
      corrNormal: t(corr.normal),
      wire: t(wireTexture()),
      lattice: t(latticeTexture()),
      crate: t(crateTexture()),
      hull: t(hullTexture()),
      paint: t(paintAtlas()),
      sign: t(signAtlas()),
      glow: t(glowTexture()),
      mist: t(mistTexture()),
      frost: t(frostTexture()),
      puddle: t(puddleMask()),
      water: t(waterNormalTexture()),
      link: t(chainLink.clone()),
    };
    this.t.link.wrapS = this.t.link.wrapT = THREE.RepeatWrapping;
    this.t.link.repeat.set(1, 1);
    this.t.link.needsUpdate = true;
    const env = envMap ?? null;
    const std = (p: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => t(new THREE.MeshStandardMaterial({ envMap: env, ...p }));
    this.m = {
      /** Dull paint, canvas, rubber, concrete trim: coloured by the geometry. */
      paint: std({ vertexColors: true, roughness: 0.66, metalness: 0.08, envMapIntensity: 0.35 }),
      /** Wet steel and iron: coloured by the geometry. */
      metal: std({ vertexColors: true, roughness: 0.4, metalness: 0.65, envMapIntensity: 0.7 }),
      /** Lit glass, portholes, beacons: unlit, coloured (and made bright) by the geometry. */
      glow: t(new THREE.MeshBasicMaterial({ vertexColors: true })),
      /** The quay's wet slab. */
      slab: markSurface(std({ map: this.t.concrete, roughnessMap: this.t.concreteRough, roughness: 1, metalness: 0, envMapIntensity: 0.85 }), {
        wet: 'ground',
        pools: 0.8,
        detail: { tile: 1.4, strength: 0.35 },
      }),
      deck: std({ map: this.t.planks, color: 0x8a8378, roughness: 0.62, envMapIntensity: 0.5 }),
      wood: std({ map: this.t.planks, color: 0x6f7a6c, roughness: 0.8, envMapIntensity: 0.25 }),
      brick: markSurface(std({ map: this.t.brick, roughness: 0.82, envMapIntensity: 0.3 }), { detail: { tile: 0.9, strength: 0.28 } }),
      quay: markSurface(std({ map: this.t.quay, roughness: 0.6, envMapIntensity: 0.6 }), { wet: 'ground', pools: 0.3, detail: { tile: 1.0, strength: 0.3 } }),
      /** Corrugated steel (containers, the warehouse, tin roofs): coloured by the geometry. */
      corr: std({ map: this.t.corr, normalMap: this.t.corrNormal, normalScale: new THREE.Vector2(0.9, 0.9), vertexColors: true, roughness: 0.48, metalness: 0.35, envMapIntensity: 0.55 }),
      link: std({ map: this.t.link, alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 }),
      wire: std({ map: this.t.wire, alphaTest: 0.45, side: THREE.DoubleSide, metalness: 0.7, roughness: 0.4 }),
      lattice: std({ map: this.t.lattice, alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.45, roughness: 0.55, envMapIntensity: 0.4 }),
      crate: std({ map: this.t.crate, roughness: 0.82, envMapIntensity: 0.15 }),
      hull: std({ map: this.t.hull, roughness: 0.45, metalness: 0.35, envMapIntensity: 0.6 }),
      /** Flaking paint and stencils (the paint atlas), alphaTest so it batches. */
      decal: std({
        map: this.t.paint,
        alphaTest: 0.5,
        roughness: 0.7,
        envMapIntensity: 0.3,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      /** Enamel signs and boards (the sign atlas). */
      sign: std({ map: this.t.sign, roughness: 0.55, envMapIntensity: 0.4 }),
      /** Black shapes against the sky, past the fog. */
      far: t(new THREE.MeshBasicMaterial({ color: 0x030304, fog: false })),
    };
    this.unit = t(new THREE.BoxGeometry(1, 1, 1));
    this.plane = t(new THREE.PlaneGeometry(1, 1));
    // The quarter bend: from (0, 0) going up to (R, R) going +x, R = 0.35 (a goose-neck).
    const bend = new THREE.TorusGeometry(0.35, 0.045, 6, 8, Math.PI / 2).rotateZ(Math.PI / 2).translate(0.35, 0, 0);
    this.bases = {
      box: t(new THREE.BoxGeometry(1, 1, 1)),
      cyl: t(new THREE.CylinderGeometry(0.5, 0.5, 1, 12)),
      cyl6: t(new THREE.CylinderGeometry(0.5, 0.5, 1, 6)),
      cyl20: t(new THREE.CylinderGeometry(0.5, 0.5, 1, 20)),
      rod: t(new THREE.CylinderGeometry(0.5, 0.5, 1, 8).rotateX(Math.PI / 2)),
      ball: t(new THREE.SphereGeometry(0.5, 10, 8)),
      cone: t(new THREE.ConeGeometry(0.5, 1, 10)),
      disc: t(new THREE.CircleGeometry(0.5, 14)),
      ring: t(new THREE.TorusGeometry(0.5, 0.08, 6, 18)),
      // Two on every drum: 144 triangles each where the ring has 216, its corners on the drum's own.
      hoop: t(new THREE.TorusGeometry(0.5, 0.08, 6, 12)),
      bend: t(bend),
    };
  }

  // ---------------------------------------------------------------- geometry

  /** A unit shape baked with a colour (linear, times `k`: above 1 it glows past the bloom threshold). */
  geo(shape: Shape, colour: number, k = 1): THREE.BufferGeometry {
    const key = `${shape}|${colour}|${k}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const g = this.bag.track(tint(this.bases[shape].clone(), colour, k));
    this.cache.set(key, g);
    return g;
  }

  /** A box whose UVs repeat every `tile` metres, baked with a colour (for the coloured textured materials). */
  sizedBox(w: number, h: number, d: number, tile: number, colour: number | null, uOffset = 0): THREE.BufferGeometry {
    const key = `sized|${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${tile}|${colour}|${uOffset.toFixed(2)}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const g = worldBoxGeo(w, h, d, tile, uOffset);
    if (colour !== null) tint(g, colour);
    this.bag.track(g);
    this.cache.set(key, g);
    return g;
  }

  /** A vertical plane `w` × `h` (facing +z) whose UVs repeat every `tile` metres. */
  sizedPlane(w: number, h: number, tile: number): THREE.BufferGeometry {
    const key = `plane|${w.toFixed(3)}|${h.toFixed(3)}|${tile}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const g = new THREE.PlaneGeometry(w, h);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * h) / tile);
    this.bag.track(g);
    this.cache.set(key, g);
    return g;
  }

  /** A unit plane (facing +z) showing one rectangle of an atlas. */
  atlasPlane(atlas: 'paint' | 'sign', key: string): THREE.BufferGeometry {
    const id = `${atlas}|${key}`;
    const hit = this.decals.get(id);
    if (hit) return hit;
    const rect = (atlas === 'paint' ? (PAINT as Record<string, Rect>)[key] : (SIGN as Record<string, Rect>)[key]) ?? [0, 0, 1, 1];
    const g = this.bag.track(rectUv(new THREE.PlaneGeometry(1, 1), rect));
    this.decals.set(id, g);
    return g;
  }

  /** A unit plane showing any rectangle of the paint atlas (the bay numbers). */
  paintRect(rect: Rect): THREE.BufferGeometry {
    const id = `paint|${rect.join(',')}`;
    const hit = this.decals.get(id);
    if (hit) return hit;
    const g = this.bag.track(rectUv(new THREE.PlaneGeometry(1, 1), rect));
    this.decals.set(id, g);
    return g;
  }

  // ---------------------------------------------------------------- placing

  /** A plain mesh (merged later), its centre at (x, y, z), scaled. */
  mesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, o: PlaceOpts = {}): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    m.scale.set(sx, sy, sz);
    m.castShadow = o.shadow ?? Math.max(sx, sy, sz) >= 1;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  /** A coloured unit shape. */
  add(parent: THREE.Object3D, finish: Finish, shape: Shape, colour: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, o: PlaceOpts = {}, k = 1): THREE.Mesh {
    const mat = finish === 'paint' ? this.m.paint : finish === 'metal' ? this.m.metal : this.m.glow;
    const m = this.mesh(parent, this.geo(shape, colour, k), mat, x, y, z, sx, sy, sz, o);
    if (finish === 'glow') m.castShadow = m.receiveShadow = false;
    return m;
  }

  /** A box (or a round rod) between two points: a strut, a rail, a stay, `w` × `h` across. Points in `parent`'s space. */
  strut(parent: THREE.Object3D, finish: Finish, colour: number, a: Vec3, b: Vec3, w: number, h = w, shape: 'box' | 'rod' = 'box'): THREE.Mesh {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const m = this.add(parent, finish, shape, colour, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, w, h, len);
    parent.updateWorldMatrix(true, false);
    const target = parent.localToWorld(new THREE.Vector3(b[0], b[1], b[2]));
    m.lookAt(target);
    m.castShadow = len > 1.5 && w > 0.08;
    return m;
  }

  /** A picture from an atlas, `w` × `h`, facing +z turned by `ry` (and tipped by `rx`: −π/2 lies it on the ground). */
  decal(parent: THREE.Object3D, atlas: 'paint' | 'sign', key: string, w: number, h: number, x: number, y: number, z: number, ry = 0, rx = 0): THREE.Mesh {
    const mat = atlas === 'paint' ? this.m.decal : this.m.sign;
    const m = this.mesh(parent, this.atlasPlane(atlas, key), mat, x, y, z, w, h, 1, { rx, ry, shadow: false });
    m.rotation.order = 'YXZ';
    return m;
  }

  /** A rope or chain sagging from `a` to `b` (a tube), coloured. */
  rope(parent: THREE.Object3D, a: Vec3, b: Vec3, sag: number, r: number, colour: number, finish: Finish = 'paint'): THREE.Mesh {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const mid = va.clone().lerp(vb, 0.5);
    mid.y -= sag * 2;
    const curve = new THREE.QuadraticBezierCurve3(va, mid, vb);
    const g = this.bag.track(tint(new THREE.TubeGeometry(curve, 10, r, 5), colour));
    const m = new THREE.Mesh(g, finish === 'metal' ? this.m.metal : this.m.paint);
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  /** A random number in [a, b). */
  range(a: number, b: number): number {
    return a + (b - a) * this.rnd();
  }

  /** One of a list. */
  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.rnd() * list.length) % list.length];
  }
}

/** Bakes a colour (linear, times k) into a geometry's vertices. */
export function tint<G extends THREE.BufferGeometry>(g: G, colour: number, k = 1): G {
  const c = new THREE.Color(colour).multiplyScalar(k);
  const n = g.getAttribute('position').count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    data[i * 3] = c.r;
    data[i * 3 + 1] = c.g;
    data[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return g;
}

/** Remaps a plane's UVs (0..1) onto a rectangle of an atlas (canvas pixels, top-left origin, the texture flipped). */
export function rectUv<G extends THREE.BufferGeometry>(g: G, r: Rect): G {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    uv.setXY(i, (r[0] + u * r[2]) / ATLAS, 1 - (r[1] + (1 - v) * r[3]) / ATLAS);
  }
  uv.needsUpdate = true;
  return g;
}

/** A box `w` × `h` × `d` whose UVs are in world metres over `tile` (as kit.ts's worldBox), v = 0 at its foot. */
export function worldBoxGeo(w: number, h: number, d: number, tile: number, uOffset = 0): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const spans: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let face = 0; face < 6; face++) {
    const [su, sv] = spans[face];
    for (let k = 0; k < 4; k++) {
      const i = face * 4 + k;
      uv.setXY(i, uv.getX(i) * (su / tile) + uOffset, uv.getY(i) * (sv / tile));
    }
  }
  uv.needsUpdate = true;
  return g;
}

/** A ground plane over x0..x1 × z0..z1 (world, at y = 0), its UVs repeating every `tile` metres from the world origin. */
export function groundGeo(x0: number, x1: number, z0: number, z1: number, tile: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / tile, -pos.getZ(i) / tile);
  uv.needsUpdate = true;
  return g;
}
