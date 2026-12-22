import * as THREE from 'three';
import { FOG_UNIFORMS } from '../height-fog';

const COUNT = 2600;
/** Low (spec 0056 P1): half the streaks. */
const COUNT_LOW = 1300;
const RADIUS = 26;
/** The column of rain round him: from 3 m under his feet to 19 m over them, wrapped in the world (no jump moves it). */
const HEIGHT = 22;
const BELOW = 3;
const SPEED = 24;
const LENGTH = 0.55;
/** The slight wind slant (x per metre fallen). */
const SLANT = 0.08;

/** The roofs' map: what is overhead, seen from straight above, over this square round where it was drawn. */
export const ROOF_SPAN = 80;
const ROOF_TEXELS = 128;
/** Drawn again once he is this far from where it was drawn (the rain reaches RADIUS round him: 40 - 26). */
const ROOF_REDRAW = 12;
/** The roof camera: this far over his feet, looking down this far. */
const ROOF_UP = 70;
export const ROOF_DEPTH = 160;
/** The layer only the roof camera looks at: what can keep the rain off (opaque, still scenery). */
const ROOF_LAYER = 6;

/** What the roof map is drawn from. */
export interface RoofSource {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** The scenery: only meshes under it can keep the rain off. */
  root: THREE.Object3D;
  skip?: ReadonlySet<THREE.Object3D>;
}

/**
 * Rain streaks (spec 0056 P1, after spec 0004): moved on the GPU. Each streak's place in the world is fixed in its
 * vertex buffer; the vertex shader lets it fall (time), wraps it round the focus (the player) and stops it under
 * whatever is overhead: a top-down depth map of the scenery round him (roofs, awnings, the El, a porch, a crate),
 * drawn again only when he has walked 12 m. The CPU writes a few uniforms a frame and nothing else.
 */
export class Rain {
  readonly mesh: THREE.LineSegments;
  /** Places under a roof that are open to the street (the Linden Diner): a streak there is not drawn (world). */
  readonly dry: { x0: number; x1: number; z0: number; z1: number; y1: number }[] = [];
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material = new THREE.LineBasicMaterial({ color: 0x9fb2cc, transparent: true, opacity: 0.32, depthWrite: false });
  private readonly uniforms = {
    rainFocus: { value: new THREE.Vector3() },
    rainTime: { value: 0 },
    rainRoof: { value: null as THREE.Texture | null },
    /** x0, z0 of the roof map, and the height its camera looked down from (-1e4: no map yet). */
    rainRoofAt: { value: new THREE.Vector3(0, 0, -1e4) },
    rainDry: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) },
    rainDryY: { value: [0, 0, 0, 0] },
  };
  private readonly roofTarget = new THREE.WebGLRenderTarget(ROOF_TEXELS, ROOF_TEXELS, { depthBuffer: true });
  private readonly roofCamera = new THREE.OrthographicCamera(-ROOF_SPAN / 2, ROOF_SPAN / 2, ROOF_SPAN / 2, -ROOF_SPAN / 2, 0.1, ROOF_DEPTH);
  private readonly roofMaterial = new THREE.MeshDepthMaterial();
  private readonly roofCentre = new THREE.Vector3(Infinity, 0, Infinity);
  private level = 1;
  private count = COUNT;
  private time = 0;

  constructor() {
    // position: the streak's place (x, z in 0..1 of the wrap) and which end (y: 0 foot, 1 top); its phase in the fall.
    const pos = new Float32Array(COUNT * 6);
    const phase = new Float32Array(COUNT * 2);
    for (let i = 0; i < COUNT; i++) {
      const x = Math.random();
      const z = Math.random();
      const p = Math.random();
      pos.set([x, 0, z, x, 1, z], i * 6);
      phase[i * 2] = phase[i * 2 + 1] = p;
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geometry.setAttribute('rainPhase', new THREE.BufferAttribute(phase, 1));
    this.roofTarget.depthTexture = new THREE.DepthTexture(ROOF_TEXELS, ROOF_TEXELS);
    this.roofCamera.up.set(0, 0, -1); // looking down: the map's u runs along +x, its v along -z
    this.roofCamera.layers.set(ROOF_LAYER);
    this.uniforms.rainRoof.value = this.roofTarget.depthTexture;
    const u = this.uniforms;
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, FOG_UNIFORMS, u);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          uniform vec3 rainFocus;
          uniform float rainTime;
          uniform sampler2D rainRoof;
          uniform vec3 rainRoofAt;
          uniform vec4 rainDry[4];
          uniform float rainDryY[4];
          attribute float rainPhase;`,
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `
          // Its place in the world, drifting with the wind, wrapped into the square round him.
          vec2 rainW = position.xz * ${(RADIUS * 2).toFixed(1)} + vec2(rainTime * ${(SPEED * SLANT).toFixed(3)}, 0.0);
          vec2 rainRel = mod(rainW - rainFocus.xz + ${RADIUS.toFixed(1)}, ${(RADIUS * 2).toFixed(1)}) - ${RADIUS.toFixed(1)};
          // Falling, and wrapped into the column round his feet (in the world: a jump doesn't lift it).
          float rainBase = rainFocus.y - ${BELOW.toFixed(1)};
          float rainFoot = rainBase + mod(rainPhase * ${HEIGHT.toFixed(1)} - rainTime * ${SPEED.toFixed(1)} - rainBase, ${HEIGHT.toFixed(1)});
          vec3 transformed = vec3(rainFocus.x + rainRel.x, rainFoot, rainFocus.z + rainRel.y);
          // What is overhead here: the roof map's depth, as a height.
          vec2 rainUv = (transformed.xz - rainRoofAt.xy) / ${ROOF_SPAN.toFixed(1)};
          float rainRoofY = -1e4;
          if (rainUv.x > 0.0 && rainUv.x < 1.0 && rainUv.y > 0.0 && rainUv.y < 1.0) {
            float d = texture2D(rainRoof, vec2(rainUv.x, 1.0 - rainUv.y)).r; // the map's v runs toward -z
            if (d < 0.9999) rainRoofY = rainRoofAt.z - mix(0.1, ${ROOF_DEPTH.toFixed(1)}, d);
          }
          for (int i = 0; i < 4; i++) {
            vec4 b = rainDry[i];
            if (transformed.x > b.x && transformed.x < b.y && transformed.z > b.z && transformed.z < b.w) rainRoofY = max(rainRoofY, rainDryY[i]);
          }
          // Under a roof: both ends on one point, a line of no length (nothing drawn).
          if (rainFoot >= rainRoofY) {
            transformed.y += position.y * ${LENGTH.toFixed(2)};
            transformed.x -= position.y * ${(LENGTH * SLANT).toFixed(3)};
          } else transformed = vec3(0.0, -1e4, 0.0);
          `,
        );
    };
    this.mesh = new THREE.LineSegments(this.geometry, this.material);
    this.mesh.frustumCulled = false;
  }

  /** The roof map and where it lies (x0, z0, the camera's height): the wet ground reads it too (spec 0056 M5). */
  get roof(): { readonly map: THREE.Texture | null; readonly at: THREE.Vector3 } {
    return (this.roofRef ??= { map: this.uniforms.rainRoof.value, at: this.uniforms.rainRoofAt.value });
  }
  private roofRef: { readonly map: THREE.Texture | null; readonly at: THREE.Vector3 } | null = null;

  /** How hard it rains, 0..1 (spec 0042: it stops at the quay): fewer streaks, and fainter. */
  setLevel(level: number): void {
    this.level = Math.min(1, Math.max(0, level));
    this.material.opacity = 0.32 * this.level;
    this.geometry.setDrawRange(0, Math.round(this.count * this.level) * 2);
  }

  /** The Graphics setting: all the streaks (High) or half (Low). */
  setDetail(high: boolean): void {
    this.count = high ? COUNT : COUNT_LOW;
    this.setLevel(this.level);
  }

  /**
   * The rain round `focus`. With `roofs` (the renderer, the scene, and the root of the scenery in it), the roof map is
   * drawn again when he has walked far enough: only the opaque meshes under that root are in it (not the people or the
   * traffic, which are elsewhere in the scene; not glass, beams or the sky; `skip` lists more to leave out).
   */
  update(dt: number, focus: THREE.Vector3, roofs?: RoofSource): void {
    if (!this.mesh.visible) return; // indoors (spec 0035 #9)
    this.time = (this.time + dt) % 600;
    const u = this.uniforms;
    u.rainTime.value = this.time;
    u.rainFocus.value.copy(focus);
    for (let i = 0; i < 4; i++) {
      const d = this.dry[i];
      u.rainDry.value[i].set(d?.x0 ?? 0, d?.x1 ?? 0, d?.z0 ?? 0, d?.z1 ?? 0);
      u.rainDryY.value[i] = d?.y1 ?? 0;
    }
    const c = this.roofCentre;
    if (roofs && (Math.hypot(focus.x - c.x, focus.z - c.z) > ROOF_REDRAW || Math.abs(focus.y - c.y) > 4)) this.drawRoofs(roofs, focus);
  }

  /** Forget the roof map (a new map, a teleport): it is drawn again on the next update. */
  resetRoofs(): void {
    this.roofCentre.set(Infinity, 0, Infinity);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.roofTarget.depthTexture?.dispose();
    this.roofTarget.dispose();
    this.roofMaterial.dispose();
  }

  private drawRoofs({ renderer, scene, root, skip }: RoofSource, focus: THREE.Vector3): void {
    this.roofCentre.copy(focus);
    // What may keep rain off: opaque meshes, not skinned, not under a skipped root, shown.
    const tag = (o: THREE.Object3D): void => {
      if (!o.visible || o === this.mesh || skip?.has(o)) return;
      const m = o as THREE.Mesh;
      if (m.isMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) {
        const mat = m.material as THREE.Material;
        const solid = !Array.isArray(m.material) && !mat.transparent && mat.depthWrite && mat.visible && mat.colorWrite !== false;
        if (solid) o.layers.enable(ROOF_LAYER);
        else o.layers.disable(ROOF_LAYER);
      }
      for (const ch of o.children) tag(ch);
    };
    tag(root);
    const cam = this.roofCamera;
    cam.position.set(focus.x, focus.y + ROOF_UP, focus.z);
    cam.lookAt(focus.x, focus.y, focus.z);
    cam.updateMatrixWorld();
    const prevTarget = renderer.getRenderTarget();
    const prevOverride = scene.overrideMaterial;
    const prevBg = scene.background;
    const prevShadow = renderer.shadowMap.autoUpdate;
    const prevNeeds = renderer.shadowMap.needsUpdate;
    scene.overrideMaterial = this.roofMaterial;
    scene.background = null;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(this.roofTarget);
    renderer.clear(true, true, false);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevShadow;
    renderer.shadowMap.needsUpdate = prevNeeds;
    scene.overrideMaterial = prevOverride;
    scene.background = prevBg;
    this.uniforms.rainRoofAt.value.set(focus.x - ROOF_SPAN / 2, focus.z - ROOF_SPAN / 2, focus.y + ROOF_UP);
  }
}
