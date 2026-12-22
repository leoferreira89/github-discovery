import * as THREE from 'three';
import { BEAM_GLSL, BEAM_UNIFORMS } from '../beam-mist';
import { softLayer } from '../../soft-layer';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isHighlightTagged } from '../../interact-highlight';
import type { ResourceBag } from '../kit';
import { bakeMerged, mergeStatic } from '../static-batch';
import { buildBoat } from './dock-boat';
import { dressDock, spool, tyreStack } from './dock-dress';
import { DockCull } from './dock-cull';
import { DockKit } from './dock-kit';
import { DOCK_GATES, DOCK_LAMPS, DOCK_ZONES, DOCK_SOLIDS, dx, SEARCHLIGHT, searchlightAt, type DockLamp, type DockSolid } from './dock-layout';
import { buildShell, roofY } from './dock-shell';
import { loadTrucks, truckSlot, type TruckSlot } from './dock-trucks';
import {
  bench,
  C,
  containerBlock,
  crateStack,
  drumCluster,
  foot,
  forklift,
  frostCrate,
  gantry,
  hut,
  mast,
  net,
  palletStack,
  rack,
  twelveCrates,
} from './dock-yard';

/**
 * Dock Seven's scenery (spec 0043), built from dock-layout's data: the harbour an hour before dawn, the rain just
 * stopped. Wet concrete and pools of sodium light with darkness between them, steel boxes stacked in lanes, a gantry
 * crane over the apron and the searchlight sweeping it, Warehouse Seven, the pier and the MARIGOLD alongside, mist on
 * the water. Everything is procedural: shared materials and unit geometries (coloured per vertex), plain unnamed meshes
 * for the static batcher, and in `keep` all that moves, glows additively or is looked up.
 *
 * Real lights: one non-shadow PointLight per lamp, and the searchlight's spot (its shadow drawn only near it) and bounce. Per frame: the searchlight, the water's
 * ripples, the mist, one lamp's flicker, the crane's beacon and hook, three gulls; no allocations.
 * The scenery is batched in 20 m slabs along the strip, and a slab wholly past the fog is hidden (dock-cull.ts).
 */

export interface DockLampBuilt {
  light: THREE.PointLight;
  base: number;
  glass: THREE.Mesh;
  pool?: THREE.Object3D;
  hitCentre: THREE.Vector3;
  hitSize: THREE.Vector3;
}

export interface Dock {
  group: THREE.Group;
  lamps: DockLampBuilt[];
  ground: THREE.Mesh[];
  /** The open water's meshes (for the lamps' streaks on it, spec 0056 W1). */
  water: THREE.Mesh[];
  keep: THREE.Object3D[];
  /** Where its pool is, whether it is lit; its bounce light (pooled), and its spot (the one light here with a shadow). */
  searchlight: { x: number; z: number; on: boolean; light: THREE.PointLight; spot: THREE.SpotLight };
  setGate(i: number, shut: number): void;
  setBoat(sailed: number): void;
  /** The searchlight's beam, in the soft layer: whoever stops the dock's clock hides it. */
  beam: THREE.Mesh;
  /** The top of the boat's funnel now (world): what smokes is particles.ts's. */
  funnel: THREE.Vector3;
  setDawn(k: number): void;
  /** 0 .. 1: how dense the fog is (height-fog.ts): the lamps' halos and the mist banks with it. */
  setFog(k: number): void;
  /** The dock's clock; with the camera, its slabs past the fog are hidden (without, all are shown). */
  update(dt: number, camera?: THREE.Camera | null): void;
}

const SODIUM = 0xffb469;
const INDUSTRIAL = 0xe2ecd0;
/** The pole lamp that flickers (its own glass material). */
const FLICKER = 2;
/** Materials the mist banks share, round robin. */
const MIST_MATS = 3;
/** The searchlight: its spot (candela), the bounce off its pool, how near the eye must be for its shadow to be drawn. */
const SL_SPOT = 520;
const SL_BOUNCE = 6;
const SL_SHADOW_NEAR = 60;
/** The layer of the searchlight's shadow stand-ins (only its shadow camera draws it). */
export const SL_CASTERS = 7;
/** The props under the searchlight's sweep that its shadow stands in for, and how far inside them the stand-in is. */
const SL_CASTER_KINDS = new Set<DockSolid['kind']>(['crates', 'pallets', 'drums', 'containers', 'tyres', 'spool', 'forklift']);
const SL_INSET = 0.06;
/** The lorries' cabs, in the layout's order: the gate road's and the car park's first to the east, the last west. */
const TRUCK_CAB_EAST = [true, true, false];
const EDGES = DOCK_ZONES.slice(1).map((z) => z.x0);

export function buildDock(
  bag: ResourceBag,
  opts: { envMap: THREE.Texture | null; chainLink: THREE.Texture; wetMat: THREE.Material; /** As the street's: smaller things cast no shadow. */ shadowMinRadius?: number },
): Dock {
  const kit = new DockKit(bag, opts.envMap, opts.chainLink);
  const group = new THREE.Group();
  const keep: THREE.Object3D[] = [];

  const shell = buildShell(kit, group, opts.wetMat);
  keep.push(...shell.ground, ...shell.water, shell.puddles, shell.shore, ...shell.gates.map((g) => g.leaf));

  // The warehouse's two doors are steel (the user, 2026-12-20: the dock's men shot him through the shut one): for
  // bullets, the camera and the blood, an invisible box slides with each leaf, and one fills the wall over the door. The
  // chain-link leaves let shots and eyes through, as chain-link does. (Sight and hearing: the chapter's boxes.)
  const proxyMat = bag.track(new THREE.MeshBasicMaterial());
  const proxy = (x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh => {
    const m = new THREE.Mesh(kit.unit, proxyMat);
    m.visible = false; // raycasts still hit invisible meshes
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.updateMatrixWorld();
    group.add(m);
    return m;
  };
  const doorProxies = DOCK_GATES.map((g, i) => (g.kind === 'door' ? proxy(shell.gates[i].leaf.position.x, g.height / 2, shell.gates[i].shut, 0.3, g.height, g.z1 - g.z0 + 0.2) : null));
  const lintels = DOCK_GATES.filter((g) => g.kind === 'door').map((g) => proxy(g.x + 0.3, (g.height + 8) / 2, (g.z0 + g.z1) / 2, 0.6, 8 - g.height, g.z1 - g.z0));
  const ground = [...shell.ground, ...doorProxies.filter((p): p is THREE.Mesh => !!p), ...lintels];
  keep.push(...ground);

  // ---------------------------------------------------------------- the solids, dressed
  const legs: ReturnType<typeof foot>[] = [];
  let mastHead: THREE.Group | null = null;
  const trucks: TruckSlot[] = [];
  for (const s of DOCK_SOLIDS) {
    const f = foot(s);
    switch (s.kind) {
      case 'containers':
        containerBlock(kit, group, f, { zMin: s.z0 <= -10.99 });
        break;
      case 'crates':
        if (s.tag === 'frostCrate') frostCrate(kit, group, f);
        else crateStack(kit, group, f);
        break;
      case 'pallets':
        if (s.tag === 'twelve') twelveCrates(kit, group, f);
        else if (s.x0 >= 180) fishBoxes(kit, group, f);
        else palletStack(kit, group, f);
        break;
      case 'drums':
        drumCluster(kit, group, f);
        break;
      case 'truck':
        trucks.push(truckSlot(kit, group, s.tag === 'tilt' ? 'tilt' : 'stake', f, TRUCK_CAB_EAST[trucks.length] ?? true, proxyMat));
        break;
      case 'forklift':
        forklift(kit, group, f);
        break;
      case 'hut':
        hut(kit, group, f);
        break;
      case 'bench':
        bench(kit, group, f);
        break;
      case 'spool':
        spool(kit, group, f);
        break;
      case 'tyres':
        tyreStack(kit, group, f);
        break;
      case 'rack':
        rack(kit, group, f);
        break;
      case 'craneLeg':
        legs.push(f);
        break;
      case 'tower':
        mastHead = mast(kit, group, f, SEARCHLIGHT.head).head;
        break;
      // wall, quay, fence, shed: the shell; hull: the boat; car: the chapter's own model; edge: open water.
      default:
        break;
    }
  }
  keep.push(...trucks.map((t) => t.group));
  dressDock(kit, group);
  const crane = legs.length ? gantry(kit, group, legs) : null;
  if (crane) keep.push(crane.beacon, crane.hook);

  // ---------------------------------------------------------------- the boat
  const boat = buildBoat(kit);
  group.add(boat.group, boat.lines, boat.gangway);
  keep.push(boat.group, boat.lines, boat.gangway);

  // ---------------------------------------------------------------- lamps
  const sodiumGlass = bag.track(new THREE.MeshStandardMaterial({ color: 0xffd59a, emissive: 0xffc070, emissiveIntensity: 2.6, roughness: 0.3 }));
  const industrialGlass = bag.track(new THREE.MeshStandardMaterial({ color: 0xeef4e0, emissive: 0xe4f0c8, emissiveIntensity: 2.2, roughness: 0.3 }));
  const flickerGlass = bag.track(sodiumGlass.clone());
  const poolMat = bag.track(
    new THREE.MeshBasicMaterial({ map: kit.t.glow, vertexColors: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const lamps = DOCK_LAMPS.map((l, i) => buildLamp(kit, group, l, i === FLICKER ? flickerGlass : l.kind === 'pole' ? sodiumGlass : industrialGlass, poolMat));
  for (const l of lamps) keep.push(l.glass, ...(l.pool ? [l.pool] : []));

  // ---------------------------------------------------------------- halos: the fog lit round each lamp
  // One draw for all of them (points, a soft glow each), each its lamp's colour, black (nothing, added) once it is out.
  group.updateWorldMatrix(true, true);
  const haloPos = new Float32Array(lamps.length * 3);
  const haloCol = new Float32Array(lamps.length * 3);
  const haloTint = lamps.map((l) => l.light.color.clone());
  lamps.forEach((l, i) => {
    const at = l.light.getWorldPosition(new THREE.Vector3());
    haloPos.set([at.x, at.y + 0.1, at.z], i * 3);
  });
  const haloGeo = bag.track(new THREE.BufferGeometry());
  haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPos, 3));
  const haloColours = new THREE.BufferAttribute(haloCol, 3);
  haloGeo.setAttribute('color', haloColours);
  const haloMat = bag.track(
    new THREE.PointsMaterial({ map: kit.t.glow, size: 4.2, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const halos = new THREE.Points(haloGeo, haloMat);
  halos.frustumCulled = false;
  halos.renderOrder = 1001; // over the sky
  halos.userData['noBatch'] = true;
  group.add(halos);
  keep.push(halos);
  const haloLit = lamps.map(() => -1);

  // ---------------------------------------------------------------- the searchlight: beam, pool, light
  const beamMat = bag.track(beamMaterial());
  const beamGeo = bag.track(new THREE.CylinderGeometry(1, 0.1, 1, 24, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5));
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(SEARCHLIGHT.head.x, SEARCHLIGHT.head.y, SEARCHLIGHT.head.z);
  beam.frustumCulled = false;
  beam.renderOrder = 2;
  // Drawn after the scene, so it fades into what it meets (soft-layer.ts); shown only while the dock's clock runs.
  beam.visible = false;
  softLayer.add(beam);
  bag.track({ dispose: () => softLayer.remove(beam) });
  // Its pool: a wide soft disc and a fainter core, baked into one mesh (one draw; additive, so their order is no matter).
  // The spot does the lighting now: the discs are the glow of the wet ground and the low mist, faint enough that a
  // crate's shadow reads through them.
  const R = SEARCHLIGHT.radius;
  const discs = (
    [
      [0xdfe9ff, 0.45, 2.7, 0],
      [0xeef4ff, 0.12, 1.7, 0.004],
    ] as const
  ).map(([colour, k, size, y]) => {
    const disc = new THREE.Mesh(kit.geo('disc', colour, k), poolMat);
    disc.rotation.x = -Math.PI / 2;
    disc.scale.set(R * size, R * size, 1);
    disc.position.y = y;
    disc.updateMatrix();
    return { mesh: disc, matrix: disc.matrix };
  });
  const slPool = new THREE.Mesh(bag.track(bakeMerged(discs) ?? new THREE.BufferGeometry()), poolMat);
  group.add(slPool);
  // What the pool throws back up: a dim point light low over it (the light pool stands it in, as the lamps).
  const slLight = new THREE.PointLight(0xdfe9ff, SL_BOUNCE, 9, 1.6);
  slLight.castShadow = false;
  group.add(slLight);
  // The searchlight itself (2026-12-20, the user: "not casting any shadows when passing by props"): a spot from the
  // mast's head on the pool, its shadow a 512² map in a frustum just round the pool. It is always in the scene, so no
  // shader ever changes for it, and its cut-off leaves every pixel off the dock out of it. Its map is drawn only while
  // it is on and the eye is within SL_SHADOW_NEAR of the pool (past that the fog has it all), once a frame as it sweeps.
  const slSpot = new THREE.SpotLight(0xdfe9ff, SL_SPOT, 45, 0.3, 0.4, 1.2);
  slSpot.position.set(SEARCHLIGHT.head.x, SEARCHLIGHT.head.y - 0.4, SEARCHLIGHT.head.z + 0.5);
  slSpot.castShadow = true;
  slSpot.shadow.mapSize.set(512, 512);
  slSpot.shadow.bias = -0.0006;
  slSpot.shadow.normalBias = 0.03;
  slSpot.shadow.camera.near = 8;
  slSpot.shadow.autoUpdate = false;
  slSpot.name = 'dock-searchlight';
  // What it throws a shadow of: the apron's props are in batches that cast none (the moon's map stays cheap), so its
  // shadow camera alone sees stand-ins, one merged mesh of their solids a little inside them, on a layer of their own
  // (no camera, ray or other light's map has it). Men, the crane and the mast cast as they always do.
  slSpot.shadow.camera.layers.enable(SL_CASTERS);
  const casters = searchlightCasters(bag);
  if (casters) group.add(casters);
  group.add(slSpot, slSpot.target);
  const searchlight = { x: SEARCHLIGHT.centre.x, z: SEARCHLIGHT.centre.z, on: true, light: slLight, spot: slSpot };
  keep.push(beam, slPool, ...(mastHead ? [mastHead] : []), ...(casters ? [casters] : []));

  // ---------------------------------------------------------------- mist
  const mistMat = bag.track(new THREE.SpriteMaterial({ map: kit.t.mist, color: 0x6f7c8c, transparent: true, opacity: 0.2, depthWrite: false }));
  const mist = new THREE.Group();
  const mistBase: { x: number; amp: number; speed: number; phase: number }[] = [];
  const mistMats: THREE.SpriteMaterial[] = [];
  const mistNear = [Infinity, Infinity, Infinity];
  let mistOpacity = 0.13;
  // Eleven banks (one draw each; the halos below took the twelfth's place in the draw budget).
  for (let i = 0; i < 11; i++) {
    const x = dx(-10 + i * 20.7 + kit.range(-4, 4));
    const inShed = x > dx(148) && x < dx(182);
    const z = inShed ? kit.range(14, 26) : kit.range(-7, 24);
    // Three materials, turned three ways so neighbours never look alike; a material's banks are 60 m apart, so the
    // eye is only ever in one of them and it can fade as he walks in. On the ground, not sunk into it (no hard line).
    if (i < MIST_MATS) {
      const mat = i === 0 ? mistMat : bag.track(mistMat.clone());
      mat.rotation = [0.12, Math.PI - 0.2, -0.3][i];
      mistMats.push(mat);
    }
    const sp = new THREE.Sprite(mistMats[i % MIST_MATS]);
    const h = kit.range(2.6, 3.8);
    sp.position.set(x, h * 0.42, z);
    sp.scale.set(kit.range(13, 19), h, 1);
    mist.add(sp);
    mistBase.push({ x, amp: kit.range(3, 7), speed: kit.range(0.02, 0.05), phase: kit.range(0, 6) });
  }
  group.add(mist);
  keep.push(mist);

  // ---------------------------------------------------------------- gulls, wheeling over the apron
  const gullGeo = bag.track(gullGeometry());
  const gulls: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.Mesh(gullGeo, kit.m.far);
    g.frustumCulled = false;
    group.add(g);
    gulls.push(g);
  }
  keep.push(...gulls);

  // ---------------------------------------------------------------- batching inside what moves as one
  // The gate leaves, the hook, the lamp head, the boat's lines and gangway and the props the highlight tags each move
  // (or hide, or light up) as a whole: their own parts are merged here, under them, so each is a few draws. The slabs'
  // batching (below) leaves them be.
  const wholes: THREE.Object3D[] = [
    ...shell.gates.map((g) => g.leaf),
    ...(crane ? [crane.hook] : []),
    ...(mastHead ? [mastHead] : []),
    boat.lines,
    boat.gangway,
  ];
  group.traverse((o) => {
    if (o !== group && isHighlightTagged(o)) wholes.push(o);
  });
  for (const o of wholes) mergeStatic(o, { bag });

  // ---------------------------------------------------------------- per frame
  let time = 0;
  let flickerTimer = 1.5;
  let cull: DockCull | null = null;
  const mistHalf = new THREE.Vector3();
  const boatBox = new THREE.Box3().setFromObject(boat.group).expandByScalar(1);
  const boatCentre = boatBox.getCenter(new THREE.Vector3());
  const boatHalf = boatBox.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const boatAt = new THREE.Vector3();
  let shown = true;
  const pool = { x: 0, z: 0 };
  const flicker = lamps[FLICKER];
  const flickerRnd = kit.rnd;
  const beamOpacity = 0.11;
  const update = (dt: number, camera?: THREE.Camera | null): void => {
    time += dt;
    cull?.update(camera);
    // The searchlight.
    searchlightAt(time, pool);
    searchlight.x = pool.x;
    searchlight.z = pool.z;
    if (searchlight.on !== shown) {
      shown = searchlight.on;
      slPool.visible = shown;
      slLight.intensity = shown ? SL_BOUNCE : 0;
      slSpot.intensity = shown ? SL_SPOT : 0;
    }
    beam.visible = shown;
    if (shown) {
      slLight.position.set(pool.x, 1.6, pool.z);
      slPool.position.set(pool.x, 0.03, pool.z);
      mastHead?.lookAt(pool.x, 0, pool.z);
      beam.lookAt(pool.x, 0, pool.z);
      const L = Math.hypot(pool.x - SEARCHLIGHT.head.x, SEARCHLIGHT.head.y, pool.z - SEARCHLIGHT.head.z);
      beam.scale.set(R, R, L);
      // The spot's cone a little wider than the pool, so its soft edge falls where the pool's glow fades.
      slSpot.target.position.set(pool.x, 0, pool.z);
      slSpot.target.updateMatrixWorld();
      slSpot.angle = Math.atan((R * 1.3) / L);
      if (camera && Math.hypot(camera.position.x - pool.x, camera.position.z - pool.z) < SL_SHADOW_NEAR) slSpot.shadow.needsUpdate = true;
    }
    // (The water's ripples flow in its own shader now: wetness.ts, spec 0056 W2.)
    // Each lamp's halo as bright as its light (out when it is shot, dim when it flickers).
    if (haloMat.opacity > 0) {
      let dirty = false;
      for (let i = 0; i < lamps.length; i++) {
        const k = Math.min(1, lamps[i].light.intensity / (lamps[i].base || 1));
        if (Math.abs(k - haloLit[i]) < 0.02) continue;
        haloLit[i] = k;
        const c = haloTint[i];
        haloCol[i * 3] = c.r * k;
        haloCol[i * 3 + 1] = c.g * k;
        haloCol[i * 3 + 2] = c.b * k;
        dirty = true;
      }
      if (dirty) haloColours.needsUpdate = true;
    }
    mistNear.fill(Infinity);
    // Mist drifting (each bank, being one draw, left out once it is past the fog like a slab); thinning as the eye
    // walks into it, so it never shows as a card.
    for (let i = 0; i < mistBase.length; i++) {
      const b = mistBase[i];
      const sp = mist.children[i];
      sp.position.x = b.x + Math.sin(time * b.speed + b.phase) * b.amp;
      if (camera) mistNear[i % MIST_MATS] = Math.min(mistNear[i % MIST_MATS], Math.hypot(sp.position.x - camera.position.x, sp.position.z - camera.position.z));
      if (cull) sp.visible = cull.shows(sp.position, mistHalf.set(sp.scale.x / 2, sp.scale.y / 2, sp.scale.x / 2), sp.visible);
    }
    if (camera) for (let m = 0; m < MIST_MATS; m++) mistMats[m].opacity = mistOpacity * THREE.MathUtils.smoothstep(mistNear[m], 2, 9);
    // The boat, as a slab of her own that sails: out of the fog's reach past the pier's end, and as she goes.
    if (cull) {
      boatAt.copy(boatCentre).setX(boatCentre.x + boat.group.position.x);
      boat.group.visible = cull.shows(boatAt, boatHalf, boat.group.visible);
    }
    // One lamp on the car park's quay side flickers (not once it is shot: its glass is no longer ours).
    flickerTimer -= dt;
    if (flickerTimer <= 0 && flicker.glass.material === flickerGlass) {
      const off = flickerRnd() < 0.3;
      flicker.light.intensity = off ? flicker.base * 0.1 : flicker.base;
      flickerGlass.emissiveIntensity = off ? 0.25 : 2.6;
      flickerTimer = off ? 0.05 + flickerRnd() * 0.12 : 0.3 + flickerRnd() * 2.6;
    }
    if (crane) {
      crane.beacon.visible = time % 1.8 < 1.0;
      crane.hook.rotation.z = Math.sin(time * 0.55) * 0.012;
      crane.hook.rotation.x = Math.sin(time * 0.37 + 1) * 0.008;
    }
    for (let i = 0; i < gulls.length; i++) {
      const a = time * (0.16 + i * 0.03) + i * 2.1;
      const g = gulls[i];
      g.position.set(dx(128) + Math.cos(a) * (18 + i * 6), 17 + i * 2.5 + Math.sin(time * 0.3 + i) * 1.5, 6 + Math.sin(a) * (14 + i * 4));
      g.rotation.set(0, -a, Math.sin(a) * 0.25);
      g.scale.y = 0.6 + Math.sin(time * (5 + i)) * 0.4;
    }
  };
  update(0);

  // ---------------------------------------------------------------- dawn
  const night = {
    water: new THREE.Color(0x060b12),
    mist: new THREE.Color(0x6f7c8c),
    far: new THREE.Color(0x030304),
  };
  // The blue hour: the water holding the sky's cobalt, the mist blue, the far shore a dark blue cut-out.
  const grey = {
    water: new THREE.Color(0x10264c),
    mist: new THREE.Color(0x7088bc),
    far: new THREE.Color(0x0a1430),
  };
  const shoreMat = shell.shore.material as THREE.PointsMaterial;
  let fogK = 0;
  let dawnT = 0;
  const setFog = (k: number): void => {
    fogK = k;
    mistOpacity = (0.13 + 0.07 * dawnT) * (1 + 0.25 * fogK);
    haloMat.opacity = 0.34 * k;
    halos.visible = k > 0;
  };
  const setDawn = (k: number): void => {
    const t = Math.max(0, Math.min(1, k));
    shell.waterMat.color.lerpColors(night.water, grey.water, t);
    mistMat.color.lerpColors(night.mist, grey.mist, t);
    for (const m of mistMats) if (m !== mistMat) m.color.copy(mistMat.color);
    dawnT = t;
    mistOpacity = (0.13 + 0.07 * t) * (1 + 0.25 * fogK);
    kit.m.far.color.lerpColors(night.far, grey.far, t);
    shoreMat.opacity = 1 - 0.65 * t;
    beamMat.uniforms['uOpacity'].value = beamOpacity * (1 - 0.55 * t);
  };

  const setGate = (i: number, shut: number): void => {
    const g = shell.gates[i];
    if (!g) return;
    const s = Math.max(0, Math.min(1, shut));
    g.leaf.position.z = g.open + (g.shut - g.open) * s;
    const p = doorProxies[i];
    if (p) {
      p.position.z = g.leaf.position.z;
      p.updateMatrixWorld();
    }
  };
  // As they stand when the chapter opens: every gate ahead open.
  for (let i = 0; i < DOCK_GATES.length; i++) setGate(i, 0);

  const funnel = boat.funnel.clone();
  const setBoat = (sailed: number): void => {
    boat.group.position.x = sailed;
    funnel.set(boat.funnel.x + sailed, boat.funnel.y, boat.funnel.z);
    shell.foam.hullX.value = sailed; // her waterline's foam goes with her
    const moored = sailed <= 0;
    boat.lines.visible = moored;
    boat.gangway.visible = moored;
  };

  // ---------------------------------------------------------------- far culling
  // Last, once everything is in place. The boat sails, the beam and its pool sweep the apron, the mist drifts (each
  // bank is culled on its own, above), the gulls wheel: they stay out of the slabs. A gate's slab covers its leaf shut
  // as well as open.
  cull = new DockCull(group, {
    edges: EDGES,
    never: new Set<THREE.Object3D>([boat.group, beam, slPool, mist, ...gulls]),
    keep: new Set(keep),
    shadowMinRadius: opts.shadowMinRadius ?? 0,
    bag,
  });
  for (let i = 0; i < shell.gates.length; i++) {
    setGate(i, 1);
    cull.cover(shell.gates[i].leaf);
    setGate(i, 0);
  }
  // The street's batching leaves the slabs be: they are batched already, and hide as a whole.
  keep.push(...cull.groups);
  void loadTrucks(kit, trucks);

  return { group, lamps, ground, water: shell.water, keep, searchlight, setGate, setBoat, beam, funnel, setDawn, setFog, update };
}

// ---------------------------------------------------------------- lamps

/**
 * Where a lamp is fixed: the nearest solid to its glass, the closest point on it, and the way out from it. A pole
 * stands inside a low or thin solid (the fence line, the quay, the pier's edge) or against a wall's face; a wall lamp
 * is bolted to the face; a hanging lamp hangs from the roof.
 */
function mountFor(l: DockLamp): { solid: DockSolid; cx: number; cz: number; nx: number; nz: number } {
  let best: { solid: DockSolid; cx: number; cz: number; d: number } | null = null;
  for (const s of DOCK_SOLIDS) {
    if (s.kind === 'car') continue;
    const cx = Math.max(dx(s.x0), Math.min(dx(s.x1), l.x));
    const cz = Math.max(s.z0, Math.min(s.z1, l.z));
    const d = Math.hypot(l.x - cx, l.z - cz);
    if (!best || d < best.d) best = { solid: s, cx, cz, d };
  }
  if (!best) throw new Error('Dock lamp with nothing to stand on');
  const ox = l.x - best.cx;
  const oz = l.z - best.cz;
  const n = Math.abs(ox) >= Math.abs(oz) ? { nx: Math.sign(ox) || 1, nz: 0 } : { nx: 0, nz: Math.sign(oz) || 1 };
  return { solid: best.solid, cx: best.cx, cz: best.cz, ...n };
}

function buildLamp(kit: DockKit, group: THREE.Group, l: DockLamp, glassMat: THREE.MeshStandardMaterial, poolMat: THREE.Material): DockLampBuilt {
  const root = new THREE.Group();
  group.add(root);
  const enamel = 0x1f2a22;
  let glass: THREE.Mesh;
  let base: number;
  let hitSize = new THREE.Vector3(0.55, 0.5, 0.55);
  const glassGeo = kit.geo('ball', 0xffffff);
  if (l.kind === 'hang') {
    root.position.set(l.x, 0, l.z);
    const top = roofY(l.z) - 0.05;
    kit.add(root, 'metal', 'cyl6', 0x111111, 0, (l.y + 0.3 + top) / 2, 0, 0.02, top - l.y - 0.3, 0.02, { shadow: false });
    kit.add(root, 'paint', 'cone', enamel, 0, l.y + 0.2, 0, 1.0, 0.32, 1.0, { shadow: false });
    kit.add(root, 'paint', 'disc', 0xd8d4c4, 0, l.y + 0.05, 0, 0.95, 0.95, 1, { rx: Math.PI / 2, shadow: false });
    kit.add(root, 'metal', 'cyl6', 0x111111, 0, l.y + 0.4, 0, 0.1, 0.14, 0.1, { shadow: false });
    glass = kit.mesh(root, glassGeo, glassMat, 0, l.y, 0, 0.2, 0.22, 0.2, { shadow: false });
    base = 42;
  } else {
    const m = mountFor(l);
    const onFace = m.solid.kind === 'wall' || m.solid.kind === 'shed' || m.solid.kind === 'containers';
    if (l.kind === 'wall' || onFace) {
      root.position.set(m.cx + m.nx * 0.02, 0, m.cz + m.nz * 0.02);
    } else {
      // Inside the solid: by its depth along the normal (at most 0.25 m), the fence line itself if it is thin.
      const half = m.nx !== 0 ? (m.solid.x1 - m.solid.x0) / 2 : (m.solid.z1 - m.solid.z0) / 2;
      const inset = Math.min(0.25, half);
      root.position.set(m.cx - m.nx * inset, 0, m.cz - m.nz * inset);
    }
    if (l.kind === 'pole' && onFace) root.position.set(m.cx + m.nx * 0.12, 0, m.cz + m.nz * 0.12);
    const ox = l.x - root.position.x;
    const oz = l.z - root.position.z;
    const d = Math.hypot(ox, oz);
    root.rotation.y = Math.atan2(-oz, ox);
    if (l.kind === 'pole') {
      // Post, goose-neck, arm, an enamel shade over the glass.
      const H = l.y - 0.05;
      kit.add(root, 'metal', 'cyl6', enamel, 0, 0.35, 0, 0.34, 0.7, 0.34);
      kit.add(root, 'metal', 'cyl', enamel, 0, H / 2, 0, 0.15, H, 0.15);
      kit.add(root, 'metal', 'ring', enamel, 0, 1.0, 0, 0.24, 0.24, 0.3, { rx: Math.PI / 2, shadow: false });
      kit.add(root, 'metal', 'bend', enamel, 0, H, 0, 1, 1, 1, { shadow: false });
      const armFrom = 0.35;
      if (d > armFrom + 0.02) kit.add(root, 'metal', 'rod', enamel, (armFrom + d) / 2, H + 0.35, 0, 0.08, 0.08, d - armFrom, { ry: Math.PI / 2, shadow: false });
      kit.add(root, 'metal', 'cyl6', enamel, d, l.y + 0.27, 0, 0.05, 0.12, 0.05, { shadow: false });
      kit.add(root, 'paint', 'cone', enamel, d, l.y + 0.14, 0, 0.66, 0.2, 0.66, { shadow: false });
      kit.add(root, 'paint', 'disc', 0xd8d4c4, d, l.y + 0.045, 0, 0.6, 0.6, 1, { rx: Math.PI / 2, shadow: false });
      glass = kit.mesh(root, glassGeo, glassMat, d, l.y - 0.02, 0, 0.24, 0.17, 0.24, { shadow: false });
      base = 52;
    } else {
      // A caged bulkhead lamp on a bracket from the face.
      kit.add(root, 'metal', 'box', C.iron, 0.02, l.y + 0.2, 0, 0.04, 0.42, 0.26);
      kit.add(root, 'metal', 'box', C.iron, d / 2, l.y + 0.3, 0, d, 0.06, 0.06, { shadow: false });
      kit.add(root, 'metal', 'cyl6', C.iron, d, l.y + 0.22, 0, 0.05, 0.16, 0.05, { shadow: false });
      kit.add(root, 'paint', 'cone', enamel, d, l.y + 0.12, 0, 0.44, 0.14, 0.44, { shadow: false });
      for (const ry of [0, Math.PI / 2]) kit.add(root, 'metal', 'ring', C.iron, d, l.y - 0.02, 0, 0.26, 0.3, 0.26, { ry, shadow: false });
      kit.add(root, 'metal', 'ring', C.iron, d, l.y - 0.02, 0, 0.27, 0.27, 0.27, { rx: Math.PI / 2, shadow: false });
      glass = kit.mesh(root, glassGeo, glassMat, d, l.y - 0.02, 0, 0.2, 0.22, 0.2, { shadow: false });
      base = 45;
      hitSize = new THREE.Vector3(0.5, 0.5, 0.5);
    }
  }
  const colour = l.kind === 'pole' ? SODIUM : INDUSTRIAL;
  const light = new THREE.PointLight(colour, base, 2.3 * l.reach, 1.6);
  light.castShadow = false;
  light.position.set(l.x, l.y - 0.2, l.z);
  group.add(light);
  const poolMesh = new THREE.Mesh(kit.geo('disc', colour, l.kind === 'pole' ? 0.95 : 0.7), poolMat);
  poolMesh.rotation.x = -Math.PI / 2;
  const size = l.reach * 2.2;
  poolMesh.scale.set(size, size, 1);
  poolMesh.position.set(l.x, 0.03, l.z);
  group.add(poolMesh);
  return { light, base, glass, pool: poolMesh, hitCentre: new THREE.Vector3(l.x, l.y, l.z), hitSize };
}

// ---------------------------------------------------------------- bits

/** Fish boxes stacked on the pier, a heap of net on them. */
function fishBoxes(kit: DockKit, group: THREE.Object3D, f: ReturnType<typeof foot>): void {
  const tiers = Math.max(1, Math.round((f.h - 0.3) / 0.26));
  const th = (f.h - 0.3) / tiers;
  for (const [u, v] of [
    [-0.25, -0.25],
    [0.25, -0.25],
    [-0.25, 0.25],
    [0.25, 0.25],
  ] as const) {
    for (let t = 0; t < tiers; t++) {
      kit.add(group, 'paint', 'box', t % 3 === 1 ? 0x7a6a50 : 0x8a7a5c, f.cx + u * f.l, t * th + th / 2, f.cz + v * f.w, f.l * 0.48, th - 0.02, f.w * 0.48, { ry: (kit.rnd() - 0.5) * 0.06 });
    }
  }
  kit.add(group, 'paint', 'ball', 0x2b2f2e, f.cx, f.h - 0.18, f.cz, f.l * 0.95, 0.42, f.w * 0.95);
  net(kit, group, f.cx, f.h - 0.32, f.cz, f.l * 0.7, 0.3, f.w * 0.7);
}

/**
 * The searchlight's beam: additive, soft at its rim (view-facing), brighter near the lamp, fading in the fog; mist
 * drifting through it, landing softly on the apron, a touch brighter the thicker the harbour fog (spec 0056 A2).
 */
function beamMaterial(): THREE.ShaderMaterial {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: new THREE.Color(0xcfdcff) }, uOpacity: { value: 0.11 } }]);
  Object.assign(uniforms, BEAM_UNIFORMS); // shared (the clock and the Low switch), not copied
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying float vV;
      varying float vRim;
      varying vec3 vBeamWorld;
      varying float vBeamDepth;
      #include <fog_pars_vertex>
      void main() {
        vV = uv.y;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vRim = abs(dot(n, normalize(-mvPosition.xyz)));
        vBeamWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        vBeamDepth = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vV;
      varying float vRim;
      varying vec3 vBeamWorld;
      varying float vBeamDepth;
      #include <fog_pars_fragment>
      ${BEAM_GLSL}
      void main() {
        float a = uOpacity * vRim * vRim * mix(1.0, 0.4, vV);
        a *= beamMistAt(vBeamWorld) * beamLand(vBeamWorld.y, 0.0, 1.6) * softFade(vBeamDepth, 1.2);
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            float f = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          #else
            float f = smoothstep(fogNear, fogFar, vFogDepth);
          #endif
          a *= (1.0 - f * 0.85) * (1.0 + 0.35 * fogHeight);
        #endif
        gl_FragColor = vec4(uColor * a, 1.0);
      }`,
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/** A gull in flight, two swept wings in a shallow V (scaled in y to beat). */
function gullGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  // Body along x; wings out along ±z, their tips raised.
  const one = [0.35, 0, 0, -0.3, 0, 0, -0.05, 0.12, 0.75, 0.35, 0, 0, -0.05, 0.12, -0.75, -0.3, 0, 0];
  // Both windings, so it shows from below as well as above.
  const v = [...one];
  for (let t = 0; t < one.length; t += 9) v.push(...one.slice(t, t + 3), ...one.slice(t + 6, t + 9), ...one.slice(t + 3, t + 6));
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * The searchlight's shadow stand-ins: each prop's solid under the sweep (with its pool's radius round it), a box, or an
 * upright cylinder for the drums and the tyres, SL_INSET inside it; merged, on SL_CASTERS only. Null if there are none.
 */
function searchlightCasters(bag: ResourceBag): THREE.Mesh | null {
  const S = SEARCHLIGHT;
  const reach = S.radius * 1.3;
  const parts: THREE.BufferGeometry[] = [];
  for (const b of DOCK_SOLIDS) {
    if (!SL_CASTER_KINDS.has(b.kind)) continue;
    const x0 = dx(b.x0), x1 = dx(b.x1);
    if (x1 < S.centre.x - S.sweepX - reach || x0 > S.centre.x + S.sweepX + reach) continue;
    if (b.z1 < S.centre.z - S.sweepZ - reach || b.z0 > S.centre.z + S.sweepZ + reach) continue;
    const w = x1 - x0 - 2 * SL_INSET, d = b.z1 - b.z0 - 2 * SL_INSET, h = b.h - SL_INSET;
    const round = b.kind === 'drums' || b.kind === 'tyres' || b.kind === 'spool';
    const g = round ? new THREE.CylinderGeometry(Math.min(w, d) / 2, Math.min(w, d) / 2, h, 10) : new THREE.BoxGeometry(w, h, d);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    g.translate((x0 + x1) / 2, h / 2, (b.z0 + b.z1) / 2);
    parts.push(g.toNonIndexed());
    g.dispose();
  }
  if (!parts.length) return null;
  const merged = bag.track(mergeGeometries(parts) ?? new THREE.BufferGeometry());
  for (const p of parts) p.dispose();
  const mesh = new THREE.Mesh(merged, bag.track(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })));
  mesh.name = 'dock-searchlight-casters';
  mesh.layers.set(SL_CASTERS);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}
