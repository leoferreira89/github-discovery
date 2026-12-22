import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ResourceBag, worldBox } from './kit';
import { MOON_CASTERS } from './moon-shadow';
import { mergeStatic } from './static-batch';
import type { PlainFold } from './plain-batch';
import { SUBWAY, SUBWAY_RUN, SUBWAY_STAIR_TOP, SUBWAY_TOP_Y } from './layout';

/**
 * Delancey Street station's entrance (spec 0021): green iron railings round an open stairwell, a globe lamp either side
 * of the open end, enamel signs, glazed tile going down, concrete steps with brass nosings, and at the bottom a passage
 * under the sidewalk to a scissor gate, half drawn, with the station's name in mosaic beyond. Warm air breathes up out
 * of it, more when a train goes by underneath.
 *
 * Each material's pieces are merged into one mesh, so the whole entrance is a handful of draw calls. The holes it needs
 * in the ground and the sidewalk are cut by the arena (holedPlane).
 */
export interface SubwayEntrance {
  update(dt: number): void;
}

const S = SUBWAY;
const FLOOR_Y = SUBWAY_TOP_Y - S.depth;
const CEIL_Y = FLOOR_Y + 2.3;
const GATE_X = -14.9;
const RAIL_H = 1.0;

type Part = THREE.BufferGeometry;

function box(parts: Part[], w: number, h: number, d: number, x: number, y: number, z: number, tile = 0): void {
  const g = tile ? worldBox(w, h, d, tile) : new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  parts.push(g);
}

/** Merges a material's pieces into one mesh. */
function mesh(group: THREE.Group, bag: ResourceBag, parts: Part[], mat: THREE.Material, shadow = false): THREE.Mesh {
  const merged = bag.track(mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p))));
  parts.forEach((p) => p.dispose());
  const m = new THREE.Mesh(merged, mat);
  m.castShadow = shadow;
  m.receiveShadow = true;
  group.add(m);
  return m;
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

/** Cream glazed tile, 15 × 7.5 cm, running bond, grimier lower down (texture = 0.6 m square). */
function tileTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  if (g) {
    g.fillStyle = '#5d5a52';
    g.fillRect(0, 0, 256, 256);
    const rows = 8;
    const cols = 4;
    const th = 256 / rows;
    const tw = 256 / cols;
    for (let r = 0; r < rows; r++) {
      for (let k = -1; k < cols; k++) {
        const x = k * tw + (r % 2 ? tw / 2 : 0);
        const shade = 150 + Math.floor(Math.random() * 30);
        g.fillStyle = `rgb(${shade},${shade - 8},${shade - 26})`;
        g.fillRect(x + 2, r * th + 2, tw - 4, th - 4);
        g.fillStyle = 'rgba(255,255,255,0.25)';
        g.fillRect(x + 3, r * th + 3, tw - 8, 3);
      }
    }
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(60,48,30,${0.04 + Math.random() * 0.08})`;
      g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 20, 2 + Math.random() * 30);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** The station's name in small tesserae, in a border of green and ochre. */
function mosaicTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 160);
  if (g) {
    g.fillStyle = '#2f5a3e';
    g.fillRect(0, 0, 512, 160);
    for (let x = 0; x < 512; x += 16) {
      g.fillStyle = (x / 16) % 2 ? '#c49a3a' : '#2f5a3e';
      g.fillRect(x, 0, 16, 16);
      g.fillRect(x, 144, 16, 16);
    }
    g.fillStyle = '#e9dfc4';
    g.fillRect(20, 24, 472, 112);
    g.fillStyle = '#1f3a2c';
    g.font = 'bold 76px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('DELANCEY', 256, 84);
    // Grout over everything.
    g.strokeStyle = 'rgba(70,60,45,0.45)';
    g.lineWidth = 1;
    for (let x = 0; x <= 512; x += 8) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, 160);
      g.stroke();
    }
    for (let y = 0; y <= 160; y += 8) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(512, y);
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The enamel sign on the railings: SUBWAY, and where the trains go. */
function signTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 128);
  if (g) {
    g.fillStyle = '#16301f';
    g.fillRect(0, 0, 512, 128);
    g.strokeStyle = '#e8e2cc';
    g.lineWidth = 5;
    g.strokeRect(8, 8, 496, 112);
    g.fillStyle = '#efe9d2';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 58px Georgia, serif';
    g.fillText('SUBWAY', 256, 52);
    g.font = 'bold 22px Georgia, serif';
    g.fillText('DELANCEY ST  ·  ALL TRAINS', 256, 98);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A scissor gate's diamond lattice (alpha-tested). */
function latticeTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 256);
  if (g) {
    g.strokeStyle = '#fff';
    g.lineWidth = 7;
    for (let k = -2; k < 4; k++) {
      g.beginPath();
      g.moveTo(k * 64, 0);
      g.lineTo(k * 64 + 128, 256);
      g.stroke();
      g.beginPath();
      g.moveTo(k * 64 + 128, 0);
      g.lineTo(k * 64, 256);
      g.stroke();
    }
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 10, 256);
    g.fillRect(118, 0, 10, 256);
    g.fillRect(0, 0, 128, 10);
    g.fillRect(0, 246, 128, 10);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** A soft blot for the warm air. */
function mistTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64);
  if (g) {
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(225,222,215,1)');
    grad.addColorStop(1, 'rgba(225,222,215,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  return new THREE.CanvasTexture(c);
}

export function buildSubwayEntrance(group: THREE.Group, bag: ResourceBag, envMap: THREE.Texture | null, fold?: PlainFold): SubwayEntrance {
  const root = new THREE.Group();
  root.name = 'subway';
  group.add(root);
  const zc = (S.z0 + S.z1) / 2;
  const zw = S.z1 - S.z0;

  // ---------------------------------------------------------------- materials
  const tile = bag.track(tileTexture());
  const tileMat = bag.track(new THREE.MeshStandardMaterial({ map: tile, roughness: 0.3, envMap, envMapIntensity: 0.35 }));
  const concrete = bag.track(new THREE.MeshStandardMaterial({ color: 0x6b6862, roughness: 0.85 }));
  const plaster = bag.track(new THREE.MeshStandardMaterial({ color: 0x3a3833, roughness: 0.9 }));
  const brass = bag.track(new THREE.MeshStandardMaterial({ color: 0xb08a45, roughness: 0.35, metalness: 0.9, envMap }));
  const iron = bag.track(new THREE.MeshStandardMaterial({ color: 0x1d3a2a, roughness: 0.45, metalness: 0.55, envMap }));
  const globe = bag.track(
    new THREE.MeshStandardMaterial({ color: 0x0f3a1c, emissive: 0x18c94e, emissiveIntensity: 0.9, roughness: 0.2 }),
  );
  const bulb = bag.track(new THREE.MeshStandardMaterial({ color: 0x2a1c10, emissive: 0xffd58a, emissiveIntensity: 1.6 }));
  const signMat = bag.track(new THREE.MeshStandardMaterial({ map: bag.track(signTexture()), roughness: 0.3, envMap }));
  const mosaic = bag.track(new THREE.MeshStandardMaterial({ map: bag.track(mosaicTexture()), roughness: 0.4 }));
  const lattice = bag.track(latticeTexture());
  lattice.repeat.set(4, 1);
  const gateMat = bag.track(
    new THREE.MeshStandardMaterial({ color: 0x2b2d2f, map: lattice, alphaTest: 0.5, side: THREE.DoubleSide, metalness: 0.7, roughness: 0.5 }),
  );

  // ---------------------------------------------------------------- the well: tiled walls, steps, passage
  const tiles: Part[] = [];
  const passageLen = S.x0 - S.passageX;
  const wellH = SUBWAY_TOP_Y - FLOOR_Y;
  // Long walls, from the gate's passage to the top.
  for (const z of [S.z0 - 0.06, S.z1 + 0.06]) {
    box(tiles, S.x1 - S.passageX, wellH, 0.12, (S.x1 + S.passageX) / 2, FLOOR_Y + wellH / 2, z, 0.6);
  }
  // Over the passage's mouth, and the far wall behind the gate.
  box(tiles, 0.12, SUBWAY_TOP_Y - CEIL_Y, zw, S.x0 - 0.06, (CEIL_Y + SUBWAY_TOP_Y) / 2, zc, 0.6);
  box(tiles, 0.12, CEIL_Y - FLOOR_Y, zw, S.passageX - 0.06, (CEIL_Y + FLOOR_Y) / 2, zc, 0.6);
  mesh(root, bag, tiles, tileMat);

  const steps: Part[] = [];
  const nosings: Part[] = [];
  const rise = S.depth / S.steps;
  box(steps, S.x1 - SUBWAY_STAIR_TOP, wellH, zw, (S.x1 + SUBWAY_STAIR_TOP) / 2, FLOOR_Y + wellH / 2, zc);
  for (let i = 0; i < S.steps; i++) {
    const top = SUBWAY_TOP_Y - (i + 1) * rise;
    const xa = SUBWAY_STAIR_TOP - (i + 1) * SUBWAY_RUN;
    const h = top - FLOOR_Y + 0.05;
    if (h > 0.06) box(steps, SUBWAY_RUN, h, zw, xa + SUBWAY_RUN / 2, top - h / 2, zc);
    box(nosings, 0.07, 0.03, zw - 0.1, xa + 0.035, top + 0.015, zc);
  }
  // The floor, from the foot of the stairs to the far wall, and the passage's ceiling.
  const footX = SUBWAY_STAIR_TOP - S.steps * SUBWAY_RUN;
  box(steps, footX - S.passageX, 0.1, zw, (footX + S.passageX) / 2, FLOOR_Y - 0.05, zc);
  mesh(root, bag, steps, concrete);
  mesh(root, bag, nosings, brass);
  const ceil: Part[] = [];
  box(ceil, passageLen + 0.1, 0.12, zw + 0.24, (S.x0 + S.passageX) / 2, CEIL_Y + 0.06, zc);
  mesh(root, bag, ceil, plaster);

  // A bare bulb in the passage, the name on the far wall, and the gate pulled half across.
  const bulbs: Part[] = [];
  const sph = new THREE.SphereGeometry(0.07, 10, 8);
  for (const x of [S.x0 - 0.9, S.passageX + 0.9]) {
    const g = sph.clone();
    g.translate(x, CEIL_Y - 0.12, zc);
    bulbs.push(g);
  }
  sph.dispose();
  mesh(root, bag, bulbs, bulb);
  const name = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(1.5, 0.47)), mosaic);
  name.rotation.y = Math.PI / 2;
  name.position.set(S.passageX + 0.01, FLOOR_Y + 1.65, zc);
  root.add(name);
  const gateW = zw * 0.4;
  const gate = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(gateW, CEIL_Y - FLOOR_Y - 0.05)), gateMat);
  gate.rotation.y = Math.PI / 2;
  gate.position.set(GATE_X, (CEIL_Y + FLOOR_Y) / 2, S.z0 + gateW / 2);
  root.add(gate);
  const glow = new THREE.PointLight(0xffd29a, 2.2, 8, 1.8);
  glow.position.set(S.x0 - 1.4, CEIL_Y - 0.35, zc);
  root.add(glow);

  // ---------------------------------------------------------------- railings, lamps, signs
  const rail: Part[] = [];
  const railRun = (xa: number, za: number, xb: number, zb: number): void => {
    const len = Math.hypot(xb - xa, zb - za);
    const alongX = Math.abs(xb - xa) > Math.abs(zb - za);
    const cx = (xa + xb) / 2;
    const cz = (za + zb) / 2;
    const w = alongX ? len : 0.06;
    const d = alongX ? 0.06 : len;
    box(rail, w + 0.06, 0.06, d + (alongX ? 0 : 0.06), cx, SUBWAY_TOP_Y + RAIL_H, cz);
    box(rail, w, 0.04, d, cx, SUBWAY_TOP_Y + 0.14, cz);
    box(rail, alongX ? len : 0.1, 0.06, alongX ? 0.1 : len, cx, SUBWAY_TOP_Y + 0.03, cz);
    const n = Math.round(len / 0.13);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = xa + (xb - xa) * t;
      const z = za + (zb - za) * t;
      const post = i === 0 || i === n || i % 10 === 0;
      const s = post ? 0.07 : 0.022;
      box(rail, s, RAIL_H, s, x, SUBWAY_TOP_Y + RAIL_H / 2, z);
      if (post) box(rail, 0.1, 0.08, 0.1, x, SUBWAY_TOP_Y + RAIL_H + 0.06, z);
    }
  };
  const rz0 = S.z0 - 0.06;
  const rz1 = S.z1 + 0.06;
  const rx0 = S.x0 - 0.06;
  railRun(rx0, rz0, S.x1, rz0);
  railRun(rx0, rz1, S.x1, rz1);
  railRun(rx0, rz0, rx0, rz1);
  // A cast-iron post at either side of the way in, with a green globe: the station's open all night.
  const globes: Part[] = [];
  for (const z of [rz0, rz1]) {
    const post = new THREE.CylinderGeometry(0.045, 0.075, 2.3, 10);
    post.translate(S.x1 + 0.02, SUBWAY_TOP_Y + 1.15, z);
    rail.push(post);
    const collar = new THREE.CylinderGeometry(0.11, 0.08, 0.12, 10);
    collar.translate(S.x1 + 0.02, SUBWAY_TOP_Y + 2.33, z);
    rail.push(collar);
    const base = new THREE.CylinderGeometry(0.13, 0.15, 0.3, 10);
    base.translate(S.x1 + 0.02, SUBWAY_TOP_Y + 0.15, z);
    rail.push(base);
    const ball = new THREE.SphereGeometry(0.17, 16, 12);
    ball.translate(S.x1 + 0.02, SUBWAY_TOP_Y + 2.55, z);
    globes.push(ball);
  }
  mesh(root, bag, rail, iron, true);
  mesh(root, bag, globes, globe);
  const green = new THREE.PointLight(0x5dff95, 3.5, 6, 1.8);
  green.position.set(S.x1 + 0.3, SUBWAY_TOP_Y + 2.3, zc);
  root.add(green);

  // Signs on the long railings, one to the street and one to the walk, near the way in.
  const edge = bag.track(new THREE.MeshStandardMaterial({ color: 0x16301f, roughness: 0.5 }));
  const signGeo = bag.track(new THREE.BoxGeometry(1.5, 0.375, 0.03));
  for (const [z, ry] of [
    [rz1, 0],
    [rz0, Math.PI],
  ] as const) {
    const sign = new THREE.Mesh(signGeo, [edge, edge, edge, edge, signMat, signMat]);
    sign.position.set(S.x1 - 1.3, SUBWAY_TOP_Y + RAIL_H + 0.3, z);
    sign.rotation.y = ry;
    sign.castShadow = true;
    root.add(sign);
    const stays: Part[] = [];
    for (const dx of [-0.6, 0.6]) box(stays, 0.03, 0.12, 0.03, S.x1 - 1.3 + dx, SUBWAY_TOP_Y + RAIL_H + 0.08, z);
    mesh(root, bag, stays, iron);
  }

  // ---------------------------------------------------------------- warm air from below
  const mistMap = bag.track(mistTexture());
  const mist: { s: THREE.Sprite; life: number; max: number }[] = [];
  for (let i = 0; i < 7; i++) {
    const mat = bag.track(new THREE.SpriteMaterial({ map: mistMap, color: 0x77746e, transparent: true, depthWrite: false, opacity: 0 }));
    const s = new THREE.Sprite(mat);
    s.visible = false;
    root.add(s);
    mist.push({ s, life: 0, max: 1 });
  }
  // One draw a material (spec 0056 E5); the bulbs dip as a train goes by, so they stay their own.
  mergeStatic(root, { keep: new Set(root.children.filter((c) => (c as THREE.Mesh).material === bulb)), ignoreNames: true, bag, fold, casterLayer: MOON_CASTERS });

  let breathe = 0;
  let train = 20 + Math.random() * 25;
  let rumble = 0;
  const puff = (strong: boolean): void => {
    const m = mist.find((q) => q.life <= 0);
    if (!m) return;
    m.max = m.life = 4 + Math.random() * 2;
    m.s.position.set(S.x0 + 0.6 + Math.random() * (S.x1 - S.x0 - 1.2), FLOOR_Y + 1.6 + Math.random(), zc + (Math.random() - 0.5) * 0.8);
    m.s.userData['strong'] = strong;
    m.s.visible = true;
  };

  return {
    update(dt: number): void {
      // Now and then a train goes by under the street: the bulbs dip, and the air comes up in a gust.
      train -= dt;
      if (train <= 0) {
        train = 35 + Math.random() * 40;
        rumble = 3.5;
      }
      if (rumble > 0) {
        rumble -= dt;
        const dip = Math.random() < 0.25 ? 0.35 : 1;
        glow.intensity = 2.2 * dip;
        bulb.emissiveIntensity = 1.6 * dip;
        if (Math.random() < dt * 4) puff(true);
        if (rumble <= 0) {
          glow.intensity = 2.2;
          bulb.emissiveIntensity = 1.6;
        }
      }
      breathe -= dt;
      if (breathe <= 0) {
        breathe = 1.4 + Math.random() * 1.6;
        puff(false);
      }
      for (const m of mist) {
        if (m.life <= 0) continue;
        m.life -= dt;
        const age = 1 - m.life / m.max;
        const strong = m.s.userData['strong'] as boolean;
        m.s.position.y += (strong ? 0.9 : 0.45) * dt;
        m.s.position.x += 0.08 * dt;
        m.s.scale.setScalar(0.8 + age * (strong ? 2.6 : 1.8));
        (m.s.material as THREE.SpriteMaterial).opacity = (strong ? 0.16 : 0.08) * Math.sin(Math.PI * Math.min(1, age));
        if (m.life <= 0) m.s.visible = false;
      }
    },
  };
}
