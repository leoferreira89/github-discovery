import * as THREE from 'three';
import { BACKDROP_BUILDINGS, BuildingDef, BUILDINGS, FacadeStyle, FLOOR_HEIGHT, isWalkable, mulberry32 } from './layout';
import { place, ResourceBag, worldBox } from './kit';
import { FACADE_TILE, facadeTextures, signTexture, stripeTexture } from './textures';

/** Fallback shop signs for buildings without their own. */
const SIGNS: readonly (readonly [string, string])[] = [
  ['SAINT LUCAN CLINIC', '#ff5a4f'],
  ['ODEON', '#ffd36b'],
  ['DINER', '#7ff0ff'],
  ['HOTEL', '#ff7ad1'],
  ['PAWN', '#9dff7a'],
  ['BAR', '#ff9a3c'],
  ['DRUGSTORE', '#7fb7ff'],
  ['TAILOR', '#ffe08a'],
  ['JAZZ CLUB', '#ffcf5a'],
  ['LAUNDRY', '#8affd2'],
  ['CAFE', '#ff8a8a'],
  ['BOOKS', '#d7b8ff'],
  ['TAXI', '#ffd23f'],
  ['BARBER', '#ff6b6b'],
];

const TRIM: Record<FacadeStyle, number> = { redBrick: 0x8f8577, brownBrick: 0x7d7466, darkBrick: 0x5e5850, stone: 0x9b9384 };

interface Face {
  /** Outward normal (axis aligned). */
  nx: number;
  nz: number;
  /** Centre of the face at ground level. */
  cx: number;
  cz: number;
  width: number;
}

function facesOf(b: BuildingDef): Face[] {
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const w = b.maxX - b.minX;
  const d = b.maxZ - b.minZ;
  return [
    { nx: 1, nz: 0, cx: b.maxX, cz, width: d },
    { nx: -1, nz: 0, cx: b.minX, cz, width: d },
    { nx: 0, nz: 1, cx, cz: b.maxZ, width: w },
    { nx: 0, nz: -1, cx, cz: b.minZ, width: w },
  ];
}

/**
 * Builds every building (facade, roof, cornice, shopfronts, fire escapes, water towers).
 * Buildings with a `model` are still built procedurally, but in their own group: the returned map lets the arena swap
 * that placeholder for the Blender model once it loads (spec 0004 D-6).
 */
export function createBuildings(parent: THREE.Object3D, bag: ResourceBag): Map<BuildingDef, THREE.Group> {
  const placeholders = new Map<BuildingDef, THREE.Group>();
  const rnd = mulberry32(42);
  const root = new THREE.Group();
  parent.add(root);

  // Shared materials.
  const roofMat = bag.track(new THREE.MeshStandardMaterial({ color: 0x1b1a1d, roughness: 0.95 }));
  const facadeMats = new Map<FacadeStyle, THREE.MeshStandardMaterial>();
  const facadeMat = (style: FacadeStyle): THREE.MeshStandardMaterial => {
    let m = facadeMats.get(style);
    if (!m) {
      const { map, emissive } = facadeTextures(style, style.length * 97);
      bag.track(map);
      bag.track(emissive);
      m = bag.track(
        new THREE.MeshStandardMaterial({ map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 0.75, roughness: 0.92 }),
      );
      facadeMats.set(style, m);
    }
    return m;
  };
  const trimMats = new Map<number, THREE.MeshStandardMaterial>();
  const trimMat = (color: number) => {
    let m = trimMats.get(color);
    if (!m) trimMats.set(color, (m = bag.track(new THREE.MeshStandardMaterial({ color, roughness: 0.85 }))));
    return m;
  };

  const shop = {
    base: bag.track(new THREE.MeshStandardMaterial({ color: 0x2a2725, roughness: 0.8 })),
    glassLit: bag.track(new THREE.MeshStandardMaterial({ color: 0x2a1c10, emissive: 0xff9a3c, emissiveIntensity: 0.4, roughness: 0.15 })),
    glassDark: bag.track(new THREE.MeshStandardMaterial({ color: 0x0f151c, roughness: 0.08, metalness: 0.6 })),
    door: bag.track(new THREE.MeshStandardMaterial({ color: 0x3b2417, roughness: 0.6 })),
    frame: bag.track(new THREE.MeshStandardMaterial({ color: 0x15120f, roughness: 0.7 })),
    metal: bag.track(new THREE.MeshStandardMaterial({ color: 0x1c1e21, roughness: 0.6, metalness: 0.6 })),
    tank: bag.track(new THREE.MeshStandardMaterial({ color: 0x4d3a28, roughness: 0.9 })),
  };
  const awningMats = [
    ['#7a1d1d', '#d9cdb5'],
    ['#1d4a3a', '#d9cdb5'],
    ['#1f2f5a', '#c9c2b0'],
    ['#5a3a1a', '#d8b878'],
  ].map(([a, b]) => bag.track(new THREE.MeshStandardMaterial({ map: bag.track(stripeTexture(a, b)), roughness: 0.85, side: THREE.DoubleSide })));

  const unit = bag.track(new THREE.BoxGeometry(1, 1, 1));
  const tankGeo = bag.track(new THREE.CylinderGeometry(1.2, 1.2, 2.2, 16));
  const tankRoofGeo = bag.track(new THREE.ConeGeometry(1.35, 0.9, 16));
  const legGeo = bag.track(new THREE.CylinderGeometry(0.07, 0.07, 1.8, 6));

  let signIndex = 0;

  // The street's own buildings, then the backs behind its rows (after them, so the street's random draws stay as they were).
  const backdrop = new Set<BuildingDef>(BACKDROP_BUILDINGS);
  for (const b of [...BUILDINGS, ...BACKDROP_BUILDINGS]) {
    // Backdrop: no shadows (big casters cost the moon's map), no shopfronts; fire escapes on the side the street sees.
    const back = backdrop.has(b);
    const sh = { shadow: !back };
    let group = root;
    if (b.model) {
      group = new THREE.Group();
      root.add(group);
      placeholders.set(b, group);
    }
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    const h = b.floors * FLOOR_HEIGHT + 0.6;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const fm = facadeMat(b.style);
    const geo = bag.track(worldBox(w, h, d, FACADE_TILE, Math.floor(rnd() * 4) / 4));
    place(group, geo, [fm, fm, roofMat, roofMat, fm, fm], cx, h / 2, cz, sh);

    // Cornice band and parapet cap.
    const trim = trimMat(TRIM[b.style]);
    place(group, unit, trim, cx, h - 0.75, cz, { sx: w + 0.35, sy: 0.3, sz: d + 0.35, ...sh });
    place(group, unit, trim, cx, h + 0.05, cz, { sx: w + 0.15, sy: 0.12, sz: d + 0.15, ...sh });
    // Ground-floor string course.
    place(group, unit, trim, cx, FLOOR_HEIGHT * 0.98, cz, { sx: w + 0.12, sy: 0.18, sz: d + 0.12, ...sh });

    if (b.waterTower) {
      const tx = cx + (rnd() - 0.5) * w * 0.4;
      const tz = cz + (rnd() - 0.5) * d * 0.4;
      for (const [lx, lz] of [
        [-0.8, -0.8],
        [0.8, -0.8],
        [-0.8, 0.8],
        [0.8, 0.8],
      ]) {
        place(group, legGeo, shop.metal, tx + lx, h + 0.9, tz + lz, sh);
      }
      place(group, tankGeo, shop.tank, tx, h + 2.9, tz, sh);
      place(group, tankRoofGeo, shop.metal, tx, h + 4.45, tz, sh);
    }

    for (const face of facesOf(b)) {
      if (back) {
        // The face towards Delancey: about half get an iron fire escape, as tenement backs do.
        if (face.nz === -Math.sign(cz) && rnd() < 0.55) {
          const frame = new THREE.Group();
          frame.position.set(face.cx, 0, face.cz);
          frame.rotation.y = Math.atan2(face.nx, face.nz);
          group.add(frame);
          addFireEscape(frame, face.width, b.floors, false);
        }
        continue;
      }
      if (!isWalkable(face.cx + face.nx * 1.5, face.cz + face.nz * 1.5)) continue;
      const frame = new THREE.Group();
      frame.position.set(face.cx, 0, face.cz);
      frame.rotation.y = Math.atan2(face.nx, face.nz); // local +Z = outward normal
      group.add(frame);

      if (face.width >= 6) addShopfront(frame, face.width, b.sign);
      if (b.floors >= 3 && rnd() < 0.45) addFireEscape(frame, face.width, b.floors);
    }
  }
  return placeholders;

  function addShopfront(frame: THREE.Group, width: number, sign?: readonly [string, string]): void {
    const [name, color] = sign ?? SIGNS[signIndex % SIGNS.length];
    signIndex++;
    const lit = rnd() < 0.7;
    const shopW = Math.min(width * 0.7, 9);
    // Base plinth, display window, door.
    place(frame, unit, shop.base, 0, 0.3, 0.06, { sx: shopW + 0.4, sy: 0.6, sz: 0.14 });
    place(frame, unit, shop.frame, -0.6, 1.75, 0.07, { sx: shopW * 0.62 + 0.2, sy: 2.5, sz: 0.1 });
    place(frame, unit, lit ? shop.glassLit : shop.glassDark, -0.6, 1.75, 0.1, { sx: shopW * 0.62, sy: 2.3, sz: 0.06, shadow: false });
    place(frame, unit, shop.door, shopW / 2 - 0.9, 1.25, 0.08, { sx: 1.1, sy: 2.5, sz: 0.1 });
    for (const t of [-1, 0, 1]) {
      place(frame, unit, shop.frame, -0.6 + t * shopW * 0.2, 1.75, 0.14, { sx: 0.07, sy: 2.3, sz: 0.04, shadow: false });
    }
    place(frame, unit, shop.frame, -0.6, 2.45, 0.14, { sx: shopW * 0.62, sy: 0.06, sz: 0.04, shadow: false });
    // Awning, tilted down and out.
    const awning = awningMats[signIndex % awningMats.length];
    place(frame, unit, awning, -0.4, 3.05, 0.75, { sx: shopW, sy: 0.05, sz: 1.5, rx: 0.32 });
    // Sign with neon text on the front face (+z of the box).
    const { texture, aspect } = signTexture(name, color);
    bag.track(texture);
    const signMat = bag.track(
      new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: 1.4, roughness: 0.5 }),
    );
    const signH = 0.75;
    const signW = Math.min(shopW, signH * aspect);
    place(frame, unit, [shop.frame, shop.frame, shop.frame, shop.frame, signMat, shop.frame], 0, 3.75, 0.12, {
      sx: signW,
      sy: signH,
      sz: 0.12,
    });
  }

  function addFireEscape(frame: THREE.Group, width: number, floors: number, shadow = true): void {
    const x = width * 0.28;
    for (let f = 1; f < floors; f++) {
      const y = f * FLOOR_HEIGHT;
      place(frame, unit, shop.metal, x, y, 0.6, { sx: 2.8, sy: 0.08, sz: 1.1, shadow });
      place(frame, unit, shop.metal, x, y + 0.9, 1.12, { sx: 2.8, sy: 0.05, sz: 0.05, shadow });
      for (const px of [-1.35, 0, 1.35]) place(frame, unit, shop.metal, x + px, y + 0.45, 1.12, { sx: 0.04, sy: 0.9, sz: 0.04, shadow });
      if (f < floors - 1) {
        // Diagonal stair to the next landing.
        const rise = FLOOR_HEIGHT;
        const run = 2.2;
        place(frame, unit, shop.metal, x, y + rise / 2, 0.45, {
          sx: Math.hypot(run, rise),
          sy: 0.06,
          sz: 0.55,
          rz: Math.atan2(rise, run) * (f % 2 ? 1 : -1),
          shadow,
        });
      }
    }
  }
}
