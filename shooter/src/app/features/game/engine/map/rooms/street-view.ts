import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { grime, paint, RoomKit, Side } from './room-kit';

/** Where the view is built: which wall it's outside, how high the room is over the street, what's in it. */
export interface StreetViewOptions {
  /** The wall the windows are in (default 'n'); `wall` is then its room z (n/s) or room x (e/w). */
  side?: Side;
  /** How far the room's floor is above the street (an upper floor looks down on it). */
  below?: number;
  /** Our own pink neon on the sidewalk under the windows (the bar's). */
  neon?: boolean;
  /** The road's width; a narrow one reads as a side street. */
  road?: number;
}

/**
 * What a room's street windows look out on (spec 0025): a cheap slice of Delancey Street built outside the north wall,
 * room coordinates, `wall` the wall's z. The near sidewalk under the room's own neon, the curb, the wet road with a car
 * going by now and then, the far sidewalk with a lamp, and the row of buildings across the street with lit windows,
 * all in the rain. Nothing in it is solid or lit by the scene: it is lit by its own glow, so it costs next to nothing.
 */
export function buildStreetView(k: RoomKit, bag: ResourceBag, wall: number, from: number, to: number, opts: StreetViewOptions = {}): void {
  const side = opts.side ?? 'n';
  const g = new THREE.Group();
  // The view is built looking out along its own -z, x along the wall: turn it to face out of the right wall.
  const rot = { n: 0, s: Math.PI, e: -Math.PI / 2, w: Math.PI / 2 }[side];
  g.rotation.y = rot;
  if (side === 'n' || side === 's') g.position.z = wall;
  else g.position.x = wall;
  g.position.y = -(opts.below ?? 0);
  k.group.add(g);
  // `from`/`to` in the view's own x (flipped on the s and w walls).
  if (side === 's' || side === 'w') [from, to] = [-to, -from];
  const len = to - from + 24;
  const cx = (from + to) / 2;
  // Distances out from the wall (towards -z): the sidewalk to the curb, the road, the far sidewalk, the far fronts.
  const CURB = 4;
  const ROAD = opts.road ?? 14;
  const FAR = CURB + ROAD + 4;

  // ------------------------------------------------------------ the ground: sidewalks, curbs, the wet road
  const slabTex = paint(256, 256, (c, w, h) => {
    c.fillStyle = '#3a3936';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(10, 10, 10, 0.7)';
    c.lineWidth = 3;
    for (let x = 0; x <= w; x += 128) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, h);
      c.stroke();
    }
    for (let y = 0; y <= h; y += 128) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(w, y);
      c.stroke();
    }
    grime(c, w, h, 1.5);
  });
  slabTex.wrapS = slabTex.wrapT = THREE.RepeatWrapping;
  slabTex.repeat.set(len / 2, CURB / 2);
  const walk = bag.track(new THREE.MeshBasicMaterial({ map: bag.track(slabTex), color: 0x9a9ca8 }));
  const flat = (mat: THREE.Material, w: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(w, d)), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  flat(walk, len, CURB, cx, 0.12, -CURB / 2);
  const curbMat = bag.track(new THREE.MeshBasicMaterial({ color: 0x3a3a40 }));
  k.block(g, curbMat, len, 0.14, 0.25, cx, 0, -CURB);
  // The road: black and wet, the light lying on it in long streaks.
  const roadTex = paint(512, 256, (c, w, h) => {
    c.fillStyle = '#16181e';
    c.fillRect(0, 0, w, h);
    grime(c, w, h, 1.2);
    // The streaks: the far lamp, the far windows, our own neon.
    const streak = (x: number, col: string, wd: number, from: number, to: number) => {
      const grad = c.createLinearGradient(0, from, 0, to);
      grad.addColorStop(0, col);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      c.fillStyle = grad;
      c.fillRect(x - wd / 2, from, wd, to - from);
    };
    streak(140, 'rgba(255, 210, 140, 0.55)', 26, 0, 210);
    for (const x of [260, 300, 380, 450]) streak(x, 'rgba(255, 190, 110, 0.18)', 10, 0, 120);
    streak(220, 'rgba(255, 80, 140, 0.35)', 60, h, 120);
    c.strokeStyle = 'rgba(200, 190, 140, 0.25)';
    c.setLineDash([40, 40]);
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(0, h / 2);
    c.lineTo(w, h / 2);
    c.stroke();
  });
  const road = bag.track(new THREE.MeshBasicMaterial({ map: bag.track(roadTex), color: 0x9a9aa4 }));
  flat(road, len, ROAD, cx, 0.0, -CURB - ROAD / 2);
  k.block(g, curbMat, len, 0.14, 0.25, cx, 0, -CURB - ROAD);
  flat(walk, len, FAR - CURB - ROAD, cx, 0.12, -CURB - ROAD - (FAR - CURB - ROAD) / 2);

  // ------------------------------------------------------------ the row across the street
  const faceTex = paint(1024, 512, (c, w, h) => {
    c.fillStyle = '#17120f';
    c.fillRect(0, 0, w, h);
    // Three buildings: brick, a stone front, brick again; their cornices.
    const fronts = [
      { x: 0, w: 380, col: '#2a1a14' },
      { x: 380, w: 300, col: '#2a2824' },
      { x: 680, w: 344, col: '#24160f' },
    ];
    for (const f of fronts) {
      c.fillStyle = f.col;
      c.fillRect(f.x, 40 + Math.random() * 30, f.w - 6, h);
      c.fillStyle = 'rgba(0, 0, 0, 0.5)';
      c.fillRect(f.x, 60, f.w - 6, 10);
      // Floors of windows: most dark, a few lit warm, one blue with a radio on.
      for (let y = 100; y < h - 140; y += 90)
        for (let x = f.x + 24; x < f.x + f.w - 50; x += 64) {
          const r = Math.random();
          c.fillStyle = r < 0.3 ? '#f0b866' : r < 0.36 ? '#7aa0d8' : '#0b0b0e';
          c.fillRect(x, y, 30, 48);
          if (r < 0.36) {
            c.fillStyle = 'rgba(0, 0, 0, 0.45)'; // a blind half down
            c.fillRect(x, y, 30, 10 + Math.random() * 20);
          }
        }
    }
    // The shops at street level: a diner lit up, a shuttered one, a doorway.
    c.fillStyle = '#e8c890';
    c.fillRect(40, h - 120, 230, 80);
    c.fillStyle = '#c8282a';
    c.fillRect(40, h - 150, 230, 26);
    c.fillStyle = '#f6e6c0';
    c.font = 'bold 22px Georgia, serif';
    c.textAlign = 'center';
    c.fillText('DINER · OPEN ALL NIGHT', 155, h - 130);
    c.fillStyle = '#1a1a1a';
    for (let i = 0; i < 3; i++) c.fillRect(70 + i * 70, h - 95, 18, 55); // people at the counter
    c.fillStyle = '#3a3a3c';
    c.fillRect(420, h - 120, 220, 80);
    c.fillStyle = 'rgba(0, 0, 0, 0.5)';
    for (let y = h - 118; y < h - 40; y += 8) c.fillRect(420, y, 220, 3);
    c.fillStyle = '#0a0a0a';
    c.fillRect(760, h - 130, 60, 90);
    c.fillStyle = '#d07a30';
    c.fillRect(870, h - 110, 110, 60);
    grime(c, w, h, 0.8);
  });
  const face = bag.track(new THREE.MeshBasicMaterial({ map: bag.track(faceTex), color: 0xe8e0d8 }));
  const faceH = 16;
  k.plane(g, face, len, faceH, cx, faceH / 2 - 0.4, -FAR, 0);
  // The night above them.
  const sky = bag.track(new THREE.MeshBasicMaterial({ color: 0x0a0d16 }));
  k.plane(g, sky, len * 2, 30, cx, faceH + 14, -FAR - 4, 0);
  // A fire escape on the middle building, close enough to see the iron.
  const iron = bag.track(new THREE.MeshBasicMaterial({ color: 0x050505 }));
  for (let y = 3.5; y < 13; y += 3.3) {
    k.block(g, iron, 3.2, 0.06, 1.0, cx + 0.5, y, -FAR + 0.55);
    k.block(g, iron, 3.2, 0.8, 0.03, cx + 0.5, y, -FAR + 1.05);
  }

  // ------------------------------------------------------------ a lamp on our side, one across
  const post = bag.track(new THREE.MeshLambertMaterial({ color: 0x1c2420, emissive: 0x0a0c0b }));
  const glow = bag.track(new THREE.MeshBasicMaterial({ color: 0xffdca0 }));
  const lamp = (x: number, z: number) => {
    k.rod(g, post, 0.07, 4.4, x, 0.12, z);
    k.block(g, post, 0.9, 0.06, 0.06, x, 4.45, z + 0.3).rotation.y = Math.PI / 2;
    const bulb = new THREE.Mesh(k.ball, glow);
    bulb.scale.setScalar(0.16);
    bulb.position.set(x, 4.3, z + 0.7);
    g.add(bulb);
    // Its pool on the wet ground.
    const pool = flat(bag.track(new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })), 6, 6, x, 0.14, z + 0.7);
    pool.renderOrder = 1;
  };
  const poolTex = bag.track(
    paint(128, 128, (c) => {
      const grad = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255, 210, 150, 0.8)');
      grad.addColorStop(1, 'rgba(255, 210, 150, 0)');
      c.fillStyle = grad;
      c.fillRect(0, 0, 128, 128);
    }),
  );
  lamp(from - 3.5, -CURB + 0.6);
  lamp(cx + 4, -CURB - ROAD - 0.6);
  // Our own neon, spilling pink on the sidewalk under the windows.
  const pinkTex = bag.track(
    paint(128, 128, (c) => {
      const grad = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255, 70, 140, 0.7)');
      grad.addColorStop(1, 'rgba(255, 70, 140, 0)');
      c.fillStyle = grad;
      c.fillRect(0, 0, 128, 128);
    }),
  );
  if (opts.neon !== false)
    flat(bag.track(new THREE.MeshBasicMaterial({ map: pinkTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })), 8, 4, from + 3, 0.15, -1.4);

  // ------------------------------------------------------------ a hydrant, a mailbox, a parked car
  const red = bag.track(new THREE.MeshLambertMaterial({ color: 0x6a1a14, emissive: 0x1a0504 }));
  k.rod(g, red, 0.14, 0.7, to - 1.5, 0.12, -CURB + 0.5);
  const blue = bag.track(new THREE.MeshLambertMaterial({ color: 0x1a2a4a, emissive: 0x05080f }));
  k.block(g, blue, 0.55, 1.1, 0.5, from + 0.5, 0.12, -CURB + 0.6);
  // A dark sedan at the far curb.
  const body = bag.track(new THREE.MeshLambertMaterial({ color: 0x0e0e10, emissive: 0x050506 }));
  const car = k.piece(to + 2.5, -CURB - ROAD + 1.2, 0, g);
  k.block(car, body, 4.6, 0.75, 1.8, 0, 0.3, 0);
  k.block(car, body, 2.6, 0.6, 1.6, 0.2, 1.05, 0);
  const wheel = bag.track(new THREE.MeshBasicMaterial({ color: 0x030303 }));
  for (const sx of [-1.5, 1.5]) for (const sz of [-0.9, 0.9]) k.rod(car, wheel, 0.33, 0.25, sx, 0.33, sz).rotation.x = Math.PI / 2;

  // ------------------------------------------------------------ a car going by, now and then: headlights, tail lights
  const passing = new THREE.Group();
  g.add(passing);
  k.block(passing, body, 4.6, 0.75, 1.8, 0, 0.3, 0);
  k.block(passing, body, 2.4, 0.6, 1.6, -0.2, 1.05, 0);
  const head = bag.track(new THREE.MeshBasicMaterial({ color: 0xfff2d0 }));
  const tail = bag.track(new THREE.MeshBasicMaterial({ color: 0xff2010 }));
  for (const sz of [-0.6, 0.6]) {
    k.sphere(passing, head, 0.12, 2.32, 0.7, sz);
    k.sphere(passing, tail, 0.07, -2.32, 0.7, sz);
  }
  const beamTex = bag.track(
    paint(128, 64, (c) => {
      const grad = c.createLinearGradient(0, 0, 128, 0);
      grad.addColorStop(0, 'rgba(255, 240, 200, 0.6)');
      grad.addColorStop(1, 'rgba(255, 240, 200, 0)');
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(0, 26);
      c.lineTo(128, 0);
      c.lineTo(128, 64);
      c.lineTo(0, 38);
      c.fill();
    }),
  );
  const beam = flat(bag.track(new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })), 9, 4, 0, 0.02, 0);
  g.remove(beam);
  beam.position.set(6.8, 0.03, 0);
  passing.add(beam);
  passing.position.set(cx - len, 0, -CURB - ROAD * 0.3);
  passing.visible = false;
  let wait = 4;

  // ------------------------------------------------------------ the rain, falling between us and them
  const drops = 700;
  const pos = new Float32Array(drops * 6);
  const speed = new Float32Array(drops);
  const reset = (i: number, y = 12 * Math.random()) => {
    const x = cx + (Math.random() - 0.5) * len;
    const z = -1.6 - Math.random() * (FAR - 2);
    pos.set([x, y, z, x + 0.02, y + 0.3, z], i * 6);
    speed[i] = 9 + Math.random() * 4;
  };
  for (let i = 0; i < drops; i++) reset(i);
  const rainGeo = bag.track(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const rain = new THREE.LineSegments(rainGeo, bag.track(new THREE.LineBasicMaterial({ color: 0x6a7484, transparent: true, opacity: 0.11 })));
  rain.frustumCulled = false;
  g.add(rain);

  k.every((dt) => {
    for (let i = 0; i < drops; i++) {
      const o = i * 6;
      const fall = speed[i] * dt;
      pos[o + 1] -= fall;
      pos[o + 4] -= fall;
      if (pos[o + 1] < 0) reset(i, 12);
    }
    rainGeo.attributes['position'].needsUpdate = true;
    if (!passing.visible) {
      wait -= dt;
      if (wait <= 0) {
        passing.visible = true;
        passing.position.x = cx - len / 2 - 6;
      }
      return;
    }
    passing.position.x += dt * 9;
    if (passing.position.x > cx + len / 2 + 6) {
      passing.visible = false;
      wait = 6 + Math.random() * 10;
    }
  });
}
