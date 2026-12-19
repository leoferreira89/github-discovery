import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { tagInteractable } from '../../interact-highlight';
import { ResourceBag } from '../kit';
import { mulberry32 } from '../layout';
import type { ShootableLight } from '../lights';
import type { RoomPerson } from './bar';
import { OUTLOOKS } from './outlook';
import { grime, paint, Room, RoomKit } from './room-kit';
import { buildStreetView } from './street-view';

/**
 * Morelli & Sons, Gunsmith (2026-12-19): a narrow old shop on Delancey's north row, walnut and brass, a pressed-tin
 * ceiling, the glow of the cases. Target look: tools/blender/images/gunsmith_interior_shop.png.
 *
 *              street (north): Thompson cabinet · photo · DOOR · shop window
 *   ┌──────────────────────────────────────────┐
 *   │cab                 ·arrive                │
 *   │ c                                       c │   c = walnut glass-fronted cases, both walls, z -4.2..1.2
 *   │ a                                       a │
 *   │ s        (customers' floor)             s │
 *   │ e                                       e │
 *   │gate╞flap╪══════ glass counter ══════════╡ │   z 1.6..2.3, closed at the east wall
 *   │            Morelli               bench  │
 *   │ racks · · ·  target/drawers  · · racks  door (workshop)
 *   └──────────────────────────────────────────┘
 *
 * The player never goes behind the counter: the counter and a low gate between its west end and the wall are solid.
 * Cheap by design (the standing rule: performance first). Three real lights, the first the only shadow caster; every
 * other glow is emissive. The cases are a painted canvas per bay behind one glass plane per bank, with a few real boxes
 * on the shelf edges for parallax; all the glass in the room is one merged mesh; the rifles and revolvers are instanced;
 * the small paper things (photo, ledger, cards, drawer fronts, tool board) share one atlas.
 */

export const GUNSMITH_ORIGIN = { x: 60, z: -300 } as const;
const W = 7;
const D = 10;
const H = 3.4;
const N = -D / 2;
const S = D / 2;
const WX = -W / 2;
const EX = W / 2;

/** The cases along both side walls. */
const CASE_D = 0.55;
const CASE_Z0 = -4.2;
const CASE_Z1 = 1.2;
/** The glass counter across the room, closed at the east wall; its flap at the west end. */
const COUNTER_X0 = -2.2;
const COUNTER_X1 = EX;
const COUNTER_Z0 = 1.6;
const COUNTER_Z1 = 2.3;
const COUNTER_TOP = 1.0;
const FLAP_X1 = COUNTER_X0 + 0.75;
/** The shop window beside the street door. */
const WIN = { from: 0.85, to: 3.05, y0: 0.55, y1: 2.75 };
/** The locked cabinet in the north-west corner, its front to +x. */
const CAB = { x0: WX, x1: WX + 0.45, z0: -4.95, z1: -4.25, h: 1.9 };
/** The back wall: the low cabinet run, the racks, the drawers and the target. */
const BACK_X1 = 2.7;
const RACKS = [-1.65, 1.95];
const CHEST_X = 0.15;
/** The bench in the east nook behind the counter. */
const BENCH = { x0: EX - 0.6, z0: 2.5, z1: 3.9, top: 0.92 };

const at = (x: number, z: number) => ({ x: GUNSMITH_ORIGIN.x + x, z: GUNSMITH_ORIGIN.z + z });

/** Where things are, in world coordinates. Every spot but `morelli` is on the customers' side of the counter. */
export const GUNSMITH_SPOTS = {
  arrive: { ...at(0, -4.3), yaw: Math.PI },
  streetDoor: at(0, -5.0),
  /** At the counter, across it from Morelli, the register at his right hand. */
  counter: at(0.3, 0.9),
  /** Where the old man stands, behind the counter. */
  morelli: at(0.3, 2.9),
  ledger: at(-0.6, 1.0),
  /** At the counter's west part, looking past it at the rifle wall. */
  rifles: at(-1.6, 1.0),
  target: at(1.2, 1.0),
  photo: at(-1.3, -4.4),
  cabinet: at(-2.5, -4.55),
  /** At the counter's east end, looking over it into the bench nook. */
  bench: at(2.3, 1.0),
} as const;

/**
 * Old Morelli: the gent (the old man with the white moustache), behind his counter facing the door, his coat tinted a
 * workshop brown. He rests in idle and now and then nods (the bar's nod, its glass not shown); a cough now and then.
 */
export const GUNSMITH_PEOPLE: readonly RoomPerson[] = [
  {
    name: 'gent',
    role: 'bar',
    clip: 'idle',
    ...at(0.3, 2.9),
    yaw: 0,
    tint: 0x4a3a2a,
    acts: [{ clip: 'nod_hold', every: [10, 24] }],
    noises: { cues: ['cough'], every: [35, 80] },
  },
];

/** The gunsmith's, with Hart's parcel on the counter (hidden until the chapter puts it there). */
export interface Gunsmith extends Room {
  setParcel(shown: boolean): void;
}

// ---------------------------------------------------------------- palette (art director's brief)
const C = {
  walnut: 0x3b2416,
  recess: 0x24160e,
  brass: 0xb08a4a,
  velvet: 0x6e1a1a,
  tin: 0x8a6a3c,
  lampGlass: 0xf4e0b0,
  lampGlow: 0xffcf80,
  steel: 0x2a2826,
  nickel: 0x6a6a68,
  stock: 0x6b3a1e,
};

export function buildGunsmith(bag: ResourceBag): Gunsmith {
  const k = new RoomKit(bag, GUNSMITH_ORIGIN, W, D, H);
  const g = k.group;
  const rnd = mulberry32(1911);

  // ------------------------------------------------------------ materials, shared across the room (the kit batches by material)
  const walnut = k.std(C.walnut, 0.5);
  const recess = k.std(C.recess, 0.7);
  const brass = k.std(C.brass, 0.35, 0.8);
  const glow = k.std(C.lampGlass, 0.5, 0, { emissive: C.lampGlow, emissiveIntensity: 0.8 });
  /** Parts painted by vertex colour (the register, the guns, the vise): one material for all of them. */
  const vc = bag.track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.35, vertexColors: true }));
  const glass = bag.track(new THREE.MeshStandardMaterial({ color: 0xd8c8a8, roughness: 0.35, metalness: 0, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide }));
  const velvetTex = paintVelvet();
  const velvet = k.textured(velvetTex, 4, 1, { roughness: 1, emissive: 0x3a0c0a, emissiveMap: velvetTex, emissiveIntensity: 0.55 });
  const atlas = new Atlas(k.std(0xffffff, 0.85, 0, { map: bag.track(paintAtlas()) }), bag);

  // ------------------------------------------------------------ the shell
  floorAndCeiling(k, bag);
  const panels = k.textured(paintPanels(), 1, 1, { roughness: 0.6 });
  const wains = { mat: walnut, trim: recess, height: 1.0 };
  k.wall('n', panels, [WIN], wains);
  k.wall('s', panels, [], wains);
  k.wall('e', panels, [], wains);
  k.wall('w', panels, [], wains);
  k.lid();
  // The cornice under the tin: three stepped strips round the room.
  const cornice = k.std(0x4a3820, 0.5, 0.35);
  for (const side of ['n', 's', 'e', 'w'] as const) {
    const len = side === 'n' || side === 's' ? W : D;
    const r = k.onWall(side, 0);
    k.block(r, cornice, len, 0.1, 0.05, 0, H - 0.1, 0.025);
    k.block(r, recess, len, 0.05, 0.11, 0, H - 0.17, 0.055);
    k.block(r, cornice, len, 0.03, 0.15, 0, H - 0.2, 0.075);
  }

  // ------------------------------------------------------------ the street side: door, window, the gilt name
  const door = k.door('n', 0, walnut, recess, 'MORELLI & SONS\nGUNSMITH');
  tagInteractable('gunsmithExit', door);
  // The shop bell on its spring over the door.
  const bell = k.onWall('n', 0.35);
  k.block(bell, brass, 0.015, 0.015, 0.12, 0, 2.38, 0.06);
  k.sphere(bell, brass, 0.03, 0, 2.34, 0.12).castShadow = false;
  k.window('n', WIN.from, WIN.to, WIN.y0, WIN.y1, recess, { mullions: 0, transom: false, view: null, rain: 0.4 });
  buildStreetView(k, bag, N - 0.12, WIN.from, WIN.to, { neon: false, across: OUTLOOKS.gunsmith });
  // Gilt on the glass, read from the street: from in here it reads backwards.
  const gilt = bag.track(
    new THREE.MeshBasicMaterial({ map: bag.track(paintGilt()), transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }),
  );
  k.plane(g, gilt, WIN.to - WIN.from - 0.1, 0.62, (WIN.from + WIN.to) / 2, 2.05, N - 0.1, Math.PI);
  // A velvet bed in the window: a revolver and its boxes, for the street.
  k.block(g, recess, WIN.to - WIN.from, 0.42, 0.42, (WIN.from + WIN.to) / 2, 0, N + 0.22);
  k.block(g, velvet, WIN.to - WIN.from - 0.04, 0.02, 0.4, (WIN.from + WIN.to) / 2, 0.42, N + 0.22);
  k.solid(WIN.from, WIN.to, N, N + 0.45, 0, 0.45);

  // Everything glass goes into one list and becomes one mesh at the end; the boxes on the shelf edges, one instanced mesh.
  const glassGeos: THREE.BufferGeometry[] = [];
  const pane = (parent: THREE.Object3D | null, w: number, h: number, x: number, y: number, z: number, rotX = 0, rotY = 0) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, 0)), new THREE.Vector3(1, 1, 1));
    if (parent) {
      parent.updateMatrix();
      m.premultiply(parent.matrix);
    }
    glassGeos.push(geo.applyMatrix4(m));
  };
  const boxes: { m: THREE.Matrix4; c: THREE.Color }[] = [];
  const LABELS = [0xa8432a, 0xc9b98a, 0x5c6b4a, 0x8a7a5a, 0x3e4a5a];
  const box = (parent: THREE.Object3D | null, w: number, h: number, d: number, x: number, y: number, z: number, rotY: number, color: number) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y + h / 2, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(w, h, d));
    if (parent) {
      parent.updateMatrix();
      m.premultiply(parent.matrix);
    }
    boxes.push({ m, c: new THREE.Color(color).multiplyScalar(0.75 + rnd() * 0.35) });
  };
  for (let i = 0; i < 3; i++) box(null, 0.14, 0.05, 0.09, WIN.from + 0.3 + i * 0.17, 0.44, N + 0.32, rnd() * 0.3 - 0.15, LABELS[i]);

  // ------------------------------------------------------------ the cases (both side walls)
  const baysTex = paintBays(rnd);
  const bays = k.textured(baysTex, 1, 1, { roughness: 0.85, emissive: 0x6a4a28, emissiveMap: baysTex, emissiveIntensity: 0.24 });
  const L = CASE_Z1 - CASE_Z0;
  const zc = (CASE_Z0 + CASE_Z1) / 2;
  const TIERS = [0.9, 1.395, 1.875];
  for (const side of ['w', 'e'] as const) {
    const b = k.onWall(side, zc);
    k.block(b, recess, L, 0.1, CASE_D - 0.03, 0, 0, (CASE_D - 0.03) / 2); // the dark plinth
    k.block(b, walnut, L, 0.75, CASE_D - 0.01, 0, 0.1, (CASE_D - 0.01) / 2);
    k.block(b, walnut, L + 0.04, 0.04, CASE_D + 0.03, 0, 0.85, (CASE_D + 0.03) / 2); // the ledge
    k.block(b, velvet, L - 0.04, 0.012, 0.42, 0, 0.89, 0.23); // the bottom of the case
    for (let i = 0; i < 3; i++) {
      const bx = -L / 2 + 0.9 + i * 1.8;
      // Two doors and a drawer under each bay, brass pulls.
      for (const s of [-1, 1]) {
        k.block(b, recess, 0.78, 0.46, 0.012, bx + s * 0.42, 0.18, CASE_D);
        k.block(b, brass, 0.025, 0.06, 0.02, bx + s * 0.06, 0.4, CASE_D + 0.01);
      }
      k.block(b, recess, 1.62, 0.1, 0.012, bx, 0.68, CASE_D);
      k.block(b, brass, 0.1, 0.02, 0.02, bx, 0.72, CASE_D + 0.01);
      // The painted bay: rows of boxes, shells and tins, one plane, a band of the atlas each (the east bank mirrored).
      const bay = k.plane(b, bays, 1.74, 1.46, bx, 1.62, 0.22);
      bandUv(bay.geometry, (i + (side === 'e' ? 1 : 0)) % 3, side === 'e');
      // Real boxes on the shelf edges, so the painting has something in front of it.
      for (const ty of TIERS) {
        let x = bx - 0.8 + rnd() * 0.3;
        const tint = LABELS[(i * 2 + (side === 'e' ? 1 : 0) + Math.floor(rnd() * 2)) % LABELS.length];
        while (x < bx + 0.75) {
          if (rnd() < 0.55) {
            const w = 0.08 + rnd() * 0.06;
            const h = 0.05 + rnd() * 0.05;
            const n = rnd() < 0.3 ? 2 : 1;
            for (let s = 0; s < n; s++) box(b, w, h, 0.07, x + w / 2, ty + 0.003 + s * h, 0.36 + rnd() * 0.03, rnd() * 0.2 - 0.1, rnd() < 0.6 ? tint : LABELS[Math.floor(rnd() * LABELS.length)]);
            x += w + 0.02;
          }
          x += 0.12 + rnd() * 0.3;
        }
      }
    }
    // Shelves, bay posts, the top rail, its cornice; the warm strip under the rail.
    for (const ty of TIERS.slice(1)) k.block(b, walnut, L, 0.025, 0.24, 0, ty - 0.025, 0.335);
    for (let i = 0; i <= 3; i++) k.block(b, walnut, 0.06, 1.46, 0.47, -L / 2 + i * 1.8, 0.89, 0.235);
    k.block(b, walnut, L + 0.04, 0.12, 0.5, 0, 2.35, 0.25);
    k.block(b, recess, L + 0.1, 0.05, 0.54, 0, 2.47, 0.27);
    k.block(b, walnut, L + 0.16, 0.04, 0.58, 0, 2.52, 0.29);
    k.block(b, glow, L - 0.12, 0.014, 0.025, 0, 2.336, 0.41).castShadow = false;
    pane(b, L - 0.04, 1.44, 0, 1.62, 0.455);
    if (side === 'w') k.solid(WX, WX + CASE_D, CASE_Z0, CASE_Z1, 0, 2.55);
    else k.solid(EX - CASE_D, EX, CASE_Z0, CASE_Z1, 0, 2.55);
  }
  // A Madonna card tucked into the west bank's frame, by the second post.
  const madonna = atlas.card('madonna', 0.055, 0.085);
  madonna.rotation.z = 0.12;
  const westBank = k.onWall('w', zc);
  madonna.position.set(-L / 2 + 1.8 + 0.045, 1.72, 0.475);
  westBank.add(madonna);

  // ------------------------------------------------------------ the pendants: ribbed glass, brass caps, on rods
  const ribs = paintRibs();
  const ribsT = bag.track(ribs);
  const shadeMat = bag.track(new THREE.MeshStandardMaterial({ color: C.lampGlass, map: ribsT, emissive: C.lampGlow, emissiveMap: ribsT, emissiveIntensity: 0.75, roughness: 0.45, side: THREE.DoubleSide }));
  const bulbMat = bag.track(new THREE.MeshBasicMaterial({ color: 0xd0b888 }));
  const shadeGeo = bag.track(new THREE.SphereGeometry(0.22, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2));
  const capGeo = bag.track(new THREE.CylinderGeometry(0.035, 0.07, 0.09, 14));
  const pendant = (x: number, z: number, intensity: number, shadow: boolean): THREE.PointLight => {
    const y = H - 0.95;
    k.rod(g, brass, 0.008, H - y - 0.05, x, y + 0.05, z).castShadow = false; // the rod
    k.rod(g, brass, 0.05, 0.02, x, H - 0.02, z).castShadow = false; // the ceiling rose
    const cap = new THREE.Mesh(capGeo, brass);
    cap.position.set(x, y + 0.03, z);
    g.add(cap);
    const shade = new THREE.Mesh(shadeGeo, shadeMat);
    shade.scale.set(1, 0.72, 1);
    shade.position.set(x, y - 0.12, z);
    g.add(shade);
    const bulb = new THREE.Mesh(k.ball, bulbMat);
    bulb.scale.setScalar(0.08);
    bulb.position.set(x, y - 0.11, z);
    g.add(bulb);
    const light = k.addLight(new THREE.PointLight(0xffc887, intensity, 8, 1.3), x, y - 0.2, z);
    if (shadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(512, 512);
      light.shadow.bias = -0.002;
    }
    // Shootable, the way the kit's bulbs are.
    const o = GUNSMITH_ORIGIN;
    const l: ShootableLight = { x: o.x + x, z: o.z + z, reach: 3.4, light, base: intensity, glows: [shade, bulb], broken: false };
    const hb = new THREE.Mesh(k.unit, bag.track(new THREE.MeshBasicMaterial()));
    hb.visible = false;
    hb.scale.set(0.45, 0.3, 0.45);
    hb.position.set(o.x + x, y - 0.1, o.z + z);
    hb.updateMatrixWorld();
    hb.userData['light'] = l;
    k.shootable.push({ light: l, hitbox: hb });
    return light;
  };
  pendant(0.6, (COUNTER_Z0 + COUNTER_Z1) / 2, 8.5, true); // A, over the counter
  pendant(0, -1.6, 4.5, false); // B, over the customers' floor
  k.addLight(new THREE.PointLight(0xa08a6a, 2, 14, 1), 0, 2.9, -0.4); // the fill: what the walnut gives back

  // ------------------------------------------------------------ the glass counter
  const cx = (COUNTER_X0 + COUNTER_X1) / 2;
  const cz = (COUNTER_Z0 + COUNTER_Z1) / 2;
  const cw = COUNTER_X1 - COUNTER_X0;
  const cd = COUNTER_Z1 - COUNTER_Z0;
  k.block(g, recess, cw, 0.1, cd - 0.04, cx, 0, cz + 0.02);
  k.block(g, walnut, cw, 0.45, cd, cx, 0.1, cz);
  for (let i = 0; i < 5; i++) k.block(g, recess, 0.9, 0.3, 0.012, FLAP_X1 + 0.55 + i * 0.99, 0.17, COUNTER_Z0 - 0.006);
  k.block(g, recess, 0.55, 0.3, 0.012, (COUNTER_X0 + FLAP_X1) / 2, 0.17, COUNTER_Z0 - 0.006);
  // The flap: a solid walnut section, hinged (two brass leaves on top), closed.
  const fw = FLAP_X1 - COUNTER_X0;
  k.block(g, walnut, fw, 0.41, cd, COUNTER_X0 + fw / 2, 0.55, cz);
  k.block(g, walnut, fw + 0.02, 0.04, cd + 0.03, COUNTER_X0 + fw / 2, COUNTER_TOP - 0.04, cz);
  k.block(g, recess, 0.012, 0.45, cd + 0.01, FLAP_X1, 0.55, cz); // the seam
  for (const z of [COUNTER_Z0 + 0.12, COUNTER_Z1 - 0.12]) k.block(g, brass, 0.06, 0.004, 0.07, FLAP_X1 - 0.03, COUNTER_TOP, z);
  // The east end, solid walnut to the wall.
  const DISP_X1 = 2.6;
  k.block(g, walnut, COUNTER_X1 - DISP_X1, 0.41, cd, (DISP_X1 + COUNTER_X1) / 2, 0.55, cz);
  k.block(g, walnut, COUNTER_X1 - DISP_X1, 0.04, cd + 0.03, (DISP_X1 + COUNTER_X1) / 2, COUNTER_TOP - 0.04, cz);
  // The display between them: a velvet bed, a walnut back to Morelli's side, posts and rails, glass front and top.
  const dw = DISP_X1 - FLAP_X1;
  const dx = (FLAP_X1 + DISP_X1) / 2;
  k.block(g, velvet, dw, 0.03, cd - 0.04, dx, 0.55, cz);
  k.block(g, walnut, dw, 0.4, 0.03, dx, 0.58, COUNTER_Z1 - 0.015);
  for (const x of [FLAP_X1 + 0.025, dx, DISP_X1 - 0.025]) k.block(g, walnut, 0.05, 0.4, 0.05, x, 0.55, COUNTER_Z0 + 0.025);
  k.block(g, walnut, dw, 0.035, 0.05, dx, COUNTER_TOP - 0.035, COUNTER_Z0 + 0.025);
  k.block(g, walnut, dw, 0.035, 0.05, dx, COUNTER_TOP - 0.035, COUNTER_Z1 - 0.025);
  pane(null, dw - 0.05, 0.38, dx, 0.775, COUNTER_Z0 + 0.02);
  pane(null, dw - 0.05, cd - 0.1, dx, COUNTER_TOP - 0.012, cz, -Math.PI / 2);
  k.solid(COUNTER_X0, COUNTER_X1, COUNTER_Z0, COUNTER_Z1, 0, 1.1);
  // Five revolvers on the velvet (one more in the window).
  const revolverGeo = bag.track(revolver());
  const revs = bag.track(new THREE.InstancedMesh(revolverGeo, vc, 6));
  const rq = new THREE.Quaternion();
  for (let i = 0; i < 6; i++) {
    const inWindow = i === 5;
    rq.setFromEuler(new THREE.Euler(0, inWindow ? 0.5 : 0.25 + (rnd() - 0.5) * 0.25, 0));
    const p = inWindow ? new THREE.Vector3(WIN.from + 1.2, 0.455, N + 0.25) : new THREE.Vector3(-1.0 + i * 0.78, 0.598, cz - 0.02);
    revs.setMatrixAt(i, new THREE.Matrix4().compose(p, rq, new THREE.Vector3(1.15, 1.15, 1.15)));
    revs.setColorAt(i, new THREE.Color(i % 2 ? 0xffffff : 0x8a8a8a));
  }
  revs.castShadow = false;
  revs.computeBoundingSphere();
  g.add(revs);
  // The gate between the counter's west end and the wall: low, shut, solid (the way behind the counter is not his).
  const gx = (WX + COUNTER_X0) / 2;
  const gw = COUNTER_X0 - WX;
  for (const x of [WX + 0.04, COUNTER_X0 - 0.04]) k.block(g, walnut, 0.08, 1.08, 0.08, x, 0, cz);
  k.block(g, walnut, gw - 0.08, 0.72, 0.04, gx, 0.2, cz);
  k.block(g, recess, gw - 0.3, 0.5, 0.012, gx, 0.31, cz - 0.026);
  k.block(g, walnut, gw, 0.05, 0.1, gx, 1.0, cz);
  k.block(g, brass, 0.04, 0.03, 0.06, COUNTER_X0 - 0.12, 0.85, cz - 0.04);
  const priv = atlas.card('private', 0.3, 0.085);
  priv.position.set(gx, 0.82, cz - 0.034);
  priv.rotation.y = Math.PI;
  g.add(priv);
  k.solid(WX, COUNTER_X0, COUNTER_Z0, COUNTER_Z1, 0, 1.1);

  // ------------------------------------------------------------ on the counter: register, ledger, the card, Hart's parcel
  const reg = k.piece(0.8, cz + 0.02); // its keys to Morelli, its tabs to the customer
  const regMesh = new THREE.Mesh(bag.track(register()), vc);
  regMesh.position.y = COUNTER_TOP;
  regMesh.castShadow = true;
  reg.add(regMesh);
  tagInteractable('gunsmithCounter', reg);
  const ledger = k.piece(-0.55, cz - 0.04, 0.12);
  k.block(ledger, k.std(0x4a1a14, 0.75), 0.48, 0.014, 0.33, 0, COUNTER_TOP, 0);
  const page = atlas.card('ledger', 0.46, 0.3);
  page.rotation.set(-Math.PI / 2, 0, Math.PI); // laid flat, reading from the customers' side
  page.position.set(0, COUNTER_TOP + 0.016, 0);
  ledger.add(page);
  const pen = k.rod(ledger, k.std(0x111111, 0.4), 0.005, 0.14, 0.28, COUNTER_TOP + 0.005, 0.02);
  pen.rotation.x = Math.PI / 2;
  pen.castShadow = false;
  tagInteractable('gunsmithLedger', ledger);
  const cash = atlas.card('cash', 0.2, 0.125);
  cash.position.set(1.32, COUNTER_TOP + 0.06, COUNTER_Z0 + 0.14);
  cash.rotation.set(-0.25, Math.PI, 0, 'YXZ');
  g.add(cash);
  k.block(g, brass, 0.16, 0.012, 0.05, 1.32, COUNTER_TOP, COUNTER_Z0 + 0.16); // its little stand
  const parcel = k.piece(1.95, cz - 0.02, -0.18);
  const paper = k.std(0x8a6a44, 0.95);
  const twine = k.std(0xc9b98a, 0.9);
  k.block(parcel, paper, 0.34, 0.1, 0.22, 0, COUNTER_TOP, 0);
  k.block(parcel, twine, 0.345, 0.102, 0.008, 0, COUNTER_TOP, 0);
  k.block(parcel, twine, 0.008, 0.102, 0.225, 0, COUNTER_TOP, 0);
  const tag = atlas.card('tag', 0.09, 0.045);
  tag.rotation.set(-Math.PI / 2, 0, Math.PI + 0.3);
  tag.position.set(-0.1, COUNTER_TOP + 0.104, -0.05);
  parcel.add(tag);
  parcel.visible = false;
  k.keep(parcel);

  // ------------------------------------------------------------ the back wall: low cabinets, racks, the drawers, the target
  const bw = BACK_X1 - WX;
  const bxm = (WX + BACK_X1) / 2;
  const BZ = 0.45;
  k.block(g, recess, bw, 0.1, BZ - 0.03, bxm, 0, S - BZ / 2 + 0.015);
  k.block(g, walnut, bw, 0.8, BZ, bxm, 0.1, S - BZ / 2);
  k.block(g, walnut, bw + 0.03, 0.04, BZ + 0.04, bxm, 0.9, S - BZ / 2 - 0.02);
  for (let i = 0; i < 7; i++) {
    const px = WX + (bw / 7) * (i + 0.5);
    k.block(g, recess, bw / 7 - 0.14, 0.5, 0.012, px, 0.22, S - BZ - 0.006);
    k.block(g, brass, 0.025, 0.06, 0.02, px, 0.5, S - BZ - 0.015);
  }
  k.solid(WX, BACK_X1, S - BZ, S, 0, 1.0);
  // The chest of small drawers: one block, its fronts painted, brass pulls.
  k.block(g, walnut, 1.0, 0.52, 0.4, CHEST_X, 0.94, S - 0.22);
  const fronts = atlas.card('drawers', 0.96, 0.48);
  fronts.position.set(CHEST_X, 1.2, S - 0.421);
  fronts.rotation.y = Math.PI;
  g.add(fronts);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) k.block(g, brass, 0.05, 0.014, 0.018, CHEST_X - 0.36 + c * 0.24, 1.07 + r * 0.16, S - 0.432);
  k.block(g, walnut, 1.04, 0.03, 0.43, CHEST_X, 1.46, S - 0.22);
  for (let i = 0; i < 7; i++) k.rod(g, brass, 0.006, 0.05, CHEST_X + 0.12 + i * 0.022, 1.49, S - 0.3).castShadow = false; // a row of rounds
  box(null, 0.14, 0.06, 0.09, CHEST_X - 0.3, 1.49, S - 0.28, 0.1, LABELS[0]);
  box(null, 0.12, 0.05, 0.08, CHEST_X - 0.3, 1.55, S - 0.28, -0.05, LABELS[1]);
  // The target: one painted plane on a backing board, faintly lit by itself.
  const targetTex = paintTarget(rnd);
  const target = k.plane(g, k.std(0xffffff, 0.9, 0, { map: bag.track(targetTex), emissive: 0x403422, emissiveMap: targetTex, emissiveIntensity: 0.5 }), 0.6, 0.6, CHEST_X, 2.02, S - 0.025, Math.PI);
  k.block(g, recess, 0.66, 0.66, 0.012, CHEST_X, 1.69, S - 0.008);
  tagInteractable('gunsmithTarget', target);
  // The rifle racks: a dark back board, a butt rail, a notched top rail; six rifles in each (one merged rifle, instanced).
  const rifleGeo = bag.track(rifle());
  const rifles = bag.track(new THREE.InstancedMesh(rifleGeo, vc, 12));
  let n = 0;
  for (const rx of RACKS) {
    k.block(g, recess, 1.5, 1.35, 0.015, rx, 0.94, S - 0.008);
    k.block(g, walnut, 1.5, 0.07, 0.14, rx, 0.94, S - 0.1);
    k.block(g, walnut, 1.5, 0.06, 0.12, rx, 2.04, S - 0.07);
    for (let i = 0; i < 6; i++) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.035, (rnd() - 0.5) * 0.3, (rnd() - 0.5) * 0.03));
      rifles.setMatrixAt(n, new THREE.Matrix4().compose(new THREE.Vector3(rx - 0.6 + i * 0.24, 0.96, S - 0.1), q, new THREE.Vector3(1, 1, 1)));
      rifles.setColorAt(n, new THREE.Color().setScalar(0.8 + rnd() * 0.35));
      n++;
    }
  }
  rifles.castShadow = true;
  rifles.computeBoundingSphere();
  g.add(rifles);
  tagInteractable('gunsmithRifles', rifles);

  // ------------------------------------------------------------ the bench nook (east, behind the counter) and the workshop door
  const bz = (BENCH.z0 + BENCH.z1) / 2;
  const bl = BENCH.z1 - BENCH.z0;
  const bxc = (BENCH.x0 + EX) / 2;
  k.block(g, walnut, EX - BENCH.x0, 0.06, bl, bxc, BENCH.top - 0.06, bz);
  for (const x of [BENCH.x0 + 0.04, EX - 0.04]) for (const z of [BENCH.z0 + 0.04, BENCH.z1 - 0.04]) k.block(g, recess, 0.06, BENCH.top - 0.06, 0.06, x, 0, z);
  k.block(g, recess, EX - BENCH.x0 - 0.08, 0.03, bl - 0.08, bxc, 0.22, bz);
  const oilTin = k.std(0x5c6b4a, 0.55, 0.3);
  for (const z of [2.75, 2.95, 3.4]) k.rod(g, oilTin, 0.06, 0.16, bxc + (rnd() - 0.5) * 0.2, 0.25, z).castShadow = false;
  k.solid(BENCH.x0, EX, BENCH.z0, BENCH.z1, 0, 1.0);
  const tools = atlas.card('tools', 1.3, 0.65);
  tools.position.set(EX - 0.02, 1.5, bz);
  tools.rotation.y = -Math.PI / 2;
  g.add(tools);
  // The lamp: a brass foot and arm, a shade, its bulb glowing (no light of its own).
  k.rod(g, brass, 0.06, 0.02, EX - 0.15, BENCH.top, BENCH.z0 + 0.15).castShadow = false;
  k.rod(g, brass, 0.008, 0.42, EX - 0.15, BENCH.top, BENCH.z0 + 0.15).castShadow = false;
  const lampShade = new THREE.Mesh(bag.track(new THREE.ConeGeometry(0.09, 0.11, 14, 1, true)), k.std(0x2a3a2a, 0.5, 0.4, { side: THREE.DoubleSide }));
  lampShade.position.set(EX - 0.22, BENCH.top + 0.42, BENCH.z0 + 0.2);
  lampShade.rotation.z = 0.5;
  g.add(lampShade);
  k.sphere(g, glow, 0.03, EX - 0.24, BENCH.top + 0.37, BENCH.z0 + 0.2).castShadow = false;
  // The work: a rag, a pistol in pieces laid out in order, the oil can, the brass vise at the end.
  k.plane(g, k.std(0x8a7a5a, 1), 0.28, 0.72, bxc - 0.03, BENCH.top + 0.002, bz + 0.05).rotation.x = -Math.PI / 2;
  const work = k.piece(0, 0);
  const parts = new THREE.Mesh(bag.track(strippedPistol()), vc);
  parts.position.set(bxc - 0.03, BENCH.top + 0.004, bz + 0.05);
  parts.castShadow = false;
  work.add(parts);
  const vise = new THREE.Mesh(bag.track(brassVise()), vc);
  vise.position.set(bxc - 0.05, BENCH.top, BENCH.z1 - 0.16);
  vise.castShadow = false;
  work.add(vise);
  tagInteractable('gunsmithBench', work);
  k.rod(g, oilTin, 0.045, 0.09, bxc + 0.15, BENCH.top, bz - 0.38).castShadow = false;
  const spout = k.rod(g, brass, 0.004, 0.14, bxc + 0.15, BENCH.top + 0.09, bz - 0.38, 0.012);
  spout.rotation.z = 0.7;
  spout.castShadow = false;
  // The workshop door, shut; its light under it.
  k.door('e', 4.42, walnut, recess, undefined, 0.82);
  k.block(g, glow, 0.02, 0.008, 0.66, EX - 0.004, 0, 4.42).castShadow = false;

  // ------------------------------------------------------------ the customers' side: the photograph, the locked cabinet
  const photo = k.onWall('n', -1.3);
  k.block(photo, recess, 0.46, 0.36, 0.03, 0, 1.48, 0.015);
  k.block(photo, brass, 0.42, 0.32, 0.004, 0, 1.5, 0.031);
  const pic = atlas.card('photo', 0.38, 0.28);
  pic.position.set(0, 1.66, 0.035);
  photo.add(pic);
  tagInteractable('gunsmithPhoto', photo);
  const cab = k.onWall('w', (CAB.z0 + CAB.z1) / 2);
  const cw2 = CAB.z1 - CAB.z0;
  const cdp = CAB.x1 - CAB.x0;
  for (const s of [-1, 1]) k.block(cab, walnut, 0.04, CAB.h, cdp, (s * (cw2 - 0.04)) / 2, 0, cdp / 2);
  k.block(cab, walnut, cw2 + 0.04, 0.06, cdp + 0.03, 0, CAB.h - 0.06, cdp / 2);
  k.block(cab, walnut, cw2, 0.3, cdp, 0, 0, cdp / 2);
  k.block(cab, velvet, cw2 - 0.08, CAB.h - 0.4, 0.015, 0, 0.3, 0.02);
  for (const s of [-1, 1]) k.block(cab, walnut, 0.045, CAB.h - 0.38, 0.03, (s * (cw2 - 0.12)) / 2, 0.3, cdp + 0.005);
  k.block(cab, walnut, cw2 - 0.08, 0.045, 0.03, 0, CAB.h - 0.105, cdp + 0.005);
  pane(cab, cw2 - 0.12, CAB.h - 0.42, 0, 0.3 + (CAB.h - 0.42) / 2 + 0.02, cdp + 0.008);
  const tommy = new THREE.Mesh(bag.track(thompson()), vc);
  tommy.position.set(-0.02, 0.42, 0.12);
  tommy.rotation.z = 0.04;
  cab.add(tommy);
  const nfs = atlas.card('notForSale', 0.18, 0.07);
  nfs.position.set(0.12, 0.38, 0.3);
  nfs.rotation.x = -0.35;
  cab.add(nfs);
  // The chain round it: links across the door, the padlock where they meet.
  const links = k.std(0x3a3a38, 0.5, 0.7);
  for (let i = 0; i < 17; i++) {
    const lx = -cw2 / 2 + 0.02 + i * ((cw2 - 0.04) / 16);
    const link = k.block(cab, links, 0.04, i % 2 ? 0.012 : 0.026, i % 2 ? 0.026 : 0.012, lx, 1.04 - (i % 2 ? 0.006 : 0.013) - Math.sin((i / 16) * Math.PI) * 0.04, cdp + 0.03);
    link.castShadow = false;
  }
  const lock = new THREE.Group();
  lock.position.set(0, 0.92, cdp + 0.035);
  cab.add(lock);
  k.block(lock, brass, 0.06, 0.07, 0.025, 0, 0, 0).castShadow = false;
  k.block(lock, links, 0.045, 0.04, 0.01, 0, 0.07, 0).castShadow = false;
  tagInteractable('gunsmithCabinet', tommy, lock);
  k.solid(CAB.x0, CAB.x1, CAB.z0, CAB.z1, 0, CAB.h);

  // ------------------------------------------------------------ the batches of our own: the boxes, and all the glass as one mesh
  const boxMat = k.std(0xffffff, 0.8);
  const shelfBoxes = bag.track(new THREE.InstancedMesh(k.unit, boxMat, boxes.length));
  boxes.forEach((b, i) => {
    shelfBoxes.setMatrixAt(i, b.m);
    shelfBoxes.setColorAt(i, b.c);
  });
  shelfBoxes.castShadow = false;
  shelfBoxes.receiveShadow = true;
  shelfBoxes.computeBoundingSphere();
  g.add(shelfBoxes);
  const glassGeo = mergeGeometries(glassGeos);
  for (const geo of glassGeos) geo.dispose();
  if (glassGeo) {
    const all = new THREE.Mesh(bag.track(glassGeo), glass);
    all.renderOrder = 1;
    g.add(all);
  }

  const room = k.finish();
  return { ...room, setParcel: (shown) => (parcel.visible = shown) };
}

// ---------------------------------------------------------------- the floor and the tin ceiling, dark at their edges

/** A plane over the room, its vertices darkened towards the walls (the corners go dark for free). */
function edgeDark(geo: THREE.PlaneGeometry, floorLevel: number, reach: number): THREE.PlaneGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const e = Math.min(W / 2 - Math.abs(pos.getX(i)), D / 2 - Math.abs(pos.getZ(i)));
    const t = Math.min(1, e / reach);
    const f = floorLevel + (1 - floorLevel) * t * t * (3 - 2 * t);
    col.set([f, f, f], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

function floorAndCeiling(k: RoomKit, bag: ResourceBag): void {
  const boards = k.textured(paintBoards(), W / 3.5, D / 3.5, { roughness: 0.7, vertexColors: true });
  const f = new THREE.Mesh(bag.track(edgeDark(new THREE.PlaneGeometry(W, D, 7, 10).rotateX(-Math.PI / 2), 0.4, 1.3)), boards);
  f.position.y = 0.003;
  f.receiveShadow = true;
  k.group.add(f);
  const tinTex = paintTin();
  const tin = k.textured(tinTex, W / 1.2, D / 1.2, { color: 0xffffff, roughness: 0.45, metalness: 0.4, bumpMap: tinTex, bumpScale: 2, vertexColors: true });
  const c = new THREE.Mesh(bag.track(edgeDark(new THREE.PlaneGeometry(W, D, 7, 10).rotateX(Math.PI / 2), 0.25, 1.6)), tin);
  c.position.y = H;
  k.group.add(c);
}

// ---------------------------------------------------------------- parts drawn by vertex colour, fused into one geometry each

interface Part {
  /** Box size, or a geometry of its own (centred, its colour added here). */
  size?: readonly [number, number, number];
  geo?: THREE.BufferGeometry;
  at: readonly [number, number, number];
  rot?: readonly [number, number, number];
  color: number;
}

function fuse(parts: readonly Part[]): THREE.BufferGeometry {
  const c = new THREE.Color();
  const geos = parts.map((p) => {
    const geo = p.geo ?? new THREE.BoxGeometry(...(p.size ?? [0.01, 0.01, 0.01]));
    const r = p.rot ?? [0, 0, 0];
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p.at), new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2])), new THREE.Vector3(1, 1, 1)));
    c.setHex(p.color, THREE.SRGBColorSpace);
    const n = geo.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  });
  const out = mergeGeometries(geos) ?? new THREE.BufferGeometry();
  for (const geo of geos) geo.dispose();
  return out;
}

/** A rifle standing on its butt (y up from 0), its side to +z: walnut stock and forend, a dark receiver and barrel. */
function rifle(): THREE.BufferGeometry {
  return fuse([
    { size: [0.12, 0.3, 0.042], at: [0, 0.15, 0], rot: [0, 0, 0.06], color: C.stock },
    { size: [0.055, 0.14, 0.038], at: [0.03, 0.36, 0], color: C.stock },
    { size: [0.055, 0.17, 0.034], at: [0.03, 0.51, 0], color: C.steel },
    { size: [0.02, 0.08, 0.012], at: [-0.01, 0.46, 0], rot: [0, 0, 0.3], color: C.steel },
    { size: [0.04, 0.32, 0.036], at: [0.035, 0.76, 0], color: C.stock },
    { size: [0.018, 0.56, 0.018], at: [0.035, 0.87, 0], color: C.steel },
    { size: [0.044, 0.02, 0.04], at: [0.035, 0.92, 0], color: C.steel },
  ]);
}

/** A revolver lying on its side (the profile in x–z, the barrel to +x), for the counter's velvet. */
function revolver(): THREE.BufferGeometry {
  return fuse([
    { size: [0.12, 0.018, 0.02], at: [0.1, 0, 0], color: C.nickel },
    { size: [0.045, 0.034, 0.042], at: [0.02, 0, 0], color: C.nickel },
    { size: [0.06, 0.022, 0.036], at: [-0.02, 0, -0.004], color: C.nickel },
    { size: [0.034, 0.026, 0.082], at: [-0.06, 0, -0.046], rot: [0, 0.35, 0], color: C.stock },
    { size: [0.03, 0.008, 0.012], at: [-0.008, 0, -0.03], color: C.nickel },
  ]);
}

/** The brass register, its keys to +z (the clerk's side), its amount tabs to -z. */
function register(): THREE.BufferGeometry {
  const brass = C.brass;
  const dark = 0x5a4424;
  const parts: Part[] = [
    { size: [0.42, 0.06, 0.36], at: [0, 0.03, 0], color: dark },
    { size: [0.38, 0.2, 0.25], at: [0, 0.16, -0.04], color: brass },
    { size: [0.36, 0.13, 0.15], at: [0, 0.14, 0.12], rot: [0.65, 0, 0], color: brass },
    { size: [0.3, 0.1, 0.09], at: [0, 0.31, -0.07], color: brass },
    { size: [0.24, 0.055, 0.004], at: [0, 0.315, -0.117], color: 0x141210 },
    { size: [0.4, 0.05, 0.012], at: [0, 0.03, 0.182], color: brass },
    { size: [0.02, 0.02, 0.14], at: [0.205, 0.17, 0.02], color: C.steel },
    { size: [0.02, 0.06, 0.02], at: [0.215, 0.12, 0.09], color: C.steel },
  ];
  for (const [i, x] of [-0.06, 0, 0.06].entries()) parts.push({ size: [0.04, 0.03, 0.004], at: [x, 0.32 - (i % 2) * 0.005, -0.12], color: 0xe8e0c8 });
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 6; c++) {
      const s = 0.03 + r * 0.03;
      parts.push({ size: [0.026, 0.016, 0.026], at: [-0.135 + c * 0.054, 0.13 + s * 0.79, 0.07 + s * 0.62], rot: [0.65, 0, 0], color: r === 3 ? 0x8a2a1e : 0xe8e0c8 });
    }
  return fuse(parts);
}

/** The Thompson, standing on its butt (y up), its side to +z, the drum in. */
function thompson(): THREE.BufferGeometry {
  const drum = new THREE.CylinderGeometry(0.085, 0.085, 0.05, 18).rotateX(Math.PI / 2);
  const grip = C.stock;
  return fuse([
    { size: [0.1, 0.3, 0.04], at: [0, 0.15, 0], rot: [0, 0, -0.05], color: grip },
    { size: [0.07, 0.27, 0.045], at: [0.02, 0.43, 0], color: C.steel },
    { size: [0.035, 0.08, 0.035], at: [-0.04, 0.34, 0], rot: [0, 0, -0.4], color: grip },
    { size: [0.025, 0.05, 0.01], at: [-0.025, 0.4, 0], color: C.steel },
    { geo: drum, at: [-0.075, 0.47, 0], color: C.steel },
    { size: [0.035, 0.06, 0.035], at: [-0.035, 0.62, 0], rot: [0, 0, -0.3], color: grip },
    { size: [0.035, 0.16, 0.035], at: [0.03, 0.65, 0], color: 0x3a3836 },
    { size: [0.022, 0.32, 0.022], at: [0.03, 0.72, 0], color: C.steel },
    { size: [0.034, 0.04, 0.034], at: [0.03, 0.88, 0], color: C.steel },
  ]);
}

/** A .45 stripped on the rag, laid out in order along z: slide, barrel, spring, frame and grips, magazine, pins. */
function strippedPistol(): THREE.BufferGeometry {
  return fuse([
    { size: [0.03, 0.026, 0.19], at: [0, 0.013, -0.27], color: C.steel },
    { size: [0.017, 0.017, 0.12], at: [0, 0.009, -0.1], color: C.steel },
    { size: [0.009, 0.009, 0.11], at: [0, 0.005, 0.03], color: 0x7a7a76 },
    { size: [0.03, 0.02, 0.14], at: [0, 0.01, 0.16], color: C.steel },
    { size: [0.032, 0.02, 0.09], at: [0.035, 0.01, 0.22], rot: [0, 0.35, 0], color: C.steel },
    { size: [0.026, 0.006, 0.07], at: [-0.06, 0.003, 0.18], color: 0x5a2a16 },
    { size: [0.026, 0.006, 0.07], at: [-0.095, 0.003, 0.18], color: 0x5a2a16 },
    { size: [0.022, 0.018, 0.11], at: [0, 0.009, 0.3], color: C.steel },
    { size: [0.004, 0.004, 0.026], at: [0.04, 0.002, 0.33], color: 0x8a8a86 },
    { size: [0.004, 0.004, 0.022], at: [0.05, 0.002, 0.33], color: 0x8a8a86 },
    { size: [0.004, 0.004, 0.02], at: [0.06, 0.002, 0.33], color: 0x8a8a86 },
  ]);
}

/** The brass bench vise, its jaws across x, the screw and its bar out to +z. */
function brassVise(): THREE.BufferGeometry {
  return fuse([
    { size: [0.12, 0.03, 0.13], at: [0, 0.015, 0], color: 0x7a5a2a },
    { size: [0.07, 0.07, 0.15], at: [0, 0.065, 0], color: C.brass },
    { size: [0.12, 0.05, 0.025], at: [0, 0.12, -0.06], color: C.brass },
    { size: [0.12, 0.05, 0.025], at: [0, 0.12, 0.03], color: C.brass },
    { size: [0.014, 0.014, 0.18], at: [0, 0.08, 0.13], color: C.steel },
    { size: [0.16, 0.01, 0.01], at: [0, 0.08, 0.22], color: C.steel },
  ]);
}

// ---------------------------------------------------------------- textures

/** Pick band `i` of the three in the bays' atlas (canvas top first), mirrored if asked. */
function bandUv(geo: THREE.BufferGeometry, i: number, mirror: boolean): void {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let j = 0; j < uv.count; j++) uv.setXY(j, mirror ? 1 - uv.getX(j) : uv.getX(j), 1 - (i + 1) / 3 + uv.getY(j) / 3);
  uv.needsUpdate = true;
}

/** Three case bays (512 × 256 each, stacked): three tiers of boxes, shells and tins, each bay its own labels. */
function paintBays(rnd: () => number): THREE.Texture {
  const PAL = [
    ['#a8432a', '#a8432a', '#c9b98a', '#5c6b4a'],
    ['#c9b98a', '#c9b98a', '#5c6b4a', '#8a7a5a'],
    ['#5c6b4a', '#5c6b4a', '#a8432a', '#3e4a5a'],
  ];
  return paint(512, 768, (c, w) => {
    for (let v = 0; v < 3; v++) {
      const y0 = v * 256;
      const th = 256 / 3;
      for (let t = 0; t < 3; t++) {
        const ty = y0 + t * th;
        // The back of the tier: lit from the strip over the front, dark to the shelf below.
        const gr = c.createLinearGradient(0, ty, 0, ty + th);
        gr.addColorStop(0, '#4a3020');
        gr.addColorStop(1, '#1a100a');
        c.fillStyle = gr;
        c.fillRect(0, ty, w, th);
        const floor = ty + th - 5;
        let x = 4 + rnd() * 12;
        while (x < w - 24) {
          const kind = rnd();
          if (kind < 0.6) {
            const bw = 24 + rnd() * 34;
            const bh = 14 + rnd() * 14;
            const n = 1 + Math.floor(rnd() * 3);
            for (let s = 0; s < n; s++) {
              const by = floor - (s + 1) * bh;
              if (by < ty + 8) break;
              paintBox(c, x + (rnd() - 0.5) * 3, by, bw, bh, PAL[v][Math.floor(rnd() * 4)], rnd);
            }
            x += bw + 2 + rnd() * 5;
          } else if (kind < 0.85) {
            const n = 4 + Math.floor(rnd() * 6);
            const ch = 12 + rnd() * 10;
            for (let i = 0; i < n; i++) {
              c.fillStyle = '#b08a4a';
              c.fillRect(x + i * 7, floor - ch, 5, ch);
              c.fillStyle = rnd() < 0.5 ? '#6a4a2a' : '#8a6a3a';
              c.fillRect(x + i * 7 + 0.5, floor - ch - 4, 4, 4);
              c.fillStyle = 'rgba(255, 230, 170, 0.35)';
              c.fillRect(x + i * 7 + 1, floor - ch, 1, ch);
            }
            x += n * 7 + 6;
          } else {
            const tw = 18 + rnd() * 10;
            const tht = 26 + rnd() * 20;
            c.fillStyle = rnd() < 0.5 ? '#3a3a34' : '#4a5440';
            c.fillRect(x, floor - tht, tw, tht);
            c.fillStyle = 'rgba(255, 240, 200, 0.18)';
            c.fillRect(x + 3, floor - tht, 2, tht);
            c.fillStyle = '#c9b98a';
            c.fillRect(x, floor - tht * 0.65, tw, tht * 0.3);
            x += tw + 4;
          }
          x += rnd() * 10;
        }
        c.fillStyle = '#2e1c11';
        c.fillRect(0, ty + th - 5, w, 5);
        // The shelf above throws the top of the tier into shade, except under the strip (the top tier).
        if (t > 0) {
          const sh = c.createLinearGradient(0, ty, 0, ty + 18);
          sh.addColorStop(0, 'rgba(8, 4, 2, 0.6)');
          sh.addColorStop(1, 'rgba(8, 4, 2, 0)');
          c.fillStyle = sh;
          c.fillRect(0, ty, w, 18);
        }
      }
    }
    grime(c, w, 768, 1.6);
  });
}

function paintBox(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, col: string, rnd: () => number): void {
  c.fillStyle = col;
  c.fillRect(x, y, w, h);
  c.fillStyle = 'rgba(0, 0, 0, 0.28)';
  c.fillRect(x + w - 4, y, 4, h);
  c.fillStyle = 'rgba(255, 245, 220, 0.2)';
  c.fillRect(x, y, w, 2);
  // The label band, and its lettering as a few dark strokes.
  c.fillStyle = rnd() < 0.5 ? 'rgba(230, 216, 180, 0.75)' : 'rgba(26, 20, 16, 0.55)';
  c.fillRect(x + 3, y + h * 0.3, w - 9, h * 0.4);
  c.fillStyle = 'rgba(26, 20, 16, 0.7)';
  for (let i = 0; i < 3; i++) c.fillRect(x + 6 + rnd() * (w - 20), y + h * 0.42 + i * 2, 4 + rnd() * 8, 1);
  c.strokeStyle = 'rgba(10, 6, 2, 0.6)';
  c.lineWidth = 1;
  c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

/** Pressed tin, one embossed square a tile: raised border, a medallion, corner leaves. Its own bump map. */
function paintTin(): THREE.Texture {
  return paint(256, 256, (c, w, h) => {
    c.fillStyle = '#8a6a3c';
    c.fillRect(0, 0, w, h);
    const lit = 'rgba(235, 205, 150, 0.55)';
    const dark = 'rgba(30, 18, 6, 0.6)';
    const bevel = (x0: number, y0: number, s: number, lw: number) => {
      c.lineWidth = lw;
      c.strokeStyle = lit;
      c.beginPath();
      c.moveTo(x0, y0 + s);
      c.lineTo(x0, y0);
      c.lineTo(x0 + s, y0);
      c.stroke();
      c.strokeStyle = dark;
      c.beginPath();
      c.moveTo(x0 + s, y0);
      c.lineTo(x0 + s, y0 + s);
      c.lineTo(x0, y0 + s);
      c.stroke();
    };
    bevel(6, 6, 244, 6);
    bevel(22, 22, 212, 3);
    c.fillStyle = '#7a5c32';
    c.fillRect(26, 26, 204, 204);
    for (const [r, col] of [
      [70, lit],
      [66, dark],
      [44, lit],
      [40, dark],
    ] as const) {
      c.strokeStyle = col;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(128, 128, r, 0, Math.PI * 2);
      c.stroke();
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      c.fillStyle = i % 2 ? dark : lit;
      c.beginPath();
      c.ellipse(128 + Math.cos(a) * 55, 128 + Math.sin(a) * 55, 10, 4, a, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = lit;
    c.beginPath();
    c.arc(128, 128, 12, 0, Math.PI * 2);
    c.fill();
    for (const [x, y] of [
      [40, 40],
      [216, 40],
      [40, 216],
      [216, 216],
    ]) {
      c.fillStyle = lit;
      c.beginPath();
      c.arc(x, y, 7, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = dark;
      c.beginPath();
      c.arc(x + 2, y + 2, 4, 0, Math.PI * 2);
      c.fill();
    }
    grime(c, w, h, 0.8);
  });
}

/** Walnut panelling above the wainscot: two raised panels to a 2.5 m tile. */
function paintPanels(): THREE.Texture {
  return paint(256, 256, (c, w, h) => {
    c.fillStyle = '#3b2416';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      c.fillStyle = `rgba(${Math.random() < 0.5 ? '20, 10, 4' : '90, 56, 30'}, ${0.08 + Math.random() * 0.1})`;
      c.fillRect(Math.random() * w, 0, 1 + Math.random() * 2, h);
    }
    for (const x of [14, 142]) {
      c.fillStyle = '#2e1c10';
      c.fillRect(x, 20, 100, 216);
      c.fillStyle = 'rgba(120, 80, 44, 0.35)';
      c.fillRect(x, 20, 100, 3);
      c.fillRect(x, 20, 3, 216);
      c.fillStyle = 'rgba(8, 4, 2, 0.6)';
      c.fillRect(x, 233, 100, 3);
      c.fillRect(x + 97, 20, 3, 216);
      c.fillStyle = 'rgba(70, 44, 24, 0.5)';
      c.fillRect(x + 14, 36, 72, 184);
    }
    grime(c, w, h, 0.9);
  });
}

/** Planks, #4A3422 and darker, worn and grimed. */
function paintBoards(): THREE.Texture {
  return paint(512, 512, (c, w, h) => {
    const cols = 7;
    const bw = w / cols;
    for (let i = 0; i < cols; i++) {
      let y = -Math.random() * 200;
      while (y < h) {
        const len = 160 + Math.random() * 240;
        const v = 0.8 + Math.random() * 0.35;
        c.fillStyle = `rgb(${74 * v}, ${52 * v}, ${34 * v})`;
        c.fillRect(i * bw, y, bw, len);
        for (let k = 0; k < 5; k++) {
          c.fillStyle = `rgba(24, 14, 6, ${0.1 + Math.random() * 0.15})`;
          c.fillRect(i * bw + Math.random() * bw, y, 1 + Math.random(), len);
        }
        c.fillStyle = 'rgba(12, 6, 2, 0.9)';
        c.fillRect(i * bw, y, bw, 2);
        y += len;
      }
      c.fillStyle = 'rgba(10, 5, 2, 0.95)';
      c.fillRect(i * bw, 0, 2, h);
    }
    grime(c, w, h, 1.6);
  });
}

/** Velvet the colour of dried blood: a nap, a few worn and dusty patches. */
function paintVelvet(): THREE.Texture {
  return paint(256, 256, (c, w, h) => {
    c.fillStyle = '#4a1212';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 3000; i++) {
      c.fillStyle = `rgba(${Math.random() < 0.5 ? '110, 26, 26' : '30, 6, 6'}, ${Math.random() * 0.35})`;
      c.fillRect(Math.random() * w, Math.random() * h, 1, 2 + Math.random() * 3);
    }
    for (let i = 0; i < 6; i++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const r = 20 + Math.random() * 40;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(120, 90, 70, 0.12)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
}

/** The pendant's prismatic ribs: bright meridians, brighter towards the rim. */
function paintRibs(): THREE.Texture {
  return paint(128, 128, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#c8a870');
    g.addColorStop(1, '#fff4dc');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 24; i++) {
      const x = (i / 24) * w;
      c.fillStyle = 'rgba(120, 80, 30, 0.35)';
      c.fillRect(x, 0, 1.5, h);
      c.fillStyle = 'rgba(255, 255, 240, 0.4)';
      c.fillRect(x + 2.5, 0, 1, h);
    }
  });
}

/** The target: rings, five holes you could cover with a dime, a water stain, pin holes. */
function paintTarget(rnd: () => number): THREE.Texture {
  return paint(256, 256, (c, w, h) => {
    c.fillStyle = '#e6d8b4';
    c.fillRect(0, 0, w, h);
    const ink = '#1a1410';
    c.fillStyle = ink;
    c.beginPath();
    c.arc(128, 128, 46, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = ink;
    c.lineWidth = 1.5;
    for (const r of [108, 92, 76, 60]) {
      c.beginPath();
      c.arc(128, 128, r, 0, Math.PI * 2);
      c.stroke();
    }
    c.strokeStyle = '#e6d8b4';
    for (const r of [32, 18]) {
      c.beginPath();
      c.arc(128, 128, r, 0, Math.PI * 2);
      c.stroke();
    }
    c.font = 'bold 9px Georgia, serif';
    c.fillStyle = ink;
    c.textAlign = 'center';
    for (const [n, r] of [
      [5, 100],
      [6, 84],
      [7, 68],
    ] as const) {
      c.fillText(String(n), 128, 128 - r + 3);
      c.fillText(String(n), 128, 128 + r + 3);
    }
    // The five: a tight group just low and left of the centre.
    for (let i = 0; i < 5; i++) {
      const a = rnd() * Math.PI * 2;
      const r = rnd() * 3.5;
      c.fillStyle = '#e6d8b4';
      c.beginPath();
      c.arc(122 + Math.cos(a) * r, 134 + Math.sin(a) * r, 2.6, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#050302';
      c.beginPath();
      c.arc(122 + Math.cos(a) * r, 134 + Math.sin(a) * r, 1.8, 0, Math.PI * 2);
      c.fill();
    }
    // The water stain, top right: a tide-line ring.
    const s = c.createRadialGradient(205, 52, 10, 205, 52, 46);
    s.addColorStop(0, 'rgba(150, 110, 50, 0.1)');
    s.addColorStop(0.85, 'rgba(140, 100, 40, 0.22)');
    s.addColorStop(0.95, 'rgba(110, 76, 30, 0.45)');
    s.addColorStop(1, 'rgba(0, 0, 0, 0)');
    c.fillStyle = s;
    c.fillRect(150, 0, 106, 110);
    c.fillStyle = '#3a2a1a';
    for (const [x, y] of [
      [8, 8],
      [248, 8],
      [8, 248],
      [248, 248],
    ])
      c.fillRect(x - 1.5, y - 1.5, 3, 3);
    grime(c, w, h, 0.5);
  });
}

/** The gilt on the shop window, read from the street. */
function paintGilt(): THREE.Texture {
  return paint(512, 160, (c, w) => {
    c.clearRect(0, 0, w, 160);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const gold = c.createLinearGradient(0, 20, 0, 140);
    gold.addColorStop(0, '#f0d58a');
    gold.addColorStop(0.5, '#b08a3a');
    gold.addColorStop(1, '#e8c878');
    for (const [text, y, font] of [
      ['MORELLI & SONS', 58, 'bold 62px Georgia, serif'],
      ['GUNSMITH  ·  EST. 1911', 118, 'bold 30px Georgia, serif'],
    ] as const) {
      c.font = font;
      c.lineWidth = 5;
      c.strokeStyle = 'rgba(20, 10, 2, 0.85)';
      c.strokeText(text, w / 2, y);
      c.fillStyle = gold;
      c.fillText(text, w / 2, y);
    }
    c.fillStyle = gold;
    c.fillRect(110, 88, 292, 2);
  });
}

// ---------------------------------------------------------------- the paper things, one atlas

type AtlasKey = 'ledger' | 'photo' | 'drawers' | 'cash' | 'tools' | 'notForSale' | 'tag' | 'madonna' | 'private';
const AW = 1024;
const AH = 640;
const REGIONS: Record<AtlasKey, readonly [number, number, number, number]> = {
  ledger: [0, 0, 512, 320],
  photo: [512, 0, 320, 240],
  drawers: [512, 240, 256, 128],
  cash: [0, 320, 320, 200],
  tools: [320, 384, 384, 192],
  notForSale: [704, 384, 256, 100],
  tag: [704, 500, 160, 80],
  madonna: [880, 500, 80, 124],
  private: [0, 528, 256, 72],
};

class Atlas {
  constructor(
    private readonly mat: THREE.Material,
    private readonly bag: ResourceBag,
  ) {}

  /** A card `w × h` showing its region, facing +z, centred on its own origin. */
  card(key: AtlasKey, w: number, h: number): THREE.Mesh {
    const [rx, ry, rw, rh] = REGIONS[key];
    const geo = new THREE.PlaneGeometry(w, h);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (rx + uv.getX(i) * rw) / AW, 1 - (ry + (1 - uv.getY(i)) * rh) / AH);
    const m = new THREE.Mesh(this.bag.track(geo), this.mat);
    m.receiveShadow = true;
    return m;
  }
}

function paintAtlas(): THREE.Texture {
  return paint(AW, AH, (c) => {
    const region = (key: AtlasKey, draw: (x: number, y: number, w: number, h: number) => void) => {
      const [x, y, w, h] = REGIONS[key];
      c.save();
      c.translate(x, y);
      c.beginPath();
      c.rect(0, 0, w, h);
      c.clip();
      draw(0, 0, w, h); // in the region's own frame, so grime() covers just it
      c.restore();
    };
    const write = (text: string, x: number, y: number, font: string, ink: string, align: CanvasTextAlign = 'left') => {
      c.font = font;
      c.fillStyle = ink;
      c.textAlign = align;
      c.textBaseline = 'middle';
      c.fillText(text, x, y);
    };
    // The order ledger, open: two ruled pages, his hand in ink, Hart's line the last.
    region('ledger', (x, y, w, h) => {
      c.fillStyle = '#d9cba6';
      c.fillRect(x, y, w, h);
      c.fillStyle = 'rgba(60, 40, 20, 0.35)';
      c.fillRect(x + w / 2 - 3, y, 6, h);
      for (let ly = y + 40; ly < y + h - 10; ly += 22) {
        c.fillStyle = 'rgba(70, 90, 130, 0.35)';
        c.fillRect(x + 10, ly, w - 20, 1);
      }
      c.fillStyle = 'rgba(160, 40, 30, 0.5)';
      for (const cx of [x + 52, x + w / 2 + 52, x + w / 2 - 50, x + w - 50]) c.fillRect(cx, y + 20, 1, h - 30);
      write('ORDERS · DECEMBER', x + w / 4, y + 22, 'bold 15px Georgia, serif', '#3a2a1a', 'center');
      write('REPAIRS', x + (3 * w) / 4, y + 22, 'bold 15px Georgia, serif', '#3a2a1a', 'center');
      const ink = '#1e1a2a';
      const hand = 'italic 13px Georgia, serif';
      const left = [
        ['2', 'Kowalski · .38 Police Pos.', '18.50'],
        ['4', 'Mrs. Abate · .32 box ×2', '1.10'],
        ['6', 'R. Doyle · 12 ga. shells', '2.40'],
        ['9', 'Sgt. Burke · holster', '3.00'],
        ['11', 'Fennimore · .22 target', '9.75'],
        ['13', 'cash · .45 ACP ×4', '4.80'],
        ['15', 'J. Hart · .38 Spl. ×3, oil', '6.25'],
      ];
      left.forEach(([d, t, a], i) => {
        const ly = y + 52 + i * 22;
        write(d, x + 30, ly, hand, ink, 'center');
        write(t, x + 58, ly, hand, ink);
        write(a, x + w / 2 - 12, ly, hand, ink, 'right');
      });
      const right = [
        ['3', 'Colt Army · new spring', 'done'],
        ['7', 'Winchester · stock split', 'done'],
        ['10', 'Savage · sights', 'Fri'],
        ['14', '.45 Gov. · J. Hart', 'PAID'],
      ];
      right.forEach(([d, t, a], i) => {
        const ly = y + 52 + i * 22;
        write(d, x + w / 2 + 30, ly, hand, ink, 'center');
        write(t, x + w / 2 + 58, ly, hand, ink);
        write(a, x + w - 12, ly, hand, a === 'PAID' ? '#8a1a14' : ink, 'right');
      });
      grime(c, w, h, 0.25);
    });
    // The photograph: the old man between his two sons in their aprons, the sign over them. Sepia, foxed.
    region('photo', (x, y, w, h) => {
      c.fillStyle = '#8a7458';
      c.fillRect(x, y, w, h);
      c.fillStyle = '#4a3a28';
      c.fillRect(x, y + 20, w, 46);
      write('MORELLI & SONS', x + w / 2, y + 43, 'bold 26px Georgia, serif', '#d8c8a0', 'center');
      c.fillStyle = '#6a5640';
      c.fillRect(x + 30, y + 80, 70, 110);
      c.fillRect(x + w - 100, y + 80, 70, 110);
      const man = (mx: number, tall: number, apron: boolean, old: boolean) => {
        const top = y + h - tall;
        c.fillStyle = '#2a2018';
        c.fillRect(mx - 22, top + 30, 44, tall - 30);
        if (apron) {
          c.fillStyle = '#c8b898';
          c.fillRect(mx - 16, top + 48, 32, tall - 50);
        }
        c.fillStyle = '#c0a888';
        c.beginPath();
        c.ellipse(mx, top + 16, 12, 15, 0, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = old ? '#e8e0d0' : '#2a2018';
        c.fillRect(mx - 12, top, 24, 6);
        if (old) c.fillRect(mx - 9, top + 22, 18, 4);
      };
      man(x + 92, 150, true, false);
      man(x + w / 2, 140, false, true);
      man(x + w - 92, 156, true, false);
      const v = c.createRadialGradient(x + w / 2, y + h / 2, 40, x + w / 2, y + h / 2, w * 0.62);
      v.addColorStop(0, 'rgba(0, 0, 0, 0)');
      v.addColorStop(1, 'rgba(30, 20, 10, 0.7)');
      c.fillStyle = v;
      c.fillRect(x, y, w, h);
      grime(c, w, h, 0.25);
    });
    // The chest's twelve drawer fronts, their brass card holders, his labels.
    region('drawers', (x, y, w, h) => {
      c.fillStyle = '#24160e';
      c.fillRect(x, y, w, h);
      const labels = ['SPRINGS', 'PINS', 'SCREWS', 'SIGHTS', '.38', '.45', '.32', 'GRIPS', 'EXTR.', 'HAMMERS', 'BUSHINGS', 'MISC'];
      for (let r = 0; r < 3; r++)
        for (let k = 0; k < 4; k++) {
          const dx = x + 4 + k * 63;
          const dy = y + 4 + r * 41;
          c.fillStyle = '#3b2416';
          c.fillRect(dx, dy, 59, 37);
          c.fillStyle = 'rgba(120, 80, 40, 0.3)';
          c.fillRect(dx, dy, 59, 2);
          c.fillStyle = '#b08a4a';
          c.fillRect(dx + 17, dy + 6, 26, 11);
          c.fillStyle = '#e6d8b4';
          c.fillRect(dx + 19, dy + 8, 22, 7);
          write(labels[r * 4 + k], dx + 30, dy + 11.5, 'bold 6px Georgia, serif', '#1a1410', 'center');
        }
    });
    // CASH ONLY. LOADED GUNS NOT ACCEPTED FOR REPAIR.
    region('cash', (x, y, w, h) => {
      c.fillStyle = '#e6d8b4';
      c.fillRect(x, y, w, h);
      c.strokeStyle = '#1a1410';
      c.lineWidth = 3;
      c.strokeRect(x + 8, y + 8, w - 16, h - 16);
      write('CASH ONLY.', x + w / 2, y + 52, 'bold 38px Georgia, serif', '#1a1410', 'center');
      write('LOADED GUNS NOT', x + w / 2, y + 108, 'bold 24px Georgia, serif', '#8a1a14', 'center');
      write('ACCEPTED FOR REPAIR.', x + w / 2, y + 144, 'bold 24px Georgia, serif', '#8a1a14', 'center');
      grime(c, w, h, 0.2);
    });
    // The tool board over the bench: painted outlines, the tools in them.
    region('tools', (x, y, w, h) => {
      c.fillStyle = '#2a1c12';
      c.fillRect(x, y, w, h);
      const tool = (tx: number, ty: number, tw: number, th: number, col: string) => {
        c.strokeStyle = 'rgba(220, 200, 160, 0.5)';
        c.lineWidth = 2;
        c.strokeRect(x + tx - 3, y + ty - 3, tw + 6, th + 6);
        c.fillStyle = col;
        c.fillRect(x + tx, y + ty, tw, th);
      };
      for (let i = 0; i < 6; i++) tool(22 + i * 24, 30, 8, 110 - i * 8, '#4a4a48');
      tool(180, 26, 50, 14, '#3a3a38');
      tool(200, 40, 10, 100, '#6b3a1e');
      tool(250, 30, 14, 120, '#5a5a58');
      tool(290, 34, 70, 10, '#5a5a58');
      tool(300, 70, 50, 50, '#3a3a38');
      for (let i = 0; i < 5; i++) tool(30 + i * 30, 160, 20, 14, '#8a6a3a');
      grime(c, w, h, 0.4);
    });
    region('notForSale', (x, y, w, h) => {
      c.fillStyle = '#e6d8b4';
      c.fillRect(x, y, w, h);
      c.strokeStyle = '#1a1410';
      c.lineWidth = 2;
      c.strokeRect(x + 6, y + 6, w - 12, h - 12);
      write('NOT FOR SALE', x + w / 2, y + h / 2, 'bold 30px Georgia, serif', '#1a1410', 'center');
    });
    region('tag', (x, y, w, h) => {
      c.fillStyle = '#c9b98a';
      c.fillRect(x, y, w, h);
      c.fillStyle = '#4a3a22';
      c.beginPath();
      c.arc(x + 14, y + h / 2, 5, 0, Math.PI * 2);
      c.fill();
      write('J. HART · PAID', x + w / 2 + 10, y + h / 2, 'italic bold 18px Georgia, serif', '#2a2018', 'center');
    });
    // The holy card: the Madonna in her blue, a gold halo, a cream border.
    region('madonna', (x, y, w, h) => {
      c.fillStyle = '#e8dcc0';
      c.fillRect(x, y, w, h);
      c.fillStyle = '#3a5a8a';
      c.fillRect(x + 8, y + 8, w - 16, h - 16);
      c.fillStyle = '#d9b25a';
      c.beginPath();
      c.arc(x + w / 2, y + 36, 16, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#d8b898';
      c.beginPath();
      c.ellipse(x + w / 2, y + 38, 8, 10, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#2a3a6a';
      c.beginPath();
      c.moveTo(x + w / 2, y + 30);
      c.lineTo(x + w / 2 + 26, y + h - 12);
      c.lineTo(x + w / 2 - 26, y + h - 12);
      c.closePath();
      c.fill();
      grime(c, w, h, 0.15);
    });
    region('private', (x, y, w, h) => {
      c.fillStyle = '#1a1410';
      c.fillRect(x, y, w, h);
      c.strokeStyle = '#b08a4a';
      c.lineWidth = 3;
      c.strokeRect(x + 5, y + 5, w - 10, h - 10);
      write('PRIVATE', x + w / 2, y + h / 2 + 2, 'bold 34px Georgia, serif', '#c9a14a', 'center');
    });
  });
}
