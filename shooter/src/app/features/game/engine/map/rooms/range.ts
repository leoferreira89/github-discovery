import * as THREE from 'three';
import { tagInteractable } from '../../interact-highlight';
import { ResourceBag } from '../kit';
import { mulberry32 } from '../layout';
import { grime, paint, Room, RoomKit } from './room-kit';

/**
 * Morelli's range (2026-12-19): the cellar out the back of the shop, a 1940s pistol range. Brick, concrete, a low
 * ceiling with timber baffles; a firing line with a waist-high shelf across the near end; three lanes going down into
 * the dark, a bulb in a tin shade over each target; a sand bank and a timber bullet trap at the far end.
 *
 *   near (north) wall: door · card                                    z -10
 *   ── firing line: the shelf, two booth dividers ──                  z -8.0..-7.5 (the line itself at -7.5)
 *   lane W (x -1.6)      lane C (x 0)         lane E (x 1.6)
 *   paper  7 m                                                        z -0.5
 *                                            cans on a plank 9 m      z  1.5
 *                        paper 12 m                                   z  4.5
 *          gong 14 m (x -0.9)                                         z  6.5
 *                                            paper 16 m               z  8.5
 *   sand bank, timber trap                                            z  9..10
 *
 * Cheap like the shop: three real lights, no shadows; glow for the other bulbs; the room batched by material; the
 * targets are kept out of the batches (they are hit, holed, knocked over, swung) and all the holes are one instanced mesh.
 */

export const RANGE_ORIGIN = { x: 60, z: -340 } as const;
const W = 5;
const D = 20;
const H = 3.0;
const N = -D / 2;
const WX = -W / 2;
const EX = W / 2;
/** The firing line: the shelf's downrange edge. Distances are measured from it. */
export const FIRING_Z = -7.5;
const SHELF = { z0: FIRING_Z - 0.5, top: 0.95 };
const DIVIDERS = [-0.85, 0.85];
const PAPERS = [
  { x: -1.6, metres: 7 },
  { x: 0, metres: 12 },
  { x: 1.6, metres: 16 },
] as const;
const CANS = { x0: 0.5, x1: 1.9, metres: 9, plank: 0.8 };
const GONG = { x: -0.9, metres: 14, y: 1.45 };
const PAPER_SIZE = 0.5;
const PAPER_Y = 1.35;
const HOLES_PER = 60;
const BACKSTOP_Z = 9.0;

const at = (x: number, z: number) => ({ x: RANGE_ORIGIN.x + x, z: RANGE_ORIGIN.z + z });

/** Where he comes in (at the near end, looking down the lanes) and where he stands to go back up. World coordinates. */
export const RANGE_SPOTS = {
  arrive: { ...at(-0.9, -9.0), yaw: Math.PI },
  door: at(-1.5, -9.4),
} as const;

export interface RangeMark {
  kind: 'paper' | 'can' | 'gong';
  metres: number;
  ring?: number;
}

export interface Range extends Room {
  /** What a bullet can hit that counts (paper faces, cans, the gong); all of them in `colliders` too. */
  readonly targets: readonly THREE.Object3D[];
  /** A bullet hit `object` at world `point`: hole the paper (and score it), knock the can down, swing the gong. */
  mark(object: THREE.Object3D, point: THREE.Vector3): RangeMark | null;
  /** The cans stood back up, the holes gone, the gong still. */
  reset(): void;
  update(dt: number): void;
}

interface Can {
  mesh: THREE.Mesh;
  home: THREE.Vector3;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  moving: boolean;
}

export function buildRange(bag: ResourceBag): Range {
  const k = new RoomKit(bag, RANGE_ORIGIN, W, D, H);
  const g = k.group;
  const rnd = mulberry32(1944);
  const z = (metres: number) => FIRING_Z + metres;

  // ------------------------------------------------------------ materials
  const timber = k.std(0x4a3420, 0.8);
  const darkTimber = k.std(0x2a1c10, 0.85);
  const iron = k.std(0x2a2826, 0.5, 0.6);
  const brass = k.std(0xb08a4a, 0.35, 0.8);
  const paintLine = k.std(0xb8b0a0, 0.9);
  const glow = bag.track(new THREE.MeshBasicMaterial({ color: 0xfff0c8 }));
  const shadeMat = k.std(0x2d3330, 0.5, 0.5, { side: THREE.DoubleSide });
  const cards = new Cards(bag);

  // ------------------------------------------------------------ the shell: brick, concrete, a low ceiling with beams
  const floorTex = paintConcrete();
  const floor = k.textured(floorTex, W / 2.5, D / 2.5, { roughness: 0.9, vertexColors: true });
  const f = new THREE.Mesh(bag.track(edgeDark(new THREE.PlaneGeometry(W, D, 5, 20).rotateX(-Math.PI / 2), 0.45, 1.0)), floor);
  f.position.y = 0.003;
  f.receiveShadow = true;
  g.add(f);
  k.ceiling(k.std(0x24221e, 0.95));
  k.lid();
  const brick = k.textured(paintBrick(), 1, 1, { roughness: 0.9 });
  for (const side of ['n', 's', 'e', 'w'] as const) k.wall(side, brick);
  for (let bz = N + 1; bz < D / 2; bz += 2) k.block(g, darkTimber, W, 0.18, 0.16, 0, H - 0.18, bz); // joists
  // Timber baffles across the lanes, so a shot high goes into wood, not the ceiling.
  for (const bz of [-4.5, 0.5, 5.5]) k.block(g, timber, W, 0.34, 0.06, 0, H - 0.52, bz);
  // Lane lines on the concrete, the firing line across.
  for (const x of DIVIDERS) k.block(g, paintLine, 0.04, 0.004, BACKSTOP_Z - FIRING_Z - 0.6, x, 0, (FIRING_Z + BACKSTOP_Z - 0.6) / 2).castShadow = false;
  k.block(g, k.std(0x8a2a1e, 0.9), W, 0.004, 0.06, 0, 0, FIRING_Z - 0.6).castShadow = false;

  // ------------------------------------------------------------ the near end: door, card, muffs, the firing line
  const door = k.door('n', -1.5, timber, darkTimber, undefined, 0.85);
  tagInteractable('rangeExit', door);
  const card = cards.card('shooter', 0.42, 0.13);
  const cw = k.onWall('n', 0.7);
  k.block(cw, darkTimber, 0.46, 0.17, 0.012, 0, 1.495, 0.006);
  card.position.set(0, 1.58, 0.014);
  cw.add(card);
  // Ear-muffs hanging on a nail on the west wall.
  const muffs = k.onWall('w', -9.0);
  k.rod(muffs, iron, 0.004, 0.05, 0, 1.62, 0.025).rotation.x = Math.PI / 2;
  const band = new THREE.Mesh(bag.track(new THREE.TorusGeometry(0.085, 0.011, 6, 14, Math.PI)), iron);
  band.position.set(0, 1.5, 0.05);
  muffs.add(band);
  const cup = k.std(0x1a1a18, 0.6);
  for (const s of [-1, 1]) {
    const c = k.rod(muffs, cup, 0.045, 0.04, s * 0.085, 1.48, 0.05);
    c.rotation.z = Math.PI / 2;
    c.castShadow = false;
  }
  // The shelf across the room at the line, two booth dividers on it; solid, he does not walk downrange.
  k.block(g, timber, W, 0.05, 0.5, 0, SHELF.top - 0.05, SHELF.z0 + 0.25);
  k.block(g, darkTimber, W, SHELF.top - 0.05, 0.04, 0, 0, FIRING_Z - 0.03);
  for (const x of [WX + 0.1, -1.6, 0, 1.6, EX - 0.1]) k.block(g, darkTimber, 0.06, SHELF.top - 0.05, 0.06, x, 0, SHELF.z0 + 0.05);
  k.solid(WX, EX, SHELF.z0, FIRING_Z, 0, 1.0);
  for (const x of DIVIDERS) {
    k.block(g, timber, 0.04, 1.8, 0.9, x, 0, FIRING_Z - 0.45);
    k.solid(x - 0.03, x + 0.03, FIRING_Z - 0.9, FIRING_Z, 0, 1.8);
  }
  // A box of spent brass on the shelf.
  k.block(g, darkTimber, 0.36, 0.13, 0.26, 1.9, SHELF.top, SHELF.z0 + 0.2);
  const spent = cards.card('brass', 0.33, 0.23);
  spent.rotation.x = -Math.PI / 2;
  spent.position.set(1.9, SHELF.top + 0.11, SHELF.z0 + 0.2);
  g.add(spent);
  for (let i = 0; i < 5; i++) k.rod(g, brass, 0.0055, 0.022, 1.55 + rnd() * 0.15, SHELF.top, SHELF.z0 + 0.1 + rnd() * 0.3).rotation.z = Math.PI / 2;

  // ------------------------------------------------------------ the far end: the sand bank, the timber trap
  const sand = k.textured(paintEarth(), 2, 1, { roughness: 1 });
  const bank = k.block(g, sand, W, 1.0, 3.0, 0, 0, 9.8);
  bank.position.y = 0.6;
  bank.rotation.x = -0.75;
  for (let x = WX + 0.15; x < EX; x += 0.3) k.block(g, darkTimber, 0.28, H, 0.12, x, 0, D / 2 - 0.06);
  const lip = k.block(g, timber, W, 0.08, 0.9, 0, H - 0.75, D / 2 - 0.5);
  lip.rotation.x = 0.6;
  k.solid(WX, EX, BACKSTOP_Z, D / 2, 0, H);

  // ------------------------------------------------------------ the targets
  const targets: THREE.Object3D[] = [];
  const targetTex = paintTarget();
  const paperMat = k.std(0xffffff, 0.9, 0, { map: bag.track(targetTex), emissive: 0x403422, emissiveMap: targetTex, emissiveIntensity: 0.35 });
  const papers: { mesh: THREE.Mesh; z: number; metres: number; used: number }[] = [];
  for (const p of PAPERS) {
    const pz = z(p.metres);
    const fr = k.piece(p.x, pz);
    for (const s of [-1, 1]) k.block(fr, timber, 0.05, PAPER_Y + 0.38, 0.05, s * 0.32, 0, 0.03);
    k.block(fr, timber, 0.7, 0.05, 0.05, 0, PAPER_Y + 0.33, 0.03);
    k.block(fr, k.std(0x5a4a34, 0.95), 0.56, 0.56, 0.01, 0, PAPER_Y - 0.28, 0.012);
    const paper = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(PAPER_SIZE, PAPER_SIZE)), paperMat);
    paper.position.set(p.x, PAPER_Y, pz);
    paper.rotation.y = Math.PI;
    g.add(paper);
    papers.push({ mesh: paper, z: pz, metres: p.metres, used: 0 });
    targets.push(paper);
  }
  // The cans on their plank, on two trestles.
  const cz = z(CANS.metres);
  k.block(g, timber, CANS.x1 - CANS.x0 + 0.3, 0.04, 0.2, (CANS.x0 + CANS.x1) / 2, CANS.plank - 0.04, cz);
  for (const x of [CANS.x0 - 0.05, CANS.x1 + 0.05]) k.block(g, darkTimber, 0.06, CANS.plank - 0.04, 0.16, x, 0, cz);
  const canGeo = bag.track(new THREE.CylinderGeometry(0.034, 0.034, 0.12, 12));
  const canMat = k.std(0xffffff, 0.45, 0.6, { map: bag.track(paintCan()) });
  const cans: Can[] = [];
  for (let i = 0; i < 5; i++) {
    const mesh = new THREE.Mesh(canGeo, canMat);
    const home = new THREE.Vector3(CANS.x0 + 0.05 + i * ((CANS.x1 - CANS.x0 - 0.1) / 4), CANS.plank + 0.06, cz);
    mesh.position.copy(home);
    mesh.rotation.y = rnd() * Math.PI * 2;
    g.add(mesh);
    cans.push({ mesh, home, vel: new THREE.Vector3(), spin: new THREE.Vector3(), moving: false });
    targets.push(mesh);
  }
  // The gong: a steel plate on two chains from a beam, its pivot the beam.
  const gz = z(GONG.metres);
  k.block(g, darkTimber, 0.9, 0.1, 0.1, GONG.x, H - 0.3, gz);
  const pivot = new THREE.Group();
  pivot.position.set(GONG.x, H - 0.3, gz);
  g.add(pivot);
  const drop = H - 0.3 - GONG.y;
  for (const s of [-1, 1]) {
    const chain = k.block(pivot, iron, 0.012, drop - 0.2, 0.012, s * 0.15, -(drop - 0.2), 0);
    chain.castShadow = false;
  }
  const gong = new THREE.Mesh(bag.track(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 24).rotateX(Math.PI / 2)), k.std(0x4a4846, 0.4, 0.7));
  gong.position.set(0, -drop, 0);
  pivot.add(gong);
  targets.push(gong);
  let swing = { amp: 0, t: 0 };

  for (const t of targets) {
    t.userData['rangeTarget'] = true;
    (t as THREE.Mesh).castShadow = false;
  }
  k.keep(...targets, pivot);

  // All the bullet holes, one instanced mesh: HOLES_PER slots a paper, the oldest reused.
  const holeGeo = bag.track(new THREE.CircleGeometry(0.007, 8));
  const holes = bag.track(new THREE.InstancedMesh(holeGeo, bag.track(new THREE.MeshBasicMaterial({ color: 0x0a0806 })), HOLES_PER * papers.length));
  holes.name = 'rangeHoles';
  holes.frustumCulled = false;
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const clearHoles = () => {
    for (let i = 0; i < holes.count; i++) holes.setMatrixAt(i, zero);
    holes.instanceMatrix.needsUpdate = true;
    holes.visible = false;
    holes.userData['used'] = 0;
    for (const p of papers) p.used = 0;
  };
  clearHoles();
  g.add(holes);

  // ------------------------------------------------------------ the bulbs: three lit, a glow over each target
  const bulb = (x: number, bz: number, lit: number | null) => {
    const y = H - 0.45;
    k.rod(g, iron, 0.006, 0.45, x, y, bz).castShadow = false;
    const s = new THREE.Mesh(bag.track(new THREE.ConeGeometry(0.2, 0.14, 14, 1, true)), shadeMat);
    s.position.set(x, y + 0.02, bz);
    g.add(s);
    const b = new THREE.Mesh(k.ball, glow);
    b.scale.setScalar(0.08);
    b.position.set(x, y - 0.05, bz);
    g.add(b);
    if (lit !== null) k.addLight(new THREE.PointLight(0xffd9a0, lit * 2.2, 11, 1.3), x, y - 0.15, bz);
  };
  bulb(0, FIRING_Z - 0.4, 4); // over the firing line
  bulb(-0.4, z(8), 3.5); // between the 7 m paper and the cans
  bulb(0.5, z(14.6), 3.5); // over the 12 m paper, the gong and the 16 m one
  for (const p of PAPERS) bulb(p.x, z(p.metres) - 0.6, null);

  const room = k.finish();
  const local = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const qHole = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  const one = new THREE.Vector3(1, 1, 1);
  let moving = 0;

  const mark = (object: THREE.Object3D, point: THREE.Vector3): RangeMark | null => {
    const paper = papers.find((p) => p.mesh === object);
    if (paper) {
      paper.mesh.updateWorldMatrix(true, false);
      paper.mesh.worldToLocal(local.copy(point));
      const r = Math.hypot(local.x, local.y) / (PAPER_SIZE / 2);
      const ring = r >= 1 ? 0 : 10 - Math.floor(r * 10);
      g.updateWorldMatrix(true, false);
      g.worldToLocal(local.copy(point));
      local.z = paper.z - 0.003;
      const slot = papers.indexOf(paper) * HOLES_PER + (paper.used % HOLES_PER);
      paper.used++;
      holes.setMatrixAt(slot, m4.compose(local, qHole, one));
      holes.instanceMatrix.needsUpdate = true;
      holes.visible = true;
      holes.userData['used'] = (holes.userData['used'] as number) + 1;
      return { kind: 'paper', metres: paper.metres, ring };
    }
    const can = cans.find((c) => c.mesh === object);
    if (can) {
      if (!can.moving) moving++;
      can.moving = true;
      can.vel.set((rnd() - 0.5) * 1.2, 1.6 + rnd() * 1.2, 1.8 + rnd() * 1.4);
      can.spin.set(6 + rnd() * 8, (rnd() - 0.5) * 6, (rnd() - 0.5) * 8);
      return { kind: 'can', metres: CANS.metres };
    }
    if (object === gong) {
      if (swing.amp < 0.002) moving++;
      swing = { amp: Math.min(0.45, swing.amp + 0.22), t: 0 };
      return { kind: 'gong', metres: GONG.metres };
    }
    return null;
  };

  const update = (dt: number) => {
    room.update(dt);
    if (moving <= 0) return;
    for (const c of cans) {
      if (!c.moving) continue;
      const p = c.mesh.position;
      c.vel.y -= 9.8 * dt;
      p.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;
      if (p.z > BACKSTOP_Z - 0.6) {
        p.z = BACKSTOP_Z - 0.6;
        c.vel.z *= -0.3;
      }
      p.x = THREE.MathUtils.clamp(p.x, WX + 0.1, EX - 0.1);
      if (p.y <= 0.034 && c.vel.y < 0) {
        // Down on the concrete, on its side, still.
        p.y = 0.034;
        c.mesh.rotation.set(Math.PI / 2, 0, c.mesh.rotation.z);
        c.moving = false;
        moving--;
      }
    }
    if (swing.amp >= 0.002) {
      swing.t += dt;
      swing.amp *= Math.exp(-0.9 * dt);
      pivot.rotation.x = swing.amp * Math.sin(swing.t * 4.2);
      if (swing.amp < 0.002) {
        pivot.rotation.x = 0;
        moving--;
      }
    }
  };

  const reset = () => {
    for (const c of cans) {
      c.mesh.position.copy(c.home);
      c.mesh.rotation.set(0, rnd() * Math.PI * 2, 0);
      c.moving = false;
    }
    swing = { amp: 0, t: 0 };
    pivot.rotation.x = 0;
    moving = 0;
    clearHoles();
  };

  g.updateMatrixWorld(true);
  return { ...room, colliders: [...room.colliders, ...targets], targets, mark, reset, update };
}

/** A plane over the floor, its vertices darker towards the walls. */
function edgeDark(geo: THREE.PlaneGeometry, floorLevel: number, reach: number): THREE.PlaneGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const e = Math.min(W / 2 - Math.abs(pos.getX(i)), D / 2 - Math.abs(pos.getZ(i)));
    const t = Math.min(1, e / reach);
    const v = floorLevel + (1 - floorLevel) * t * t * (3 - 2 * t);
    col.set([v, v, v], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// ---------------------------------------------------------------- textures

/** Ten even rings (so the score is read off the radius), the bull black from 7 in, numbers, a little grime. */
function paintTarget(): THREE.Texture {
  return paint(256, 256, (c, w, h) => {
    c.fillStyle = '#e6d8b4';
    c.fillRect(0, 0, w, h);
    const ink = '#1a1410';
    const R = 128;
    c.fillStyle = ink;
    c.beginPath();
    c.arc(128, 128, R * 0.4, 0, Math.PI * 2);
    c.fill();
    for (let i = 1; i <= 10; i++) {
      c.strokeStyle = i <= 4 ? '#e6d8b4' : ink;
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(128, 128, (R * i) / 10 - 1, 0, Math.PI * 2);
      c.stroke();
    }
    c.font = 'bold 9px Georgia, serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let ring = 1; ring <= 9; ring++) {
      const r = (R * (10 - ring + 0.5)) / 10;
      c.fillStyle = ring >= 7 ? '#e6d8b4' : ink;
      c.fillText(String(ring), 128, 128 - r);
      c.fillText(String(ring), 128, 128 + r);
    }
    grime(c, w, h, 0.4);
  });
}

function paintBrick(): THREE.Texture {
  return paint(512, 512, (c, w, h) => {
    c.fillStyle = '#2a2420';
    c.fillRect(0, 0, w, h);
    const bw = 51.2;
    const bh = 15.5;
    for (let r = 0; r * bh < h; r++) {
      const off = r % 2 ? bw / 2 : 0;
      for (let x = -off; x < w; x += bw) {
        const v = 0.75 + Math.random() * 0.4;
        c.fillStyle = `rgb(${92 * v}, ${46 * v}, ${32 * v})`;
        c.fillRect(x + 1.5, r * bh + 1.5, bw - 3, bh - 3);
      }
    }
    grime(c, w, h, 1.8);
  });
}

function paintConcrete(): THREE.Texture {
  return paint(256, 256, (c, w, h) => {
    c.fillStyle = '#4a4844';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 3000; i++) {
      c.fillStyle = `rgba(${Math.random() < 0.5 ? '20,20,18' : '120,118,110'}, ${Math.random() * 0.12})`;
      c.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
    c.strokeStyle = 'rgba(15, 14, 12, 0.6)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, 2);
    c.lineTo(w, 2);
    c.stroke();
    grime(c, w, h, 1.4);
  });
}

/** Packed earth and sand, pocked with old shots. */
function paintEarth(): THREE.Texture {
  return paint(256, 256, (c, w, h) => {
    c.fillStyle = '#5a4a34';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 4000; i++) {
      c.fillStyle = `rgba(${Math.random() < 0.5 ? '40,30,18' : '140,120,90'}, ${Math.random() * 0.2})`;
      c.fillRect(Math.random() * w, Math.random() * h, 1, 1);
    }
    for (let i = 0; i < 60; i++) {
      c.fillStyle = 'rgba(20, 14, 8, 0.7)';
      c.beginPath();
      c.arc(Math.random() * w, Math.random() * h, 1.5 + Math.random() * 2, 0, Math.PI * 2);
      c.fill();
    }
    grime(c, w, h, 1);
  });
}

/** A tin can's label round it: a red band, a pale one, bare tin top and bottom. */
function paintCan(): THREE.Texture {
  return paint(128, 64, (c, w, h) => {
    c.fillStyle = '#8a8a84';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#a8432a';
    c.fillRect(0, 10, w, 30);
    c.fillStyle = '#c9b98a';
    c.fillRect(0, 40, w, 12);
    c.fillStyle = 'rgba(255, 255, 255, 0.2)';
    c.fillRect(20, 0, 6, h);
    grime(c, w, h, 0.4);
  });
}

// ---------------------------------------------------------------- the card and the brass, one small atlas

type CardKey = 'shooter' | 'brass';
const CW = 512;
const CH = 288;
const CARD_REGIONS: Record<CardKey, readonly [number, number, number, number]> = {
  shooter: [0, 0, 512, 160],
  brass: [0, 160, 192, 128],
};

class Cards {
  private readonly mat: THREE.Material;

  constructor(private readonly bag: ResourceBag) {
    this.mat = bag.track(new THREE.MeshStandardMaterial({ map: bag.track(paintCards()), roughness: 0.85 }));
  }

  card(key: CardKey, w: number, h: number): THREE.Mesh {
    const [rx, ry, rw, rh] = CARD_REGIONS[key];
    const geo = new THREE.PlaneGeometry(w, h);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (rx + uv.getX(i) * rw) / CW, 1 - (ry + (1 - uv.getY(i)) * rh) / CH);
    return new THREE.Mesh(this.bag.track(geo), this.mat);
  }
}

function paintCards(): THREE.Texture {
  return paint(CW, CH, (c) => {
    const [, , w, h] = CARD_REGIONS.shooter;
    c.fillStyle = '#e6d8b4';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#1a1410';
    c.lineWidth = 3;
    c.strokeRect(8, 8, w - 16, h - 16);
    c.fillStyle = '#1a1410';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'bold 44px Georgia, serif';
    c.fillText('ONE SHOOTER AT A TIME', w / 2, 62);
    c.font = 'italic 30px Georgia, serif';
    c.fillText('· M. MORELLI ·', w / 2, 116);
    // The spent brass, a box of it seen from above.
    const [bx, by, bw, bh] = CARD_REGIONS.brass;
    c.fillStyle = '#2a1c10';
    c.fillRect(bx, by, bw, bh);
    for (let i = 0; i < 160; i++) {
      const x = bx + 6 + Math.random() * (bw - 12);
      const y = by + 6 + Math.random() * (bh - 12);
      c.save();
      c.translate(x, y);
      c.rotate(Math.random() * Math.PI);
      c.fillStyle = Math.random() < 0.8 ? '#b08a4a' : '#8a6a3a';
      c.fillRect(-6, -2, 12, 4);
      c.fillStyle = 'rgba(255, 235, 180, 0.4)';
      c.fillRect(-6, -2, 12, 1);
      c.restore();
    }
  });
}
