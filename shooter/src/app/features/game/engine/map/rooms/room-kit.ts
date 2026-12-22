import * as THREE from 'three';
import type { Aabb } from '../../collision';
import { ResourceBag } from '../kit';
import type { ShootableLight } from '../lights';
import { canvas, glassTexture, nightTexture, rainOnGlassTexture, tex } from '../office-textures';
import { mergeStatic } from '../static-batch';

/** In the rooms, things smaller than this (bounding radius, m) cast no shadow (spec 0035 #3). */
export const ROOM_SHADOW_MIN = 0.4;

/**
 * Building blocks for the rooms off Delancey Street (spec 0025): the Last Call, the Eye's back room, the tenement flat.
 * Each room stands on its own, far off the street (Thomas is moved in and out through its door, like the office), in
 * room-local coordinates: x across, z from the street side (−z, where he comes in) to the back (+z), y up, the floor at
 * y = 0. The kit keeps the room's collision boxes (in world space) as it places the solid things.
 */

export type Side = 'n' | 's' | 'e' | 'w';

/** A hole in a wall: `from`..`to` along it in room x (n/s walls) or room z (e/w walls), `y0`..`y1` high. */
export interface Opening {
  from: number;
  to: number;
  y0: number;
  y1: number;
}

/** A room as the arena and the engine see it. */
export interface Room {
  readonly group: THREE.Group;
  /** World-space collision boxes: walls, ceiling, the solid furniture. */
  readonly boxes: Aabb[];
  /** Invisible proxies of the boxes (and the floor), for the camera and bullets. */
  readonly colliders: THREE.Object3D[];
  /** Its bulbs a bullet can put out (the back room's). */
  readonly shootable: { light: ShootableLight; hitbox: THREE.Mesh }[];
  /** Lights on and the room shown while Thomas is inside; off and hidden otherwise. */
  setLit(on: boolean): void;
  update(dt: number): void;
}

export class RoomKit {
  readonly group = new THREE.Group();
  readonly boxes: Aabb[] = [];
  readonly lights: THREE.Light[] = [];
  readonly shootable: { light: ShootableLight; hitbox: THREE.Mesh }[] = [];
  readonly unit: THREE.BoxGeometry;
  readonly cyl: THREE.CylinderGeometry;
  readonly ball: THREE.SphereGeometry;
  private readonly mats = new Map<string, THREE.MeshStandardMaterial>();
  private readonly updaters: ((dt: number, t: number) => void)[] = [];
  /** Never merged into the room's static batches: changed from outside (a model swapped in, a pile taken). */
  private readonly kept = new Set<THREE.Object3D>();
  private time = 0;

  constructor(
    readonly bag: ResourceBag,
    readonly origin: { x: number; z: number },
    readonly w: number,
    readonly d: number,
    readonly h: number,
  ) {
    this.group.position.set(origin.x, 0, origin.z);
    this.group.visible = false;
    this.unit = bag.track(new THREE.BoxGeometry(1, 1, 1));
    this.cyl = bag.track(new THREE.CylinderGeometry(0.5, 0.5, 1, 14));
    this.ball = bag.track(new THREE.SphereGeometry(0.5, 12, 8));
  }

  /** A world-space spot from room-local (x, z). */
  at(x: number, z: number): { x: number; z: number } {
    return { x: this.origin.x + x, z: this.origin.z + z };
  }

  /** A standard material, shared by colour and finish. */
  std(color: number, roughness = 0.7, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    const key = Object.keys(extra).length ? '' : `${color}/${roughness}/${metalness}`;
    const hit = key ? this.mats.get(key) : undefined;
    if (hit) return hit;
    const m = this.bag.track(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
    if (key) this.mats.set(key, m);
    return m;
  }

  /** A material with a canvas texture, repeated. */
  textured(t: THREE.Texture, repeatX = 1, repeatY = 1, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    this.bag.track(t);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    return this.bag.track(new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, ...extra }));
  }

  /** Things (and their subtrees) the room changes from outside its updaters: never merged (spec 0035 #6). */
  keep(...objects: THREE.Object3D[]): void {
    for (const o of objects) this.kept.add(o);
  }

  /** Something that changes each frame while the room is shown. */
  every(fn: (dt: number, t: number) => void): void {
    this.updaters.push(fn);
  }

  // ---------------------------------------------------------------- primitives (room-local, in `parent`)

  /** A box `w × h × d` with its base centre at (x, y, z). */
  block(parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rotY = 0): THREE.Mesh {
    const m = new THREE.Mesh(this.unit, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y + h / 2, z);
    m.rotation.y = rotY;
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  /** An upright cylinder, radius `r`, `h` tall, its base centre at (x, y, z). */
  rod(parent: THREE.Object3D, mat: THREE.Material, r: number, h: number, x: number, y: number, z: number, r2?: number): THREE.Mesh {
    const geo = r2 === undefined ? this.cyl : this.bag.track(new THREE.CylinderGeometry(r2, r, h, 14));
    const m = new THREE.Mesh(geo, mat);
    if (r2 === undefined) m.scale.set(r * 2, h, r * 2);
    m.position.set(x, y + h / 2, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  sphere(parent: THREE.Object3D, mat: THREE.Material, r: number, x: number, y: number, z: number): THREE.Mesh {
    const m = new THREE.Mesh(this.ball, mat);
    m.scale.setScalar(r * 2);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  /** A flat picture or panel facing +z of its own frame, centred at (x, y, z), turned `rotY`. */
  plane(parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, x: number, y: number, z: number, rotY = 0): THREE.Mesh {
    const m = new THREE.Mesh(this.bag.track(new THREE.PlaneGeometry(w, h)), mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  /** A group at (x, z) on the floor, turned `rotY`: furniture is built in its own frame (front = +z). */
  piece(x: number, z: number, rotY = 0, parent: THREE.Object3D = this.group): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    parent.add(g);
    return g;
  }

  /** A solid box for collision, room-local. */
  solid(x0: number, x1: number, z0: number, z1: number, y0 = 0, y1 = 1): void {
    const o = this.origin;
    this.boxes.push({ minX: o.x + Math.min(x0, x1), maxX: o.x + Math.max(x0, x1), minZ: o.z + Math.min(z0, z1), maxZ: o.z + Math.max(z0, z1), minY: y0, maxY: y1 });
  }

  /** A solid box round a footprint centred at (x, z), `sx × sz`, turned 0 or a quarter. */
  solidAt(x: number, z: number, sx: number, sz: number, y1: number, quarter = false): void {
    const [hx, hz] = quarter ? [sz / 2, sx / 2] : [sx / 2, sz / 2];
    this.solid(x - hx, x + hx, z - hz, z + hz, 0, y1);
  }

  // ---------------------------------------------------------------- the shell

  floor(mat: THREE.Material): void {
    const f = new THREE.Mesh(this.bag.track(new THREE.PlaneGeometry(this.w, this.d).rotateX(-Math.PI / 2)), mat);
    f.position.y = 0.003;
    f.receiveShadow = true;
    this.group.add(f);
  }

  ceiling(mat: THREE.Material): void {
    const c = new THREE.Mesh(this.bag.track(new THREE.PlaneGeometry(this.w, this.d).rotateX(Math.PI / 2)), mat);
    c.position.y = this.h;
    this.group.add(c);
  }

  /** The wall's frame: where it stands, how it turns to face into the room, and its length. */
  private wallFrame(side: Side): { x: number; z: number; rotY: number; len: number; along: (v: number) => number } {
    const { w, d } = this;
    switch (side) {
      case 'n':
        return { x: 0, z: -d / 2, rotY: 0, len: w, along: (v) => v };
      case 's':
        return { x: 0, z: d / 2, rotY: Math.PI, len: w, along: (v) => -v };
      case 'w':
        return { x: -w / 2, z: 0, rotY: Math.PI / 2, len: d, along: (v) => -v };
      case 'e':
        return { x: w / 2, z: 0, rotY: -Math.PI / 2, len: d, along: (v) => v };
    }
  }

  /** A group on a wall's face, `pos` along it (room x or z), looking into the room (+z of the group). */
  onWall(side: Side, pos: number, out = 0): THREE.Group {
    const f = this.wallFrame(side);
    const g = new THREE.Group();
    g.rotation.y = f.rotY;
    const a = f.along(pos);
    // Local x along the wall, z out of it.
    const c = Math.cos(f.rotY);
    const s = Math.sin(f.rotY);
    g.position.set(f.x + a * c + out * s, 0, f.z - a * s + out * c);
    this.group.add(g);
    return g;
  }

  /**
   * A perimeter wall: `upper` above the wainscot (or all the way down if no wainscot), openings cut through. The
   * collision box is its full length (doors in the shell are never walked through: they're interactions).
   */
  wall(side: Side, upper: THREE.Material, openings: Opening[] = [], wainscot?: { mat: THREE.Material; trim: THREE.Material; height: number }): void {
    const f = this.wallFrame(side);
    const g = this.onWall(side, 0);
    const base = wainscot?.height ?? 0;
    // Openings in the wall's own x (flipped for the s and w walls).
    const holes = openings.map((o) => {
      const a = f.along(o.from);
      const b = f.along(o.to);
      return { from: Math.min(a, b), to: Math.max(a, b), y0: o.y0, y1: o.y1 };
    });
    const rects = cut(-f.len / 2, f.len / 2, 0, this.h, holes);
    for (const [x0, x1, y0, y1] of rects) {
      // Below the wainscot line the panelling covers it.
      const lo = Math.max(y0, base);
      if (y1 - lo <= 0.001 || x1 - x0 <= 0.001) continue;
      const geo = new THREE.PlaneGeometry(x1 - x0, y1 - lo);
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (x0 + uv.getX(i) * (x1 - x0)) / 2.5, (lo + uv.getY(i) * (y1 - lo)) / 2.5);
      const m = new THREE.Mesh(this.bag.track(geo), upper);
      m.position.set((x0 + x1) / 2, (lo + y1) / 2, 0);
      m.receiveShadow = true;
      g.add(m);
    }
    if (wainscot) {
      for (const [x0, x1, y0, y1] of cut(-f.len / 2, f.len / 2, 0, base, holes)) {
        if (x1 - x0 < 0.01 || y1 - y0 < 0.01) continue;
        this.block(g, wainscot.mat, x1 - x0, y1 - y0, 0.03, (x0 + x1) / 2, y0, 0.015);
        if (y1 >= base - 0.01) this.block(g, wainscot.trim, x1 - x0, 0.05, 0.06, (x0 + x1) / 2, base - 0.03, 0.03); // rail
        if (y0 <= 0.01) this.block(g, wainscot.trim, x1 - x0, 0.12, 0.05, (x0 + x1) / 2, 0, 0.025); // skirting
      }
    }
    // Collision: the wall's slab, outside the room's footprint.
    const t = 0.3;
    const { w, d, h } = this;
    if (side === 'n') this.solid(-w / 2 - t, w / 2 + t, -d / 2 - t, -d / 2, 0, h);
    if (side === 's') this.solid(-w / 2 - t, w / 2 + t, d / 2, d / 2 + t, 0, h);
    if (side === 'w') this.solid(-w / 2 - t, -w / 2, -d / 2, d / 2, 0, h);
    if (side === 'e') this.solid(w / 2, w / 2 + t, -d / 2, d / 2, 0, h);
  }

  /** The lid over the room (collision only; the ceiling's look is `ceiling`). */
  lid(): void {
    this.solid(-this.w / 2, this.w / 2, -this.d / 2, this.d / 2, this.h, this.h + 0.3);
  }

  /**
   * An inside wall from (x0, z0) to (x1, z1) (straight along x or z), `t` thick, both faces in `mat`, with doorways
   * (`from`..`to` along it, in room coordinates) through it. Solid, but for the doorways.
   */
  partition(x0: number, z0: number, x1: number, z1: number, t: number, mat: THREE.Material, doors: { from: number; to: number; y1: number }[] = []): void {
    const alongX = Math.abs(z1 - z0) < 1e-6;
    const a0 = alongX ? Math.min(x0, x1) : Math.min(z0, z1);
    const a1 = alongX ? Math.max(x0, x1) : Math.max(z0, z1);
    const c = alongX ? z0 : x0;
    const holes = doors.map((dd) => ({ from: dd.from, to: dd.to, y0: 0, y1: dd.y1 }));
    for (const [p0, p1, y0, y1] of cut(a0, a1, 0, this.h, holes)) {
      const len = p1 - p0;
      const mid = (p0 + p1) / 2;
      if (len < 0.01) continue;
      if (alongX) this.block(this.group, mat, len, y1 - y0, t, mid, y0, c);
      else this.block(this.group, mat, t, y1 - y0, len, c, y0, mid);
    }
    // Collision: the pieces that reach the floor.
    const solidRuns = cut(a0, a1, 0, 2.2, holes).filter(([, , y0]) => y0 < 0.01);
    for (const [p0, p1] of solidRuns) {
      if (alongX) this.solid(p0, p1, c - t / 2, c + t / 2, 0, this.h);
      else this.solid(c - t / 2, c + t / 2, p0, p1, 0, this.h);
    }
  }

  // ---------------------------------------------------------------- doors, windows, lights

  /** A panelled door on a wall, closed, `glass` lettering in its pane if any. */
  door(side: Side, pos: number, wood: THREE.Material, frame: THREE.Material, glass?: string, width = 0.95): THREE.Group {
    const g = this.onWall(side, pos);
    this.block(g, frame, width + 0.2, 2.25, 0.08, 0, 0, 0.04);
    this.block(g, wood, width, 2.12, 0.05, 0, 0, 0.09);
    this.block(g, frame, width - 0.24, 0.7, 0.02, 0, 0.18, 0.125); // lower panel
    if (glass) {
      const t = this.bag.track(glassTexture(glass));
      const pane = new THREE.Mesh(
        this.bag.track(new THREE.PlaneGeometry(width - 0.26, 0.72)),
        this.bag.track(new THREE.MeshStandardMaterial({ map: t, roughness: 0.2, emissive: 0x2a2f38, emissiveMap: t, emissiveIntensity: 0.5 })),
      );
      pane.position.set(0, 1.55, 0.122);
      pane.scale.x = -1; // read from the other side
      g.add(pane);
    } else {
      this.block(g, frame, width - 0.24, 0.8, 0.02, 0, 1.12, 0.125); // upper panel
    }
    const knob = this.sphere(g, this.std(0xb08a4a, 0.35, 0.8), 0.035, width / 2 - 0.1, 1.0, 0.14);
    knob.castShadow = false;
    return g;
  }

  /**
   * A window on a wall: the night outside (painted), rain on the glass, a frame. `y0`..`y1` high, `from`..`to` along
   * the wall (room coordinates). The opening itself must be cut in the wall. `glass: false` leaves the pane out (a
   * smashed window): the rain then falls past outside, beyond the reveal. `rain`: how thick the rain on the glass is.
   */
  window(side: Side, from: number, to: number, y0: number, y1: number, frame: THREE.Material, opts: { view?: THREE.Texture | null; mullions?: number; transom?: boolean; glass?: boolean; rain?: number } = {}): THREE.Group {
    const mid = (from + to) / 2;
    const g = this.onWall(side, mid);
    const ww = Math.abs(to - from);
    const wh = y1 - y0;
    // The night outside, painted; or (view: null) whatever the room builds out there (rooms/street-view.ts).
    if (opts.view !== null) {
      const view = opts.view ?? this.bag.track(nightTexture());
      const v = new THREE.Mesh(this.bag.track(new THREE.PlaneGeometry(ww * 2.4, wh * 2.2)), this.bag.track(new THREE.MeshBasicMaterial({ map: view, fog: false })));
      v.position.set(0, (y0 + y1) / 2, -1.4);
      g.add(v);
    }
    const rain = this.bag.track(rainOnGlassTexture());
    rain.wrapS = rain.wrapT = THREE.RepeatWrapping;
    const paned = opts.glass !== false;
    const glass = new THREE.Mesh(
      this.bag.track(new THREE.PlaneGeometry(paned ? ww : ww * 1.6, paned ? wh : wh * 1.3)),
      this.bag.track(new THREE.MeshBasicMaterial({ map: rain, transparent: true, opacity: opts.rain ?? 0.5, depthWrite: false, fog: false })),
    );
    glass.position.set(0, (y0 + y1) / 2, paned ? -0.12 : -0.6);
    g.add(glass);
    this.every((dt) => (rain.offset.y += dt * 0.12));
    // Reveal, frame, sill.
    const reveal = this.std(0x2a2a28, 0.9);
    this.block(g, reveal, ww, 0.02, 0.3, 0, y0 - 0.02, -0.15);
    this.block(g, reveal, ww, 0.02, 0.3, 0, y1, -0.15);
    for (const s of [-1, 1]) this.block(g, reveal, 0.02, wh, 0.3, (s * ww) / 2, y0, -0.15);
    this.block(g, frame, ww + 0.16, 0.07, 0.12, 0, y0 - 0.06, 0.03);
    this.block(g, frame, ww + 0.16, 0.08, 0.06, 0, y1, 0.02);
    for (const s of [-1, 1]) this.block(g, frame, 0.07, wh, 0.06, (s * (ww + 0.07)) / 2, y0, 0.02);
    const n = opts.mullions ?? 1;
    for (let i = 1; i <= n; i++) this.block(g, frame, 0.04, wh, 0.04, -ww / 2 + (ww * i) / (n + 1), y0, -0.1);
    if (opts.transom !== false) this.block(g, frame, ww, 0.04, 0.04, 0, y0 + wh * 0.55, -0.1);
    return g;
  }

  /** A light that is on only while the room is shown. */
  addLight<T extends THREE.Light>(l: T, x: number, y: number, z: number): T {
    l.position.set(x, y, z);
    l.visible = false;
    this.group.add(l);
    this.lights.push(l);
    return l;
  }

  /**
   * A bare bulb on a flex from the ceiling, with a tin shade: a point light a bullet can put out (it lights a man
   * within `reach`).
   */
  bulb(x: number, z: number, drop: number, color = 0xffd9a0, intensity = 7, reach = 3.4, shade = true): ShootableLight {
    const y = this.h - drop;
    const flex = this.rod(this.group, this.std(0x111111, 0.6), 0.006, drop, x, y, z);
    flex.castShadow = false;
    const glowMat = this.bag.track(new THREE.MeshBasicMaterial({ color: 0xfff0c8 }));
    const glass = new THREE.Mesh(this.ball, glowMat);
    glass.scale.setScalar(0.09);
    glass.position.set(x, y - 0.06, z);
    this.group.add(glass);
    if (shade) {
      const s = new THREE.Mesh(this.bag.track(new THREE.ConeGeometry(0.22, 0.16, 16, 1, true)), this.std(0x2d3330, 0.5, 0.5, { side: THREE.DoubleSide }));
      s.position.set(x, y + 0.02, z);
      this.group.add(s);
    }
    const light = this.addLight(new THREE.PointLight(color, intensity, 9, 1.6), x, y - 0.12, z);
    const o = this.origin;
    const l: ShootableLight = { x: o.x + x, z: o.z + z, reach, light, base: intensity, glows: [glass], broken: false };
    const hb = new THREE.Mesh(this.unit, this.bag.track(new THREE.MeshBasicMaterial()));
    hb.visible = false;
    hb.scale.set(0.3, 0.3, 0.3);
    hb.position.set(o.x + x, y - 0.06, o.z + z);
    hb.updateMatrixWorld();
    hb.userData['light'] = l;
    this.shootable.push({ light: l, hitbox: hb });
    return l;
  }

  /**
   * Merges the room's static meshes by material (spec 0035 #6). Left alone: what `keep` names, the bulbs' glass, and
   * whatever the room's own updaters move or change, found by running them a few times on a dry run and comparing.
   */
  private batch(): void {
    const keep = new Set(this.kept);
    for (const s of this.shootable) {
      for (const g of s.light.glows) keep.add(g);
      if (s.light.pool) keep.add(s.light.pool);
    }
    const before = new Map<THREE.Object3D, string>();
    this.group.traverse((o) => before.set(o, pose(o)));
    for (let i = 0; i < 4; i++) for (const fn of this.updaters) fn(0.37, 1.3 + i * 0.91);
    this.group.traverse((o) => {
      if (before.get(o) !== pose(o)) keep.add(o);
    });
    mergeStatic(this.group, { keep, shadowMinRadius: ROOM_SHADOW_MIN, bag: this.bag });
  }

  /** The finished room: proxies built from the boxes (and the floor); its static meshes merged. */
  finish(): Room {
    this.batch();
    const proxyMat = this.bag.track(new THREE.MeshBasicMaterial());
    const colliders: THREE.Object3D[] = [];
    const o = this.origin;
    const floor = { minX: o.x - this.w / 2, maxX: o.x + this.w / 2, minZ: o.z - this.d / 2, maxZ: o.z + this.d / 2, minY: -0.2, maxY: 0 };
    for (const b of [...this.boxes, floor]) {
      const p = new THREE.Mesh(this.unit, proxyMat);
      p.visible = false;
      p.userData['box'] = b; // a shot looks for what is drawn in it (bullet-shapes.ts)
      p.scale.set(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ);
      p.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
      p.updateMatrixWorld();
      colliders.push(p);
    }
    for (const s of this.shootable) colliders.push(s.hitbox);
    return {
      group: this.group,
      boxes: this.boxes,
      colliders,
      shootable: this.shootable,
      setLit: (on) => {
        this.group.visible = on;
        for (const l of this.lights) l.visible = on;
      },
      update: (dt) => {
        if (!this.group.visible) return;
        this.time += dt;
        for (const fn of this.updaters) fn(dt, this.time);
      },
    };
  }
}

/** Everything about an object an updater might change: where it is, whether it shows, what it is drawn with. */
function pose(o: THREE.Object3D): string {
  const m = o as THREE.Mesh;
  const geo = m.isMesh ? m.geometry : undefined;
  const pos = geo?.getAttribute('position') as THREE.BufferAttribute | undefined;
  return [
    o.position.toArray().join(),
    o.quaternion.toArray().join(),
    o.scale.toArray().join(),
    o.visible,
    m.isMesh ? `${geo?.id}/${pos?.version ?? 0}/${[m.material].flat().map((x) => x.id).join()}` : '',
    o.children.length,
  ].join('|');
}

/** The rectangles of x0..x1 × y0..y1 left after cutting `holes` out (holes span y0..y1 within it). */
function cut(x0: number, x1: number, y0: number, y1: number, holes: Opening[]): [number, number, number, number][] {
  const hs = holes.filter((hh) => hh.to > x0 && hh.from < x1).sort((a, b) => a.from - b.from);
  const out: [number, number, number, number][] = [];
  let x = x0;
  for (const hh of hs) {
    const a = Math.max(hh.from, x0);
    const b = Math.min(hh.to, x1);
    if (a > x) out.push([x, a, y0, y1]);
    if (hh.y0 > y0) out.push([a, b, y0, Math.min(hh.y0, y1)]);
    if (hh.y1 < y1) out.push([a, b, Math.max(hh.y1, y0), y1]);
    x = Math.max(x, b);
  }
  if (x < x1) out.push([x, x1, y0, y1]);
  return out;
}

// ---------------------------------------------------------------- textures shared by the rooms

/** Paints a canvas texture (none in tests). */
export function paint(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.Texture {
  const cg = canvas(w, h);
  if (!cg) return new THREE.Texture();
  draw(cg[1], w, h);
  return tex(cg[0]);
}

/** Speckle and blotches over whatever is drawn (wear). */
export function grime(g: CanvasRenderingContext2D, w: number, h: number, amount = 1): void {
  for (let i = 0; i < 60 * amount; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const r = 6 + Math.random() * 30;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(10, 8, 4, ${0.08 + Math.random() * 0.12})`);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 2000 * amount; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,250,235'}, ${Math.random() * 0.05})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1, 1);
  }
}

/** Lettering in a box (signs, labels, the cork board's notes). */
export function letters(text: string, w: number, h: number, ink: string, paper: string | null, font = 'bold 40px Georgia, serif'): THREE.Texture {
  return paint(w, h, (g) => {
    if (paper) {
      g.fillStyle = paper;
      g.fillRect(0, 0, w, h);
    } else g.clearRect(0, 0, w, h);
    g.fillStyle = ink;
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const lines = text.split('\n');
    const lh = h / (lines.length + 1);
    lines.forEach((l, i) => g.fillText(l, w / 2, lh * (i + 1)));
  });
}
