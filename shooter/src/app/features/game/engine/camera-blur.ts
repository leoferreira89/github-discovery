import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ColourOnly } from './soft-layer';

/**
 * The camera's two blurs (spec 0056 X4, X5), after the soft layer (so smoke, beams and rain are in them) and before the
 * bloom and the grade: never both at once, and nothing at all is drawn while both are off.
 *
 * - Motion: in the action beats only. Each pixel's depth says where it was on screen a frame ago, and it is smeared a
 *   little along that way. Thomas's body is kept out of it: what is near the line from his head to his heels neither
 *   moves nor bleeds into what does.
 * - Depth of field: in talks and the opening flights. What is well behind the face in focus goes soft; nothing nearer
 *   than it does. The face's own colours never get into the blur (each sample counts by how far out of focus it is), and
 *   the blur is laid on by the full-resolution depth, so a hat brim keeps its edge.
 *
 * Both work at half resolution, and are laid over the scene in place (its colour with no depth bound: soft-layer.ts), so
 * there is no copy and no swap. Bright lamps count for less, not more: they soften, they don't turn into discs.
 */

// ---------------------------------------------------------------- when (pure)

export interface MotionMoment {
  /** The player is in control and the world is moving. */
  playing: boolean;
  /** The setting, and the Graphics preset's. */
  on: boolean;
  diving: boolean;
  takedown: boolean;
  /** Real seconds since slow motion was switched on (Infinity: it isn't on). */
  sinceSlow: number;
  sprinting: boolean;
  /** 0 at the hip, 1 aimed. */
  aim: number;
}

/** How long slow motion's first moment blurs. */
export const SLOW_ENTRY = 0.45;

/** How much of the camera's movement is smeared (`amount`), and how much the picture is pulled out from its middle (`push`). */
export function motionWanted(m: MotionMoment): { amount: number; push: number } {
  if (!m.playing || !m.on) return { amount: 0, push: 0 };
  let amount = 0;
  let push = 0;
  if (m.sprinting) amount = 0.3;
  if (m.sinceSlow < SLOW_ENTRY) {
    amount = Math.max(amount, 0.6);
    push = 1;
  }
  if (m.takedown) {
    amount = Math.max(amount, 0.7);
    push = Math.max(push, 0.6);
  }
  if (m.diving) {
    amount = 1;
    push = Math.max(push, 0.35);
  }
  // Aiming, he needs to see.
  const k = 1 - 0.7 * m.aim;
  return { amount: amount * k, push: push * k };
}

export interface FocusMoment {
  /** The Graphics preset's. */
  on: boolean;
  /** A talk is open and there is a face to look at. */
  talking: boolean;
  /** How far the opening flight is, 0..1, or null when there is none (or Thomas isn't ahead of the camera yet). */
  flight: number | null;
}

/** How deep the depth of field is wanted, 0..1. The flight's is gone before it hands the camera over. */
export function focusWanted(f: FocusMoment): number {
  if (!f.on) return 0;
  if (f.flight !== null) return 0.5 * (1 - THREE.MathUtils.smoothstep(f.flight, 0.7, 0.93));
  return f.talking ? 1 : 0;
}

/** An amount eased toward what is wanted: in over about half a second, out faster; exactly 0 once it is as good as gone. */
export function easeBlur(now: number, want: number, dt: number, up = 5, down = 12): number {
  const v = THREE.MathUtils.damp(now, want, want > now ? up : down, dt);
  return want === 0 && v < 0.01 ? 0 : v;
}

// ---------------------------------------------------------------- the pass

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const COMMON = /* glsl */ `
  uniform highp sampler2D tDepth;
  uniform vec4 view; // near, far, one over the scene's width and height
  #if MOTION
    uniform mat4 unproject;
    uniform mat4 before;
    uniform float shutter;
    uniform float push;
    uniform vec3 bodyA;
    uniform vec3 bodyB;
    // How much of this spot the blur may take: none of Thomas.
    float loose(vec3 p) {
      vec3 ab = bodyB - bodyA;
      float t = clamp(dot(p - bodyA, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
      return smoothstep(0.65, 1.15, distance(p, bodyA + ab * t));
    }
    vec3 worldAt(vec2 uv, float d) {
      vec4 p = unproject * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0);
      return p.xyz / p.w;
    }
    // The way this pixel came since the last frame, in uv, no longer than a fortieth of the picture.
    vec2 travel(vec2 uv, vec3 world) {
      vec4 was = before * vec4(world, 1.0);
      vec2 v = was.w > 0.0 ? (uv - (was.xy / was.w * 0.5 + 0.5)) * shutter : vec2(0.0);
      v += (uv - 0.5) * push;
      return v * min(1.0, 0.025 / max(length(v), 1e-5));
    }
  #else
    uniform vec3 focus; // where the soft starts, over how many metres it comes, how deep
    float blurAt(float d) {
      float z = view.x * view.y / (view.y - d * (view.y - view.x));
      return smoothstep(focus.x, focus.x + focus.y, z) * focus.z;
    }
  #endif
`;

/** To half resolution, each of the four pixels counting by how much it may be blurred (in alpha: the average). */
const HALVE = /* glsl */ `
  ${COMMON}
  uniform sampler2D tScene;
  varying vec2 vUv;
  void main() {
    vec3 sum = vec3(0.0);
    float all = 0.0;
    float n = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 uv = vUv + (vec2(i & 1, i >> 1) - 0.5) * view.zw;
      float d = texture2D(tDepth, uv).r;
      #if MOTION
        float a = loose(worldAt(uv, d));
      #else
        float a = blurAt(d);
      #endif
      vec3 c = max(texture2D(tScene, uv).rgb, vec3(0.0));
      // A lamp's glass counts for less than its share: the blur spreads what is there, not a disc of glare.
      float w = a / (1.0 + max(c.r, max(c.g, c.b)));
      sum += c * w;
      all += w;
      n += a;
    }
    gl_FragColor = vec4(all > 1e-5 ? sum / all : texture2D(tScene, vUv).rgb, n * 0.25);
  }
`;

const SPREAD = /* glsl */ `
  ${COMMON}
  uniform sampler2D tHalf;
  uniform float radius; // depth of field's, of the picture's height
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec4 mid = texture2D(tHalf, vUv);
    vec3 sum = vec3(0.0);
    float all = 0.0;
    #if MOTION
      vec2 v = travel(vUv, worldAt(vUv, texture2D(tDepth, vUv).r));
      float off = hash(gl_FragCoord.xy) - 0.5;
      for (int i = 0; i < 9; i++) {
        vec4 s = texture2D(tHalf, vUv + v * ((float(i) + off - 4.0) / 9.0));
        sum += s.rgb * s.a;
        all += s.a;
      }
    #else
      vec2 r = vec2(radius * view.z / view.w, radius) * max(mid.a, 0.35);
      sum = mid.rgb * mid.a;
      all = mid.a;
      // A sunflower of eighteen: even, with no ring to be seen.
      for (int i = 0; i < 18; i++) {
        float k = float(i) + 0.5;
        float t = k * 2.39996323;
        vec4 s = texture2D(tHalf, vUv + vec2(cos(t), sin(t)) * sqrt(k / 18.0) * r);
        float w = s.a / (1.0 + 0.5 * max(s.r, max(s.g, s.b)));
        sum += s.rgb * w;
        all += w;
      }
    #endif
    gl_FragColor = vec4(all > 1e-4 ? sum / all : mid.rgb, clamp(all * 4.0, 0.0, 1.0));
  }
`;

/** Over the scene, as much as each full-resolution pixel is out of focus or on the move. */
const LAY = /* glsl */ `
  ${COMMON}
  uniform sampler2D tHalf;
  varying vec2 vUv;
  void main() {
    float d = texture2D(tDepth, vUv).r;
    #if MOTION
      vec3 world = worldAt(vUv, d);
      float a = loose(world) * smoothstep(1.0, 5.0, length(travel(vUv, world) / view.zw));
    #else
      float a = smoothstep(0.0, 0.5, blurAt(d));
    #endif
    if (a < 0.004) discard;
    vec4 c = texture2D(tHalf, vUv);
    gl_FragColor = vec4(c.rgb, a * c.a);
  }
`;

const half = (): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });

type Kind = 'motion' | 'focus';
type Mats = Record<'halve' | 'spread' | 'lay', THREE.ShaderMaterial>;

/** What the lens does: the soft starts this far behind the face (m), comes over this many metres, this big at most (of the height). */
const FOCUS = { behind: 0.9, over: 7, radius: 0.0065 } as const;
/** Of a sixtieth of a second's movement, how much is smeared; and slow motion's pull (of the picture, at its edge). */
const SHUTTER = 0.55;
const PUSH = 0.014;

export class CameraBlur extends Pass {
  /** Eased amounts, 0..1, set each frame by the engine. */
  motion = 0;
  push = 0;
  focus = 0;
  /** Metres from the camera to what is in focus. */
  focusAt = 5;
  /** The line of Thomas's body (world): nothing near it is smeared. */
  readonly bodyA = new THREE.Vector3();
  readonly bodyB = new THREE.Vector3();

  private readonly colour = new ColourOnly();
  private readonly a = half();
  private readonly b = half();
  private readonly quad = new FullScreenQuad();
  private readonly uniforms = {
    tDepth: { value: null as THREE.Texture | null },
    view: { value: new THREE.Vector4() },
    unproject: { value: new THREE.Matrix4() },
    before: { value: new THREE.Matrix4() },
    shutter: { value: 0 },
    push: { value: 0 },
    bodyA: { value: this.bodyA },
    bodyB: { value: this.bodyB },
    focus: { value: new THREE.Vector3() },
    tScene: { value: null as THREE.Texture | null },
    tHalf: { value: null as THREE.Texture | null },
    radius: { value: FOCUS.radius },
  };
  private readonly mats: Record<Kind, Mats> = { motion: this.build(1), focus: this.build(0) };
  /** Last frame's view, and where it was from. */
  private readonly was = new THREE.Matrix4();
  private readonly now = new THREE.Matrix4();
  private readonly wasAt = new THREE.Vector3(NaN, 0, 0);
  private readonly at = new THREE.Vector3();

  constructor(private readonly camera: THREE.Camera) {
    super();
    this.needsSwap = false;
  }

  /** Which blur is drawn now, if any. */
  get kind(): Kind | null {
    return this.focus > 0 ? 'focus' : this.motion > 0 || this.push > 0 ? 'motion' : null;
  }

  override setSize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width / 2));
    const h = Math.max(1, Math.round(height / 2));
    this.a.setSize(w, h);
    this.b.setSize(w, h);
  }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget, dt: number): void {
    const kind = this.kind;
    this.now.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.at.setFromMatrixPosition(this.camera.matrixWorld);
    // A cut (a door, a checkpoint), or no frame before this one: nothing moved.
    const cut = !(this.at.distanceToSquared(this.wasAt) < 4);
    if (kind && read.depthTexture && !(kind === 'motion' && (cut || !(dt > 0)))) this.draw(renderer, read, kind, dt);
    this.was.copy(this.now);
    this.wasAt.copy(this.at);
  }

  /** The materials on something to compile ahead with. */
  warmups(): THREE.Object3D {
    const root = new THREE.Group();
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.deleteAttribute('normal'); // as FullScreenQuad's: a normal would make it another program
    for (const set of Object.values(this.mats)) {
      for (const m of Object.values(set)) {
        const mesh = new THREE.Mesh(geo, m);
        mesh.frustumCulled = false;
        root.add(mesh);
      }
    }
    return root;
  }

  /** Makes the two half buffers and draws each blur's own steps once (nothing reaches the scene). */
  prime(renderer: THREE.WebGLRenderer, read: THREE.WebGLRenderTarget): void {
    const prev = renderer.getRenderTarget();
    for (const set of Object.values(this.mats)) this.steps(renderer, read, set);
    this.letGo();
    renderer.setRenderTarget(prev);
  }

  override dispose(): void {
    this.colour.dispose();
    this.a.dispose();
    this.b.dispose();
    this.quad.dispose();
    for (const set of Object.values(this.mats)) for (const m of Object.values(set)) m.dispose();
  }

  private draw(renderer: THREE.WebGLRenderer, read: THREE.WebGLRenderTarget, kind: Kind, dt: number): void {
    const target = this.colour.of(renderer, read);
    if (!target) return;
    const u = this.uniforms;
    if (kind === 'motion') {
      u.unproject.value.copy(this.now).invert();
      u.before.value.copy(this.was);
      // By the time a frame took: as long a smear at 30 frames a second as at 144.
      u.shutter.value = this.motion * SHUTTER * THREE.MathUtils.clamp(1 / 60 / dt, 0.2, 3);
      u.push.value = this.push * PUSH;
    } else u.focus.value.set(this.focusAt + FOCUS.behind, FOCUS.over, this.focus);
    this.steps(renderer, read, this.mats[kind]);
    u.tHalf.value = this.b.texture;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    this.quad.material = this.mats[kind].lay;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
    renderer.autoClear = autoClear;
    this.letGo();
  }

  private steps(renderer: THREE.WebGLRenderer, read: THREE.WebGLRenderTarget, m: Mats): void {
    const cam = this.camera as THREE.PerspectiveCamera;
    const u = this.uniforms;
    u.tDepth.value = read.depthTexture;
    u.view.value.set(cam.near, cam.far, 1 / read.width, 1 / read.height);
    u.tScene.value = read.texture;
    this.quad.material = m.halve;
    renderer.setRenderTarget(this.a);
    this.quad.render(renderer);
    u.tHalf.value = this.a.texture;
    this.quad.material = m.spread;
    renderer.setRenderTarget(this.b);
    this.quad.render(renderer);
  }

  private letGo(): void {
    this.uniforms.tDepth.value = this.uniforms.tScene.value = this.uniforms.tHalf.value = null;
  }

  private build(motion: 0 | 1): Mats {
    const mat = (fragmentShader: string, over = false): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        defines: { MOTION: motion },
        uniforms: this.uniforms,
        vertexShader: VERT,
        fragmentShader,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        ...(over
          ? { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }
          : { blending: THREE.NoBlending }),
      });
    return { halve: mat(HALVE), spread: mat(SPREAD), lay: mat(LAY, true) };
  }
}

// ---------------------------------------------------------------- whose face

const eye = new THREE.Vector3();
const ahead = new THREE.Vector3();
const head = new THREE.Vector3();

/**
 * Who Thomas is talking to: the head nearest the middle of the view, within `reach` metres of him, that isn't his. Looked
 * for once, as a talk opens. Null: nobody (a telephone, a jukebox), and nothing goes soft.
 */
export function faceInView(scene: THREE.Object3D, camera: THREE.Camera, thomas: THREE.Object3D, from: THREE.Vector3, reach = 5): THREE.Object3D | null {
  eye.setFromMatrixPosition(camera.matrixWorld);
  camera.getWorldDirection(ahead);
  let best: THREE.Object3D | null = null;
  let least = Infinity;
  const look = (o: THREE.Object3D): void => {
    if (!o.visible || o === thomas) return;
    const bones = (o as THREE.SkinnedMesh).skeleton?.bones;
    const bone = bones?.find((b) => /head$/i.test(b.name));
    if (bone) {
      head.setFromMatrixPosition(bone.matrixWorld);
      const near = Math.hypot(head.x - from.x, head.z - from.z);
      if (near < reach && Math.abs(head.y - from.y - 1.3) < 1.3) {
        head.sub(eye);
        const off = 1 - head.dot(ahead) / (head.length() || 1);
        // The middle of the view first, then the nearer.
        const score = off * 4 + near * 0.15;
        if (off < 0.35 && score < least) {
          least = score;
          best = bone;
        }
      }
    }
    for (const c of o.children) look(c);
  };
  look(scene);
  return best;
}

/** Metres along the view from the camera to `o`. */
export function depthOf(o: THREE.Object3D, camera: THREE.Camera): number {
  eye.setFromMatrixPosition(camera.matrixWorld);
  camera.getWorldDirection(ahead);
  return head.setFromMatrixPosition(o.matrixWorld).sub(eye).dot(ahead);
}
