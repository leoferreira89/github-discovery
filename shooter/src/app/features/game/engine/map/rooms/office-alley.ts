import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { mulberry32 } from '../layout';
import { grime, paint, RoomKit } from './room-kit';

/**
 * What the agency's two back windows look out on (the office_intruder comic, p4/p5: "By the time I got to the window,
 * the alley had him"). Built in the office's own room frame, outside its south wall (+z is out):
 *
 *   - a strip of wet yard along the back wall, the glass he knocked out lying in it;
 *   - straight out of the smashed window (`alleyX`) a narrow brick alley running away between two tenements' backs:
 *     a fire escape and a gooseneck lamp on the right-hand wall, ash cans, a dumpster and a steaming grate on the left,
 *     puddles shining under the lamp;
 *   - the other window looks across the yard at the right-hand tenement's back: barred windows, a back door under a
 *     bulb, a drainpipe, its own fire escape;
 *   - at the alley's far end the El crosses on its steel bents, a train rattling over now and then; behind it a row of
 *     building backs, a few windows lit, water tanks on the roofs, the city's glow in the sky.
 *
 * Everything is MeshBasic with the light painted in (no scene lights, no shadows): static parts merge into a handful of
 * batches when the room is finished. Nothing out here is solid: the player can't climb out.
 */
export function buildOfficeAlley(k: RoomKit, bag: ResourceBag, wallZ: number, alleyX: number): void {
  const g = new THREE.Group();
  k.group.add(g);
  const rnd = mulberry32(0x0ff1ce);

  // Room x of things; the viewer looks out along +z, so room -x is his right.
  const GROUND = -0.35;
  const YARD = wallZ + 2.4; // the tenements' backs
  const AW = 3.2;
  const xR = alleyX - AW / 2; // the right-hand wall (faces +x)
  const xL = alleyX + AW / 2; // the left-hand wall (faces -x)
  const END = YARD + 18; // where the alley comes out under the El
  const HR = 13.2; // the right-hand tenement, four floors
  const HL = 11; // the left-hand one, three and a loft
  const EL = END + 6; // the El's centre line
  const DECK = 7.4; // the underside of its deck
  const LAMP = { x: xR + 0.85, y: GROUND + 4.3, z: YARD + 8.5 };

  const basic = (color: number, extra: THREE.MeshBasicMaterialParameters = {}) => bag.track(new THREE.MeshBasicMaterial({ color, ...extra }));
  const additive = (color: number, opacity: number, map?: THREE.Texture) =>
    basic(color, { ...(map ? { map } : {}), transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
  /** A plane lying flat (facing up) at (x, y, z). */
  const flat = (mat: THREE.Material, w: number, d: number, x: number, y: number, z: number, rotZ = 0) => {
    const m = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(w, d)), mat);
    m.rotation.set(-Math.PI / 2, 0, rotZ);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  /** A wall face: `len` along the wall, `h` up from the ground; `rotY` turns its face (π: towards -z, the window). */
  const face = (mat: THREE.Material, len: number, h: number, x: number, z: number, rotY: number) => k.plane(g, mat, len, h, x, GROUND + h / 2, z, rotY);
  const tex = (t: THREE.Texture) => {
    bag.track(t);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  // ------------------------------------------------------------ the brick: tenement backs, windows, the lamp painted in
  /** Where light falls on a wall, in its own metres (u along it from its left end seen from in front, v up). */
  interface Pool { u: number; v: number; r: number; rgb: string; a: number }
  const PPM = 28;
  const brickWall = (len: number, h: number, seed: number, opts: { pools?: Pool[]; bays?: number; litShare?: number; door?: number; dark?: number } = {}) => {
    const r = mulberry32(seed);
    return tex(
      paint(Math.ceil(len * PPM), Math.ceil(h * PPM), (c, w, hh) => {
        const m = (v: number) => v * PPM;
        const y = (v: number) => hh - m(v); // metres up from the ground → canvas y
        // Sooty brick, darker towards the ground and in the gaps between pools.
        c.fillStyle = '#3a2418';
        c.fillRect(0, 0, w, hh);
        for (let row = 0; row < hh; row += 3) {
          const off = (row / 3) % 2 ? 0 : 4;
          for (let x = -off; x < w; x += 8) {
            const t = 0.75 + r() * 0.5;
            c.fillStyle = `rgb(${Math.round(70 * t)}, ${Math.round(40 * t)}, ${Math.round(28 * t)})`;
            c.fillRect(x, row, 7, 2);
          }
        }
        // Soot streaks down from the sills and the cornice.
        for (let i = 0; i < len * 1.5; i++) {
          const x = r() * w;
          const grad = c.createLinearGradient(0, 0, 0, hh);
          grad.addColorStop(0, 'rgba(0, 0, 0, 0.35)');
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          c.fillStyle = grad;
          c.fillRect(x, 0, 3 + r() * 10, hh * (0.3 + r() * 0.5));
        }
        // The windows: a ground floor, then 3 m storeys; bays every couple of metres.
        const bayW = opts.bays ?? 2.4;
        const n = Math.max(1, Math.floor(len / bayW));
        const pad = (len - n * bayW) / 2;
        for (let f = 0; ; f++) {
          const sill = f === 0 ? 1.2 : 3.6 + (f - 1) * 3 + 0.85;
          const wh = f === 0 ? 1.2 : 1.55;
          if (sill + wh > h - 0.6) break;
          for (let b = 0; b < n; b++) {
            const cx = pad + (b + 0.5) * bayW;
            if (opts.door !== undefined && f === 0 && Math.abs(cx - opts.door) < bayW / 2) continue;
            if (r() < 0.12) continue; // bricked up
            const ww = 0.85;
            const [x0, y0, pw, ph] = [m(cx - ww / 2), y(sill + wh), m(ww), m(wh)];
            const lit = r() < (opts.litShare ?? 0.18);
            if (lit) {
              const grad = c.createLinearGradient(0, y0, 0, y0 + ph);
              grad.addColorStop(0, r() < 0.5 ? '#d8a050' : '#e8c070');
              grad.addColorStop(1, '#7a4a20');
              c.fillStyle = grad;
              c.fillRect(x0, y0, pw, ph);
              if (r() < 0.5) {
                c.fillStyle = 'rgba(60, 30, 10, 0.55)'; // a shade half down
                c.fillRect(x0, y0, pw, ph * (0.3 + r() * 0.3));
              }
              if (r() < 0.25) {
                c.fillStyle = 'rgba(20, 10, 4, 0.8)'; // somebody in it
                c.fillRect(x0 + pw * 0.4, y0 + ph * 0.35, pw * 0.25, ph * 0.65);
              }
              // Its light spilling on the brick round it.
              const spill = c.createRadialGradient(x0 + pw / 2, y0 + ph / 2, 0, x0 + pw / 2, y0 + ph / 2, pw * 1.6);
              spill.addColorStop(0, 'rgba(255, 170, 80, 0.18)');
              spill.addColorStop(1, 'rgba(255, 170, 80, 0)');
              c.fillStyle = spill;
              c.fillRect(x0 - pw * 1.6, y0 - pw * 1.6, pw * 4.2, pw * 4.2);
            } else {
              c.fillStyle = '#07090d';
              c.fillRect(x0, y0, pw, ph);
              c.fillStyle = 'rgba(90, 110, 140, 0.12)'; // the sky in the glass
              c.fillRect(x0, y0, pw * 0.5, ph * 0.45);
            }
            c.fillStyle = '#1a120c'; // the sash bar, the sill
            c.fillRect(x0, y0 + ph / 2 - 1, pw, 2);
            c.fillStyle = '#5a4a3c';
            c.fillRect(x0 - 2, y0 + ph, pw + 4, 3);
            if (f === 0) {
              c.fillStyle = '#101010'; // bars on the ground floor
              for (let i = 1; i < 5; i++) c.fillRect(x0 + (pw * i) / 5, y0, 1.5, ph);
            }
          }
        }
        if (opts.door !== undefined) {
          c.fillStyle = '#1c1e1c';
          c.fillRect(m(opts.door - 0.5), y(2.2), m(1.0), m(2.2));
          c.fillStyle = '#2a2c2a';
          c.fillRect(m(opts.door - 0.45), y(2.15), m(0.9), m(2.1));
        }
        // Dark at the foot of the walls, wet, and darker the further from any light.
        const foot = c.createLinearGradient(0, hh, 0, hh - m(3));
        foot.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
        foot.addColorStop(1, 'rgba(0, 0, 0, 0)');
        c.fillStyle = foot;
        c.fillRect(0, hh - m(3), w, m(3));
        c.fillStyle = `rgba(0, 0, 0, ${opts.dark ?? 0.12})`;
        c.fillRect(0, 0, w, hh);
        // The light that falls on it.
        c.globalCompositeOperation = 'lighter';
        for (const p of opts.pools ?? []) {
          const pool = c.createRadialGradient(m(p.u), y(p.v), 0, m(p.u), y(p.v), m(p.r));
          pool.addColorStop(0, `rgba(${p.rgb}, ${p.a})`);
          pool.addColorStop(0.5, `rgba(${p.rgb}, ${p.a * 0.35})`);
          pool.addColorStop(1, `rgba(${p.rgb}, 0)`);
          c.fillStyle = pool;
          c.fillRect(0, 0, w, hh);
        }
        c.globalCompositeOperation = 'source-over';
        grime(c, w, hh, len / 10);
      }),
    );
  };
  const wallMat = (t: THREE.Texture) => basic(0xffffff, { map: t });
  const warm = '255, 190, 110';
  const ALEN = END - YARD;
  // The right-hand wall (faces +x): seen from in front its left end is the far end. The lamp's pool, the El's glow.
  face(
    wallMat(brickWall(ALEN, HR, 11, { pools: [{ u: END - LAMP.z, v: LAMP.y - GROUND - 0.4, r: 4.5, rgb: warm, a: 0.55 }, { u: 0, v: 1.5, r: 5, rgb: '120, 140, 180', a: 0.18 }], litShare: 0.2 })),
    ALEN, HR, xR, (YARD + END) / 2, Math.PI / 2,
  );
  // The left-hand wall (faces -x): its left end is the near end; the lamp across the way lights it softer.
  face(
    wallMat(brickWall(ALEN, HL, 12, { pools: [{ u: LAMP.z - YARD, v: 1.6, r: 5, rgb: warm, a: 0.4 }, { u: ALEN, v: 1.5, r: 5, rgb: '120, 140, 180', a: 0.18 }], litShare: 0.25 })),
    ALEN, HL, xL, (YARD + END) / 2, -Math.PI / 2,
  );
  // The tenements' backs across the yard (face the office): the right-hand one has a back door under a bulb.
  const R0 = alleyX - 18;
  const L1 = alleyX + 16;
  const DOOR = -2.4; // across from the other window (room x)
  // Seen from the office their u runs from the +x end.
  face(
    wallMat(brickWall(xR - R0, HR, 13, { door: xR - DOOR, pools: [{ u: xR - DOOR, v: 2.7, r: 3.2, rgb: '255, 220, 150', a: 0.5 }, { u: 0, v: 1.2, r: 3, rgb: '120, 140, 180', a: 0.12 }], litShare: 0.22 })),
    xR - R0, HR, (R0 + xR) / 2, YARD, Math.PI,
  );
  face(wallMat(brickWall(L1 - xL, HL, 14, { litShare: 0.2, pools: [{ u: L1 - xL, v: 1.2, r: 3, rgb: '120, 140, 180', a: 0.12 }] })), L1 - xL, HL, (xL + L1) / 2, YARD, Math.PI);
  // The yard's ends: board fences.
  const boards = tex(
    paint(256, 64, (c, w, h) => {
      for (let x = 0; x < w; x += 9) {
        const t = 0.6 + rnd() * 0.4;
        c.fillStyle = `rgb(${Math.round(56 * t)}, ${Math.round(46 * t)}, ${Math.round(36 * t)})`;
        c.fillRect(x, rnd() * 4, 8, h);
      }
      grime(c, w, h, 0.5);
    }),
  );
  for (const [x, rot] of [[R0, Math.PI / 2], [L1, -Math.PI / 2]] as const) face(basic(0xffffff, { map: boards }), YARD - wallZ, 2.4, x, (wallZ + YARD) / 2, rot);
  // Cornices along the tops, their dark lip against the sky.
  const cornice = basic(0x140e0a);
  k.block(g, cornice, 0.35, 0.4, ALEN, xR - 0.17, GROUND + HR, (YARD + END) / 2);
  k.block(g, cornice, 0.35, 0.4, ALEN, xL + 0.17, GROUND + HL, (YARD + END) / 2);
  k.block(g, cornice, xR - R0, 0.4, 0.35, (R0 + xR) / 2, GROUND + HR, YARD - 0.17);
  k.block(g, cornice, L1 - xL, 0.4, 0.35, (xL + L1) / 2, GROUND + HL, YARD - 0.17);

  // ------------------------------------------------------------ the ground: the yard, the alley, wet and shining
  const cobble = (len: number, wid: number, pools: Pool[]) =>
    tex(
      paint(Math.ceil(wid * 32), Math.ceil(len * 32), (c, w, h) => {
        c.fillStyle = '#16171a';
        c.fillRect(0, 0, w, h);
        for (let yy = 0; yy < h; yy += 6)
          for (let x = (yy / 6) % 2 ? -3 : 0; x < w; x += 7) {
            const t = 0.7 + rnd() * 0.6;
            c.fillStyle = `rgb(${Math.round(30 * t)}, ${Math.round(31 * t)}, ${Math.round(35 * t)})`;
            c.fillRect(x, yy, 6, 5);
          }
        // The gutter down the middle, black water in it.
        c.fillStyle = 'rgba(0, 0, 0, 0.5)';
        c.fillRect(w / 2 - 4, 0, 8, h);
        c.globalCompositeOperation = 'lighter';
        for (const p of pools) {
          const gr = c.createRadialGradient(p.u * 32, h - p.v * 32, 0, p.u * 32, h - p.v * 32, p.r * 32);
          gr.addColorStop(0, `rgba(${p.rgb}, ${p.a})`);
          gr.addColorStop(1, `rgba(${p.rgb}, 0)`);
          c.fillStyle = gr;
          c.fillRect(0, 0, w, h);
        }
        c.globalCompositeOperation = 'source-over';
        grime(c, w, h, 0.6);
      }),
    );
  // The alley's floor runs on past its end, under the El; u across it (from its +x side), v along it (out).
  const FLOOR_LEN = EL + 6 - YARD;
  flat(
    basic(0xffffff, { map: cobble(FLOOR_LEN, AW, [{ u: xL - LAMP.x, v: LAMP.z - YARD, r: 3.8, rgb: warm, a: 0.45 }, { u: AW / 2, v: FLOOR_LEN - 4, r: 6, rgb: '150, 150, 170', a: 0.25 }]) }),
    AW, FLOOR_LEN, alleyX, GROUND, YARD + FLOOR_LEN / 2, Math.PI, // so the texture's v runs out from the window
  );
  flat(basic(0xffffff, { map: cobble(YARD - wallZ, L1 - R0, [{ u: L1 - DOOR, v: YARD - wallZ - 0.4, r: 2.6, rgb: '255, 220, 150', a: 0.3 }]) }), L1 - R0, YARD - wallZ, (R0 + L1) / 2, GROUND, (wallZ + YARD) / 2, Math.PI);
  // Puddles: the sky in most of them, the lamp in the ones under it (its reflection drawn out towards the window).
  const glowTex = tex(
    paint(64, 64, (c) => {
      const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255, 255, 255, 1)');
      gr.addColorStop(0.35, 'rgba(255, 255, 255, 0.35)');
      gr.addColorStop(1, 'rgba(255, 255, 255, 0)');
      c.fillStyle = gr;
      c.fillRect(0, 0, 64, 64);
    }),
  );
  const skyPuddle = basic(0x1c2638, { transparent: true, opacity: 0.8, depthWrite: false });
  for (const [x, z, w, d] of [[alleyX + 0.4, YARD + 2.5, 1.2, 0.7], [alleyX - 0.6, YARD + 5.2, 0.9, 1.4], [alleyX + 0.7, YARD + 12, 1.3, 1.8], [-1.5, wallZ + 1.2, 2.2, 0.8], [alleyX - 0.2, YARD + 15.5, 1.8, 1.0]] as const)
    flat(skyPuddle, w, d, x, GROUND + 0.005, z).renderOrder = 1;
  const lampGlint = additive(0xffb860, 0.55, glowTex);
  for (const [x, z, w, d] of [[LAMP.x + 0.2, LAMP.z - 1.6, 0.6, 3.4], [alleyX + 0.6, LAMP.z - 3.6, 0.4, 1.6], [LAMP.x + 0.1, LAMP.z + 0.6, 0.9, 1.4]] as const)
    flat(lampGlint, w, d, x, GROUND + 0.01, z).renderOrder = 2;
  flat(additive(0x8090b0, 0.35, glowTex), 1.4, 5, alleyX, GROUND + 0.01, END + 1.5).renderOrder = 2; // the light under the El
  // The glass he knocked out, glinting in the yard under the window.
  const shard = basic(0xbcd0e8, { transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false });
  for (let i = 0; i < 16; i++) {
    const s = flat(shard, 0.04 + rnd() * 0.1, 0.03 + rnd() * 0.07, alleyX + (rnd() - 0.5) * 1.8, GROUND + 0.012, wallZ + 0.3 + rnd() * 1.6, rnd() * Math.PI);
    s.renderOrder = 2;
  }

  // ------------------------------------------------------------ the right-hand wall: the fire escape, the lamp
  const iron = basic(0x0c0d0f);
  const fireEscape = (x0: number, z0: number, z1: number, levels: number[], out: 1 | -1, alongX = false) => {
    // Built along z off a wall at x0 (out: which way it sticks out); `alongX` swaps the axes (on a back wall).
    const put = (w: number, h: number, d: number, a: number, y: number, b: number) =>
      alongX ? k.block(g, iron, d, h, w, b, y, a) : k.block(g, iron, w, h, d, a, y, b);
    const depth = 1.05;
    const mid = x0 + (out * depth) / 2;
    const len = z1 - z0;
    levels.forEach((ly, i) => {
      const y = GROUND + ly;
      put(depth, 0.05, len, mid, y, (z0 + z1) / 2); // the grating
      put(0.04, 0.04, len, x0 + out * depth, y + 0.95, (z0 + z1) / 2); // the top rail
      put(0.03, 0.03, len, x0 + out * depth, y + 0.5, (z0 + z1) / 2);
      for (let s = 0; s <= 6; s++) put(0.025, 0.95, 0.025, x0 + out * depth, y, z0 + (len * s) / 6);
      for (const zz of [z0, z1]) put(depth, 0.04, 0.04, mid, y + 0.95, zz);
      // The stair down to the level below (or the drop ladder from the lowest).
      const below = i === 0 ? GROUND + 1.0 : GROUND + levels[i - 1];
      const rise = y - below;
      const run = len * 0.7;
      const stair = put(0.5, 0.05, Math.hypot(rise, run), mid, below + rise / 2, z0 + run / 2 + 0.1);
      const tilt = Math.atan2(rise, run);
      if (alongX) stair.rotation.z = -tilt;
      else stair.rotation.x = tilt;
      stair.position.y = below + rise / 2;
    });
    // The drop ladder hooked up under the lowest.
    put(0.4, levels[0] - 1.1, 0.03, mid, GROUND + 1.1, z1 - 0.3);
  };
  fireEscape(xR, YARD + 2.8, YARD + 6.4, [3.9, 6.9, 9.9], 1);
  fireEscape(YARD, DOOR - 5.2, DOOR - 1.8, [3.9, 6.9, 9.9], -1, true);
  // The lamp: a gooseneck off the right-hand wall, its head, its glow, the cone of light the rain falls through.
  k.block(g, iron, 0.12, 0.25, 0.12, xR + 0.06, LAMP.y - 0.5, LAMP.z); // the bracket
  const arm = new THREE.CatmullRomCurve3([
    new THREE.Vector3(xR + 0.05, LAMP.y - 0.4, LAMP.z),
    new THREE.Vector3(xR + 0.45, LAMP.y + 0.25, LAMP.z),
    new THREE.Vector3(LAMP.x, LAMP.y + 0.18, LAMP.z),
  ]);
  g.add(new THREE.Mesh(bag.track(new THREE.TubeGeometry(arm, 10, 0.03, 5)), iron));
  const shade = new THREE.Mesh(bag.track(new THREE.ConeGeometry(0.22, 0.18, 12, 1, true)), basic(0x1a1a1a, { side: THREE.DoubleSide }));
  shade.position.set(LAMP.x, LAMP.y + 0.08, LAMP.z);
  g.add(shade);
  k.sphere(g, basic(0xfff0c0), 0.08, LAMP.x, LAMP.y, LAMP.z);
  const sprite = (mat: THREE.Material, size: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(size, size)), mat);
    m.position.set(x, y, z);
    m.rotation.y = Math.PI; // facing the window
    m.renderOrder = 3;
    g.add(m);
    return m;
  };
  sprite(additive(0xffc070, 0.9, glowTex), 1.6, LAMP.x, LAMP.y - 0.05, LAMP.z - 0.1);
  sprite(additive(0xff9a40, 0.35, glowTex), 5, LAMP.x, LAMP.y - 0.4, LAMP.z - 0.2);
  const cone = new THREE.Mesh(bag.track(new THREE.ConeGeometry(1.9, LAMP.y - GROUND, 18, 1, true)), additive(0xffb060, 0.06));
  cone.position.set(LAMP.x, (LAMP.y + GROUND) / 2, LAMP.z);
  cone.renderOrder = 3;
  g.add(cone);
  // The bulb over the back door across the yard.
  k.block(g, iron, 0.3, 0.06, 0.25, DOOR, GROUND + 2.55, YARD - 0.12);
  k.sphere(g, basic(0xffe8b0), 0.06, DOOR, GROUND + 2.5, YARD - 0.2);
  sprite(additive(0xffd890, 0.4, glowTex), 1.5, DOOR, GROUND + 2.45, YARD - 0.3);
  // Drainpipes.
  for (const [x, z, h] of [[xR - 0.12, YARD - 0.1, HR], [xL + 0.1, YARD - 0.1, HL], [xR + 0.08, YARD + 11, HR]] as const) k.rod(g, basic(0x1e1e1c), 0.05, h, x, GROUND, z);

  // ------------------------------------------------------------ the left-hand side: cans, the dumpster, the grate
  const can = basic(0x1a1c1e);
  const lid = basic(0x26282b);
  for (const [dz, dx] of [[2.0, 0], [2.65, -0.1], [9.6, 0]] as const) {
    k.rod(g, can, 0.27, 0.72, xL - 0.35 + dx, GROUND, YARD + dz, 0.3);
    k.rod(g, lid, 0.31, 0.04, xL - 0.35 + dx, GROUND + 0.72, YARD + dz);
  }
  const fallen = k.rod(g, can, 0.27, 0.72, xL - 0.6, GROUND + 0.27, YARD + 3.4, 0.3); // knocked over as he ran
  fallen.rotation.set(0, 0, Math.PI / 2);
  fallen.position.set(xL - 0.9, GROUND + 0.27, YARD + 3.4);
  const lidOff = k.rod(g, lid, 0.31, 0.04, alleyX - 0.2, GROUND, YARD + 3.9);
  lidOff.rotation.z = 0.15;
  const bags = basic(0x0e0f10);
  for (const [dx, dz, s] of [[-0.3, 3.0, 0.4], [-0.55, 3.2, 0.32], [-0.35, 10.2, 0.45]] as const) {
    const b = k.sphere(g, bags, s, xL + dx, GROUND + s * 0.7, YARD + dz);
    b.scale.set(s * 2.2, s * 1.5, s * 2);
  }
  k.block(g, basic(0x1e2a22), 0.95, 1.25, 1.9, xL - 0.5, GROUND, YARD + 6.5); // the dumpster
  k.block(g, basic(0x16201a), 1.0, 0.06, 1.95, xL - 0.52, GROUND + 1.25, YARD + 6.5);
  // The grate, the steam coming up through it.
  const grate = tex(
    paint(64, 64, (c, w, h) => {
      c.fillStyle = '#050505';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#2a2a2a';
      for (let i = 0; i < w; i += 8) c.fillRect(i, 0, 3, h);
      c.fillRect(0, 0, w, 4);
      c.fillRect(0, h - 4, w, 4);
    }),
  );
  const GRATE = { x: alleyX + 0.3, z: YARD + 4.6 };
  flat(basic(0xffffff, { map: grate }), 0.9, 0.6, GRATE.x, GROUND + 0.008, GRATE.z).renderOrder = 1;
  const steamTex = tex(
    paint(64, 64, (c) => {
      const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255, 255, 255, 0.6)');
      gr.addColorStop(1, 'rgba(255, 255, 255, 0)');
      c.fillStyle = gr;
      c.fillRect(0, 0, 64, 64);
    }),
  );
  const steamMat = basic(0x6a7080, { map: steamTex, transparent: true, opacity: 0.25, depthWrite: false });
  const puffs = Array.from({ length: 5 }, (_, i) => {
    const p = sprite(steamMat, 1, GRATE.x, GROUND, GRATE.z);
    p.userData['age'] = i / 5;
    return p;
  });

  // ------------------------------------------------------------ the far end: the El, the backs beyond, the sky
  // The El's steel bents either side of the alley's mouth, the girders, the ties' edge, its lamps.
  const steel = basic(0x0a0b0c, { fog: false });
  const elFog = (c: number) => basic(c, { fog: false });
  for (const x of [alleyX - 6, alleyX + 6]) {
    for (const dz of [-1.6, 1.6]) k.block(g, steel, 0.4, DECK - GROUND, 0.4, x, GROUND, EL + dz);
    k.block(g, steel, 0.2, 0.3, 3.4, x, GROUND + 4.2, EL); // the brace between them
  }
  k.block(g, steel, 60, 0.9, 4, alleyX, GROUND + DECK, EL);
  k.block(g, elFog(0x1a1c1e), 60, 0.25, 4.2, alleyX, GROUND + DECK + 0.9, EL); // the ties
  for (let i = -3; i <= 3; i++) {
    const x = alleyX + i * 6 + 3;
    k.sphere(g, elFog(0xffd890), 0.1, x, GROUND + DECK - 0.15, EL - 2.05);
    sprite(additive(0xffb050, 0.5, glowTex), 2.4, x, GROUND + DECK - 0.2, EL - 2.2);
  }
  // A train over the El now and then: its dark cars, a band of lit windows.
  const train = new THREE.Group();
  k.block(train, elFog(0x16191c), 46, 3.0, 3.0, 0, 0, 0);
  k.block(train, elFog(0xe8c070), 44, 0.75, 3.05, 0, 1.2, 0);
  for (let i = -3; i <= 3; i++) k.block(train, elFog(0x16191c), 0.3, 0.8, 3.1, i * 6.5, 1.18, 0); // between the cars
  train.position.set(alleyX - 80, GROUND + DECK + 1.15, EL);
  g.add(train);
  k.keep(train);
  let trainWait = 4;
  // The lot under the El, and the row of building backs across it.
  flat(elFog(0x0c0d10), 80, 30, alleyX, GROUND - 0.01, EL + 10);
  const BACKS = EL + 12;
  const backsTex = tex(
    paint(1024, 256, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      const r = mulberry32(77);
      let x = 0;
      while (x < w) {
        const bw = 60 + r() * 110;
        const bh = h * (0.45 + r() * 0.45);
        const t = 0.6 + r() * 0.5;
        c.fillStyle = `rgb(${Math.round(22 * t)}, ${Math.round(20 * t)}, ${Math.round(24 * t)})`;
        c.fillRect(x, h - bh, bw, bh);
        for (let yy = h - bh + 8; yy < h - 12; yy += 14)
          for (let xx = x + 5; xx < x + bw - 8; xx += 11) {
            if (r() < 0.11) {
              c.fillStyle = r() < 0.5 ? '#c89048' : '#e0b868';
              c.fillRect(xx, yy, 5, 7);
            }
          }
        // Water tanks on some roofs: the barrel, its cone, its legs.
        if (r() < 0.55) {
          const tx = x + 10 + r() * (bw - 30);
          const ty = h - bh;
          c.fillStyle = '#0d0c0d';
          c.fillRect(tx, ty - 20, 16, 14);
          c.beginPath();
          c.moveTo(tx - 1, ty - 20);
          c.lineTo(tx + 8, ty - 27);
          c.lineTo(tx + 17, ty - 20);
          c.fill();
          for (const lx of [tx + 1, tx + 7, tx + 13]) c.fillRect(lx, ty - 6, 2, 6);
        }
        x += bw;
      }
    }),
  );
  k.plane(g, basic(0xffffff, { map: backsTex, transparent: true, alphaTest: 0.5, fog: false }), 90, 22, alleyX, GROUND + 11, BACKS, Math.PI);
  // Real water tanks on the tenements' roofs, against the sky.
  const tankMat = basic(0x0e0d0c);
  for (const [x, z, y] of [[alleyX - 5, YARD + 5, HR], [alleyX + 4.2, YARD + 13, HL]] as const) {
    k.rod(g, tankMat, 1.0, 1.6, x, GROUND + y + 1.2, z);
    const roof = new THREE.Mesh(bag.track(new THREE.ConeGeometry(1.1, 0.6, 10)), tankMat);
    roof.position.set(x, GROUND + y + 3.1, z);
    g.add(roof);
    for (const [lx, lz] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) k.block(g, tankMat, 0.1, 1.2, 0.1, x + lx, GROUND + y, z + lz);
  }
  // The sky: low cloud lit from under by the city, darker overhead.
  const skyTex = tex(
    paint(16, 128, (c, w, h) => {
      const gr = c.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#06080e');
      gr.addColorStop(0.6, '#141a28');
      gr.addColorStop(1, '#3a3442');
      c.fillStyle = gr;
      c.fillRect(0, 0, w, h);
    }),
  );
  k.plane(g, basic(0xffffff, { map: skyTex, fog: false }), 260, 70, alleyX, GROUND + 33, BACKS + 25, Math.PI);
  const over = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(260, 120)), basic(0x06080e, { fog: false }));
  over.rotation.x = Math.PI / 2;
  over.position.set(alleyX, GROUND + 60, BACKS - 30);
  g.add(over);

  // ------------------------------------------------------------ the rain: in the yard, down the alley, lit under the lamp
  const rainIn = (count: number, color: number, opacity: number, box: [number, number, number, number, number]) => {
    const [ax, bx, az, bz, top] = box;
    const pos = new Float32Array(count * 6);
    const reset = (i: number, y: number) => {
      const x = ax + Math.random() * (bx - ax);
      const z = az + Math.random() * (bz - az);
      pos.set([x, y, z, x + 0.02, y + 0.35, z], i * 6);
    };
    for (let i = 0; i < count; i++) reset(i, GROUND + Math.random() * (top - GROUND));
    const geo = bag.track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const lines = new THREE.LineSegments(geo, basic(color, { transparent: true, opacity, depthWrite: false }));
    lines.frustumCulled = false;
    g.add(lines);
    return (dt: number) => {
      for (let i = 0; i < count; i++) {
        pos[i * 6 + 1] -= dt * 11;
        pos[i * 6 + 4] -= dt * 11;
        if (pos[i * 6 + 1] < GROUND) reset(i, top);
      }
      geo.attributes['position'].needsUpdate = true;
    };
  };
  const rains = [
    rainIn(140, 0x6a7484, 0.16, [alleyX - 7, alleyX + 7, wallZ + 0.3, YARD, GROUND + 6]),
    rainIn(160, 0x6a7484, 0.14, [xR, xL, YARD, END + 4, GROUND + 9]),
    rainIn(60, 0xffc890, 0.4, [LAMP.x - 1.4, LAMP.x + 1.4, LAMP.z - 1.4, LAMP.z + 1.4, LAMP.y]),
  ];

  k.every((dt, t) => {
    for (const r of rains) r(dt);
    for (const p of puffs) {
      const a = (p.userData['age'] = (p.userData['age'] + dt * 0.12) % 1);
      p.position.set(GRATE.x + Math.sin(a * 5 + t * 0.3) * 0.3, GROUND + 0.2 + a * 2.6, GRATE.z + a * 0.4);
      p.scale.setScalar(0.6 + a * 1.8);
    }
    steamMat.opacity = 0.22 + Math.sin(t * 0.7) * 0.04;
    trainWait -= dt;
    if (trainWait < 0) train.position.x += dt * 16;
    if (train.position.x > alleyX + 80) {
      train.position.x = alleyX - 80;
      trainWait = 14 + Math.random() * 14;
    }
  });

  // None of it casts or takes the room's shadows (it is all lit by its own paint).
  g.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = false;
  });
}
