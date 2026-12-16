import * as THREE from 'three';
import { ResourceBag } from './kit';
import { BuildingDef } from './layout';

/**
 * Re-signing a Blender storefront (spec 0031 #21). The store models (tools/blender/stores.py) carry their lettering as
 * separate "keep_<Material>" text meshes, not baked into the facade textures, so a building whose layout sign no longer
 * matches the name it was modelled with gets those meshes hidden and canvas lettering laid where they stood. Coordinates
 * are model-local (origin = centre of the street wall at ground level, +z out to the street), taken from stores.py.
 */
interface Lettering {
  /** The words; the layout sign if left out. */
  text?: string;
  /** Centre of the lettering on the face it stands on. */
  x: number;
  y: number;
  z: number;
  /** Cap height and the most width it may take (m). */
  cap: number;
  maxW: number;
  color: string;
  /** Turn about y: 0 faces the street, ±π/2 the sides of a blade sign. */
  rotY?: number;
  /** Letters stacked top to bottom down a blade `maxW` wide, at this pitch (m). */
  stack?: number;
}

interface Resign {
  /** The name the model was built with: a layout sign equal to it leaves the model alone. */
  baked: string;
  /** Text meshes to hide (glTF node names). */
  hide: readonly string[];
  letters: readonly Lettering[];
}

const INK = '#170f0c';

const RESIGNS: Readonly<Record<string, Resign>> = {
  // The cinema's marquee letter board (CLOSED FOR RENOVATION) and the unlit neon ODEON on the marquee and up the blade.
  // The fascia's own ODEON is inside the marquee box and never seen. The new name goes on the letter board, ARCTIC
  // painted down both sides of the blade.
  odeon: {
    baked: 'ODEON',
    hide: ['keep_Ink', 'keep_NeonOff'],
    letters: [
      { x: 0, y: 3.92, z: 2.416, cap: 0.36, maxW: 14.5, color: INK },
      ...[1, -1].map((s) => ({ text: 'ARCTIC', x: s * 0.126, y: 11.8, z: 0.75, cap: 0.8, maxW: 0.9, color: '#d6e2e6', rotY: (s * Math.PI) / 2, stack: 2.2 })),
    ],
  },
  // The clinic's fascia (its name and DISPENSARY · NIGHT BELL, both in ink) and the red cross on the light box.
  clinic: {
    baked: 'SAINT LUCAN CLINIC',
    hide: ['keep_Ink', 'keep_InkRed'],
    letters: [{ x: -9.158, y: 3.7, z: 0.168, cap: 0.32, maxW: 7.0, color: INK }],
  },
};

/** Hides the baked lettering of a re-signed store model and letters it with its layout sign. */
export function resignModel(def: BuildingDef, model: THREE.Object3D, bag: ResourceBag): void {
  const r = def.model ? RESIGNS[def.model] : undefined;
  const name = def.sign?.[0];
  if (!r || !name || name === r.baked) return;
  for (const n of r.hide) {
    const o = model.getObjectByName(n);
    if (o) o.visible = false;
  }
  const plane = bag.track(new THREE.PlaneGeometry(1, 1));
  const made = new Map<string, { mat: THREE.Material; w: number; h: number }>();
  for (const l of r.letters) {
    const text = l.text ?? name;
    const key = `${text}/${l.color}/${l.cap}/${l.maxW}/${l.stack ?? 0}`;
    let hit = made.get(key);
    if (!hit) {
      const { texture, w, h } = letteringTexture(text, l);
      const mat = new THREE.MeshStandardMaterial({
        map: bag.track(texture),
        transparent: true,
        roughness: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      hit = { mat: bag.track(mat), w, h };
      made.set(key, hit);
    }
    const m = new THREE.Mesh(plane, hit.mat);
    m.scale.set(hit.w, hit.h, 1);
    m.position.set(l.x, l.y, l.z);
    m.rotation.y = l.rotY ?? 0;
    m.renderOrder = 1;
    model.add(m);
  }
}

/** Canvas pixels per metre of lettering, and bold Georgia's cap height as a share of its em. */
const PX_PER_M = 220;
const CAP_EM = 0.7;

/**
 * Sign-writer's lettering on a clear canvas, with the plane size (m) it is drawn for: one line squeezed to `maxW`, or
 * one letter a cell down a blade.
 */
function letteringTexture(text: string, l: Lettering): { texture: THREE.CanvasTexture; w: number; h: number } {
  const em = (l.cap / CAP_EM) * PX_PER_M;
  const font = `bold ${Math.round(em)}px Georgia, "Times New Roman", serif`;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.font = font;
  const pitch = (l.stack ?? 0) * PX_PER_M;
  const cw = l.stack ? l.maxW * PX_PER_M : Math.min(ctx.measureText(text).width + em * 0.3, l.maxW * PX_PER_M);
  const ch = l.stack ? pitch * text.length : em * 1.3;
  // Keep the canvas within 2048 px: draw the whole thing smaller rather than clip it.
  const k = Math.min(1, 2048 / Math.max(cw, ch));
  c.width = Math.ceil(cw * k);
  c.height = Math.ceil(ch * k);
  ctx.scale(k, k);
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = l.color;
  if (l.stack) [...text].forEach((chr, i) => ctx.fillText(chr, cw / 2, pitch * (i + 0.5)));
  else ctx.fillText(text, cw / 2, ch / 2 + em * 0.04, cw - em * 0.3);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { texture, w: cw / PX_PER_M, h: ch / PX_PER_M };
}
