import * as THREE from 'three';
import { tagInteractable } from '../../interact-highlight';
import { mergeStatic } from '../static-batch';
import { DOCK_SPOTS, dx } from './dock-layout';
import type { DockKit } from './dock-kit';
import { ATLAS, PAINT } from './dock-textures';
import { C } from './dock-yard';

/**
 * The MARIGOLD (spec 0043): a 1940s coastal tramp moored along the pier's south side, bow east. One group, so she sails
 * as one: a black riveted hull with a red boot-topping, a dirty white house aft with lit portholes, a raked funnel with
 * the Eye on its red band, two masts and their derricks (one swung out over the pier with a net of crates), her
 * navigation lights, her name. Her mooring lines and gangway stand apart: they are let go when she sails.
 */

export interface Boat {
  group: THREE.Group;
  /** Mooring lines (bollards to her deck): hidden once she moves. */
  lines: THREE.Group;
  /** The accommodation ladder from the pier to her rail: taken in once she moves. */
  gangway: THREE.Group;
  /** Moves the funnel's smoke on, to the dock's clock `t` (s). */
  update(t: number): void;
}

const WHITE = 0xa8a598;
const BLACK = 0x141414;
/** Hull plan: the port side at z 7.05 (the pier's edge), 6 m of beam, the stern at x 184, the stem at x 216.5. */
const PORT = 7.05;
const STAR = 13.05;
const MID = (PORT + STAR) / 2;
const DECK = 3.2;
const KEEL = -1.6;
/** Straight runs per curve of her outline (the extrusion's, and her name's, so the letters lie on the plating). */
const HULL_SEGMENTS = 10;
/** How far her name stands off the plating (m). */
const PAINT_OFF = 0.006;

export function buildBoat(kit: DockKit): Boat {
  const group = new THREE.Group();
  group.name = 'marigold';
  const X = (local: number): number => dx(local);
  const keep = new Set<THREE.Object3D>();

  // ---------------------------------------------------------------- hull
  const plan = new THREE.Shape();
  plan.moveTo(X(184), PORT);
  plan.lineTo(X(207), PORT);
  plan.quadraticCurveTo(X(213.5), PORT + 0.25, X(216.5), MID);
  plan.quadraticCurveTo(X(213.5), STAR - 0.25, X(207), STAR);
  plan.lineTo(X(184), STAR);
  plan.quadraticCurveTo(X(182.4), MID, X(184), PORT);
  const hullGeo = new THREE.ExtrudeGeometry(plan, { depth: DECK - KEEL, bevelEnabled: false, curveSegments: HULL_SEGMENTS });
  hullGeo.rotateX(Math.PI / 2).translate(0, DECK, 0);
  {
    const pos = hullGeo.getAttribute('position') as THREE.BufferAttribute;
    const uv = hullGeo.getAttribute('uv') as THREE.BufferAttribute;
    const caps = hullGeo.groups[0];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const cap = i >= caps.start && i < caps.start + caps.count;
      if (cap) uv.setXY(i, z / 4, x / 4);
      else uv.setXY(i, (x + Math.abs(z - MID)) / 8, (y - KEEL) / (DECK - KEEL));
    }
    uv.needsUpdate = true;
  }
  const hull = new THREE.Mesh(kit.bag.track(hullGeo), [kit.m.deck, kit.m.hull]);
  hull.castShadow = hull.receiveShadow = true;
  group.add(hull);

  // Rails along both sides and round the bow.
  for (const z of [PORT + 0.08, STAR - 0.08]) {
    kit.add(group, 'metal', 'box', C.iron, X(195.5), DECK + 0.95, z, 23, 0.06, 0.06, { shadow: false });
    kit.add(group, 'metal', 'box', C.iron, X(195.5), DECK + 0.5, z, 23, 0.04, 0.04, { shadow: false });
    for (let x = 184.4; x <= 207; x += 1.5) kit.add(group, 'metal', 'box', C.iron, X(x), DECK + 0.48, z, 0.05, 0.95, 0.05, { shadow: false });
  }
  for (const s of [-1, 1]) {
    kit.strut(group, 'metal', C.iron, [X(207), DECK + 0.95, s < 0 ? PORT + 0.08 : STAR - 0.08], [X(216.2), DECK + 0.95, MID], 0.06);
  }

  // ---------------------------------------------------------------- the house aft
  kit.add(group, 'paint', 'box', WHITE, X(188.75), DECK + 1.2, MID, 8.9, 2.4, 4.7);
  kit.add(group, 'paint', 'box', 0x6b6860, X(188.75), DECK + 2.45, MID, 9.1, 0.1, 4.9, { shadow: false });
  const porthole = (x: number, y: number, z: number, ry: number, lit: boolean): void => {
    if (lit) kit.add(group, 'glow', 'disc', C.warm, x, y, z, 0.34, 0.34, 1, { ry }, 1.15);
    else kit.add(group, 'metal', 'disc', C.glass, x, y, z, 0.34, 0.34, 1, { ry, shadow: false });
    kit.add(group, 'metal', 'ring', 0x6b5a3a, x, y, z, 0.4, 0.4, 0.4, { ry, shadow: false });
  };
  const housePort = MID - 2.35 - 0.01;
  for (let x = 185; x < 192.8; x += 1.1) porthole(X(x), DECK + 1.3, housePort, Math.PI, kit.rnd() < 0.6);
  for (let x = 185.5; x < 192.8; x += 1.6) porthole(X(x), DECK + 1.3, MID + 2.36, 0, kit.rnd() < 0.4);
  kit.add(group, 'paint', 'box', 0x3a3a36, X(191.6), DECK + 0.95, housePort - 0.01, 0.8, 1.8, 0.04, { shadow: false });
  // Bridge house, its windows (dim), the wings and the navigation lights.
  const by = DECK + 2.4;
  kit.add(group, 'paint', 'box', WHITE, X(190.3), by + 1.05, MID, 3.8, 2.1, 3.3);
  kit.add(group, 'paint', 'box', 0x6b6860, X(190.3), by + 2.17, MID, 4.2, 0.14, 3.8);
  for (let k = -2; k <= 2; k++) kit.add(group, 'glow', 'box', 0xd8b878, X(192.21), by + 1.3, MID + k * 0.62, 0.02, 0.6, 0.48, {}, k === 0 ? 0.55 : 0.32);
  for (let x = 189; x < 192; x += 1.0) kit.add(group, 'glow', 'box', 0xd8b878, X(x), by + 1.3, MID - 1.66, 0.6, 0.5, 0.02, {}, 0.3);
  kit.add(group, 'paint', 'box', 0x6b6860, X(191.9), by + 0.05, MID, 0.8, 0.1, STAR - PORT + 0.3);
  for (const s of [-1, 1]) kit.add(group, 'metal', 'box', C.iron, X(191.9), by + 0.55, MID + s * (STAR - PORT + 0.3) * 0.5, 0.8, 0.05, 0.05, { shadow: false });
  kit.add(group, 'glow', 'box', 0xff2010, X(191.9), by + 0.45, PORT - 0.12, 0.18, 0.22, 0.12, {}, 3);
  kit.add(group, 'glow', 'box', 0x20ff50, X(191.9), by + 0.45, STAR + 0.12, 0.18, 0.22, 0.12, {}, 3);
  kit.add(group, 'glow', 'ball', 0xfff4e0, X(183.0), DECK + 1.4, MID, 0.2, 0.2, 0.2, {}, 3);
  // Lifeboat on the house's port side, under its davits.
  kit.add(group, 'paint', 'ball', 0xc9c5b8, X(186.8), by + 0.55, MID - 1.6, 3.6, 0.8, 1.2);
  kit.add(group, 'paint', 'box', 0x4a5048, X(186.8), by + 0.9, MID - 1.6, 3.0, 0.12, 0.9, { shadow: false });
  for (const x of [185.2, 188.4]) {
    kit.strut(group, 'metal', C.iron, [X(x), by, MID - 1.0], [X(x), by + 1.9, MID - 1.3], 0.08);
    kit.strut(group, 'metal', C.iron, [X(x), by + 1.9, MID - 1.3], [X(x), by + 1.9, MID - 1.9], 0.07);
  }
  // Funnel: raked aft, black, a red band with the Eye on it.
  const rake = 0.07;
  const fx = X(186.3);
  const fh = 4.8;
  kit.add(group, 'paint', 'cyl20', BLACK, fx, by + fh / 2, MID, 1.9, fh, 1.4, { rz: rake });
  kit.add(group, 'paint', 'cyl20', C.red, fx - Math.sin(rake) * (fh * 0.72 - fh / 2), by + fh * 0.72, MID, 1.94, 0.7, 1.44, { rz: rake });
  kit.add(group, 'metal', 'cyl20', 0x0a0a0a, fx - Math.sin(rake) * (fh / 2), by + fh + 0.01, MID, 1.7, 0.04, 1.2, { rz: rake, shadow: false });
  for (const s of [-1, 1]) {
    const ex = fx - Math.sin(rake) * (fh * 0.72 - fh / 2);
    kit.decal(group, 'paint', 'eye', 0.95, 0.72, ex, by + fh * 0.72 + 0.02, MID + s * 0.735, s < 0 ? Math.PI : 0);
  }
  // Ventilators and the whistle.
  for (const z of [MID - 1.2, MID + 1.2]) {
    kit.add(group, 'paint', 'cyl', 0xb0aca0, X(193.8), DECK + 0.7, z, 0.35, 1.4, 0.35);
    kit.add(group, 'paint', 'ball', 0xb0aca0, X(193.95), DECK + 1.5, z, 0.6, 0.5, 0.6, { shadow: false });
    kit.add(group, 'glow', 'disc', 0x0a0a0a, X(194.22), DECK + 1.5, z, 0.32, 0.3, 1, { ry: Math.PI / 2 }, 1);
  }

  // ---------------------------------------------------------------- holds, masts, derricks
  for (const [x0, x1] of [
    [195, 199.6],
    [202.4, 206.6],
  ] as const) {
    const cx = X((x0 + x1) / 2);
    kit.add(group, 'paint', 'box', 0x2d3430, cx, DECK + 0.35, MID, x1 - x0, 0.7, 3.3);
    kit.add(group, 'paint', 'box', C.tarp, cx, DECK + 0.74, MID, x1 - x0 + 0.1, 0.1, 3.4);
    kit.add(group, 'paint', 'cyl20', C.tarp, cx, DECK + 0.76, MID, 0.12, x1 - x0, 3.3, { rz: Math.PI / 2, shadow: false });
    for (let x = x0 + 0.5; x < x1; x += 1.1) kit.add(group, 'metal', 'box', C.iron, X(x), DECK + 0.6, MID, 0.05, 0.4, 3.45, { shadow: false });
  }
  const mainX = X(200.9);
  const foreX = X(209.5);
  const pole = (x: number, h: number): void => {
    kit.add(group, 'metal', 'cyl', 0x2a2a28, x, DECK + h / 2, MID, 0.36, h, 0.36);
    kit.add(group, 'metal', 'cyl', 0x2a2a28, x, DECK + h + 1.5, MID, 0.16, 3, 0.16, { shadow: false });
    kit.add(group, 'metal', 'box', 0x2a2a28, x, DECK + h - 1.5, MID, 0.12, 0.12, 2.4, { shadow: false });
  };
  pole(mainX, 11.5);
  pole(foreX, 10.5);
  kit.add(group, 'glow', 'ball', 0xfff4e0, foreX, DECK + 12.2, MID, 0.2, 0.2, 0.2, {}, 3);
  kit.add(group, 'glow', 'ball', 0xfff4e0, mainX, DECK + 14.1, MID, 0.16, 0.16, 0.16, {}, 2.4);
  // Stays and the aerial.
  const wire = 0x1b1b1b;
  const stay = (a: [number, number, number], b: [number, number, number], sag = 0.05): void => {
    kit.rope(group, a, b, sag, 0.018, wire, 'metal');
  };
  stay([foreX, DECK + 13, MID], [X(216.3), DECK + 0.6, MID]);
  stay([mainX, DECK + 13.8, MID], [foreX, DECK + 12.6, MID], 0.12);
  stay([mainX, DECK + 13.8, MID], [fx, by + fh + 1.0, MID], 0.2);
  for (const z of [PORT + 0.1, STAR - 0.1]) {
    stay([mainX, DECK + 11, MID], [mainX - 2.0, DECK + 0.95, z], 0.02);
    stay([foreX, DECK + 10, MID], [foreX - 1.8, DECK + 0.95, z], 0.02);
  }
  // A derrick stowed fore-and-aft, and one swung out over the pier with a net of crates on its fall.
  kit.strut(group, 'metal', 0x2a2a28, [mainX + 0.3, DECK + 1.2, MID + 0.4], [X(206), DECK + 1.6, MID + 0.5], 0.22, 0.22, 'rod');
  const tip: [number, number, number] = [X(199.4), 9.8, 3.6];
  kit.strut(group, 'metal', 0x2a2a28, [mainX - 0.2, DECK + 1.2, MID - 0.4], tip, 0.24, 0.24, 'rod');
  stay([mainX, DECK + 10.2, MID], tip, 0.05);
  const netTop = 7.4;
  stay(tip, [tip[0], netTop, tip[2]], 0.005);
  const nx = tip[0];
  const nz = tip[2];
  for (const [u, v, w] of [
    [-0.42, -0.4, 0.8],
    [0.42, -0.38, 0.78],
    [-0.4, 0.42, 0.82],
    [0.4, 0.4, 0.8],
  ] as const) {
    kit.mesh(group, kit.unit, kit.m.crate, nx + u, netTop - 1.3 - (w - 0.8), nz + v, w, w, w, { ry: u * v });
  }
  for (const [u, v] of [
    [-0.85, -0.85],
    [0.85, -0.85],
    [-0.85, 0.85],
    [0.85, 0.85],
  ] as const) {
    kit.rope(group, [nx, netTop, nz], [nx + u, netTop - 1.75, nz + v], 0.03, 0.02, C.sack);
  }
  kit.add(group, 'paint', 'ball', 0x2b2a24, nx, netTop - 2.15, nz, 1.9, 0.5, 1.9, { shadow: false });
  // The windlass in the bow, an anchor in its hawse.
  kit.add(group, 'metal', 'box', 0x2a2a28, X(212), DECK + 0.4, MID, 1.0, 0.8, 1.8);
  for (const s of [-1, 1]) kit.add(group, 'metal', 'cyl', 0x2a2a28, X(212), DECK + 0.5, MID + s * 1.1, 0.7, 0.4, 0.7, { rx: Math.PI / 2, shadow: false });
  kit.add(group, 'metal', 'box', 0x1a1a1a, X(212.6), DECK - 0.7, PORT + 0.35, 0.9, 1.1, 0.12, { ry: 0.35, shadow: false });
  // Her name on the bow (the pier's side) and the stern, painted on the plating where it curves (2026-12-20, the user:
  // "the Marigold letters are floating in the air"): laid on the same outline the hull is extruded from.
  const plating = (a: [number, number], c: [number, number], b: [number, number]): THREE.Vector2[] =>
    new THREE.QuadraticBezierCurve(new THREE.Vector2(...a), new THREE.Vector2(...c), new THREE.Vector2(...b)).getPoints(HULL_SEGMENTS);
  const bow = plating([X(207), PORT], [X(213.5), PORT + 0.25], [X(216.5), MID]);
  const stern = plating([X(184), STAR], [X(182.4), MID], [X(184), PORT]);
  group.add(nameOnHull(kit, bow, X(210.4), 3.2, 0.64, DECK - 0.55));
  group.add(nameOnHull(kit, stern, null, 3.0, 0.6, DECK - 0.7));

  // ---------------------------------------------------------------- the hatch in her side
  const hatch = new THREE.Group();
  group.add(hatch);
  const hx = DOCK_SPOTS.hatch.x;
  const hz = PORT - 0.02;
  kit.decal(hatch, 'sign', 'hatch', 1.0, 1.95, hx, 1.12, hz, Math.PI);
  for (const s of [-1, 1]) kit.add(hatch, 'metal', 'box', 0x0c0c0d, hx + s * 0.55, 1.12, hz - 0.03, 0.1, 2.1, 0.06, { shadow: false });
  for (const y of [0.1, 2.15]) kit.add(hatch, 'metal', 'box', 0x0c0c0d, hx, y, hz - 0.03, 1.2, 0.1, 0.06, { shadow: false });
  kit.add(hatch, 'glow', 'disc', 0xffa850, hx, 1.62, hz - 0.01, 0.3, 0.3, 1, { ry: Math.PI }, 0.6);
  kit.add(hatch, 'metal', 'ring', 0x2e2a24, hx, 1.62, hz - 0.03, 0.36, 0.36, 0.5, { ry: Math.PI, shadow: false });
  for (const u of [-0.08, 0, 0.08]) kit.add(hatch, 'metal', 'box', 0x0c0c0d, hx + u, 1.62, hz - 0.05, 0.02, 0.32, 0.02, { shadow: false });
  for (const y of [0.5, 1.75]) kit.add(hatch, 'metal', 'box', 0x0c0c0d, hx - 0.52, y, hz - 0.06, 0.14, 0.18, 0.06, { shadow: false });
  tagInteractable('dockHatch', hatch);

  // ---------------------------------------------------------------- smoke
  const smoke: THREE.Sprite[] = [];
  const smokeTop = new THREE.Vector3(fx - Math.sin(rake) * fh, by + fh + 0.3, MID);
  for (let i = 0; i < 5; i++) {
    const mat = kit.bag.track(new THREE.SpriteMaterial({ map: kit.t.mist, color: 0x2c2e31, transparent: true, depthWrite: false, opacity: 0.5 }));
    const sp = new THREE.Sprite(mat);
    sp.position.copy(smokeTop);
    group.add(sp);
    smoke.push(sp);
  }

  // Merge her own static parts (she moves as one).
  for (const sp of smoke) keep.add(sp);
  keep.add(hatch);
  mergeStatic(group, { keep, bag: kit.bag });

  // ---------------------------------------------------------------- lines and gangway (apart from her)
  const lines = new THREE.Group();
  const hemp = 0x6a5a40;
  const line = (a: [number, number, number], b: [number, number, number], sag: number): void => {
    kit.rope(lines, a, b, sag, 0.035, hemp);
  };
  line([X(182.3), 0.62, 7.3], [X(184.9), DECK + 0.6, PORT + 0.2], 0.25);
  line([X(182.3), 0.62, 7.3], [X(192.5), DECK + 0.6, PORT + 0.15], 0.3);
  line([X(205.3), 0.62, 6.4], [X(209.2), DECK + 0.5, PORT + 0.4], 0.3);
  // No gangway: the hatch is her only way in (the empty group keeps the Dock interface).
  const gangway = new THREE.Group();

  const update = (t: number): void => {
    for (let i = 0; i < smoke.length; i++) {
      const age = (t * 0.12 + i / smoke.length) % 1;
      const sp = smoke[i];
      sp.position.set(smokeTop.x - age * 5.5 + Math.sin(t * 0.4 + i) * 0.3, smokeTop.y + age * 6, smokeTop.z + age * 1.2);
      const s = 1.4 + age * 5;
      sp.scale.set(s * 1.6, s, 1);
      (sp.material as THREE.SpriteMaterial).opacity = 0.42 * Math.min(1, age * 6) * (1 - age);
    }
  };
  update(0);
  return { group, lines, gangway, update };
}

/**
 * Her name as a strip of the paint atlas along `outline` (a run of her plan outline, world x and z, going from right
 * to left as seen from outside her), `w` long round the curve and `h` high, centred where the outline crosses
 * `centreX` (or at its middle).
 */
function nameOnHull(kit: DockKit, outline: readonly THREE.Vector2[], centreX: number | null, w: number, h: number, y: number): THREE.Mesh {
  // Arc length along the outline, and the point and outward normal at any length.
  const at: number[] = [0];
  for (let i = 1; i < outline.length; i++) at.push(at[i - 1] + outline[i].distanceTo(outline[i - 1]));
  const sample = (s: number): { x: number; z: number; nx: number; nz: number } => {
    let i = 1;
    while (i < outline.length - 1 && at[i] < s) i++;
    const a = outline[i - 1];
    const b = outline[i];
    const k = THREE.MathUtils.clamp((s - at[i - 1]) / (at[i] - at[i - 1] || 1), 0, 1);
    const tx = b.x - a.x;
    const tz = b.y - a.y;
    const l = Math.hypot(tx, tz) || 1;
    return { x: a.x + tx * k, z: a.y + tz * k, nx: tz / l, nz: -tx / l };
  };
  let mid = at[at.length - 1] / 2;
  if (centreX !== null) {
    for (let i = 1; i < outline.length; i++) {
      const a = outline[i - 1];
      const b = outline[i];
      if ((a.x - centreX) * (b.x - centreX) <= 0 && a.x !== b.x) {
        mid = at[i - 1] + ((centreX - a.x) / (b.x - a.x)) * (at[i] - at[i - 1]);
        break;
      }
    }
  }
  const rect = PAINT.marigold;
  const steps = 24;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= steps; j++) {
    const s = mid - w / 2 + (w * j) / steps;
    const p = sample(s);
    const u = 1 - j / steps; // the word starts at the left, the outline's far end
    const x = p.x + p.nx * PAINT_OFF;
    const z = p.z + p.nz * PAINT_OFF;
    pos.push(x, y - h / 2, z, x, y + h / 2, z);
    const au = (rect[0] + u * rect[2]) / ATLAS;
    uv.push(au, 1 - (rect[1] + rect[3]) / ATLAS, au, 1 - rect[1] / ATLAS);
    if (j > 0) {
      const q = (j - 1) * 2;
      // Wound to face out from the plating.
      idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(kit.bag.track(g), kit.m.decal);
  m.castShadow = false;
  m.receiveShadow = true;
  return m;
}
