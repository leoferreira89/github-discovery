import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { breathe } from './breathe.js';
import { preloadBakedTextures } from '../../src/app/features/game/engine/map/baked-textures';
import { buildDock } from '../../src/app/features/game/engine/map/dock/dock';
import { ResourceBag } from '../../src/app/features/game/engine/map/kit';
import { LightPool } from '../../src/app/features/game/engine/map/light-pool';
import { MOON, MOON_DIR } from '../../src/app/features/game/engine/map/moon-shadow';
import { chainLinkTexture } from '../../src/app/features/game/engine/map/textures';
import { setPropRenderer } from '../../src/app/features/game/engine/prop-loader';

/**
 * The trial's one scene, the same for every renderer: the game's own Dock Seven (buildDock, read-only), looked at from
 * the apron's start, with its baked KTX2 textures and Draco lorries, the light pool's six lamps, the hemisphere, the
 * moon with its 2048² map, the dock's fog, and a dozen of the game's men walking.
 *
 * Left out, on every side alike, because the node renderer can't run them: the materials' onBeforeCompile patches (the
 * height fog, the wet ground, the skin) and the raw ShaderMaterials (the beam, the sky, the halos, the streaks).
 */
const MEN = [
  ['thug_dockrat', 'walk'],
  ['police_patrolman', 'walk'],
  ['thug_bruiser', 'run'],
  ['ped_sailor_walker', 'walk'],
  ['ped_welder_walker', 'idle'],
  ['npc_hart', 'walk'],
];
const COUNT = 12;
const APRON = { x: 712, z: -8 };

/** A small night city for the wet ground's reflections (road.ts's own uses a ShaderMaterial): plain materials only. */
function cityEnvironment(renderer) {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0.05, 0.055, 0.075);
  const win = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffb35c).multiplyScalar(2.2),
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < 160; i++) {
    const a = i * 2.399;
    const r = 40 + ((i * 7) % 30);
    const m = new THREE.Mesh(win, mat);
    m.position.set(Math.cos(a) * r, 2 + ((i * 11) % 26), Math.sin(a) * r);
    m.scale.set(1.6, 2, 1);
    m.lookAt(0, m.position.y, 0);
    env.add(m);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0.02);
  pmrem.dispose();
  return rt.texture;
}

export async function buildScene(renderer, mark) {
  const scene = new THREE.Scene();
  const fog = new THREE.Color(0x2e2722).lerp(new THREE.Color(0x263c6a), 0.35);
  scene.background = fog.clone();
  scene.fog = new THREE.FogExp2(fog.getHex(), 0.024);

  setPropRenderer(renderer);
  await preloadBakedTextures(20000);
  mark('baked textures');
  const draco = new DRACOLoader().setDecoderPath('draco/');
  const ktx2 = new KTX2Loader().setTranscoderPath('basis/').detectSupport(renderer);
  const loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2);
  const road = async (file, srgb) => {
    const t = await ktx2.loadAsync(`textures/baked/${file}.ktx2`);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  const [map, roughnessMap, normalMap, ...gltfs] = await Promise.all([
    road('road_map', true),
    road('road_rough', false),
    road('road_normal', false),
    ...MEN.map(([name]) => loader.loadAsync(`models/${name}.glb`)),
  ]);
  ktx2.dispose();
  draco.dispose();
  mark('models');

  const envMap = cityEnvironment(renderer);
  mark('pmrem');
  const wetMat = new THREE.MeshStandardMaterial({
    map,
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    envMap,
    envMapIntensity: 0.9,
  });
  const dock = buildDock(new ResourceBag(), {
    envMap,
    chainLink: chainLinkTexture(),
    wetMat,
    shadowMinRadius: 1.5,
  });
  const raw = [];
  dock.group.traverse((o) => {
    // The beam's raw GLSL, which the node renderer can't take; and the searchlight's shadow, to keep to one map.
    if (o.material?.isShaderMaterial) raw.push(o);
    if (o.isSpotLight) o.castShadow = false;
  });
  for (const o of raw) o.removeFromParent();
  dock.setDawn(0.35);
  dock.setFog(0.2);
  scene.add(dock.group);
  // The lorries come in on their own; wait for both, so every run has the same draws.
  for (const from = performance.now(); performance.now() - from < 10000;) {
    // A slot holds its unseen box, and the model once it is in.
    let waiting = false;
    dock.group.traverse(
      (o) => (waiting ||= o.name.startsWith('dock-truck-') && o.children.length < 2),
    );
    if (!waiting) break;
    await breathe();
  }
  mark('dock');

  scene.add(new THREE.HemisphereLight(0x6a7ca8, 0x1e1812, 1.2));
  const moon = new THREE.DirectionalLight(0x9fb2ff, 1.05);
  moon.castShadow = true;
  moon.shadow.mapSize.set(MOON.map, MOON.map);
  Object.assign(moon.shadow.camera, {
    left: -MOON.half,
    bottom: -MOON.half,
    right: MOON.half,
    top: MOON.half,
    near: 1,
    far: 320,
  });
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.03;
  moon.target.position.set(APRON.x + 11, 0, 0);
  moon.position.copy(MOON_DIR).multiplyScalar(MOON.distance).add(moon.target.position);
  scene.add(moon, moon.target);

  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 250);
  camera.position.set(APRON.x - 4, 2.4, APRON.z);
  camera.lookAt(APRON.x + 10, 1.6, APRON.z + 3);
  camera.updateMatrixWorld();

  scene.updateMatrixWorld(true);
  const pool = new LightPool([dock.searchlight.light, ...dock.lamps.map((l) => l.light)], 6);
  scene.add(pool.group);

  const mixers = [];
  for (let i = 0; i < COUNT; i++) {
    const gltf = gltfs[i % MEN.length];
    const man = cloneSkinned(gltf.scene);
    man.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false; // the same draws in every variant and frame
      o.material = o.material.clone(); // his own, as in the game
    });
    man.position.set(
      APRON.x + 2.5 + (i % 4) * 2.6,
      0,
      APRON.z - 1.5 + Math.floor(i / 4) * 2.4 + (i % 2) * 0.7,
    );
    man.rotation.y = i * 0.9;
    scene.add(man);
    const mixer = new THREE.AnimationMixer(man);
    const clip = gltf.animations.find((a) => a.name === MEN[i % MEN.length][1]);
    mixer.clipAction(clip).play();
    mixer.setTime(i * 0.37);
    mixers.push(mixer);
  }
  mark('scene');

  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  /** The game's side of a frame, the same work whoever draws it. */
  const update = (dt) => {
    for (const m of mixers) m.update(dt);
    dock.update(dt, camera);
    pool.update(dt, camera.position, frustum);
  };
  return { scene, camera, update, dock };
}

/** Every material in the scene, once. */
export function materialsOf(scene) {
  const all = new Set();
  scene.traverse((o) => {
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : [])
      all.add(m);
  });
  return [...all];
}
