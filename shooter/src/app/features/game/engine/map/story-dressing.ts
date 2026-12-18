import * as THREE from 'three';
import { tagWhilePrompted } from '../interact-highlight';
import { place, ResourceBag } from './kit';
import { roadPlane } from './road';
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

/** Street furniture Chapter 1 needs: the yard fence and gate, its sign, the river gate, the poster, the alley door. */
/**
 * The end of the river road (2026-12-18): a granite quay edge across it from row to row, iron bollards, two lamps on
 * the corners, and the river beyond, out into the fog. No lights (the lamp heads glow), no shadows.
 */
function addQuay(group: THREE.Group, bag: ResourceBag, unit: THREE.BufferGeometry, metal: THREE.Material): void {
  const granite = bag.track(new THREE.MeshStandardMaterial({ color: 0x4d4a46, roughness: 0.9 }));
  const iron = bag.track(new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.6, metalness: 0.6 }));
  const lampHead = bag.track(new THREE.MeshStandardMaterial({ color: 0x2a1c10, emissive: 0xffc27a, emissiveIntensity: 2.4 }));
  const width = BACK * 2;
  // The paved apron between the last blocks and the edge, and the edge's kerb.
  place(group, unit, granite, QUAY_X + 1, -0.6, 0, { sx: 4, sy: 1.25, sz: width, shadow: false });
  place(group, unit, granite, QUAY_X + 2.85, 0.12, 0, { sx: 0.3, sy: 0.24, sz: width, shadow: false });
  for (let z = -BACK + 3; z <= BACK - 3; z += 4.5) {
    place(group, unit, iron, QUAY_X + 2.3, 0.35, z, { sx: 0.32, sy: 0.7, sz: 0.32, shadow: false });
    place(group, unit, iron, QUAY_X + 2.3, 0.72, z, { sx: 0.42, sy: 0.08, sz: 0.42, shadow: false });
  }
  for (const s of [-1, 1]) {
    const z = s * (RIVER_ROAD_HALF + 2.2);
    place(group, unit, metal, QUAY_X + 1.6, 2.1, z, { sx: 0.14, sy: 4.2, sz: 0.14, shadow: false });
    place(group, unit, lampHead, QUAY_X + 1.6, 4.25, z, { sx: 0.38, sy: 0.28, sz: 0.38, shadow: false });
  }
  // The river, at the level of the one north of the street, out past the fog.
  const water = new THREE.Mesh(
    bag.track(new THREE.PlaneGeometry(240, 320).rotateX(-Math.PI / 2)),
    bag.track(new THREE.MeshStandardMaterial({ color: 0x0b1624, roughness: 0.08, metalness: 0.6 })),
  );
  water.position.set(QUAY_X + 3 + 120, -0.6, -40);
  group.add(water);
  // Dock Seven, across the water (spec 0042): what he looks at from the quay. Flat black shapes against the sky,
  // out past the fog (so not fogged), three cranes over a long shed, and their red lamps. No lights, no shadows.
  const far = bag.track(new THREE.MeshBasicMaterial({ color: 0x030304, fog: false }));
  const beacon = bag.track(new THREE.MeshBasicMaterial({ color: 0xff2a1a, fog: false }));
  const dockX = QUAY_X + 95;
  place(group, unit, far, dockX, 1.2, 4, { sx: 10, sy: 5, sz: 150, shadow: false }); // the far quay
  place(group, unit, far, dockX, 6.5, -6, { sx: 10, sy: 6, sz: 44, shadow: false }); // the shed
  for (const [z, h] of [[-34, 26], [6, 31], [38, 24]] as const) {
    place(group, unit, far, dockX, h / 2, z, { sx: 1.6, sy: h, sz: 1.6, shadow: false }); // the tower
    place(group, unit, far, dockX, h - 2.5, z, { sx: 3.4, sy: 3, sz: 3.4, shadow: false }); // its cab
    place(group, unit, far, dockX, h + 1.5, z + 7, { sx: 0.7, sy: 0.7, sz: 24, shadow: false }); // the jib
    place(group, unit, far, dockX, h - 4, z + 17.5, { sx: 0.18, sy: 11, sz: 0.18, shadow: false }); // the cable
    place(group, unit, beacon, dockX - 1, h + 2.4, z, { sx: 0.5, sy: 0.5, sz: 0.5, shadow: false });
  }
}

export function addStoryDressing(group: THREE.Group, bag: ResourceBag, chainLink: THREE.Texture, road: THREE.Material): void {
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
  addQuay(group, bag, unit, metal);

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
}
