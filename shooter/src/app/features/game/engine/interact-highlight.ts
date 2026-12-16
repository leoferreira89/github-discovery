import * as THREE from 'three';

/**
 * The interactable highlight (spec 0034 §3): what you can use reads at a glance, in the one warm accent the grade
 * keeps (sodium yellow, #FFC24A).
 * - A fresnel rim, emissive on the item's own meshes (a patched clone of each material; no outline pass).
 * - Within 4 m, while its prompt() is not null, the rim pulses 0.08..0.22 over 1.2 s; inside its radius it holds 0.35.
 * - On the nearest such item only: a tiny additive glint on its highest point every 3 s, and a small warm fill
 *   (no shadows). Outside 4 m nothing is updated.
 * The room builders tag their props with tagInteractable(id, ...); an Interactable may also carry its own `meshes`.
 */
export const HIGHLIGHT_COLOUR = 0xffc24a;
export const HIGHLIGHT_NEAR = 4;
const PULSE_LOW = 0.08;
const PULSE_HIGH = 0.22;
const PULSE_PERIOD = 1.2;
const HOLD = 0.35;
const GLINT_EVERY = 3;
const GLINT_FOR = 0.25;

/** What the highlight reads off an interactable (chapter1's Interactable fits it). */
export interface Highlightable {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  prompt(): string | null;
  meshes?: THREE.Object3D[];
}

interface Tag {
  objects: THREE.Object3D[];
  /** Shown only while the prompt is up (the slip in the road). */
  onlyWhenPrompted: boolean;
}

const TAGS = new Map<string, Tag[]>();

/** Marks a prop as the thing interactable `id` uses (call it where the prop is built). */
export function tagInteractable(id: string, ...objects: THREE.Object3D[]): void {
  addTag(id, { objects, onlyWhenPrompted: false });
}

/** A prop that is there only while interactable `id` has a prompt (hidden until then, and once used). */
export function tagWhilePrompted(id: string, ...objects: THREE.Object3D[]): void {
  for (const o of objects) o.visible = false;
  addTag(id, { objects, onlyWhenPrompted: true });
}

/** Is this object one a tag names (the static batcher leaves those alone: the highlight patches their materials)? */
export function isHighlightTagged(o: THREE.Object3D): boolean {
  for (const list of TAGS.values()) for (const t of list) if (t.objects.includes(o)) return true;
  return false;
}

function addTag(id: string, tag: Tag): void {
  const list = (TAGS.get(id) ?? []).filter((t) => t.objects.some(inScene));
  list.push(tag);
  TAGS.set(id, list);
}

function inScene(o: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = o;
  while (p.parent) p = p.parent;
  return (p as THREE.Scene).isScene === true;
}

/** The tagged props for `id` that are in a scene now. */
export function taggedMeshes(id: string): THREE.Object3D[] {
  return (TAGS.get(id) ?? []).flatMap((t) => t.objects.filter(inScene));
}

/** Per item: its rim strength (one uniform shared by its patched materials) and its highest point. */
interface Lit {
  rim: { value: number };
  top: THREE.Vector3;
}

const RIM_CHUNK = /* glsl */ `#include <emissivemap_fragment>
  {
    float rimF = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);
    // Mostly rim, with a little flat lift so a sheet seen face-on still answers.
    totalEmissiveRadiance += rimColour * rimStrength * (0.2 + 0.8 * rimF);
  }`;

export class InteractHighlight {
  private readonly lit = new WeakMap<Highlightable, Lit | null>();
  private readonly clones: THREE.Material[] = [];
  private readonly on = new Set<Lit>();
  private readonly colour = new THREE.Color(HIGHLIGHT_COLOUR);
  private readonly glint: THREE.Sprite;
  private readonly glintTex: THREE.Texture;
  /** Always in the scene (intensity 0 when idle) so the light count never changes and nothing recompiles. */
  private readonly fill = new THREE.PointLight(0xffd8a0, 0, 1.0, 1.5);
  private time = 0;
  private focus: Lit | null = null;

  constructor(private readonly scene: THREE.Scene) {
    this.glintTex = glintTexture();
    this.glint = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.glintTex, color: 0xffe2a0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, sizeAttenuation: false, toneMapped: false }),
    );
    // ~8 px at 1080p behind a 60° lens (with sizeAttenuation off, scale is a fraction of the view height).
    this.glint.scale.setScalar(0.022);
    this.glint.visible = false;
    this.glint.renderOrder = 10;
    this.fill.castShadow = false;
    scene.add(this.glint, this.fill);
  }

  update(dt: number, items: readonly Highlightable[], player: { x: number; z: number }): void {
    this.time += dt;
    for (const l of this.on) l.rim.value = 0;
    this.on.clear();
    let best: Lit | null = null;
    let bestD = Infinity;
    for (const it of items) {
      const tag = TAGS.get(it.id);
      const d = Math.hypot(it.x - player.x, it.z - player.z);
      const near = d < HIGHLIGHT_NEAR && it.radius <= HIGHLIGHT_NEAR;
      // Props that exist only while there is something to do with them.
      if (tag?.some((t) => t.onlyWhenPrompted)) {
        const shown = it.prompt() !== null;
        for (const t of tag) if (t.onlyWhenPrompted) for (const o of t.objects) o.visible = shown;
      }
      if (!near || !it.prompt()) continue;
      const l = this.resolve(it);
      if (!l) continue;
      l.rim.value = d < it.radius ? HOLD : PULSE_LOW + (PULSE_HIGH - PULSE_LOW) * (0.5 - 0.5 * Math.cos((this.time / PULSE_PERIOD) * Math.PI * 2));
      this.on.add(l);
      if (d < bestD) {
        bestD = d;
        best = l;
      }
    }
    this.focus = best;
    if (!best) {
      this.glint.visible = false;
      this.fill.intensity = 0;
      return;
    }
    this.fill.position.set(best.top.x, best.top.y + 0.35, best.top.z);
    this.fill.intensity = 1.0;
    const phase = this.time % GLINT_EVERY;
    this.glint.visible = phase < GLINT_FOR;
    if (this.glint.visible) {
      this.glint.position.copy(best.top);
      this.glint.material.opacity = Math.sin((phase / GLINT_FOR) * Math.PI);
    }
  }

  /** The item's rim, patching its meshes' materials the first time it comes near. */
  private resolve(it: Highlightable): Lit | null {
    const known = this.lit.get(it);
    if (known !== undefined) return known;
    const objects = it.meshes?.length ? it.meshes : taggedMeshes(it.id);
    if (!objects.length) return null; // not built yet, or nothing to light: ask again next time
    const rim = { value: 0 };
    const box = new THREE.Box3();
    const patched = new Map<THREE.Material, THREE.Material>();
    for (const o of objects) {
      o.updateWorldMatrix(true, true);
      box.expandByObject(o);
      o.traverse((m) => {
        const mesh = m as THREE.Mesh;
        if (!mesh.isMesh || Array.isArray(mesh.material)) return;
        const src = mesh.material;
        if (!('emissive' in src)) return; // unlit (MeshBasic): nothing to rim
        let c = patched.get(src);
        if (!c) {
          c = src.clone();
          this.patch(c, rim);
          this.clones.push(c);
          patched.set(src, c);
        }
        mesh.material = c;
      });
    }
    const l: Lit = { rim, top: box.isEmpty() ? new THREE.Vector3(it.x, 1, it.z) : new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y + 0.02, (box.min.z + box.max.z) / 2) };
    this.lit.set(it, l);
    return l;
  }

  private patch(m: THREE.Material, rim: { value: number }): void {
    const colour = this.colour;
    m.onBeforeCompile = (shader) => {
      shader.uniforms['rimStrength'] = rim;
      shader.uniforms['rimColour'] = { value: colour };
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform float rimStrength;\nuniform vec3 rimColour;\nvoid main() {')
        .replace('#include <emissivemap_fragment>', RIM_CHUNK);
    };
    // One program for every rimmed material of a kind.
    m.customProgramCacheKey = () => 'interact-rim';
  }

  /** For tests: the rim strength on an item now (0 when unlit or never near). */
  rimOf(it: Highlightable): number {
    return this.lit.get(it)?.rim.value ?? 0;
  }

  get focused(): boolean {
    return this.focus !== null;
  }

  dispose(): void {
    this.scene.remove(this.glint, this.fill);
    this.glint.material.dispose();
    this.glintTex.dispose();
    for (const c of this.clones) c.dispose();
    this.clones.length = 0;
  }
}

/** A small four-point star with a soft core. */
function glintTexture(): THREE.Texture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const r = Math.hypot(dx, dy);
      const core = Math.max(0, 1 - r / 0.18) ** 2;
      const rays = Math.max(0, 1 - Math.abs(dx) / 0.03) * Math.max(0, 1 - Math.abs(dy) / 0.5) + Math.max(0, 1 - Math.abs(dy) / 0.03) * Math.max(0, 1 - Math.abs(dx) / 0.5);
      const a = Math.min(1, core + rays * 0.6);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.needsUpdate = true;
  return t;
}
