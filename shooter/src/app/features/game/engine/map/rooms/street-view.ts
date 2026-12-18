import * as THREE from 'three';
import { ResourceBag } from '../kit';
import { mulberry32 } from '../layout';
import { Facade, facadesAcross, Outlook, viewToWorld, worldToView } from './outlook';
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
  /**
   * Where the window really is on Delancey (spec 0032, rooms/outlook.ts): the row across is then painted from the map
   * (its buildings, floors, signs, alleys and lot), and the passing cars keep to the right lanes. Left out: a generic
   * row of three fronts.
   */
  across?: Pick<Outlook, 'row' | 'x'>;
  /** People walking by on both sidewalks (default on). */
  walkers?: boolean;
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
  // Wide enough that a big window seen from the middle of the room never shows the slice's ends.
  const len = Math.max(to - from + 24, (to - from) * 3 + 40);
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
  const fronts = opts.across ? facadesAcross(opts.across.row, viewToWorld(opts.across, cx, cx - len / 2), viewToWorld(opts.across, cx, cx + len / 2)) : [];
  const faceH = opts.across ? Math.min(36, Math.max(16, ...fronts.map((f) => f.height + 2))) : 16;
  const faceTex = opts.across ? acrossTexture(fronts, opts.across, cx, len, faceH) : genericFrontsTexture();
  const face = bag.track(new THREE.MeshBasicMaterial({ map: bag.track(faceTex), color: 0xffffff, alphaTest: 0.5 }));
  k.plane(g, face, len, faceH, cx, faceH / 2 - (opts.across ? 0 : 0.4), -FAR, 0);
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
  let heading = 1;
  // Eastbound keeps to the south side of Delancey (STREET_LANE), westbound to the north: which is near depends on the row.
  const eastward = opts.across ? (opts.across.row === 'south' ? 1 : -1) : 1;
  const eastNear = opts.across ? opts.across.row === 'south' : true;
  const startPass = () => {
    const east = Math.random() < 0.5;
    heading = east ? eastward : -eastward;
    const near = east === eastNear;
    passing.position.set(cx - heading * (len / 2 + 6), 0, -CURB - ROAD * (near ? 0.3 : 0.7));
    passing.rotation.y = heading > 0 ? 0 : Math.PI;
    passing.visible = true;
  };

  // ------------------------------------------------------------ people walking by, both sidewalks (silhouettes)
  // A walk-cycle flipbook (one canvas atlas, WALK_FRAMES frames per kind), all of them one instanced draw call: each
  // walker's frame is advanced by the distance it has walked (no skating feet), mirrored when it walks the other way.
  const walkers: { x: number; z: number; v: number; dist: number; kind: number; stride: number }[] = [];
  let crowd: THREE.InstancedMesh | null = null;
  let cells: THREE.InstancedBufferAttribute | null = null;
  const walkAt = new THREE.Matrix4();
  if (opts.walkers !== false) {
    const n = Math.min(8, Math.max(4, Math.round(len / 10)));
    const figure = bag.track(new THREE.PlaneGeometry(0.9, 1.9));
    cells = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
    cells.setUsage(THREE.DynamicDrawUsage);
    figure.setAttribute('iCell', cells);
    crowd = new THREE.InstancedMesh(figure, walkerMaterial(bag), n);
    crowd.frustumCulled = false; // they move; one draw call either way
    crowd.userData['noBatch'] = true;
    g.add(crowd);
    for (let i = 0; i < n; i++) {
      const nearWalk = i % 4 < 2;
      const v = (i % 2 ? -1 : 1) * (1.1 + Math.random() * 0.5);
      walkers.push({
        x: cx + (Math.random() - 0.5) * len,
        z: nearWalk ? -1.6 - Math.random() * 1.6 : -CURB - ROAD - 1.2 - Math.random() * 1.8,
        v,
        dist: Math.random(),
        kind: i % WALK_KINDS,
        stride: 1.35 + Math.random() * 0.2, // metres per full cycle (two steps)
      });
    }
  }
  const placeWalkers = () => {
    if (!crowd || !cells) return;
    const a = cells.array as Float32Array;
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i];
      walkAt.makeTranslation(w.x, 1.07, w.z);
      crowd.setMatrixAt(i, walkAt);
      const frame = Math.floor((w.dist / w.stride) * WALK_FRAMES) % WALK_FRAMES;
      a[i * 2] = w.kind * WALK_FRAMES + frame;
      a[i * 2 + 1] = w.v < 0 ? -1 : 1;
    }
    crowd.instanceMatrix.needsUpdate = true;
    cells.needsUpdate = true;
  };
  placeWalkers();

  // ------------------------------------------------------------ the rain, falling between us and them
  const drops = 700;
  const pos = new Float32Array(drops * 6);
  const speed = new Float32Array(drops);
  const top = 12 + (opts.below ?? 0);
  const reset = (i: number, y = top * Math.random()) => {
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
      if (pos[o + 1] < 0) reset(i, top);
    }
    rainGeo.attributes['position'].needsUpdate = true;
    for (const w of walkers) {
      w.x += w.v * dt;
      w.dist = (w.dist + Math.abs(w.v) * dt) % w.stride;
      if (Math.abs(w.x - cx) > len / 2 + 2) w.x = cx - Math.sign(w.v) * (len / 2 + 1);
    }
    placeWalkers();
    if (!passing.visible) {
      wait -= dt;
      if (wait <= 0) startPass();
      return;
    }
    passing.position.x += dt * 9 * heading;
    if (Math.abs(passing.position.x - cx) > len / 2 + 6) {
      passing.visible = false;
      wait = 3 + Math.random() * 7;
    }
  });
}

/** The row across when the view has no place on the map: brick, a stone front, brick again; a diner lit up. */
function genericFrontsTexture(): THREE.Texture {
  return paint(1024, 512, (c, w, h) => {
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
}

const FRONT_COLOURS: Readonly<Record<Facade['style'], string>> = {
  redBrick: '#4a2c20',
  brownBrick: '#40291a',
  stone: '#4e4a42',
  darkBrick: '#33251e',
};

/**
 * The row across, painted from the map (spec 0032): each front at its true place and height, its floors of windows
 * (most dark, some lit), its shop at the street and its sign; the alleys and the lot dark between them (the lot's fence
 * and the wanted poster), the sky left clear above. Two fronts get the details the story looks at: the Riverside (its
 * red marquee and HOTEL blade, 309's dark corner window catching a glint, the fire escape) and Pierce & Hart (the amber
 * DETECTIVES blade, its front office lit behind half-down blinds).
 */
function acrossTexture(fronts: readonly Facade[], o: Pick<Outlook, 'row' | 'x'>, cx: number, len: number, faceH: number): THREE.Texture {
  const ppm = Math.min(40, 2048 / len, 1024 / faceH);
  const W = Math.ceil(len * ppm);
  const H = Math.ceil(faceH * ppm);
  const far = o.row === 'north' ? 'south' : 'north';
  return paint(W, H, (c) => {
    c.clearRect(0, 0, W, H);
    const X = (wx: number) => (worldToView(o, cx, wx) - (cx - len / 2)) * ppm;
    const Y = (y: number) => H - y * ppm;
    /** A box in world x (either order) and metres up. */
    const rect = (wx0: number, wx1: number, y0: number, y1: number, col: string) => {
      const [a, b] = [X(wx0), X(wx1)].sort((p, q) => p - q);
      c.fillStyle = col;
      c.fillRect(a, Y(y1), b - a, (y1 - y0) * ppm);
    };
    const glowText = (text: string, wx: number, y: number, cap: number, col: string, maxW: number) => {
      c.save();
      c.font = `bold ${Math.max(6, Math.round((cap / 0.7) * ppm))}px Georgia, "Times New Roman", serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.shadowColor = col;
      c.shadowBlur = cap * ppm * 0.6;
      c.fillStyle = col;
      c.fillText(text, X(wx), Y(y), maxW * ppm);
      c.restore();
    };
    const blade = (wx: number, y0: number, y1: number, word: string, col: string) => {
      rect(wx - 0.45, wx + 0.45, y0, y1, '#0c0b0a');
      const lh = (y1 - y0) / word.length;
      [...word].forEach((ch, i) => glowText(ch, wx, y1 - lh * (i + 0.5), lh * 0.6, col, 0.8));
    };
    // The gaps first: alleys and the lot are dark to the height of the lowest neighbour; the sky shows above.
    const sorted = [...fronts].sort((a, b) => a.x0 - b.x0);
    for (let i = 0; i + 1 < sorted.length; i++) {
      const [a, b] = [sorted[i], sorted[i + 1]];
      if (b.x0 - a.x1 < 0.1) continue;
      rect(a.x1, b.x0, 0, Math.min(a.height, b.height) * 0.8, '#08090c');
      if (b.x0 - a.x1 > 8) {
        // The vacant lot: a board fence along the sidewalk, the wanted poster on it by the agency.
        rect(a.x1, b.x0, 0, 2.4, '#1a1612');
        for (let x = a.x1; x < b.x0; x += 1.2) rect(x, x + 0.05, 0, 2.4, '#0e0c0a');
        if (far === 'north' && a.x1 < -36 && b.x0 > -36) rect(-36.55, -35.45, 1.22, 1.97, '#c8b890');
      }
    }
    for (const f of fronts) {
      const rnd = mulberry32(Math.round(f.x0 * 31 + 7));
      rect(f.x0, f.x1, 0, f.height, FRONT_COLOURS[f.style]);
      rect(f.x0 - 0.1, f.x1 + 0.1, f.height - 0.7, f.height - 0.45, 'rgba(0, 0, 0, 0.55)'); // the cornice's shadow
      const w = f.x1 - f.x0;
      const nb = Math.max(2, Math.round((w - 1.5) / 3.4));
      const bays = f.bays ?? Array.from({ length: nb }, (_, i) => f.x0 + (w * (i + 0.5)) / nb);
      const winH = Math.min(1.7, f.floorH - 1.2);
      for (let fl = 1; fl < f.floors; fl++) {
        const y = f.ground + (fl - 1) * f.floorH + 0.8;
        for (const bx of bays) {
          const r = rnd();
          const col = r < 0.26 ? '#f0b866' : r < 0.31 ? '#7aa0d8' : r < 0.4 ? '#5a3e24' : '#0a0a0d';
          rect(bx - 0.5, bx + 0.5, y, y + winH, col);
          if (r < 0.4) rect(bx - 0.5, bx + 0.5, y + winH * (0.5 + rnd() * 0.4), y + winH, 'rgba(0, 0, 0, 0.5)'); // a blind
        }
      }
      // The street floor: a shop lit or shuttered, the door dark.
      const mid = (f.x0 + f.x1) / 2;
      const lit = rnd() < 0.55;
      rect(f.x0 + 0.6, f.x1 - 0.6, 0.3, 3.0, lit ? '#c89a5a' : '#2e2e30');
      if (!lit) for (let y = 0.4; y < 3; y += 0.25) rect(f.x0 + 0.6, f.x1 - 0.6, y, y + 0.07, 'rgba(0, 0, 0, 0.45)');
      rect(mid - 0.7, mid + 0.7, 0, 2.6, '#070707');
      if (f.model === 'hotel') dressHotel(f);
      else if (f.model === 'pierce_hart') dressAgency(f);
      else if (f.sign) glowText(f.sign[0], mid, 3.55, 0.42, f.sign[1], w - 1.2);
    }

    function dressHotel(f: Facade): void {
      const at = (local: number) => (f.x0 + f.x1) / 2 + (far === 'south' ? -local : local);
      rect(at(-3.5), at(3.5), 3.9, 4.7, '#7a0e0e'); // the marquee
      glowText(f.sign?.[0] ?? '', at(0), 4.3, 0.5, '#ffe4d8', 6.8);
      rect(at(-1.9), at(1.9), 0, 3.9, '#d0a060'); // the lobby behind the revolving door
      blade(at(10), f.ground + f.floorH + 0.4, f.ground + 5 * f.floorH + 1, 'HOTEL', '#ff5a4f');
      // 309, the corner bay on the 3rd floor: dark, one glint of glass (the lens).
      const y = f.ground + f.floorH + 0.8;
      rect(at(8.75) - 0.5, at(8.75) + 0.5, y, y + 1.7, '#040406');
      rect(at(8.75) - 0.05, at(8.75) + 0.05, y + 0.25, y + 0.33, '#e8f0ff');
      // The fire escape down from the 3rd floor, 305's way out.
      for (const fl of [1, 2]) {
        const ly = f.ground + (fl - 1) * f.floorH;
        rect(at(3.75), at(6.75), ly - 0.05, ly + 0.05, '#050505');
        rect(at(3.75), at(6.75), ly + 0.95, ly + 1.0, '#050505');
      }
    }

    function dressAgency(f: Facade): void {
      const at = (local: number) => (f.x0 + f.x1) / 2 + (far === 'south' ? -local : local);
      // The front office (the room, at the street): both shop windows lit behind blinds let half down, the firm in gold
      // on the glass, the bronze transom over them; the door dark between.
      for (const s of [-1, 1]) {
        rect(at(s * 2.0), at(s * 6.1), 0.9, 3.4, '#e0aa5c');
        for (let k = 0; k < 12; k++) rect(at(s * 2.0), at(s * 6.1), 2.7 - k * 0.07, 2.73 - k * 0.07, 'rgba(60, 40, 16, 0.6)');
        rect(at(s * 2.0), at(s * 6.1), 2.75, 2.81, '#5a4426');
        glowText(s < 0 ? 'PIERCE & HART' : 'DISCREET INQUIRIES', at(s * 4.05), 1.6, 0.24, '#e0b050', 3.4);
      }
      glowText('PIERCE & HART', at(0), 3.62, 0.24, '#d8c8a0', 2.8);
      blade(at(-3.2), f.ground + 0.5, f.ground + 6.3, 'DETECTIVES', '#ffb040');
    }
  });
}

/** Frames in one walk cycle (two steps), and the kinds of passer-by in the atlas (one row each). */
export const WALK_FRAMES = 8;
export const WALK_KINDS = 3;
const CELL_W = 64;
const CELL_H = 128;

/**
 * The passers-by's flipbook: WALK_KINDS rows (a man in hat and coat, a woman in a cloche and a long coat, a man under
 * an umbrella) of WALK_FRAMES frames, each a white silhouette on clear facing +x; the material tints it black. The
 * legs swing from the hip with the knee folding on the swing, the arms swing against them, the coat's hem follows the
 * knees, and the whole figure rides up and down on the straight stance leg, so the bob is in the frames.
 */
export function walkCycleTexture(): THREE.Texture {
  const t = paint(CELL_W * WALK_FRAMES, CELL_H * WALK_KINDS, (c) => {
    c.clearRect(0, 0, CELL_W * WALK_FRAMES, CELL_H * WALK_KINDS);
    c.fillStyle = c.strokeStyle = '#ffffff';
    c.lineCap = c.lineJoin = 'round';
    for (let kind = 0; kind < WALK_KINDS; kind++)
      for (let f = 0; f < WALK_FRAMES; f++) drawWalker(c, f * CELL_W, kind * CELL_H, kind, (f / WALK_FRAMES) * Math.PI * 2);
  });
  // No mipmaps: they'd bleed the frames into each other; the cut-out edge is smooth enough from a window.
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return t;
}

function drawWalker(c: CanvasRenderingContext2D, ox: number, oy: number, kind: number, p: number): void {
  const woman = kind === 1;
  const umbrella = kind === 2;
  const L1 = woman ? 19 : 20; // thigh, shin (px; the cell is 1.9 m tall)
  const L2 = woman ? 21 : 21;
  const swing = woman ? 0.36 : 0.42;
  const ground = oy + 126;
  const hx = ox + 30;
  // Each leg: the thigh swings sin(q); the knee folds while the leg comes forward (cos q > 0).
  const legs = [0, 1].map((j) => {
    const q = p + j * Math.PI;
    const th = swing * Math.sin(q);
    const sh = th - 0.95 * Math.max(0, Math.cos(q));
    return { kx: Math.sin(th) * L1, ky: Math.cos(th) * L1, fx: Math.sin(th) * L1 + Math.sin(sh) * L2, fy: Math.cos(th) * L1 + Math.cos(sh) * L2 };
  });
  const hy = ground - Math.max(legs[0].fy, legs[1].fy); // the stance foot is on the ground: the bob
  const line = (w: number, pts: number[]) => {
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.stroke();
  };
  for (const l of legs) {
    line(woman ? 4.5 : 6, [hx, hy, hx + l.kx, hy + l.ky, hx + l.fx, hy + l.fy]);
    line(woman ? 3 : 4, [hx + l.fx - 1, hy + l.fy, hx + l.fx + (woman ? 4 : 6), hy + l.fy]); // the shoe
  }
  // The coat: from the shoulders, leaning a little into the walk, its hem out over the knees.
  const sx = hx + 3;
  const sy = hy - 40;
  const hemY = hy + (woman ? 27 : 19);
  const at = (l: (typeof legs)[0]) => (woman ? (l.kx + l.fx) * 0.5 : l.kx);
  const front = Math.max(woman ? 9 : 8, Math.max(at(legs[0]), at(legs[1])) + 3);
  const back = Math.min(woman ? -9 : -8, Math.min(at(legs[0]), at(legs[1])) - 3);
  c.beginPath();
  c.moveTo(sx - (woman ? 6 : 8), sy);
  c.lineTo(sx + (woman ? 5 : 7), sy);
  c.lineTo(hx + (woman ? 5 : 7), hy - 14); // the waist
  c.lineTo(hx + front, hemY);
  c.lineTo(hx + back, hemY);
  c.lineTo(hx - (woman ? 6 : 8), hy - 14);
  c.closePath();
  c.fill();
  // The arms, swinging against the legs; the umbrella man holds his up in front of him.
  const arm = (a: number) => line(5, [sx, sy + 3, sx + Math.sin(a) * 15, sy + 3 + Math.cos(a) * 15, sx + Math.sin(a * 1.4) * 29, sy + 3 + Math.cos(a * 1.4) * 28]);
  arm(-0.45 * Math.sin(p));
  if (umbrella) line(5, [sx, sy + 3, sx + 9, sy + 14, sx + 5, sy + 5]);
  else arm(0.45 * Math.sin(p));
  // The neck, the head; the hat, or the cloche, or the umbrella over it all.
  line(5, [sx, sy, sx + 1, sy - 5]);
  c.beginPath();
  c.arc(sx + 1, sy - 11, woman ? 6.5 : 7, 0, Math.PI * 2);
  c.fill();
  if (umbrella) {
    line(2, [sx + 5, sy + 5, sx + 3, sy - 30]);
    c.beginPath();
    c.ellipse(sx + 3, sy - 26, 26, 11, 0, Math.PI, 0);
    c.fill();
  } else if (woman) {
    c.beginPath();
    c.ellipse(sx + 1, sy - 15, 8.5, 6, 0, Math.PI, 0); // the cloche
    c.fill();
    line(3, [sx - 8, sy - 14, sx + 10, sy - 14]);
  } else {
    line(3, [sx - 11, sy - 17, sx + 13, sy - 17]); // the brim, and the crown
    c.fillRect(sx - 6, sy - 26, 13, 9);
  }
}

/**
 * The passers-by's material: the flipbook cut out (alpha test) and painted one dark ink, no fog, no lights. Instanced:
 * each instance's `iCell` is (atlas cell, facing ±1); the mirror is done in the UVs, so the plane's face stays front.
 */
function walkerMaterial(bag: ResourceBag): THREE.ShaderMaterial {
  return bag.track(
    new THREE.ShaderMaterial({
      uniforms: { map: { value: bag.track(walkCycleTexture()) }, ink: { value: new THREE.Color(0x0b0b0e) } },
      vertexShader: /* glsl */ `
        attribute vec2 iCell;
        varying vec2 vUv;
        void main() {
          float row = floor((iCell.x + 0.5) / ${WALK_FRAMES.toFixed(1)});
          float col = iCell.x - row * ${WALK_FRAMES.toFixed(1)};
          float u = iCell.y < 0.0 ? 1.0 - uv.x : uv.x;
          vUv = vec2((col + u) / ${WALK_FRAMES.toFixed(1)}, 1.0 - (row + 1.0 - uv.y) / ${WALK_KINDS.toFixed(1)});
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        uniform vec3 ink;
        varying vec2 vUv;
        void main() {
          if (texture2D(map, vUv).a < 0.5) discard;
          gl_FragColor = vec4(ink, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
}

/**
 * The Riverside's 3rd-floor corridor window (spec 0032): it looks down into the 3 m alley between the hotel and Sal's.
 * Sal's brick side wall just across, the wet alley floor a long way down, the street at the alley's mouth to the right
 * (the fence and the steel door in it), and the Eye's field-telephone wire from 309 coming round the
 * front corner and running down the hotel's wall to that door. Lit by its own glow, like the street views.
 * `wall`, `from`, `to` as for buildStreetView; `mouth` is how far right of the window's middle the building line is.
 */
export function buildAlleyView(k: RoomKit, bag: ResourceBag, side: Side, wall: number, from: number, to: number, below: number, mouth: number): void {
  const g = new THREE.Group();
  g.rotation.y = { n: 0, s: Math.PI, e: -Math.PI / 2, w: Math.PI / 2 }[side];
  if (side === 'n' || side === 's') g.position.z = wall;
  else g.position.x = wall;
  k.group.add(g);
  if (side === 's' || side === 'w') [from, to] = [-to, -from];
  const cx = (from + to) / 2;
  const WIDTH = 3;
  const x0 = cx - 16;
  const x1 = cx + mouth;
  // Sal's side wall: soot-dark brick, a few small windows, one lit.
  const brick = paint(512, 256, (c, w, h) => {
    c.fillStyle = '#4a3022';
    c.fillRect(0, 0, w, h);
    // The street's light coming in at the mouth (the right), falling off into the dark back of the alley.
    const spill = c.createLinearGradient(0, 0, w, 0);
    spill.addColorStop(0, 'rgba(0, 0, 0, 0.7)');
    spill.addColorStop(0.7, 'rgba(0, 0, 0, 0.15)');
    spill.addColorStop(1, 'rgba(255, 200, 130, 0.25)');
    c.fillStyle = spill;
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(0, 0, 0, 0.35)';
    for (let y = 0; y < h; y += 6) c.fillRect(0, y, w, 1);
    for (const [x, y, lit] of [[60, 60, false], [200, 60, true], [340, 60, false], [60, 170, false], [340, 170, false]] as const) {
      c.fillStyle = lit ? '#b08040' : '#08080a';
      c.fillRect(x, y, 26, 40);
    }
    grime(c, w, h, 1.5);
  });
  const H = below + 6;
  const wallMat = bag.track(new THREE.MeshBasicMaterial({ map: bag.track(brick), color: 0xffffff }));
  k.plane(g, wallMat, x1 - x0, H, (x0 + x1) / 2, H / 2 - below, -WIDTH, 0);
  // The alley floor: black and wet, a sheen where the street light gets in.
  const floorMat = bag.track(new THREE.MeshBasicMaterial({ color: 0x1e2026 }));
  const fl = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(x1 - x0, WIDTH)), floorMat);
  fl.rotation.x = -Math.PI / 2;
  fl.position.set((x0 + x1) / 2, -below, -WIDTH / 2);
  g.add(fl);
  const sheen = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(4, WIDTH)), bag.track(new THREE.MeshBasicMaterial({ color: 0x6a5a40, transparent: true, opacity: 0.6, depthWrite: false })));
  sheen.rotation.x = -Math.PI / 2;
  sheen.position.set(x1 - 2, -below + 0.01, -WIDTH / 2);
  g.add(sheen);
  // The mouth: the street's light beyond the fence, the fence across and the steel door in it.
  const glow = bag.track(new THREE.MeshBasicMaterial({ color: 0x9a7a52 }));
  k.plane(g, glow, 8, H, x1 + 4, H / 2 - below, -WIDTH - 0.5, 0);
  const iron = bag.track(new THREE.MeshBasicMaterial({ color: 0x050505 }));
  const fence = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(WIDTH, 2.6)), bag.track(new THREE.MeshBasicMaterial({ color: 0x3a3c3e, side: THREE.DoubleSide })));
  fence.rotation.y = Math.PI / 2;
  fence.position.set(x1, -below + 1.3, -WIDTH / 2);
  g.add(fence);
  k.block(g, bag.track(new THREE.MeshBasicMaterial({ color: 0x2a2d2c })), 0.08, 2.2, 1.1, x1 - 0.06, -below, -1.6); // the door, from behind
  // The wire: out of 309 round the front corner, down the hotel's wall in a long sag, into the top of the door.
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(x1 + 0.2, 0.6, -0.1),
    new THREE.Vector3(x1 - 1.2, -1.5, -0.12),
    new THREE.Vector3(x1 - 1.0, -below * 0.6, -0.4),
    new THREE.Vector3(x1 - 0.3, -below + 2.25, -1.4),
  ]);
  g.add(new THREE.Mesh(bag.track(new THREE.TubeGeometry(curve, 24, 0.012, 4)), iron));
  // The rain, falling down the slot between the walls.
  const drops = 160;
  const pos = new Float32Array(drops * 6);
  const reset = (i: number, y: number) => {
    const x = x0 + Math.random() * (x1 - x0);
    const z = -0.4 - Math.random() * (WIDTH - 0.6);
    pos.set([x, y, z, x + 0.02, y + 0.3, z], i * 6);
  };
  for (let i = 0; i < drops; i++) reset(i, -below + Math.random() * (below + 4));
  const rainGeo = bag.track(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const rain = new THREE.LineSegments(rainGeo, bag.track(new THREE.LineBasicMaterial({ color: 0x6a7484, transparent: true, opacity: 0.14 })));
  rain.frustumCulled = false;
  g.add(rain);
  k.every((dt) => {
    for (let i = 0; i < drops; i++) {
      pos[i * 6 + 1] -= dt * 10;
      pos[i * 6 + 4] -= dt * 10;
      if (pos[i * 6 + 1] < -below) reset(i, 4);
    }
    rainGeo.attributes['position'].needsUpdate = true;
  });
}

/**
 * Out of the back of a north-row building (spec 0032; the agency's back windows): the back lot, wet cinders, a board
 * fence lit by a lamp and a couple of ash cans; 11 m off the El's stone piers (every 12 m of world x, a lamp on each),
 * its deck and lamps, a train going over now and then; between the piers the river and the far bank's lights. Lit by
 * its own glow, no scene lights.
 * `wall`, `from`, `to` as for buildStreetView; `o` places it on the map (its `back` flag set).
 */
export function buildBackView(k: RoomKit, bag: ResourceBag, side: Side, wall: number, from: number, to: number, o: Pick<Outlook, 'row' | 'x' | 'back'>): void {
  const g = new THREE.Group();
  g.rotation.y = { n: 0, s: Math.PI, e: -Math.PI / 2, w: Math.PI / 2 }[side];
  if (side === 'n' || side === 's') g.position.z = wall;
  else g.position.x = wall;
  k.group.add(g);
  if (side === 's' || side === 'w') [from, to] = [-to, -from];
  const cx = (from + to) / 2;
  const len = to - from + 30;
  const EL = 11; // the back wall (z -25) to the railway's centre line (RAILWAY.z -36)
  const basic = (color: number) => bag.track(new THREE.MeshBasicMaterial({ color }));
  const flat = (mat: THREE.Material, w: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(bag.track(new THREE.PlaneGeometry(w, d)), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    g.add(m);
  };
  // Glows: one soft spot, added over whatever is behind it (the lamps and lights here light nothing in the scene).
  const glowTex = bag.track(
    paint(64, 64, (c) => {
      const grad = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      c.fillStyle = grad;
      c.fillRect(0, 0, 64, 64);
    }),
  );
  const glow = (color: number, size: number, x: number, y: number, z: number, opacity = 0.7) => {
    const m = new THREE.Mesh(
      bag.track(new THREE.PlaneGeometry(size, size)),
      bag.track(new THREE.MeshBasicMaterial({ map: glowTex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending })),
    );
    m.position.set(x, y, z);
    m.renderOrder = 1;
    g.add(m);
  };
  // The lot, and a sheen of puddles in it, under the lamp over the next yard's back door.
  flat(basic(0x2a2a2e), len, EL + 20, cx, 0, -(EL + 20) / 2);
  const puddle = bag.track(new THREE.MeshBasicMaterial({ color: 0x6a6450, transparent: true, opacity: 0.55, depthWrite: false }));
  for (const [dx, dz, w] of [[-2, -3, 2.4], [3, -4.6, 3.2], [-6, -4.2, 2]] as const) flat(puddle, w, w * 0.4, cx + dx, 0.01, dz);
  // The fence across the back of the lot, boards and gaps, lit by that lamp; two ash cans by it.
  const fence = paint(512, 64, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    for (let x = 0; x < w; x += 14) {
      c.fillStyle = Math.random() < 0.08 ? 'rgba(0,0,0,0)' : `rgb(${96 + Math.random() * 24}, ${78 + Math.random() * 18}, ${58 + Math.random() * 14})`;
      c.fillRect(x, Math.random() * 6, 12, h);
    }
  });
  const fenceMat = bag.track(new THREE.MeshBasicMaterial({ map: bag.track(fence), alphaTest: 0.5 }));
  k.plane(g, fenceMat, len, 2.2, cx, 1.1, -5.5, 0);
  const can = basic(0x4a4c4e);
  for (const dx of [1.2, 1.8]) k.rod(g, can, 0.28, 0.75, cx + dx, 0, -4.9);
  k.rod(g, basic(0x141414), 0.04, 3.2, cx + 0.6, 0, -5.4);
  k.sphere(g, basic(0xffe0a0), 0.12, cx + 0.6, 3.2, -5.2);
  glow(0xffc070, 7, cx + 0.6, 2.2, -5.35, 0.55); // its light on the fence
  // The El: piers on the map's 12 m spacing, a lamp on each, the deck's underside and its lamps.
  const stone = basic(0x5a544c);
  const view = (wx: number) => worldToView(o, cx, wx);
  const w0 = Math.min(viewToWorld(o, cx, cx - len / 2), viewToWorld(o, cx, cx + len / 2));
  const w1 = Math.max(viewToWorld(o, cx, cx - len / 2), viewToWorld(o, cx, cx + len / 2));
  const lamp = basic(0xffc870);
  for (let wx = Math.ceil(w0 / 12) * 12; wx <= w1; wx += 12) {
    k.block(g, stone, 1.8, 13.8, 6, view(wx), 0, -EL);
    k.sphere(g, lamp, 0.14, view(wx), 4.2, -EL + 3.15);
    glow(0xffb050, 4, view(wx), 4.2, -EL + 3.2, 0.6);
  }
  k.block(g, stone, len, 1.2, 7, cx, 13.8, -EL);
  for (let wx = Math.ceil((w0 - 6) / 12) * 12 + 6; wx <= w1; wx += 12) {
    k.sphere(g, lamp, 0.15, view(wx), 13.6, -EL + 3.1);
    glow(0xffb050, 3, view(wx), 13.4, -EL + 3.2, 0.5);
  }
  // A train going over now and then: a band of lit windows along the deck.
  const train = new THREE.Group();
  k.block(train, basic(0x2a2e32), 40, 3.2, 2.9, 0, 15, 0);
  k.block(train, basic(0xffd080), 38, 0.8, 2.95, 0, 16.1, 0);
  train.position.set(cx - len, 0, -EL);
  g.add(train);
  let trainWait = 5;
  // The river under the El, the far bank's lights low across it, their long reflections; the sky over all.
  flat(basic(0x0e1218), len * 3, 60, cx, 0.02, -EL - 3.5 - 30);
  const far = basic(0xffd090);
  for (let i = 0; i < 22; i++) {
    const fx = cx + (i - 11) * 4.5 + Math.sin(i * 7) * 2;
    const fy = 1.5 + Math.abs(Math.sin(i * 3)) * 4;
    k.sphere(g, far, 0.4, fx, fy, -70);
    glow(0xffc070, 5, fx, fy, -69.8, 0.5);
    const streak = new THREE.Mesh(
      bag.track(new THREE.PlaneGeometry(0.6, 14)),
      bag.track(new THREE.MeshBasicMaterial({ color: 0xc08a40, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })),
    );
    streak.rotation.x = -Math.PI / 2;
    streak.position.set(fx, 0.05, -62);
    g.add(streak);
  }
  k.plane(g, basic(0x141a28), len * 4, 60, cx, 20, -80, 0);
  // The rain, falling in the lot.
  const drops = 220;
  const pos = new Float32Array(drops * 6);
  const reset = (i: number, y: number) => {
    const x = cx + (Math.random() - 0.5) * 14;
    const z = -0.6 - Math.random() * 8;
    pos.set([x, y, z, x + 0.02, y + 0.3, z], i * 6);
  };
  for (let i = 0; i < drops; i++) reset(i, Math.random() * 6);
  const rainGeo = bag.track(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const rain = new THREE.LineSegments(rainGeo, bag.track(new THREE.LineBasicMaterial({ color: 0x6a7484, transparent: true, opacity: 0.12 })));
  rain.frustumCulled = false;
  g.add(rain);
  k.every((dt) => {
    for (let i = 0; i < drops; i++) {
      pos[i * 6 + 1] -= dt * 10;
      pos[i * 6 + 4] -= dt * 10;
      if (pos[i * 6 + 1] < 0) reset(i, 6);
    }
    rainGeo.attributes['position'].needsUpdate = true;
    trainWait -= dt;
    if (trainWait < 0) train.position.x += dt * 14;
    if (train.position.x > cx + len) {
      train.position.x = cx - len;
      trainWait = 15 + Math.random() * 15;
    }
  });
}
