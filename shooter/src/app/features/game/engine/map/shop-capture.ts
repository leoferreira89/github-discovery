import * as THREE from 'three';
import { FACE_FRAMES, RELIEF, SHOP_ATLAS_H, SHOP_ATLAS_KEY, SHOP_ATLAS_W, SHOP_CLIP, SHOP_FACES, SHOP_FLOOR_BAND, SHOP_GUTTER, SHOP_PEAK, SHOP_ROOMS, SHOP_VIEWS, ShopFace, ShopRoom, ShopRoomId, ShopTile, shopTiles, ShopView } from './shop-interiors';

/**
 * Dev only: takes the pictures of the shops' rooms for shop-interiors.ts. Not part of the game: it is its own chunk,
 * loaded when the dev build is opened with `?shopbake`. To take them again after a room has changed, from shooter:
 *
 *   node tools/textures/bake-shops.mjs        and open http://localhost:4200/?shopbake
 *
 * It starts the game, waits for every model, goes into each room in turn and draws its shell (each face square on, and
 * only what stands against it) and its reliefs (what stands free, round from the view's eye), then posts the atlas to the tool, which writes public/textures/baked/shop_interiors.ktx2 and closes.
 */
interface Engine {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  currentStatus: string;
  loads: { counts(): { done: number; total: number } };
  arena: { group: THREE.Group; gunsmith: { setParcel(on: boolean): void }; update(dt: number, focus: THREE.Vector3, camera?: THREE.Camera): void };
  roomPeople: Map<string, { update(dt: number): void; figures: { root: THREE.Object3D }[] }>;
  devStart(map: string): void;
  setRoom(room: string | null): void;
}

const SERVER = 'http://localhost:4297/atlas';
/** Drawn this many times finer each way, and averaged down. */
const FINER = 2;
/** A relief is drawn in this many upright slices, each from its own camera. */
const SLICES = 10;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The floor centre of each room in the world, and its street wall's z there. */
async function origins(): Promise<Record<ShopRoomId, { x: number; z: number }>> {
  const [g, o, b, h] = await Promise.all([import('./rooms/gunsmith'), import('./office'), import('./rooms/bar'), import('./rooms/hotel')]);
  return { gunsmith: g.GUNSMITH_ORIGIN, office: o.OFFICE_ORIGIN, bar: b.BAR_ORIGIN, hotel: h.HOTEL_ORIGIN };
}

/** Waits for the game, takes every picture and posts them; `say` hears how it goes. */
export async function runShopBake(say: (s: string) => void = (s) => console.info('[shopbake]', s)): Promise<void> {
  const ng = (window as unknown as { ng?: { getComponent(e: Element | null): { engine?: Engine } | null } }).ng;
  let eng: Engine | undefined;
  while (!(eng = ng?.getComponent(document.querySelector('app-game'))?.engine)) await wait(300);
  say('waiting for the models');
  let still = 0;
  for (let last = ''; still < 8; await wait(500)) {
    const c = eng.loads.counts();
    const now = `${c.done}/${c.total}`;
    still = c.done >= c.total && now === last ? still + 1 : 0;
    last = now;
  }
  eng.devStart('gunsmith');
  await wait(4000);
  const atlas = await captureShops(eng, say);
  const res = await fetch(`${SERVER}?key=${SHOP_ATLAS_KEY}&w=${atlas.width}&h=${atlas.height}`, { method: 'POST', body: atlas.data as Uint8Array<ArrayBuffer> });
  say(`done: ${await res.text()}`);
}

/** The whole atlas, RGBA, first row at v 0. */
export async function captureShops(eng: Engine, say: (s: string) => void = () => undefined): Promise<{ data: Uint8Array; width: number; height: number }> {
  const { tiles, height } = shopTiles();
  if (height > SHOP_ATLAS_H) throw new Error(`the shop pictures need ${height} px of a ${SHOP_ATLAS_H} px atlas`);
  const data = new Uint8Array(SHOP_ATLAS_W * SHOP_ATLAS_H * 4);
  const at = await origins();
  const { renderer, scene } = eng;
  const pack = new Packer(renderer, scene);
  for (const r of SHOP_ROOMS) {
    say(r.id);
    eng.setRoom(r.id);
    if (r.id === 'gunsmith') eng.arena.gunsmith.setParcel(false);
    // The floor's middle at the street wall: the room's own (x, y, z) from there.
    const origin = new THREE.Vector3(at[r.id].x, 0, at[r.id].z - r.d / 2);
    const people = eng.roomPeople.get(r.id);
    for (let i = 0; i < 40; i++) people?.update(1 / 30);
    eng.arena.update(1 / 60, origin);
    // Only the room and who is in it.
    const show = new Set<THREE.Object3D>([eng.arena.group, ...(people?.figures.map((f) => f.root) ?? [])]);
    const hidden = scene.children.filter((c) => c.visible && !show.has(c));
    hidden.forEach((c) => (c.visible = false));
    const planes = renderer.clippingPlanes;
    try {
      for (const face of SHOP_FACES) {
        const t = tiles.find((k) => k.of === r.id && k.face === face)!;
        renderer.clippingPlanes = shellPlanes(r, face, origin);
        put(pack.shell(faceCamera(r, t, face, origin), t), t, data);
        await wait(0);
      }
      renderer.clippingPlanes = insidePlanes(r, origin);
      for (const v of SHOP_VIEWS.filter((k) => k.room === r.id)) {
        const t = tiles.find((k) => k.of === v.id && k.face === 'relief')!;
        put(spread(pack.relief(v, t, origin), t), t, data);
        await wait(0);
      }
    } finally {
      renderer.clippingPlanes = planes;
      hidden.forEach((c) => (c.visible = true));
    }
  }
  pack.dispose();
  eng.setRoom(null);
  return { data, width: SHOP_ATLAS_W, height: SHOP_ATLAS_H };
}

/** Keeps what is on the `side` (+1: above, −1: below) of `at` along an axis of the room. */
function keep(axis: 'x' | 'y' | 'z', side: 1 | -1, at: number, origin: THREE.Vector3): THREE.Plane {
  const n = new THREE.Vector3();
  n[axis] = side;
  return new THREE.Plane(n, -side * (origin[axis] + at));
}

/** What belongs to a face of the shell: what stands within its band of it, in from the street wall. */
function shellPlanes(r: ShopRoom, face: ShopFace, o: THREE.Vector3): THREE.Plane[] {
  const street = keep('z', 1, SHOP_CLIP, o);
  if (face === 'back') return [keep('z', 1, r.d - r.band.back, o)];
  if (face === 'west') return [street, keep('x', -1, -r.w / 2 + r.band.side, o)];
  if (face === 'east') return [street, keep('x', 1, r.w / 2 - r.band.side, o)];
  if (face === 'floor') return [street, keep('y', -1, SHOP_FLOOR_BAND, o)];
  return [street, keep('y', 1, r.h - r.band.ceiling, o)];
}

/** What stands free: inside all the bands. */
function insidePlanes(r: ShopRoom, o: THREE.Vector3): THREE.Plane[] {
  return [
    keep('z', 1, SHOP_CLIP, o),
    keep('z', -1, r.d - r.band.back, o),
    keep('x', 1, -r.w / 2 + r.band.side, o),
    keep('x', -1, r.w / 2 - r.band.side, o),
    keep('y', 1, SHOP_FLOOR_BAND, o),
    keep('y', -1, r.h - r.band.ceiling, o),
  ];
}

/** Square on to a face from inside the room, its frame the face's own edges (and the gutter past them). */
function faceCamera(r: ShopRoom, t: ShopTile, face: ShopFace, origin: THREE.Vector3): THREE.Camera {
  const f = FACE_FRAMES[face];
  const look = new THREE.Vector3(...f.look);
  const up = new THREE.Vector3(...f.up);
  const size = new THREE.Vector3(r.w, r.h, r.d);
  const right = look.clone().cross(up);
  const across = Math.abs(right.dot(size));
  const high = Math.abs(up.dot(size));
  const deep = Math.abs(look.dot(size));
  const [hw, hh] = [across / 2 + (SHOP_GUTTER * across) / t.w, high / 2 + (SHOP_GUTTER * high) / t.h];
  const camera = new THREE.OrthographicCamera(-hw, hw, hh, -hh, 0, deep + 12);
  const mid = origin.clone().add(new THREE.Vector3(0, r.h / 2, r.d / 2));
  camera.position.copy(mid).addScaledVector(look, -deep / 2);
  camera.up.copy(up);
  camera.lookAt(mid.clone().addScaledVector(look, deep));
  camera.updateMatrixWorld();
  return camera;
}

/** Copies a picture (with its gutter) into the atlas. */
function put(px: Uint8Array, t: ShopTile, out: Uint8Array): void {
  const [w, h] = [t.w + 2 * SHOP_GUTTER, t.h + 2 * SHOP_GUTTER];
  for (let y = 0; y < h; y++) out.set(px.subarray(y * w * 4, (y + 1) * w * 4), ((t.y - SHOP_GUTTER + y) * SHOP_ATLAS_W + t.x - SHOP_GUTTER) * 4);
}

/** Spreads the colours at a relief's edges out into the nothing round them, so no dark rim is filtered in. */
function spread(px: Uint8Array, t: ShopTile, times = 6): Uint8Array {
  const [w, h] = [t.w + 2 * SHOP_GUTTER, t.h + 2 * SHOP_GUTTER];
  const known = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) known[i] = px[i * 4 + 3] < 254 ? 1 : 0;
  for (let n = 0; n < times; n++) {
    const was = known.slice();
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (was[i]) continue;
        let [r, g, b, c] = [0, 0, 0, 0];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const j = i + dx + dy * w;
          if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h || !was[j]) continue;
          r += px[j * 4];
          g += px[j * 4 + 1];
          b += px[j * 4 + 2];
          c++;
        }
        if (!c) continue;
        px.set([r / c, g / c, b / c], i * 4);
        known[i] = 1;
      }
  }
  return px;
}

const QUAD_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
/** Colour over SHOP_PEAK, in sRGB. */
const ENCODE = /* glsl */ `
  vec3 encode(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
  vec3 cut(vec3 c) {
    return clamp(c / ${SHOP_PEAK.toFixed(2)}, 0.0, 1.0);
  }
`;

/** Draws a view bigger than its tile and packs it down. */
class Packer {
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly stage = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly flat = new THREE.ShaderMaterial({
    uniforms: { tColor: { value: null } },
    vertexShader: QUAD_VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D tColor;
      ${ENCODE}
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy) * ${FINER};
        vec3 sum = vec3(0.0);
        for (int y = 0; y < ${FINER}; y++) for (int x = 0; x < ${FINER}; x++) sum += cut(texelFetch(tColor, at + ivec2(x, y), 0).rgb);
        gl_FragColor = vec4(encode(sum / ${(FINER * FINER).toFixed(1)}), 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
  });
  private readonly round = new THREE.ShaderMaterial({
    uniforms: { tColor: { value: null }, tDepth: { value: null }, toClip: { value: new THREE.Matrix4() }, fromClip: { value: new THREE.Matrix4() }, size: { value: new THREE.Vector2() }, u0: { value: 0 }, u1: { value: 1 } },
    vertexShader: QUAD_VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D tColor;
      uniform sampler2D tDepth;
      uniform mat4 toClip;
      uniform mat4 fromClip;
      uniform vec2 size;
      uniform float u0;
      uniform float u1;
      ${ENCODE}
      /** The slice's picture where the relief's picture point (px) is. */
      vec2 slice(vec2 px) {
        vec2 a = (px - ${SHOP_GUTTER.toFixed(1)}) / size;
        float t = (0.5 - a.x) * ${(2 * RELIEF.u).toFixed(4)}; // (the picture's right is the room's -x)
        vec3 dir = vec3(2.0 * t, 0.0, 1.0 - t * t) / (1.0 + t * t);
        dir.y = mix(${RELIEF.v0.toFixed(4)}, ${RELIEF.v1.toFixed(4)}, a.y);
        vec4 c = toClip * vec4(dir, 0.0);
        return c.xy / c.w * 0.5 + 0.5;
      }
      void main() {
        if (gl_FragCoord.x < u0 || gl_FragCoord.x >= u1) discard;
        vec2 mid = slice(gl_FragCoord.xy);
        float z = texture2D(tDepth, mid).r;
        vec4 p = fromClip * vec4(vec3(mid, z) * 2.0 - 1.0, 1.0); // from the eye, the room's axes
        float r = length(p.xz / p.w);
        // The colour: of the same thing only (what is about as far off), so no edge has the next thing's colour in it.
        vec3 sum = vec3(0.0);
        float n = 0.0;
        for (int y = 0; y < 3; y++)
          for (int x = 0; x < 3; x++) {
            vec2 at = slice(gl_FragCoord.xy + (vec2(x, y) - 1.0) / 3.0);
            vec4 q = fromClip * vec4(vec3(at, texture2D(tDepth, at).r) * 2.0 - 1.0, 1.0);
            float w = abs(length(q.xz / q.w) - r) < 0.25 ? 1.0 : 0.0;
            sum += cut(texture2D(tColor, at).rgb) * w;
            n += w;
          }
        float k = log(max(r, ${RELIEF.near.toFixed(1)}) / ${RELIEF.near.toFixed(1)}) / ${Math.log(RELIEF.far / RELIEF.near).toFixed(5)};
        gl_FragColor = z > 0.99999 ? vec4(0.0, 0.0, 0.0, 1.0) : vec4(encode(sum / max(n, 1.0)), min(k, 0.97));
      }`,
    depthTest: false,
    depthWrite: false,
  });

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
  ) {
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  /** A face of the shell. */
  shell(camera: THREE.Camera, t: ShopTile): Uint8Array {
    const [w, h] = [t.w + 2 * SHOP_GUTTER, t.h + 2 * SHOP_GUTTER];
    const big = this.draw(camera, w * FINER, h * FINER);
    const small = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    this.flat.uniforms['tColor'].value = big.texture;
    this.stamp(this.flat, small, true);
    const px = this.read(small);
    this.free(big, small);
    return px;
  }

  /** A view's relief, slice by slice round its eye. */
  relief(v: ShopView, t: ShopTile, origin: THREE.Vector3): Uint8Array {
    const [w, h] = [t.w + 2 * SHOP_GUTTER, t.h + 2 * SHOP_GUTTER];
    const small = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    const eye = origin.clone().add(new THREE.Vector3(...v.eye));
    const u = this.round.uniforms;
    const angle = (px: number) => 2 * Math.atan((0.5 - (px - SHOP_GUTTER) / t.w) * 2 * RELIEF.u);
    for (let i = 0; i < SLICES; i++) {
      const [p0, p1] = [Math.round((i * w) / SLICES), Math.round(((i + 1) * w) / SLICES)];
      const [a0, a1] = [angle(p0 - 1), angle(p1 + 1)];
      const mid = (a0 + a1) / 2;
      const half = Math.tan(Math.abs(a0 - a1) / 2);
      const k = 1 / Math.cos((a0 - a1) / 2);
      const near = 0.3;
      const camera = new THREE.PerspectiveCamera();
      camera.position.copy(eye);
      camera.lookAt(eye.x + Math.sin(mid), eye.y, eye.z + Math.cos(mid));
      camera.updateMatrixWorld();
      camera.projectionMatrix.makePerspective(-half * near, half * near, (RELIEF.v1 + 0.03) * k * near, (RELIEF.v0 - 0.03) * k * near, near, 30);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      const big = this.draw(camera, Math.ceil((w / SLICES) * 3), h * 3);
      const turn = camera.matrixWorld.clone().setPosition(0, 0, 0); // from the eye: only the turn
      u['tColor'].value = big.texture;
      u['tDepth'].value = big.depthTexture;
      u['toClip'].value.copy(camera.projectionMatrix).multiply(turn.clone().invert());
      u['fromClip'].value.copy(turn).multiply(camera.projectionMatrixInverse);
      u['size'].value.set(t.w, t.h);
      u['u0'].value = p0;
      u['u1'].value = p1;
      this.stamp(this.round, small, i === 0);
      this.free(big);
    }
    const px = this.read(small);
    this.free(small);
    return px;
  }

  private draw(camera: THREE.Camera, w: number, h: number): THREE.WebGLRenderTarget {
    const { renderer, scene } = this;
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType) });
    const was = renderer.getRenderTarget();
    const background = scene.background;
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(rt);
    // Twice: the first brings the room's shadow maps up to date with who is shown.
    for (let i = 0; i < 2; i++) {
      renderer.clear();
      renderer.render(scene, camera);
    }
    scene.background = background;
    renderer.setRenderTarget(was);
    return rt;
  }

  private stamp(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget, clear: boolean): void {
    const { renderer } = this;
    const was = renderer.getRenderTarget();
    const planes = renderer.clippingPlanes;
    const auto = renderer.autoClear;
    renderer.clippingPlanes = [];
    renderer.autoClear = false;
    this.quad.material = m;
    renderer.setRenderTarget(to);
    if (clear) renderer.clear();
    renderer.render(this.stage, this.camera);
    renderer.autoClear = auto;
    renderer.clippingPlanes = planes;
    renderer.setRenderTarget(was);
  }

  private read(rt: THREE.WebGLRenderTarget): Uint8Array {
    const px = new Uint8Array(rt.width * rt.height * 4);
    this.renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, px);
    return px;
  }

  private free(...rts: THREE.WebGLRenderTarget[]): void {
    for (const rt of rts) {
      rt.depthTexture?.dispose();
      rt.dispose();
    }
  }

  dispose(): void {
    this.flat.dispose();
    this.round.dispose();
    this.quad.geometry.dispose();
  }
}
