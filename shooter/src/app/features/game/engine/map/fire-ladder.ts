import * as THREE from 'three';
import { FRONT } from './layout';
import { ResourceBag } from './kit';

/**
 * The Tenement's east fire escape drop ladder (tenement.py builds that fire escape without one): a fixed upper section
 * hooked over the first landing's rail, and a sliding lower section, stowed up behind it until pulled down.
 * Placed clear of the landing's stairs and braces and outside its rail (the landing runs 1.15 m out from the wall).
 */
const BUILDING_X = -21; // the Tenement's centre (layout.ts: x -30..-12)
const LANDING = 3.9; // first landing: the ground floor's height (tenement.py, ground_h)
const RAIL_TOP = LANDING + 1.0;
/** Ladder centre: between the stairs' foot and the landing's right-hand brace; 1.3 m out from the wall. */
export const FIRE_LADDER = { x: BUILDING_X + 7.41, z: -FRONT + 1.3 } as const;
const HALF_W = 0.21;
const RUNG_STEP = 0.3;
/** The sliding section: its length, and how high it rides when stowed. */
const SLIDE_LEN = 2.6;
const STOWED_Y = 2.4;
const FIXED_BOTTOM = 2.5;
/** Seconds the sliding section takes to come down. */
const DROP_TIME = 0.7;

/**
 * Where he climbs: feet this far out from the rungs (his hands reach 0.38 m), off at the landing. Facing: his yaw on
 * the ladder; the climb clip faces the other way from his other clips, so yaw π puts him facing the wall. `view`: the
 * camera yaw looking at the wall.
 */
export const LADDER_CLIMB = { x: FIRE_LADDER.x, z: FIRE_LADDER.z + 0.42, facing: Math.PI, view: 0, top: LANDING } as const;

export class FireLadder {
  readonly group = new THREE.Group();
  private readonly slide = new THREE.Group();
  private t = 0;
  private target = 0;

  constructor(bag: ResourceBag) {
    const rust = bag.track(new THREE.MeshStandardMaterial({ color: 0x4a3326, roughness: 0.75, metalness: 0.55 }));
    const rail = bag.track(new THREE.BoxGeometry(0.04, 1, 0.04));
    const rung = bag.track(new THREE.CylinderGeometry(0.014, 0.014, HALF_W * 2, 6).rotateZ(Math.PI / 2));
    const bar = bag.track(new THREE.BoxGeometry(0.03, 0.03, 1));
    const section = (len: number) => {
      const g = new THREE.Group();
      for (const s of [-1, 1]) {
        const r = new THREE.Mesh(rail, rust);
        r.scale.y = len;
        r.position.set(s * HALF_W, len / 2, 0);
        g.add(r);
      }
      for (let y = 0.25; y < len - 0.05; y += RUNG_STEP) {
        const m = new THREE.Mesh(rung, rust);
        m.position.y = y;
        g.add(m);
      }
      g.traverse((o) => (o.castShadow = o.receiveShadow = true));
      return g;
    };
    const fixed = section(RAIL_TOP - FIXED_BOTTOM);
    fixed.position.y = FIXED_BOTTOM;
    // Hooked to the landing: brackets back to its rail at the landing's edge and at the top rail.
    const railZ = -FRONT + 1.15; // the landing's outer edge
    for (const y of [LANDING - 0.02, RAIL_TOP - 0.06]) {
      for (const s of [-1, 1]) {
        const b = new THREE.Mesh(bar, rust);
        const len = FIRE_LADDER.z - railZ - 0.02;
        b.scale.z = len;
        b.position.set(s * HALF_W, y - FIXED_BOTTOM, -len / 2);
        fixed.add(b);
      }
    }
    // The sliding section runs just in front of the fixed one, in guides on its rails.
    const lower = section(SLIDE_LEN);
    lower.position.z = 0.06;
    this.slide.add(lower);
    for (const y of [FIXED_BOTTOM + 0.05, FIXED_BOTTOM + 0.6]) {
      for (const s of [-1, 1]) {
        const guide = new THREE.Mesh(bar, rust);
        guide.scale.z = 0.08;
        guide.position.set(s * HALF_W, y, 0.03);
        this.group.add(guide);
      }
    }
    this.group.add(fixed, this.slide);
    this.group.position.set(FIRE_LADDER.x, 0, FIRE_LADDER.z);
    this.place();
  }

  /** Down to the pavement (pulled), or at once (coming back to a street where it was pulled already). */
  lower(instant = false): void {
    this.target = 1;
    if (instant) this.t = 1;
    this.place();
  }

  get down(): boolean {
    return this.t >= 1;
  }

  update(dt: number): void {
    if (this.t === this.target) return;
    this.t = Math.min(this.target, this.t + dt / DROP_TIME);
    this.place();
  }

  private place(): void {
    const e = this.t * this.t; // falls: slow, then fast, a clank at the bottom
    this.slide.position.y = STOWED_Y * (1 - e);
  }
}
