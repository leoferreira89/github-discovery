import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { grime, paint, Room, RoomKit } from './room-kit';

/**
 * The air shaft between the Tenement's flat (2A, west) and the flat across it (2B, east): a plank laid sill to sill,
 * three and a half metres of it, over a drop of four floors. Thomas walks it from window to window; he can't step off
 * (the shaft's invisible sides hold him to the plank). Open to the sky, the rain coming down it.
 *
 *            north: brick, a dead drainpipe
 *   2A's window ▓═════════ plank ═════════▓ 2B's window
 *            south: brick, other people's windows
 */

export const SHAFT_ORIGIN = { x: -15, z: -620 } as const;
/** The plank's length: the gap between the two sills. */
export const SHAFT_SPAN = 3.6;
const W = SHAFT_SPAN;
const D = 2.4;
const DEEP = 13;
const UP = 9;
const WEST = -W / 2;
const EAST = W / 2;
const at = (x: number, z: number) => ({ x: SHAFT_ORIGIN.x + x, z: SHAFT_ORIGIN.z + z });

export const SHAFT_SPOTS = {
  /** Just out of 2A's window, looking across. */
  west: { ...at(WEST + 0.55, 0), yaw: -Math.PI / 2 },
  /** Just out of 2B's window, looking back. */
  east: { ...at(EAST - 0.55, 0), yaw: Math.PI / 2 },
  westWindow: at(WEST + 0.35, 0),
  eastWindow: at(EAST - 0.35, 0),
} as const;

/** Old brick, soot-dark, wet: the shaft's four sides. */
export function shaftBrick(k: RoomKit, repeatX: number, repeatY: number): THREE.MeshStandardMaterial {
  const tex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#2a1c16';
    c.fillRect(0, 0, w, h);
    const bw = 32;
    const bh = 12;
    for (let y = 0; y < h; y += bh)
      for (let x = -bw; x < w; x += bw) {
        const off = (y / bh) % 2 ? bw / 2 : 0;
        const v = 40 + Math.random() * 30;
        c.fillStyle = `rgb(${v + 30}, ${v * 0.6}, ${v * 0.45})`;
        c.fillRect(x + off + 1, y + 1, bw - 2, bh - 2);
      }
    grime(c, w, h, 2.5);
    // Rain streaks down from the sills.
    for (let i = 0; i < 12; i++) {
      c.fillStyle = 'rgba(10, 10, 14, 0.35)';
      c.fillRect(Math.random() * w, 0, 3 + Math.random() * 5, h);
    }
  });
  return k.textured(tex, repeatX, repeatY, { roughness: 0.85 });
}

/** A lit window in a brick face: its frame, the room's warm light behind the glass. */
export function litWindow(k: RoomKit, parent: THREE.Object3D, x: number, y: number, z: number, rotY: number, w: number, h: number, warmth = 1): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  parent.add(g);
  const glow = k.std(0x4a3828, 0.9, 0, { emissive: 0xff9a50, emissiveIntensity: 0.32 * warmth });
  k.plane(g, glow, w, h, 0, h / 2, -0.04);
  const frame = k.std(0x3a3228, 0.8);
  k.block(g, frame, w + 0.1, 0.06, 0.12, 0, -0.06, 0);
  k.block(g, frame, w + 0.1, 0.06, 0.06, 0, h, 0);
  for (const s of [-1, 1]) k.block(g, frame, 0.05, h, 0.06, (s * (w + 0.05)) / 2, 0, 0);
  k.block(g, frame, w, 0.04, 0.04, 0, h * 0.5, 0);
}

/**
 * What a flat's shaft window looks out on (from inside 2A or 2B): the plank from this sill to the far one, the far
 * window lit, the brick going down into the dark. Built in the wall's own frame (`onWall`): x along it, -z out.
 */
export function buildShaftView(k: RoomKit, side: 'e' | 'w', pos: number, sillY: number, winW: number, winH: number): void {
  const g = k.onWall(side, pos);
  const brick = shaftBrick(k, 3, 8);
  const far = -SHAFT_SPAN;
  // The far wall and its window.
  const yC = sillY + (UP - DEEP) / 2;
  k.plane(g, brick, D + 1, DEEP + UP, 0, yC, far);
  litWindow(k, g, 0, sillY, far + 0.02, 0, winW, winH, 2.6);
  // The shaft's sides.
  for (const s of [-1, 1]) {
    const p = k.plane(g, brick, SHAFT_SPAN, DEEP + UP, (s * D) / 2, yC, far / 2, s < 0 ? Math.PI / 2 : -Math.PI / 2);
    p.receiveShadow = true;
  }
  // The plank, sill to sill, a little bowed in the middle.
  const plank = k.std(0x5a4632, 0.85);
  for (let i = 0; i < 6; i++) {
    const z0 = (far * i) / 6;
    const sag = Math.sin((Math.PI * (i + 0.5)) / 6) * 0.03;
    k.block(g, plank, 0.3, 0.05, SHAFT_SPAN / 6 + 0.01, 0, sillY - sag, z0 + far / 12);
  }
  // Below: nothing but dark, and somebody's light far down.
  k.plane(g, k.std(0x050505, 1), D, SHAFT_SPAN, 0, sillY - DEEP + 0.5, far / 2).rotation.x = -Math.PI / 2;
  g.updateMatrix();
  const lp = new THREE.Vector3(0, sillY + 0.8, far + 0.6).applyMatrix4(g.matrix);
  k.addLight(new THREE.PointLight(0xffb070, 3, 4.5, 1.6), lp.x, lp.y, lp.z);
}

export function buildShaft(bag: ResourceBag): Room {
  const k = new RoomKit(bag, SHAFT_ORIGIN, W, D, 3);
  const g = k.group;
  const brick = shaftBrick(k, 3, 8);
  const brickLong = shaftBrick(k, 2, 8);
  const tall = DEEP + UP;
  const yMid = -DEEP + tall / 2;
  const WIN = { w: 0.9, h: 1.35 };

  // ------------------------------------------------------------ the four sides, down into the dark and up to the sky
  // North and south: plain brick the length of the plank, with other people's windows up and down them.
  for (const s of [-1, 1]) {
    const p = k.plane(g, brickLong, W + 0.4, tall, 0, yMid, (s * D) / 2, s < 0 ? 0 : Math.PI);
    p.receiveShadow = true;
    k.solid(WEST - 0.2, EAST + 0.2, s < 0 ? -D / 2 - 0.3 : D / 2, s < 0 ? -D / 2 : D / 2 + 0.3, -DEEP, UP);
  }
  // West (2A) and east (2B): the two flats' windows the plank runs between, open.
  for (const s of [-1, 1]) {
    const x = s * (W / 2);
    const rot = s < 0 ? Math.PI / 2 : -Math.PI / 2;
    // The wall round the window: four pieces, the window's hole left open.
    const face = new THREE.Group();
    face.position.set(x, 0, 0);
    face.rotation.y = rot;
    g.add(face);
    const side = (D - WIN.w) / 2;
    for (const t of [-1, 1]) k.plane(face, brick, side, tall, (t * (WIN.w + side)) / 2, yMid, 0);
    k.plane(face, brick, WIN.w, DEEP, 0, -DEEP / 2, 0); // below the sill
    k.plane(face, brick, WIN.w, UP - WIN.h, 0, (UP + WIN.h) / 2, 0); // above the head
    // The room behind the window: the warm light of a kitchen or a lamp, painted.
    const inside = paint(256, 256, (c, w, h) => {
      const grad = c.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, s < 0 ? '#6a5236' : '#5a4a3a');
      grad.addColorStop(1, '#2a1e14');
      c.fillStyle = grad;
      c.fillRect(0, 0, w, h);
      c.fillStyle = s < 0 ? 'rgba(255, 200, 120, 0.5)' : 'rgba(220, 200, 170, 0.35)';
      c.beginPath();
      c.arc(w * (s < 0 ? 0.3 : 0.7), h * 0.25, 40, 0, Math.PI * 2);
      c.fill();
      // A bed's end or a dresser, dark against it.
      c.fillStyle = 'rgba(20, 14, 10, 0.8)';
      c.fillRect(w * 0.1, h * 0.65, w * 0.5, h * 0.35);
    });
    const back = k.plane(face, k.std(0xffffff, 0.9, 0, { map: bag.track(inside), emissive: 0xffffff, emissiveMap: inside, emissiveIntensity: 0.6 }), WIN.w + 0.4, WIN.h + 0.4, 0, WIN.h / 2, -1.2);
    back.castShadow = false;
    // Reveal and frame, the lower sash pushed right up.
    const frame = k.std(0xe0d8c4, 0.6);
    const reveal = k.std(0x2a2a28, 0.9);
    for (const t of [-1, 1]) k.block(face, reveal, 0.03, WIN.h, 0.35, (t * WIN.w) / 2, 0, -0.17);
    k.block(face, reveal, WIN.w, 0.03, 0.35, 0, WIN.h, -0.17);
    k.block(face, k.std(0x6a6258, 0.8), WIN.w + 0.2, 0.06, 0.4, 0, -0.06, -0.1); // the stone sill, the plank on it
    k.block(face, frame, WIN.w, 0.06, 0.05, 0, WIN.h - 0.1, -0.05);
    k.block(face, frame, WIN.w, 0.06, 0.05, 0, WIN.h - 0.75, -0.05);
    // Their warm light out onto the plank.
    k.addLight(new THREE.PointLight(s < 0 ? 0xffc080 : 0xf0d0a0, 4, 3.5, 1.6), x - s * 0.5, 0.9, 0);
    k.solid(s < 0 ? WEST - 0.4 : EAST, s < 0 ? WEST : EAST + 0.4, -D / 2, D / 2, -DEEP, UP);
  }
  // Other people's windows, above and below, a few of them lit.
  for (const [s, x, y, lit] of [[-1, -0.7, 2.9, true], [-1, 0.8, -2.6, false], [1, 0.4, 2.9, false], [1, -0.6, -2.6, true], [-1, 0.2, -5.4, true], [1, 0.5, 5.6, true]] as const) {
    litWindow(k, g, x, y, (s * D) / 2 - s * 0.02, s < 0 ? 0 : Math.PI, 0.7, 1.2, lit ? 0.8 : 0.05);
  }
  // A drainpipe down the north side, broken off below the plank.
  const iron = k.std(0x1c1c1c, 0.5, 0.6);
  k.rod(g, iron, 0.05, UP + 2.2, 0.9, -2.2, -D / 2 + 0.08);
  for (let y = -2; y < UP; y += 1.6) k.block(g, iron, 0.14, 0.04, 0.06, 0.9, y, -D / 2 + 0.03);
  // A washing line across, higher up, a shirt left out in the rain.
  k.rod(g, k.std(0x8a8a80, 0.7), 0.006, D, -0.6, 3.3 - D / 2, 0).rotation.x = Math.PI / 2;
  k.block(g, k.std(0x7a766c, 0.95), 0.4, 0.55, 0.02, -0.6, 2.76, 0.75, Math.PI / 2);

  // ------------------------------------------------------------ the plank
  const plankTex = paint(64, 256, (c, w, h) => {
    c.fillStyle = '#5a4632';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 18; i++) {
      c.strokeStyle = `rgba(30, 20, 10, ${0.2 + Math.random() * 0.3})`;
      c.beginPath();
      const x = Math.random() * w;
      c.moveTo(x, 0);
      c.bezierCurveTo(x + 6, h * 0.3, x - 6, h * 0.6, x + 3, h);
      c.stroke();
    }
    grime(c, w, h, 1.5);
  });
  const plank = k.textured(plankTex, 1, 1, { roughness: 0.9 });
  const pl = k.block(g, plank, W + 0.5, 0.05, 0.34, 0, -0.05, 0);
  pl.receiveShadow = true;
  // A paint-can lid and two bricks on 2B's end, to stop it walking: somebody's done this before.
  k.block(g, k.std(0x6a2a1a, 0.9), 0.22, 0.07, 0.11, EAST - 0.15, 0, 0.12);
  k.block(g, k.std(0x6a2a1a, 0.9), 0.22, 0.07, 0.11, EAST - 0.15, 0, -0.12);
  // Muddy boot prints along it, going east.
  const mud = k.std(0x1a140e, 1);
  for (let i = 0; i < 7; i++) k.block(g, mud, 0.24, 0.003, 0.1, WEST + 0.5 + i * 0.42, 0.001, i % 2 ? 0.06 : -0.06).castShadow = false;
  // Held to the plank: invisible sides the length of the shaft (the camera ignores them; see below).
  const hold = 0.58; // the capsule's radius and its controller's skin, and a hand's width of give
  const first = k.boxes.length;
  k.solid(WEST, EAST, -D / 2, -hold, -DEEP, UP);
  k.solid(WEST, EAST, hold, D / 2, -DEEP, UP);

  // ------------------------------------------------------------ down there, the dark; up there, the sky
  k.plane(g, k.std(0x040404, 1), W, D, 0, -DEEP + 0.2, 0).rotation.x = -Math.PI / 2;
  const trash = k.std(0x2a2620, 0.9);
  for (const [x, z] of [[-1, 0.5], [0.6, -0.4], [1.2, 0.7]]) k.block(g, trash, 0.4, 0.3, 0.5, x, -DEEP + 0.2, z);
  k.addLight(new THREE.PointLight(0xffa860, 2.5, 4, 1.8), -0.4, -DEEP + 1.5, 0.6); // somebody's back door, far down
  k.addLight(new THREE.PointLight(0x5a70a8, 3, 14, 1), 0, UP - 1, 0); // what's left of the sky
  const skyMat = bag.track(new THREE.MeshBasicMaterial({ color: 0x141a26, fog: false }));
  const sky = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2)), skyMat);
  sky.position.y = UP;
  g.add(sky);

  // ------------------------------------------------------------ the rain, coming down it
  const n = 260;
  const pos = new Float32Array(n * 6);
  const drops = Array.from({ length: n }, () => ({ x: (Math.random() - 0.5) * W, y: -DEEP + Math.random() * tall, z: (Math.random() - 0.5) * D, v: 9 + Math.random() * 4 }));
  const geo = bag.track(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const rain = new THREE.LineSegments(geo, bag.track(new THREE.LineBasicMaterial({ color: 0x9aa8c0, transparent: true, opacity: 0.35 })));
  rain.frustumCulled = false;
  g.add(rain);
  k.every((dt) => {
    for (let i = 0; i < n; i++) {
      const d = drops[i];
      d.y -= d.v * dt;
      if (d.y < -DEEP) d.y += tall;
      pos.set([d.x, d.y, d.z, d.x + 0.02, d.y + 0.22, d.z], i * 6);
    }
    geo.getAttribute('position').needsUpdate = true;
  });

  const room = k.finish();
  // The camera and bullets go through the plank's invisible sides (they are only there to hold him to it).
  const colliders = room.colliders.filter((_, i) => i !== first && i !== first + 1);
  return { ...room, colliders };
}
