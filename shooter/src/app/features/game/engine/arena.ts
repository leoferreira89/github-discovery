import * as THREE from 'three';
import { Aabb, Vec2 } from './collision';
import { createBuildings } from './map/buildings';
import { place, ResourceBag } from './map/kit';
import { collisionBoxes, CURB, FRONT, HALF, LAMPS, mulberry32, PROPS, SPAWN_POINTS } from './map/layout';
import { Lamp, PropFactory } from './map/props';
import { Rain } from './map/rain';
import { asphaltTexture, sidewalkTexture } from './map/textures';

export interface Arena {
  group: THREE.Group;
  /** Collision boxes (buildings, lamps, props) used by movement, projectiles and line of sight. */
  boxes: Aabb[];
  /** Invisible proxy meshes (one per box) + the ground, used for raycasts (bullets, camera). */
  colliders: THREE.Object3D[];
  /** Enemy spawn points (spec 0003 M-7). */
  spawnPoints: readonly Vec2[];
  /** Per-frame ambience: rain follows `focus`, a lamp flickers. */
  update(dt: number, focus: THREE.Vector3): void;
  dispose(): void;
}

/** Plane lying on the ground whose UVs repeat every `tile` metres. */
function groundPlane(w: number, d: number, tile: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * d) / tile);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** Builds the rainy noir city intersection (spec 0003). */
export function createArena(scene: THREE.Scene): Arena {
  const bag = new ResourceBag();
  const group = new THREE.Group();
  const rnd = mulberry32(2024);

  // ---------------------------------------------------------------- sky, fog, light
  scene.background = new THREE.Color(0x070a12);
  scene.fog = new THREE.FogExp2(0x0a0f1a, 0.019);

  const hemi = new THREE.HemisphereLight(0x6a7ca8, 0x1e1812, 1.25);
  const moonLight = new THREE.DirectionalLight(0x9fb2ff, 1.25);
  moonLight.position.set(-30, 60, -40);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(2048, 2048);
  const sc = moonLight.shadow.camera;
  sc.left = sc.bottom = -HALF - 10;
  sc.right = sc.top = HALF + 10;
  sc.near = 1;
  sc.far = 160;
  moonLight.shadow.bias = -0.0006;
  moonLight.shadow.normalBias = 0.03;
  group.add(hemi, moonLight);

  const moon = new THREE.Mesh(
    bag.track(new THREE.SphereGeometry(3.6, 24, 16)),
    bag.track(new THREE.MeshBasicMaterial({ color: 0xc9d3e8, fog: false })),
  );
  moon.position.set(-70, 85, -150);
  group.add(moon);

  // ---------------------------------------------------------------- ground
  const asphalt = bag.track(asphaltTexture());
  const groundMat = bag.track(new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.38, metalness: 0.05 }));
  const ground = place(group, bag.track(groundPlane(140, 140, 8)), groundMat, 0, 0, 0, { shadow: false });
  ground.name = 'ground';

  const slab = bag.track(sidewalkTexture());
  const walkMat = bag.track(new THREE.MeshStandardMaterial({ map: slab, roughness: 0.85 }));
  const curbMat = bag.track(new THREE.MeshStandardMaterial({ color: 0x6c6d70, roughness: 0.8 }));
  const unit = bag.track(new THREE.BoxGeometry(1, 1, 1));
  const SIDEWALK_Y = 0.1;
  const len = HALF - CURB;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      // Along the x = ±CURB..FRONT strip (vertical street) and the z strip (horizontal street).
      place(group, bag.track(groundPlane(FRONT - CURB, len, 3)), walkMat, sx * (CURB + FRONT) / 2, SIDEWALK_Y, sz * (CURB + len / 2), {
        shadow: false,
      });
      place(group, bag.track(groundPlane(len, FRONT - CURB, 3)), walkMat, sx * (CURB + len / 2), SIDEWALK_Y + 0.002, sz * (CURB + FRONT) / 2, {
        shadow: false,
      });
      place(group, unit, curbMat, sx * CURB, SIDEWALK_Y / 2, sz * (CURB + len / 2), { sx: 0.25, sy: SIDEWALK_Y + 0.02, sz: len });
      place(group, unit, curbMat, sx * (CURB + len / 2), SIDEWALK_Y / 2, sz * CURB, { sx: len, sy: SIDEWALK_Y + 0.02, sz: 0.25 });
    }
    // Street-end sidewalks in front of the closing buildings.
    place(group, bag.track(groundPlane(FRONT * 2, 3, 3)), walkMat, 0, SIDEWALK_Y + 0.001, sx * (HALF - 1.5), { shadow: false });
    place(group, bag.track(groundPlane(3, FRONT * 2, 3)), walkMat, sx * (HALF - 1.5), SIDEWALK_Y + 0.001, 0, { shadow: false });
    place(group, unit, curbMat, 0, SIDEWALK_Y / 2, sx * (HALF - 3), { sx: CURB * 2, sy: SIDEWALK_Y + 0.02, sz: 0.25 });
    place(group, unit, curbMat, sx * (HALF - 3), SIDEWALK_Y / 2, 0, { sx: 0.25, sy: SIDEWALK_Y + 0.02, sz: CURB * 2 });
  }

  // Road markings (instanced): centre dashes + zebra crossings.
  const marks: THREE.Matrix4[] = [];
  const mark = (x: number, z: number, w: number, d: number) =>
    marks.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0.012, z), new THREE.Quaternion(), new THREE.Vector3(w, 1, d)));
  for (const s of [-1, 1]) {
    for (let t = FRONT + 1; t < HALF - 4; t += 4.5) {
      mark(0, s * t, 0.16, 2.2);
      mark(s * t, 0, 2.2, 0.16);
    }
    for (let t = -CURB + 0.8; t < CURB - 0.5; t += 1.2) {
      mark(t, s * 12.6, 0.55, 2.4);
      mark(s * 12.6, t, 2.4, 0.55);
    }
  }
  const markGeo = bag.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const markMat = bag.track(new THREE.MeshStandardMaterial({ color: 0xcfcab8, roughness: 0.6 }));
  const markMesh = new THREE.InstancedMesh(markGeo, markMat, marks.length);
  marks.forEach((m, i) => markMesh.setMatrixAt(i, m));
  markMesh.receiveShadow = true;
  group.add(markMesh);

  // Glossy puddles (instanced) on the road.
  const puddleGeo = bag.track(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2));
  const puddleMat = bag.track(new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.03, metalness: 0.3, transparent: true, opacity: 0.6 }));
  const puddles = new THREE.InstancedMesh(puddleGeo, puddleMat, 16);
  for (let i = 0; i < 16; i++) {
    const alongZ = i % 2 === 0;
    const a = (rnd() * 2 - 1) * (HALF - 6);
    const b = (rnd() * 2 - 1) * (CURB - 2);
    const x = alongZ ? b : a;
    const z = alongZ ? a : b;
    puddles.setMatrixAt(
      i,
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, 0.014, z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI),
        new THREE.Vector3(1 + rnd() * 1.8, 1, 0.6 + rnd() * 0.8),
      ),
    );
  }
  puddles.receiveShadow = true;
  group.add(puddles);

  // ---------------------------------------------------------------- buildings, lamps, props
  createBuildings(group, bag);
  const factory = new PropFactory(bag);
  const lamps: Lamp[] = LAMPS.map((l) => factory.lamp(group, l.x, l.z));
  for (const p of PROPS) factory.build(group, p);
  factory.hangingLamp(group, 0, 7, 0, [
    [FRONT, 9, FRONT],
    [-FRONT, 9, -FRONT],
  ]);

  // ---------------------------------------------------------------- collision + raycast proxies
  const boxes = collisionBoxes();
  const proxyMat = bag.track(new THREE.MeshBasicMaterial());
  const colliders: THREE.Object3D[] = [ground];
  for (const b of boxes) {
    const proxy = new THREE.Mesh(unit, proxyMat);
    proxy.visible = false; // raycasts still hit invisible meshes
    proxy.scale.set(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ);
    proxy.position.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    proxy.updateMatrixWorld();
    group.add(proxy);
    colliders.push(proxy);
  }

  const rain = new Rain();
  group.add(rain.mesh);

  scene.add(group);

  // Flickering lamp state.
  const flicker = lamps[6];
  const flickerMat = bag.track((flicker.lantern.material as THREE.MeshStandardMaterial).clone());
  flicker.lantern.material = flickerMat; // own material so only this lantern flickers
  let flickerTimer = 0;

  return {
    group,
    boxes,
    colliders,
    spawnPoints: SPAWN_POINTS,
    update: (dt, focus) => {
      rain.update(dt, focus);
      flickerTimer -= dt;
      if (flickerTimer <= 0) {
        const off = Math.random() < 0.35;
        flicker.light.intensity = off ? flicker.baseIntensity * 0.08 : flicker.baseIntensity;
        flickerMat.emissiveIntensity = off ? 0.2 : 2.6;
        flickerTimer = off ? 0.05 + Math.random() * 0.12 : 0.2 + Math.random() * 2.5;
      }
    },
    dispose: () => {
      scene.remove(group);
      rain.dispose();
      bag.dispose();
    },
  };
}
