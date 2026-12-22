import * as THREE from 'three';
import { tagWhilePrompted } from '../interact-highlight';
import { place, ResourceBag } from './kit';
import { roadPlane } from './road';
import { waterNormalTexture } from './dock/dock-textures';
import { markSurface } from './wetness';
import { BACK, END, FENCE_HEIGHT, FRONT, MACHINE_PARTS, QUAY_X, RIVER_ROAD_HALF, YARD_FENCES, YARD_GATE_HALF, YARD_X } from './layout';

/** Where Chapter 1's things stand on the street (spec 0011). Shared by the dressing and the chapter script. */
export const STORY_SPOTS = {
  agencyDoor: { x: -49, z: -10.4 },
  /** Morelli & Sons' door (spec 0023): the gun shop. */
  gunsmithDoor: { x: -65, z: -10.4 },
  poster: { x: -36, z: -11 },
  alleyDoor: { x: -60.5, z: 11 },
  /** The Riverside's revolving door, across from the agency's (spec 0032). */
  hotelDoor: { x: -48, z: 10.4 },
  pawnDoor: { x: -2.5, z: -10.4 },
  salsCart: { x: -70, z: 10.4 },
  lastCallDoor: { x: 14.5, z: 10.4 },
  newsStand: { x: 8.5, z: -10.2 },
  yardSign: { x: YARD_X, z: -YARD_GATE_HALF },
  riverGate: { x: END + 0.5, z: 0 },
  /** The diner's doorway, where the man sits (PED_SPOTS' vagrant). */
  vagrantDoor: { x: -30.5, z: FRONT },
} as const;

/** What the man in the doorway has to say about the mornings, in marker on cardboard. */
const VAGRANT_SIGNS: readonly { lines: string[]; w: number; h: number; dx: number; tilt: number; turn: number }[] = [
  { lines: ['THE RAIN', 'IS TO KEEP', 'YOU INDOORS'], w: 0.56, h: 0.42, dx: 0.95, tilt: 0.22, turn: -0.12 },
  { lines: ['SPARE A DIME', "AND I'LL TELL", 'YOU THE TRUTH!'], w: 0.7, h: 0.52, dx: -1.0, tilt: 0.18, turn: 0.15 },
];

const MARKER = '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';

/** A torn piece of box: brown, corrugated, water-stained, the words in uneven black capitals. */
function drawCardboard(ctx: CanvasRenderingContext2D, w: number, h: number, lines: readonly string[], seed: number): void {
  let r = seed;
  const rnd = (): number => (r = (r * 16807) % 2147483647) / 2147483647;
  ctx.fillStyle = '#9a7650';
  ctx.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 9) {
    ctx.fillStyle = `rgba(60, 40, 20, ${0.05 + rnd() * 0.05})`;
    ctx.fillRect(x, 0, 3, h);
  }
  for (let i = 0; i < 6; i++) {
    const cx = rnd() * w;
    const cy = rnd() * h;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 40 + rnd() * 90);
    g.addColorStop(0, 'rgba(55, 35, 15, 0.35)');
    g.addColorStop(1, 'rgba(55, 35, 15, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.strokeStyle = 'rgba(40, 25, 10, 0.5)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);
  ctx.font = `bold 100px ${MARKER}`;
  const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const size = Math.min((h * 0.8) / lines.length, (100 * w * 0.82) / widest);
  ctx.fillStyle = '#141210';
  ctx.textBaseline = 'middle';
  lines.forEach((line, li) => {
    const y = (h - size * lines.length) / 2 + size * (li + 0.5) + (rnd() - 0.5) * 6;
    ctx.font = `bold ${size}px ${MARKER}`;
    let x = (w - ctx.measureText(line).width) / 2 + (rnd() - 0.5) * 14;
    for (const ch of line) {
      ctx.save();
      ctx.translate(x, y + (rnd() - 0.5) * 5);
      ctx.rotate((rnd() - 0.5) * 0.12);
      ctx.font = `bold ${size * (0.92 + rnd() * 0.16)}px ${MARKER}`;
      ctx.fillText(ch, 0, 0);
      ctx.restore();
      x += ctx.measureText(ch).width;
    }
  });
}

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  draw(ctx);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The Eye's mark: a red eye sprayed with a can, drips and all. */
function drawEye(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = 'rgba(170, 18, 14, 0.92)';
  ctx.lineWidth = r * 0.14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r, cy);
  ctx.quadraticCurveTo(cx, cy - r * 0.85, cx + r, cy);
  ctx.quadraticCurveTo(cx, cy + r * 0.85, cx - r, cy);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.3, 0, Math.PI * 2);
  ctx.fill();
  for (const dx of [-0.55, -0.1, 0.4]) {
    ctx.lineWidth = r * 0.05;
    ctx.beginPath();
    ctx.moveTo(cx + dx * r, cy + r * 0.35);
    ctx.lineTo(cx + dx * r, cy + r * (0.8 + Math.abs(dx)));
    ctx.stroke();
  }
  ctx.restore();
}

/** The river gate's leaves (`RIVER_GATE_LEAF + side`, side -1 or 1) and its chain, by name, for the story to open. */
export const RIVER_GATE_LEAF = 'riverGateLeaf';
export const RIVER_GATE_CHAIN = 'riverGateChain';

/** A river gate leaf's yaw, hinged at side `s` (z = s * RIVER_ROAD_HALF): across the road, or swung back toward the river. */
export function riverGateYaw(s: number, open: boolean): number {
  return (s > 0 ? Math.PI / 2 : -Math.PI / 2) + (open ? -s * 1.25 : 0);
}

/** A light's long broken reflection lying on the water, toward whoever looks at it from the quay (additive). */
function streakTexture(): THREE.CanvasTexture {
  const t = canvasTexture(32, 256, (ctx) => {
    ctx.clearRect(0, 0, 32, 256);
    for (let y = 0; y < 256; y += 3) {
      const k = 1 - y / 256; // bright under the light, fading toward the quay
      const w = 6 + Math.random() * 22 * (0.4 + (1 - k));
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.15 + Math.random() * 0.75) * k * k})`;
      ctx.fillRect(16 - w / 2 + (Math.random() - 0.5) * 6, y, w, 2);
    }
  });
  return t;
}

/**
 * The car ferry at the river road's end (2026-12-19): what the black car came over on, and gets away on. World x of
 * her near end, her length, her deck's height, and the names chapter1 finds her (and her ramp and lines) by.
 */
export const RIVER_FERRY = { name: 'riverFerry', ramp: 'riverFerryRamp', lines: 'riverFerryLines', x: QUAY_X + 3.4, length: 22, deckY: -0.14 } as const;

/**
 * The end of the river road (2026-12-18; rebuilt 2026-12-19, the user: "still raw, and the water not good at all").
 * A granite quay from row to row with its tide line, a chain rail on iron posts, and at the road's end the ferry
 * stage: an arch with its board, and the car ferry waiting at it, her ramp down (RIVER_FERRY). A ticket hut
 * with a lit window. The river is the harbour's water (its ripples move, it mirrors the sky), with the far lamps
 * lying on it in long broken streaks; Dock Seven across it, a tug at anchor, a buoy. The two lamps on the apron are
 * real ones (layout.ts RIVER_LAMPS). Nothing here is reachable: no collision, no shadows. Returns the water's clock.
 */
function addQuay(group: THREE.Group, bag: ResourceBag, unit: THREE.BufferGeometry, metal: THREE.Material, envMap: THREE.Texture | null): (time: number) => void {
  const std = (color: number, roughness: number, metalness = 0): THREE.MeshStandardMaterial => bag.track(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  const granite = std(0x4d4a46, 0.9);
  const weed = std(0x0d1410, 0.5);
  const iron = std(0x1c1d1f, 0.6, 0.6);
  const timber = std(0x3a2b1f, 0.85);
  const tarred = std(0x14110f, 0.7);
  const hutPaint = std(0x2a3a33, 0.8);
  const hullPaint = std(0x10161c, 0.5, 0.2);
  const cream = std(0xb9b09a, 0.8);
  const glow = bag.track(new THREE.MeshStandardMaterial({ color: 0x2a1c10, emissive: 0xffc27a, emissiveIntensity: 2.2 }));
  const cyl = bag.track(new THREE.CylinderGeometry(0.5, 0.5, 1, 10));
  const ball = bag.track(new THREE.SphereGeometry(0.5, 14, 10));
  const width = BACK * 2;
  const edge = QUAY_X + 3; // where the stone ends and the water begins
  const WATER = -0.6;
  const o = { shadow: false } as const;

  // The apron, from under the last blocks to the edge (it paves the road's last metres too), its kerb and tide line.
  place(group, unit, granite, (QUAY_X - 2.6 + edge) / 2, -0.6, 0, { sx: edge - (QUAY_X - 2.6), sy: 1.25, sz: width, ...o });
  place(group, unit, granite, edge - 0.15, 0.12, 0, { sx: 0.3, sy: 0.24, sz: width, ...o });
  place(group, unit, weed, edge + 0.02, WATER + 0.1, 0, { sx: 0.06, sy: 0.5, sz: width, ...o });
  // Paving joints: dark lines across the apron.
  for (let x = QUAY_X - 2; x < edge - 0.4; x += 1.2) place(group, unit, weed, x, 0.027, 0, { sx: 0.03, sy: 0.004, sz: width, ...o });

  // The rail: a post every 2.25 m, two chains between them; open at the ferry stage.
  const stage = 2.3; // half the gap
  for (let z = -BACK + 1.5; z <= BACK - 1.5; z += 2.25) {
    if (Math.abs(z) < stage - 0.1) continue;
    place(group, cyl, iron, edge - 0.55, 0.55, z, { sx: 0.12, sy: 1.1, sz: 0.12, ...o });
    place(group, ball, iron, edge - 0.55, 1.13, z, { sx: 0.2, sy: 0.2, sz: 0.2, ...o });
    const next = z + 2.25;
    if (next > BACK - 1.5 || (z < 0 && next > -stage)) continue;
    for (const y of [0.55, 0.95]) place(group, unit, iron, edge - 0.55, y - 0.05, z + 1.125, { sx: 0.035, sy: 0.035, sz: 2.25, ...o });
  }
  // Mooring bitts on the kerb.
  for (const z of [-19, -11, 11, 19]) {
    place(group, cyl, iron, edge - 1.5, 0.3, z, { sx: 0.34, sy: 0.6, sz: 0.34, ...o });
    place(group, cyl, iron, edge - 1.5, 0.62, z, { sx: 0.48, sy: 0.08, sz: 0.48, ...o });
  }

  // The ferry stage: the arch and its board, lit; the gangway; the pontoon on its piles.
  const board = bag.track(
    new THREE.MeshStandardMaterial({
      map: bag.track(
        canvasTexture(1024, 200, (ctx) => {
          ctx.fillStyle = '#16202e';
          ctx.fillRect(0, 0, 1024, 200);
          ctx.strokeStyle = '#d9d2bd';
          ctx.lineWidth = 6;
          ctx.strokeRect(10, 10, 1004, 180);
          ctx.fillStyle = '#d9d2bd';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = 'bold 86px Georgia, serif';
          ctx.fillText('DOCK SEVEN FERRY', 512, 78, 940);
          ctx.font = '40px Georgia, serif';
          ctx.fillText('LAST BOAT 11.40  ·  NO SERVICE IN FOG', 512, 152, 940);
        }),
      ),
      roughness: 0.8,
      side: THREE.DoubleSide,
    }),
  );
  for (const s of [-1, 1]) place(group, cyl, iron, edge - 0.55, 1.7, s * stage, { sx: 0.16, sy: 3.4, sz: 0.16, ...o });
  place(group, unit, iron, edge - 0.55, 3.45, 0, { sx: 0.12, sy: 0.12, sz: stage * 2 + 0.3, ...o });
  place(group, bag.track(new THREE.PlaneGeometry(1, 1)), board, edge - 0.55, 2.95, 0, { ry: -Math.PI / 2, sx: stage * 2 - 0.5, sy: 0.8, ...o });
  place(group, ball, glow, edge - 0.55, 3.62, 0, { sx: 0.26, sy: 0.26, sz: 0.26, ...o });
  // (The chain across the stage is down on the kerb: there is a boat tonight.)
  place(group, unit, iron, edge - 0.9, 0.02, stage - 0.4, { ry: 0.3, sx: 0.035, sy: 0.035, sz: stage * 1.4, ...o });
  const ring = bag.track(new THREE.TorusGeometry(0.3, 0.07, 6, 16));
  place(group, ring, cream, edge - 0.66, 1.5, stage, { ry: Math.PI / 2, ...o });

  // The car ferry at the stage (2026-12-19, the user: the black car "reverses ... and there is nowhere for it to have
  // escaped"): it came over on her and goes back on her, across to Dock Seven. A flat car float with a deckhouse on
  // her south side, her ramp down on the kerb. A named group of its own (not batched): chapter1 moves her
  // (RIVER_FERRY), raises her ramp and takes her out into the fog with the car aboard.
  const ferry = new THREE.Group();
  ferry.name = RIVER_FERRY.name;
  ferry.position.set(RIVER_FERRY.x, 0, 0);
  group.add(ferry);
  const L = RIVER_FERRY.length;
  const deck = RIVER_FERRY.deckY;
  place(ferry, unit, hullPaint, L / 2, (WATER - 1 + deck) / 2, 0, { sx: L, sy: deck - WATER + 1, sz: 8.4, ...o });
  for (const sd of [-1, 1]) place(ferry, unit, tarred, L / 2, deck - 0.25, sd * 4.24, { sx: L + 0.2, sy: 0.22, sz: 0.12, ...o }); // rubbing strakes
  place(ferry, unit, tarred, L / 2, deck - 0.02, 0, { sx: L - 0.4, sy: 0.04, sz: 7.2, ...o });
  for (let x = 1; x < L - 0.5; x += 1.4) place(ferry, unit, iron, x, deck + 0.005, 0, { sx: 0.05, sy: 0.01, sz: 4.2, ...o }); // the deck's wheel strips
  for (const sd of [-1, 1]) {
    place(ferry, unit, hullPaint, L / 2, deck + 0.45, sd * 4.05, { sx: L, sy: 0.9, sz: 0.16, ...o }); // bulwarks
    place(ferry, unit, cream, L / 2, deck + 0.92, sd * 4.05, { sx: L, sy: 0.05, sz: 0.22, ...o });
  }
  place(ferry, unit, hullPaint, L - 0.08, deck + 0.45, 0, { sx: 0.16, sy: 0.9, sz: 8.2, ...o }); // her far end, shut
  // The deckhouse along her south side: lit windows, a funnel, the mast and its lights.
  place(ferry, unit, hutPaint, 14, deck + 1.2, 3.25, { sx: 7, sy: 2.4, sz: 1.5, ...o });
  place(ferry, unit, tarred, 14, deck + 2.45, 3.25, { sx: 7.4, sy: 0.1, sz: 1.8, ...o });
  place(ferry, unit, hutPaint, 15.6, deck + 3.1, 3.25, { sx: 2.4, sy: 1.2, sz: 1.5, ...o }); // the wheelhouse on top
  place(ferry, unit, tarred, 15.6, deck + 3.75, 3.25, { sx: 2.7, sy: 0.08, sz: 1.8, ...o });
  for (const x of [11.4, 12.8, 14.2, 15.6, 17]) place(ferry, unit, glow, x, deck + 1.55, 2.49, { sx: 0.7, sy: 0.45, sz: 0.03, ...o });
  place(ferry, unit, glow, 15.6, deck + 3.2, 2.49, { sx: 1.8, sy: 0.4, sz: 0.03, ...o });
  place(ferry, cyl, tarred, 12, deck + 3.4, 3.25, { sx: 0.7, sy: 1.9, sz: 0.7, ...o });
  place(ferry, cyl, cream, 12, deck + 4.3, 3.25, { sx: 0.74, sy: 0.2, sz: 0.74, ...o });
  place(ferry, cyl, iron, 16.6, deck + 5, 3.25, { sx: 0.06, sy: 2.6, sz: 0.06, ...o });
  place(ferry, ball, glow, 16.6, deck + 6.35, 3.25, { sx: 0.18, sy: 0.18, sz: 0.18, ...o });
  // Her ramp, hinged at her near end, down on the kerb.
  const ramp = new THREE.Group();
  ramp.name = RIVER_FERRY.ramp;
  ramp.position.set(0.1, deck, 0);
  ferry.add(ramp);
  const rampLen = RIVER_FERRY.x - edge + 1.7;
  ramp.rotation.set(0, Math.PI, Math.atan2(-deck + 0.04, rampLen)); // pointing back at the quay, up onto the kerb
  place(ramp, unit, iron, rampLen / 2, 0.03, 0, { sx: rampLen, sy: 0.06, sz: 4, ...o });
  for (let x = 0.3; x < rampLen; x += 0.35) place(ramp, unit, tarred, x, 0.065, 0, { sx: 0.04, sy: 0.02, sz: 3.9, ...o });
  for (const sd of [-1, 1]) place(ramp, unit, iron, rampLen / 2, 0.15, sd * 1.98, { sx: rampLen, sy: 0.24, sz: 0.05, ...o });
  // Her lines to the bitts on the kerb: let go when she sails.
  const lines = new THREE.Group();
  lines.name = RIVER_FERRY.lines;
  ferry.add(lines);
  for (const sd of [-1, 1]) {
    const ax = 0.5;
    const az = sd * 4;
    const bx = edge - 1.5 - RIVER_FERRY.x;
    const bz = sd * 11;
    const len = Math.hypot(bx - ax, bz - az, deck + 0.5);
    place(lines, unit, timber, (ax + bx) / 2, (deck + 0.9 + 0.62) / 2, (az + bz) / 2, { ry: -Math.atan2(bz - az, bx - ax), sx: len, sy: 0.05, sz: 0.05, ...o });
  }

  // The ticket hut, south of the road's end: boarded, a pitched roof, one lit window, its own little board.
  const hutZ = 8.6;
  const hutX = QUAY_X + 0.6;
  place(group, unit, hutPaint, hutX, 1.25, hutZ, { sx: 2.4, sy: 2.5, sz: 2.8, ...o });
  for (const s of [-1, 1]) place(group, unit, tarred, hutX, 2.78, hutZ + s * 0.78, { rx: s * 0.5, sx: 2.8, sy: 0.08, sz: 1.9, ...o });
  place(group, unit, glow, hutX, 1.55, hutZ - 1.41, { sx: 0.9, sy: 0.7, sz: 0.03, ...o });
  place(group, unit, tarred, hutX, 1.14, hutZ - 1.5, { sx: 1.2, sy: 0.06, sz: 0.22, ...o }); // the sill
  place(group, unit, tarred, hutX - 1.21, 1.05, hutZ + 0.4, { sx: 0.03, sy: 2.0, sz: 0.85, ...o }); // its door, on the road side
  // Nets hung to dry and a stack of fish boxes, north of it.
  for (let i = 0; i < 4; i++) place(group, unit, timber, QUAY_X + 0.9, 0.2 + i * 0.3, -7.6 + (i % 2) * 0.12, { ry: (i % 2) * 0.1, sx: 0.9, sy: 0.28, sz: 0.6, ...o });
  for (let i = 0; i < 3; i++) place(group, unit, timber, QUAY_X + 0.85, 0.2 + i * 0.3, -8.5, { ry: 0.06 * i, sx: 0.9, sy: 0.28, sz: 0.6, ...o });

  // The river: the harbour's own water (dock-shell.ts), rippling, the sky in it.
  const ripples = bag.track(waterNormalTexture());
  ripples.repeat.set(70, 90);
  const waterMat = bag.track(
    markSurface(
      new THREE.MeshStandardMaterial({
        color: 0x070d15,
        roughness: 0.12,
        metalness: 0.88,
        envMap,
        envMapIntensity: 1.2,
        normalMap: ripples,
        normalScale: new THREE.Vector2(0.4, 0.4),
      }),
      { wet: 'water', ripple: 0.4 }, // two flows and the rain's rings (spec 0056 W2, W6)
    ),
  );
  const water = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(240, 320).rotateX(-Math.PI / 2)), waterMat);
  water.position.set(edge + 120, WATER, -40);
  water.receiveShadow = false;
  group.add(water);

  // Dock Seven, across the water (spec 0042): what he looks at from the quay. Flat black shapes against the sky,
  // out past the fog (so not fogged), three cranes over a long shed, their red lamps, and a row of yard lamps.
  const far = bag.track(new THREE.MeshBasicMaterial({ color: 0x030304, fog: false }));
  const beacon = bag.track(new THREE.MeshBasicMaterial({ color: 0xff2a1a, fog: false }));
  const yard = bag.track(new THREE.MeshBasicMaterial({ color: 0xffc27a, fog: false }));
  const streak = bag.track(streakTexture());
  const streakGeo = bag.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).rotateY(Math.PI / 2).translate(-0.5, 0, 0)); // from the light, toward the quay
  const lie = (color: number, opacity: number): THREE.MeshBasicMaterial =>
    bag.track(new THREE.MeshBasicMaterial({ map: streak, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  const redLie = lie(0xff3a26, 0.55);
  const warmLie = lie(0xffc27a, 0.5);
  const dockX = QUAY_X + 95;
  const reflect = (mat: THREE.Material, x: number, z: number, len: number, wide: number): void => {
    place(group, streakGeo, mat, x, WATER + 0.02, z, { sx: len, sz: wide, shadow: false, receive: false });
  };
  place(group, unit, far, dockX, 1.2, 4, { sx: 10, sy: 5, sz: 150, ...o }); // the far quay
  place(group, unit, far, dockX, 6.5, -6, { sx: 10, sy: 6, sz: 44, ...o }); // the shed
  for (const [z, h] of [[-34, 26], [6, 31], [38, 24]] as const) {
    place(group, unit, far, dockX, h / 2, z, { sx: 1.6, sy: h, sz: 1.6, ...o }); // the tower
    place(group, unit, far, dockX, h - 2.5, z, { sx: 3.4, sy: 3, sz: 3.4, ...o }); // its cab
    place(group, unit, far, dockX, h + 1.5, z + 7, { sx: 0.7, sy: 0.7, sz: 24, ...o }); // the jib
    place(group, unit, far, dockX, h - 4, z + 17.5, { sx: 0.18, sy: 11, sz: 0.18, ...o }); // the cable
    place(group, unit, beacon, dockX - 1, h + 2.4, z, { sx: 0.5, sy: 0.5, sz: 0.5, ...o });
    reflect(redLie, dockX - 5.5, z, 46, 1.5);
  }
  for (const z of [-58, -46, -22, -8, 20, 30, 52, 66]) {
    place(group, unit, yard, dockX - 5.2, 5.2, z, { sx: 0.3, sy: 0.3, sz: 0.3, ...o });
    reflect(warmLie, dockX - 5.5, z, 34, 1.1);
  }
  // A tug at anchor in the stream, and a buoy nearer in.
  const tugX = QUAY_X + 52;
  place(group, unit, far, tugX, WATER + 0.9, -24, { sx: 3.4, sy: 1.8, sz: 12, ...o });
  place(group, unit, far, tugX, WATER + 2.6, -22.5, { sx: 2.4, sy: 2, sz: 4, ...o });
  place(group, unit, far, tugX, WATER + 4.4, -24.5, { sx: 0.9, sy: 2.4, sz: 0.9, ...o });
  place(group, unit, yard, tugX - 1.25, WATER + 2.9, -22.5, { sx: 0.1, sy: 0.5, sz: 1.6, ...o });
  place(group, unit, yard, tugX, WATER + 6.4, -22.5, { sx: 0.22, sy: 0.22, sz: 0.22, ...o });
  reflect(warmLie, tugX - 1.8, -22.5, 22, 1.3);
  const buoyX = QUAY_X + 24;
  place(group, cyl, tarred, buoyX, WATER + 0.35, 13, { sx: 1.1, sy: 0.7, sz: 1.1, ...o });
  place(group, cyl, iron, buoyX, WATER + 1.5, 13, { sx: 0.12, sy: 1.8, sz: 0.12, ...o });
  place(group, unit, beacon, buoyX, WATER + 2.5, 13, { sx: 0.22, sy: 0.22, sz: 0.22, ...o });
  reflect(redLie, buoyX - 0.6, 13, 10, 0.8);
  // The stage's own lamps on the water by the pontoon.
  reflect(warmLie, edge + 12, 0, 10.5, 1.6);

  return (time) => {
    ripples.offset.set(time * 0.012, time * 0.007);
  };
}

/**
 * The river road's sides (2026-12-19; the user: "very raw"): until now two bare rows rising out of the asphalt. A kerb
 * and a strip of pavement under each row, and on the walls what the back of the docks has: roller doors with their
 * bumper posts, side doors on a step under a bracket lamp, painted signs, downpipes, and cables slung across the road.
 * All behind the road's walls (nobody reaches it): no collision, no lights (the lamp heads glow), no shadows.
 */
function addRiverRoadSides(group: THREE.Group, bag: ResourceBag, unit: THREE.BufferGeometry, metal: THREE.Material): void {
  const x0 = END + 1.6;
  const x1 = QUAY_X - 1;
  const len = x1 - x0;
  const mid = (x0 + x1) / 2;
  const wallZ = RIVER_ROAD_HALF + 0.9; // the rows' faces (layout.ts EAST_END)
  const paving = bag.track(new THREE.MeshStandardMaterial({ color: 0x56534e, roughness: 0.92 }));
  const kerb = bag.track(new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: 0.85 }));
  const roller = bag.track(
    new THREE.MeshStandardMaterial({
      map: bag.track(
        canvasTexture(64, 256, (ctx) => {
          for (let y = 0; y < 256; y += 16) {
            const g = ctx.createLinearGradient(0, y, 0, y + 16);
            g.addColorStop(0, '#565d63');
            g.addColorStop(0.7, '#2c3237');
            g.addColorStop(1, '#15181b');
            ctx.fillStyle = g;
            ctx.fillRect(0, y, 64, 16);
          }
          ctx.fillStyle = 'rgba(90, 50, 25, 0.25)';
          for (let i = 0; i < 30; i++) ctx.fillRect(Math.random() * 64, Math.random() * 256, 2 + Math.random() * 5, 8 + Math.random() * 40);
        }),
      ),
      roughness: 0.55,
      metalness: 0.5,
    }),
  );
  const door = bag.track(new THREE.MeshStandardMaterial({ color: 0x23302b, roughness: 0.7 }));
  const frame = bag.track(new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.8 }));
  const bumper = bag.track(new THREE.MeshStandardMaterial({ color: 0xb59a2c, roughness: 0.7 }));
  const lampHead = bag.track(new THREE.MeshStandardMaterial({ color: 0x2a1c10, emissive: 0xffc27a, emissiveIntensity: 2.2 }));
  const pipe = bag.track(new THREE.CylinderGeometry(0.06, 0.06, 1, 8));
  // A painted board (opaque, in its frame): it goes over a roller door, under the first floor's windows, never on one.
  const sign = (lines: readonly string[], ink: string, ground: string): THREE.Material =>
    bag.track(
      new THREE.MeshStandardMaterial({
        map: bag.track(
          canvasTexture(1024, 160, (ctx) => {
            ctx.fillStyle = ground;
            ctx.fillRect(0, 0, 1024, 160);
            ctx.strokeStyle = ink;
            ctx.lineWidth = 6;
            ctx.strokeRect(10, 10, 1004, 140);
            ctx.fillStyle = ink;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const size = lines.length > 1 ? 56 : 84;
            ctx.font = `bold ${size}px Georgia, serif`;
            lines.forEach((l, i) => ctx.fillText(l, 512, 84 + (i - (lines.length - 1) / 2) * (size + 8), 940));
            // Weathered: rain streaks and scuffs over the paint.
            for (let i = 0; i < 160; i++) {
              ctx.fillStyle = `rgba(20, 16, 12, ${0.08 + Math.random() * 0.25})`;
              ctx.fillRect(Math.random() * 1024, Math.random() * 160, 2 + Math.random() * 5, 10 + Math.random() * 70);
            }
          }),
        ),
        roughness: 0.85,
      }),
    );
  const signGeo = bag.track(new THREE.PlaneGeometry(1, 1));

  for (const s of [-1, 1]) {
    const face = s * (wallZ - 0.02); // just proud of the wall
    place(group, unit, paving, mid, 0.06, s * (RIVER_ROAD_HALF + 0.5), { sx: len, sy: 0.12, sz: 0.9, shadow: false });
    place(group, unit, kerb, mid, 0.07, s * (RIVER_ROAD_HALF + 0.02), { sx: len, sy: 0.14, sz: 0.1, shadow: false });
    // Roller doors, each between two bumper posts.
    for (const x of s < 0 ? [104, 132, 160] : [113, 147]) {
      place(group, unit, frame, x, 1.75, face, { sx: 4.1, sy: 3.5, sz: 0.1, shadow: false });
      place(group, unit, roller, x, 1.65, face - s * 0.04, { sx: 3.7, sy: 3.3, sz: 0.08, shadow: false });
      for (const d of [-2.3, 2.3]) place(group, unit, bumper, x + d, 0.55, s * (wallZ - 0.25), { sx: 0.16, sy: 1.1, sz: 0.16, shadow: false });
    }
    // Side doors: a step, the door in its frame, a bracket lamp over it.
    for (const x of s < 0 ? [118, 144, 168] : [101, 124, 136, 158]) {
      place(group, unit, paving, x, 0.2, s * (wallZ - 0.2), { sx: 1.5, sy: 0.16, sz: 0.4, shadow: false });
      place(group, unit, frame, x, 1.38, face, { sx: 1.25, sy: 2.3, sz: 0.1, shadow: false });
      place(group, unit, door, x, 1.33, face - s * 0.04, { sx: 1.0, sy: 2.1, sz: 0.08, shadow: false });
      place(group, unit, metal, x + 0.38, 1.3, face - s * 0.1, { sx: 0.06, sy: 0.06, sz: 0.08, shadow: false });
      place(group, unit, metal, x, 2.95, s * (wallZ - 0.2), { sx: 0.05, sy: 0.05, sz: 0.4, shadow: false });
      place(group, unit, lampHead, x, 2.85, s * (wallZ - 0.4), { sx: 0.22, sy: 0.2, sz: 0.22, shadow: false });
    }
    // Downpipes, roof to pavement.
    for (const x of s < 0 ? [99, 111, 126, 139, 153, 165] : [106, 119, 131, 141, 152, 166]) {
      place(group, pipe, metal, x, 5.1, s * (wallZ - 0.08), { sy: 10, shadow: false });
    }
  }
  // What the walls say: each firm's board over its own roller door (y 3.45 to 3.95: the band between the floors).
  const signs: readonly [x: number, s: number, w: number, h: number, y: number, lines: string[], ink: string, ground: string][] = [
    [104, -1, 4.1, 0.5, 3.7, ['DELANCEY FREIGHT CO.'], '#d9d2bd', '#1d2b26'],
    [132, -1, 4.1, 0.5, 3.7, ['ATLAS VAN & STORAGE'], '#e0c070', '#3a1512'],
    [160, -1, 4.1, 0.5, 3.7, ['SHIP CHANDLERS'], '#d9d2bd', '#16202e'],
    [113, 1, 4.1, 0.5, 3.7, ['HUDSON COLD STORAGE'], '#d9d2bd', '#16202e'],
    [147, 1, 4.1, 0.5, 3.7, ['PIER STORES · BONDED'], '#e0c070', '#1d2b26'],
    // Painted on the door itself.
    [132, -1, 2.9, 0.62, 2.1, ['NO PARKING', 'TRUCKS DAY & NIGHT'], '#1a1a1a', '#c9bf9f'],
  ];
  for (const [x, s, w, h, y, lines, ink, ground] of signs) {
    place(group, signGeo, sign(lines, ink, ground), x, y, s * (wallZ - 0.14), { ry: s > 0 ? Math.PI : 0, sx: w, sy: h, shadow: false, receive: false });
  }
  // Cables slung from row to row, sagging a little (two straight halves).
  for (const [x, y] of [[108, 8.2], [122, 9.4], [137, 7.6], [150, 9], [164, 8]] as const) {
    for (const s of [-1, 1]) {
      place(group, unit, metal, x, y - 0.2, (s * wallZ) / 2, { rx: s * Math.atan2(0.4, wallZ), sx: 0.03, sy: 0.03, sz: Math.hypot(wallZ, 0.4), shadow: false });
    }
  }
}

/** Street furniture Chapter 1 needs: the yard fence and gate, its sign, the river gate, the poster, the alley door. Returns what moves (the river's ripples), to be called with the clock. */
export function addStoryDressing(group: THREE.Group, bag: ResourceBag, chainLink: THREE.Texture, road: THREE.Material, envMap: THREE.Texture | null = null): (time: number) => void {
  const unit = bag.track(new THREE.BoxGeometry(1, 1, 1));
  const metal = bag.track(new THREE.MeshStandardMaterial({ color: 0x2b2e31, roughness: 0.55, metalness: 0.7 }));

  // The collection slip (spec 0031), there only once it has been dropped in the road (chapter1's SLIP_ROAD, END - 1.2,
  // 1.2): cream paper on the wet asphalt (spec 0034 §4).
  {
    const slip = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(0.16, 0.1)), bag.track(new THREE.MeshStandardMaterial({ color: 0xd8ccb0, roughness: 0.9 })));
    slip.rotation.set(-Math.PI / 2, 0, 0.5);
    slip.position.set(END - 1.2, 0.012, 1.2);
    slip.receiveShadow = true;
    group.add(slip);
    tagWhilePrompted('slip', slip);
  }

  // Yard fence across the street, with the gate leaves swung back against it.
  for (const f of YARD_FENCES) {
    const len = f.z1 - f.z0;
    const map = chainLink.clone();
    map.repeat.set(len / 0.5, FENCE_HEIGHT / 0.5);
    map.needsUpdate = true;
    bag.track(map);
    const mat = bag.track(new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 }));
    const cz = (f.z0 + f.z1) / 2;
    place(group, bag.track(new THREE.PlaneGeometry(len, FENCE_HEIGHT)), mat, f.x, FENCE_HEIGHT / 2, cz, { ry: Math.PI / 2, receive: false });
    place(group, unit, metal, f.x, FENCE_HEIGHT, cz, { sx: 0.06, sy: 0.06, sz: len });
    const posts = Math.max(2, Math.round(len / 1.5) + 1);
    for (let i = 0; i < posts; i++) place(group, unit, metal, f.x, FENCE_HEIGHT / 2, f.z0 + (len * i) / (posts - 1), { sx: 0.09, sy: FENCE_HEIGHT, sz: 0.09 });
  }
  const leafMap = chainLink.clone();
  leafMap.repeat.set(YARD_GATE_HALF / 0.5, FENCE_HEIGHT / 0.5);
  leafMap.needsUpdate = true;
  bag.track(leafMap);
  const leafMat = bag.track(new THREE.MeshStandardMaterial({ map: leafMap, alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 }));
  const leafGeo = bag.track(new THREE.PlaneGeometry(YARD_GATE_HALF, FENCE_HEIGHT - 0.2).translate(YARD_GATE_HALF / 2, 0, 0));
  for (const s of [-1, 1]) {
    // Hinged at the gate posts, swung open into the yard.
    const leaf = place(group, leafGeo, leafMat, YARD_X, FENCE_HEIGHT / 2, s * YARD_GATE_HALF, { ry: s > 0 ? Math.PI / 2 - 1.25 : -Math.PI / 2 + 1.25, receive: false });
    leaf.castShadow = false;
    place(group, unit, metal, YARD_X, FENCE_HEIGHT / 2 + 0.2, s * YARD_GATE_HALF, { sx: 0.16, sy: FENCE_HEIGHT + 0.4, sz: 0.16 });
  }

  // The sign on the fence by the gate: "Private yard", and the Eye sprayed over it.
  const signTex = bag.track(
    canvasTexture(512, 256, (ctx) => {
      ctx.fillStyle = '#d8d2bf';
      ctx.fillRect(0, 0, 512, 256);
      ctx.strokeStyle = '#1b1b1b';
      ctx.lineWidth = 10;
      ctx.strokeRect(8, 8, 496, 240);
      ctx.fillStyle = '#1b1b1b';
      ctx.textAlign = 'center';
      ctx.font = 'bold 46px Georgia, serif';
      ctx.fillText('DELANCEY FREIGHT', 256, 72);
      ctx.font = 'bold 34px Arial, sans-serif';
      ctx.fillText('PRIVATE YARD', 256, 132);
      ctx.font = '26px Arial, sans-serif';
      ctx.fillText('NO ADMITTANCE', 256, 178);
      ctx.fillStyle = 'rgba(60, 40, 20, 0.35)';
      for (let i = 0; i < 40; i++) ctx.fillRect(Math.random() * 512, Math.random() * 256, 3 + Math.random() * 20, 2 + Math.random() * 6);
      drawEye(ctx, 400, 168, 70);
    }),
  );
  const signMat = bag.track(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.7, side: THREE.DoubleSide }));
  place(group, bag.track(new THREE.PlaneGeometry(1.6, 0.8)), signMat, YARD_X - 0.08, 1.9, -YARD_GATE_HALF - 1.4, { ry: -Math.PI / 2, shadow: false });

  // River gate at the east end: two posts with a lamp each, and two chain-link leaves chained shut across the road. The
  // story swings them open (named: RIVER_GATE_LEAF + side, and RIVER_GATE_CHAIN) when the river road opens to him.
  const riverLamp = bag.track(new THREE.MeshStandardMaterial({ color: 0x2a1c10, emissive: 0xffc27a, emissiveIntensity: 2.4 }));
  const riverLeafMap = chainLink.clone();
  riverLeafMap.repeat.set(RIVER_ROAD_HALF / 0.5, FENCE_HEIGHT / 0.5);
  riverLeafMap.needsUpdate = true;
  bag.track(riverLeafMap);
  const riverLeafMat = bag.track(new THREE.MeshStandardMaterial({ map: riverLeafMap, alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.5 }));
  const riverLeafGeo = bag.track(new THREE.PlaneGeometry(RIVER_ROAD_HALF, FENCE_HEIGHT - 0.2).translate(RIVER_ROAD_HALF / 2, 0, 0));
  for (const s of [-1, 1]) {
    place(group, unit, metal, END + 0.5, 1.4, s * RIVER_ROAD_HALF, { sx: 0.2, sy: 2.8, sz: 0.2 });
    place(group, unit, riverLamp, END + 0.5, 2.95, s * RIVER_ROAD_HALF, { sx: 0.34, sy: 0.26, sz: 0.34, shadow: false });
    const leaf = place(group, riverLeafGeo, riverLeafMat, END + 0.5, FENCE_HEIGHT / 2, s * RIVER_ROAD_HALF, { ry: riverGateYaw(s, false), receive: false });
    leaf.castShadow = false;
    leaf.name = RIVER_GATE_LEAF + s;
  }
  const chain = place(group, unit, metal, END + 0.5, 1.1, 0, { sx: 0.12, sy: 0.5, sz: 0.3, shadow: false });
  chain.name = RIVER_GATE_CHAIN;
  // The river road itself, beyond the street's own asphalt, out to the quay; in Delancey's own road surface, so it reads
  // as the same road running on.
  const roadEnd = QUAY_X - 0.3;
  place(group, bag.track(roadPlane(roadEnd - 97, RIVER_ROAD_HALF * 2 + 1.6)), road, (97 + roadEnd) / 2, 0.001, 0, { shadow: false });
  addRiverRoadSides(group, bag, unit, metal);
  const flow = addQuay(group, bag, unit, metal, envMap);

  // The Eye's wanted poster on the fence of the vacant lot by the agency.
  const posterTex = bag.track(new THREE.TextureLoader().load('clues/wanted_poster.webp'));
  posterTex.colorSpace = THREE.SRGBColorSpace;
  const posterMat = bag.track(new THREE.MeshStandardMaterial({ map: posterTex, roughness: 0.85, side: THREE.DoubleSide }));
  place(group, bag.track(new THREE.PlaneGeometry(1.1, 0.75)), posterMat, STORY_SPOTS.poster.x, 1.6, -FRONT + 0.03, { shadow: false });

  // The alley door: a steel door in the fence of the alley by the pawn shop, the Eye sprayed beside it.
  const doorTex = bag.track(
    canvasTexture(256, 512, (ctx) => {
      ctx.fillStyle = '#2a2d2c';
      ctx.fillRect(0, 0, 256, 512);
      ctx.strokeStyle = '#151716';
      ctx.lineWidth = 8;
      ctx.strokeRect(14, 14, 228, 484);
      ctx.strokeRect(40, 50, 176, 170);
      ctx.strokeRect(40, 270, 176, 190);
      ctx.fillStyle = '#9a8f78';
      ctx.fillRect(200, 250, 16, 34);
      ctx.fillStyle = 'rgba(90, 50, 30, 0.5)';
      for (let i = 0; i < 60; i++) ctx.fillRect(Math.random() * 256, 380 + Math.random() * 132, 2 + Math.random() * 8, 2 + Math.random() * 20);
    }),
  );
  const doorMat = bag.track(new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.6, metalness: 0.4 }));
  place(group, unit, doorMat, STORY_SPOTS.alleyDoor.x, 1.1, FRONT + 0.05, { sx: 1.1, sy: 2.2, sz: 0.12, shadow: false });
  const eyeTex = bag.track(canvasTexture(256, 256, (ctx) => drawEye(ctx, 128, 110, 90)));
  const eyeMat = bag.track(new THREE.MeshBasicMaterial({ map: eyeTex, transparent: true, depthWrite: false }));
  const eyeGeo = bag.track(new THREE.PlaneGeometry(0.9, 0.9));
  place(group, eyeGeo, eyeMat, STORY_SPOTS.alleyDoor.x + 1.1, 1.7, FRONT - 0.03, { ry: Math.PI, shadow: false, receive: false });
  // ...and on every crate of "machine parts".
  for (const p of MACHINE_PARTS) {
    for (const s of [-1, 1]) {
      place(group, eyeGeo, eyeMat, p.x + s * 0.62, 1.2, p.z, { ry: s * (Math.PI / 2), sx: 0.8, sy: 0.8, shadow: false, receive: false });
    }
  }

  // The man in the doorway's signs, leaning on the wall either side of him.
  const board = bag.track(new THREE.MeshStandardMaterial({ color: 0x7a5c3c, roughness: 0.95 }));
  const door = STORY_SPOTS.vagrantDoor;
  VAGRANT_SIGNS.forEach((sign, i) => {
    const words = bag.track(
      canvasTexture(512, Math.round((512 * sign.h) / sign.w), (ctx) =>
        drawCardboard(ctx, ctx.canvas.width, ctx.canvas.height, sign.lines, 7919 * (i + 1)),
      ),
    );
    const face = bag.track(new THREE.MeshStandardMaterial({ map: words, roughness: 0.95 }));
    // Box faces: +x, -x, +y, -y, +z (the words, turned to the street), -z.
    const geo = bag.track(new THREE.BoxGeometry(sign.w, sign.h, 0.006));
    const lean = (sign.h / 2) * Math.sin(sign.tilt);
    place(group, geo, [board, board, board, board, face, board], door.x + sign.dx, (sign.h / 2) * Math.cos(sign.tilt), door.z - 0.06 - lean, {
      rx: sign.tilt,
      ry: Math.PI + sign.turn,
    });
  });
  return flow;
}
