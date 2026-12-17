import * as THREE from 'three';
import { PropDef } from './layout';
import { place, ResourceBag } from './kit';
import { clockTexture, crateTexture, glowTexture, heraldTexture, stripeTexture } from './textures';

/** The newsstand's Herald: the late edition is out, or (a reset) not yet (spec 0037). */
export { setLateEdition } from './textures';

const CAR_COLORS = [0x15171a, 0x5a1a1c, 0x1f3a2c, 0xb9ae8c] as const;
const DRUM_COLORS = [0x6b3a1e, 0x1f3550, 0x2c2c2c] as const;

export interface Lamp {
  light: THREE.PointLight;
  lantern: THREE.Mesh;
  /** The pool of light painted on the ground under it. */
  pool: THREE.Object3D;
  baseIntensity: number;
}

/** Builds street props and lamps with shared geometry/materials (spec 0003 M-4, M-5). */
export class PropFactory {
  private readonly g;
  private readonly m;
  private readonly carMats: THREE.MeshStandardMaterial[];
  private readonly drumMats: THREE.MeshStandardMaterial[];

  constructor(private readonly bag: ResourceBag) {
    const t = <T extends { dispose(): void }>(x: T) => bag.track(x);
    const std = (color: number, roughness: number, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
      t(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));

    this.g = {
      unit: t(new THREE.BoxGeometry(1, 1, 1)),
      cyl: t(new THREE.CylinderGeometry(0.5, 0.5, 1, 18)),
      cylLow: t(new THREE.CylinderGeometry(0.5, 0.5, 1, 8)),
      hex: t(new THREE.CylinderGeometry(0.2, 0.14, 0.45, 6)),
      cone6: t(new THREE.ConeGeometry(0.28, 0.25, 6)),
      sphere: t(new THREE.SphereGeometry(0.5, 16, 12)),
      torus: t(new THREE.TorusGeometry(0.5, 0.04, 6, 20)),
      glow: t(new THREE.PlaneGeometry(1, 1)),
    };
    this.m = {
      iron: std(0x1d2024, 0.55, 0.6),
      lampGlass: std(0xffd59a, 0.3, 0, { emissive: 0xffc070, emissiveIntensity: 2.6 }),
      chrome: std(0xb8bcc2, 0.2, 0.9),
      glass: std(0x0c1218, 0.05, 0.7),
      tire: std(0x0d0d0e, 0.9),
      headlight: std(0xfff2cc, 0.3, 0, { emissive: 0xffe9b0, emissiveIntensity: 0.6 }),
      taillight: std(0x5a0000, 0.4, 0, { emissive: 0xff2a1a, emissiveIntensity: 0.5 }),
      can: std(0x6f757b, 0.45, 0.65),
      bag: std(0x0a0a0b, 0.22, 0.1),
      dumpster: std(0x1f3b2e, 0.6, 0.35),
      wood: std(0x5b3a22, 0.75),
      crate: t(new THREE.MeshStandardMaterial({ map: t(crateTexture()), roughness: 0.8 })),
      stripes: t(new THREE.MeshStandardMaterial({ map: t(stripeTexture('#c9c2b0', '#a8231c')), roughness: 0.7 })),
      hydrant: std(0x9c1d17, 0.5, 0.2),
      mailbox: std(0x1d3b5a, 0.55, 0.3),
      boothRed: std(0x6b1b1b, 0.5, 0.2),
      boothGlass: t(new THREE.MeshStandardMaterial({ color: 0x9fb6c8, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.25 })),
      boothLight: std(0xfff2d0, 0.4, 0, { emissive: 0xfff0c8, emissiveIntensity: 1.6 }),
      clockFace: t(new THREE.MeshStandardMaterial({ map: t(clockTexture()), emissive: 0xfff3d6, emissiveIntensity: 0.35, roughness: 0.4 })),
      clockMetal: std(0x1e2f27, 0.5, 0.6),
      paper: std(0xd8d2c0, 0.9),
      // The Herald's late edition (spec 0037): its front page on the stand's board and the stack under the glass.
      herald: t(new THREE.MeshStandardMaterial({ map: t(heraldTexture()), roughness: 0.9 })),
      glowPool: t(
        new THREE.MeshBasicMaterial({
          map: t(glowTexture()),
          transparent: true,
          opacity: 0.55,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
    };
    this.carMats = CAR_COLORS.map((c) => std(c, 0.25, 0.55));
    this.drumMats = DRUM_COLORS.map((c) => std(c, 0.6, 0.45));
  }

  /** A gas-style street lamp with a real point light and a light pool on the ground. */
  lamp(parent: THREE.Object3D, x: number, z: number): Lamp {
    const { g, m } = this;
    const root = new THREE.Group();
    root.position.set(x, 0, z);
    parent.add(root);
    place(root, g.cylLow, m.iron, 0, 0.25, 0, { sx: 0.42, sy: 0.5, sz: 0.42 });
    place(root, g.cylLow, m.iron, 0, 2.3, 0, { sx: 0.13, sy: 4.0, sz: 0.13 });
    place(root, g.torus, m.iron, 0, 0.9, 0, { rx: Math.PI / 2, sx: 0.3, sy: 0.3, sz: 0.3 });
    place(root, g.unit, m.iron, 0, 4.25, 0, { sx: 0.5, sy: 0.06, sz: 0.5 });
    const lantern = place(root, g.hex, m.lampGlass, 0, 4.52, 0, { shadow: false });
    place(root, g.cone6, m.iron, 0, 4.87, 0);
    place(root, g.sphere, m.iron, 0, 5.03, 0, { sx: 0.1, sy: 0.1, sz: 0.1 });
    const pool = place(root, g.glow, m.glowPool, 0, 0.035, 0, { rx: -Math.PI / 2, sx: 10, sy: 10, shadow: false, receive: false });

    const baseIntensity = 38;
    const light = new THREE.PointLight(0xffb469, baseIntensity, 22, 1.5);
    light.position.set(0, 4.45, 0);
    root.add(light);
    return { light, lantern, pool, baseIntensity };
  }

  /** A bulb under a conical shade hung on wires over the intersection (no collision). */
  hangingLamp(parent: THREE.Object3D, x: number, y: number, z: number, anchors: [number, number, number][]): void {
    const { g, m } = this;
    const root = new THREE.Group();
    root.position.set(x, y, z);
    parent.add(root);
    place(root, g.cone6, m.iron, 0, 0.1, 0, { sx: 1.4, sy: 1.2, sz: 1.4 });
    place(root, g.sphere, m.lampGlass, 0, -0.08, 0, { sx: 0.2, sy: 0.2, sz: 0.2, shadow: false });
    const wireMat = this.bag.track(new THREE.LineBasicMaterial({ color: 0x111214 }));
    for (const [ax, ay, az] of anchors) {
      const geo = this.bag.track(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.25, 0), new THREE.Vector3(ax - x, ay - y, az - z)]));
      root.add(new THREE.Line(geo, wireMat));
    }
    const light = new THREE.PointLight(0xffc58a, 34, 22, 1.5);
    light.position.set(0, -0.3, 0);
    root.add(light);
    place(root, g.glow, m.glowPool, 0, 0.035 - y, 0, { rx: -Math.PI / 2, sx: 12, sy: 12, shadow: false, receive: false });
  }

  /** Builds a prop under its own group (origin at its base) and returns that group. */
  build(parent: THREE.Object3D, p: PropDef): THREE.Group {
    const root = new THREE.Group();
    root.position.set(p.x, 0, p.z);
    root.rotation.y = ((p.turn ?? 0) * Math.PI) / 2;
    parent.add(root);
    this.part(root, p);
    return root;
  }

  private part(root: THREE.Group, p: PropDef): void {
    switch (p.kind) {
      case 'car':
        return this.car(root, p.variant ?? 0);
      case 'trashCan':
        return this.trashCan(root);
      case 'trashBags':
        return this.trashBags(root);
      case 'dumpster':
        return this.dumpster(root);
      case 'drum':
        return this.drum(root, p.variant ?? Math.abs(Math.round(p.x + p.z)) % DRUM_COLORS.length);
      case 'crates':
        return this.crates(root);
      case 'barricade':
        return this.barricade(root);
      case 'hydrant':
        return this.hydrant(root);
      case 'bench':
        return this.bench(root);
      case 'mailbox':
        return this.mailbox(root);
      case 'newsStand':
        return this.newsStand(root);
      case 'phoneBooth':
        return this.phoneBooth(root);
      case 'clock':
        return this.clock(root);
      case 'crate':
        return this.crate(root);
    }
  }

  /** Placeholder sedan until the 90s car models load (map/cars.ts). Long axis along z, front at −z. */
  private car(r: THREE.Group, variant: number): void {
    const { g, m } = this;
    const body = this.carMats[variant % this.carMats.length];
    place(r, g.unit, body, 0, 0.66, 0.05, { sx: 1.66, sy: 0.5, sz: 4.2 });
    place(r, g.unit, body, 0, 1.02, -1.3, { sx: 1.18, sy: 0.4, sz: 1.5 }); // hood
    place(r, g.unit, m.chrome, 0, 0.98, -2.06, { sx: 0.8, sy: 0.62, sz: 0.08 }); // grille
    place(r, g.unit, m.glass, 0, 1.3, 0.4, { sx: 1.52, sy: 0.72, sz: 2.0 }); // cabin glass
    place(r, g.unit, body, 0, 1.03, 0.4, { sx: 1.56, sy: 0.12, sz: 2.04 }); // belt line
    for (const px of [-0.72, 0.72]) place(r, g.unit, body, px, 1.3, 0.4, { sx: 0.1, sy: 0.72, sz: 0.12 }); // B pillars
    place(r, g.unit, body, 0, 1.7, 0.4, { sx: 1.6, sy: 0.1, sz: 2.05 }); // roof
    place(r, g.unit, body, 0, 0.98, 1.75, { sx: 1.46, sy: 0.38, sz: 0.9 }); // trunk
    for (const z of [-1.45, 1.45]) {
      for (const x of [-0.8, 0.8]) {
        place(r, g.sphere, body, x, 0.66, z, { sx: 0.48, sy: 0.6, sz: 1.05 }); // fender
        place(r, g.cyl, m.tire, x * 1.04, 0.38, z, { rz: Math.PI / 2, sx: 0.76, sy: 0.26, sz: 0.76 });
        place(r, g.cyl, m.chrome, x * 1.12, 0.38, z, { rz: Math.PI / 2, sx: 0.3, sy: 0.06, sz: 0.3 });
      }
    }
    for (const x of [-0.93, 0.93]) place(r, g.unit, m.iron, x, 0.36, 0, { sx: 0.24, sy: 0.06, sz: 1.9 }); // running boards
    for (const z of [-2.2, 2.25]) place(r, g.unit, m.chrome, 0, 0.5, z, { sx: 1.8, sy: 0.12, sz: 0.1 }); // bumpers
    for (const x of [-0.55, 0.55]) {
      place(r, g.sphere, m.headlight, x, 1.08, -2.08, { sx: 0.24, sy: 0.24, sz: 0.16, shadow: false });
      place(r, g.unit, m.taillight, x * 1.1, 0.9, 2.22, { sx: 0.12, sy: 0.16, sz: 0.06, shadow: false });
    }
  }

  private trashCan(r: THREE.Group): void {
    const { g, m } = this;
    place(r, g.cyl, m.can, 0, 0.43, 0, { sx: 0.6, sy: 0.86, sz: 0.6 });
    for (const y of [0.25, 0.62]) place(r, g.torus, m.can, 0, y, 0, { rx: Math.PI / 2, sx: 0.62, sy: 0.62, sz: 0.62 });
    place(r, g.cyl, m.can, 0.02, 0.9, 0, { sx: 0.68, sy: 0.06, sz: 0.68, rz: 0.08 });
    place(r, g.unit, m.can, 0.02, 0.95, 0, { sx: 0.18, sy: 0.05, sz: 0.05 });
  }

  private trashBags(r: THREE.Group): void {
    const { g, m } = this;
    place(r, g.sphere, m.bag, 0, 0.25, 0, { sx: 0.7, sy: 0.55, sz: 0.6 });
    place(r, g.sphere, m.bag, 0.4, 0.22, 0.3, { sx: 0.55, sy: 0.45, sz: 0.55 });
    place(r, g.sphere, m.bag, -0.3, 0.2, 0.4, { sx: 0.5, sy: 0.42, sz: 0.5 });
    place(r, g.unit, m.paper, 0.6, 0.01, -0.3, { sx: 0.3, sy: 0.01, sz: 0.22, ry: 0.5, shadow: false });
  }

  private dumpster(r: THREE.Group): void {
    const { g, m } = this;
    place(r, g.unit, m.dumpster, 0, 0.7, 0, { sx: 2.0, sy: 1.1, sz: 1.1 });
    place(r, g.unit, m.dumpster, 0, 1.3, -0.05, { sx: 2.06, sy: 0.08, sz: 1.2, rx: -0.12 });
    for (const x of [-0.8, 0.8]) place(r, g.cyl, m.tire, x, 0.1, 0.35, { rz: Math.PI / 2, sx: 0.2, sy: 0.1, sz: 0.2 });
    for (const x of [-0.8, 0.8]) place(r, g.cyl, m.tire, x, 0.1, -0.35, { rz: Math.PI / 2, sx: 0.2, sy: 0.1, sz: 0.2 });
  }

  private drum(r: THREE.Group, variant: number): void {
    const { g } = this;
    const mat = this.drumMats[variant % this.drumMats.length];
    place(r, g.cyl, mat, 0, 0.45, 0, { sx: 0.6, sy: 0.9, sz: 0.6 });
    for (const y of [0.3, 0.6]) place(r, g.torus, mat, 0, y, 0, { rx: Math.PI / 2, sx: 0.61, sy: 0.61, sz: 0.61 });
  }

  private crates(r: THREE.Group): void {
    const { g, m } = this;
    place(r, g.unit, m.crate, -0.55, 0.5, 0, { sx: 1, sy: 1, sz: 1 });
    place(r, g.unit, m.crate, 0.55, 0.5, 0.05, { sx: 1, sy: 1, sz: 1, ry: 0.08 });
    place(r, g.unit, m.crate, -0.2, 1.4, 0, { sx: 0.8, sy: 0.8, sz: 0.8, ry: -0.2 });
  }

  /** One loose wooden crate (a physics body). */
  private crate(r: THREE.Group): void {
    place(r, this.g.unit, this.m.crate, 0, 0.4, 0, { sx: 0.8, sy: 0.8, sz: 0.8 });
  }

  private barricade(r: THREE.Group): void {
    const { g, m } = this;
    place(r, g.unit, m.stripes, 0, 0.95, 0, { sx: 2.4, sy: 0.26, sz: 0.06 });
    place(r, g.unit, m.stripes, 0, 0.5, 0, { sx: 2.4, sy: 0.2, sz: 0.06 });
    for (const x of [-1.0, 1.0]) {
      for (const s of [-1, 1]) place(r, g.unit, m.wood, x, 0.5, s * 0.15, { sx: 0.07, sy: 1.1, sz: 0.07, rx: s * 0.28 });
    }
  }

  private hydrant(r: THREE.Group): void {
    const { g, m } = this;
    place(r, g.cyl, m.hydrant, 0, 0.06, 0, { sx: 0.36, sy: 0.12, sz: 0.36 });
    place(r, g.cyl, m.hydrant, 0, 0.35, 0, { sx: 0.25, sy: 0.55, sz: 0.25 });
    place(r, g.sphere, m.hydrant, 0, 0.62, 0, { sx: 0.27, sy: 0.22, sz: 0.27 });
    place(r, g.cyl, m.hydrant, 0, 0.42, 0, { rz: Math.PI / 2, sx: 0.12, sy: 0.42, sz: 0.12 });
    place(r, g.cyl, m.chrome, 0, 0.75, 0, { sx: 0.06, sy: 0.08, sz: 0.06 });
  }

  private bench(r: THREE.Group): void {
    const { g, m } = this;
    for (const z of [-0.1, 0.03, 0.16]) place(r, g.unit, m.wood, 0, 0.46, z, { sx: 1.7, sy: 0.05, sz: 0.11 });
    for (const y of [0.65, 0.82]) place(r, g.unit, m.wood, 0, y, 0.27, { sx: 1.7, sy: 0.1, sz: 0.04, rx: -0.15 });
    for (const x of [-0.75, 0.75]) {
      place(r, g.unit, m.iron, x, 0.23, 0.03, { sx: 0.06, sy: 0.46, sz: 0.4 });
      place(r, g.unit, m.iron, x, 0.66, 0.26, { sx: 0.05, sy: 0.45, sz: 0.05, rx: -0.15 });
    }
  }

  private mailbox(r: THREE.Group): void {
    const { g, m } = this;
    place(r, g.unit, m.mailbox, 0, 0.75, 0, { sx: 0.55, sy: 0.9, sz: 0.45 });
    place(r, g.cyl, m.mailbox, 0, 1.2, 0, { rz: Math.PI / 2, sx: 0.45, sy: 0.55, sz: 0.45 });
    place(r, g.unit, m.iron, 0, 1.0, -0.23, { sx: 0.3, sy: 0.04, sz: 0.02 });
    for (const x of [-0.2, 0.2]) place(r, g.unit, m.iron, x, 0.15, 0, { sx: 0.06, sy: 0.3, sz: 0.4 });
  }

  private newsStand(r: THREE.Group): void {
    const { g, m } = this;
    place(r, g.unit, m.dumpster, 0, 0.45, 0, { sx: 0.8, sy: 0.9, sz: 0.5 });
    place(r, g.unit, m.glass, 0, 0.95, 0.02, { sx: 0.8, sy: 0.06, sz: 0.55, rx: 0.25 });
    place(r, g.unit, m.herald, 0, 0.7, -0.26, { sx: 0.5, sy: 0.3, sz: 0.02 });
    // The stack under the glass: a few papers squared off, the top one turned a touch.
    for (let i = 0; i < 3; i++) {
      place(r, g.unit, i === 2 ? m.herald : m.paper, 0.02 * i - 0.02, 0.905 + i * 0.012, 0.02, { sx: 0.5, sy: 0.012, sz: 0.32, ry: i * 0.04, shadow: false });
    }
  }

  private phoneBooth(r: THREE.Group): void {
    const { g, m } = this;
    for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) place(r, g.unit, m.boothRed, x, 1.2, z, { sx: 0.1, sy: 2.4, sz: 0.1 });
    place(r, g.unit, m.boothRed, 0, 2.45, 0, { sx: 1.15, sy: 0.15, sz: 1.15 });
    place(r, g.unit, m.boothLight, 0, 2.3, 0, { sx: 0.9, sy: 0.12, sz: 0.9, shadow: false });
    place(r, g.unit, m.boothRed, 0, 0.05, 0, { sx: 1.1, sy: 0.1, sz: 1.1 });
    for (const [x, z, sx, sz] of [
      [0, 0.5, 0.9, 0.03],
      [0, -0.5, 0.9, 0.03],
      [0.5, 0, 0.03, 0.9],
    ]) {
      place(r, g.unit, m.boothGlass, x, 1.25, z, { sx, sy: 2.0, sz, shadow: false });
    }
    place(r, g.unit, m.boothRed, -0.5, 1.25, 0, { sx: 0.05, sy: 2.2, sz: 0.9 });
    place(r, g.unit, m.iron, -0.42, 1.4, 0, { sx: 0.1, sy: 0.35, sz: 0.25 }); // telephone
  }

  private clock(r: THREE.Group): void {
    const { g, m } = this;
    place(r, g.cylLow, m.clockMetal, 0, 0.3, 0, { sx: 0.4, sy: 0.6, sz: 0.4 });
    place(r, g.cylLow, m.clockMetal, 0, 2.0, 0, { sx: 0.16, sy: 3.4, sz: 0.16 });
    const face = new THREE.Mesh(this.g.cyl, [m.clockMetal, m.clockFace, m.clockFace]);
    face.position.set(0, 3.85, 0);
    face.rotation.set(Math.PI / 2, 0, 0);
    face.scale.set(0.9, 0.22, 0.9);
    face.castShadow = true;
    r.add(face);
    place(r, g.sphere, m.clockMetal, 0, 4.35, 0, { sx: 0.18, sy: 0.18, sz: 0.18 });
  }
}
