import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { ResourceBag } from '../kit';
import { grime, paint, RoomKit } from './room-kit';

/**
 * What makes the Last Call lived in (2026-12-16): a real mirror behind the bottles, smoke hanging under the ceiling,
 * pint glasses with a head on them, beer mats, ashtrays with their ends, a towel by the taps, a paper on a table.
 */
export class BarDressing {
  private readonly glass: THREE.Material;
  private readonly beer: THREE.Material;
  private readonly foam: THREE.Material;
  private readonly pintGeo: THREE.LatheGeometry;
  private readonly beerGeo: THREE.LatheGeometry;
  private readonly matMats: THREE.Material[];
  private readonly ashMat: THREE.Material;
  private readonly buttMat: THREE.Material;

  constructor(
    private readonly k: RoomKit,
    private readonly bag: ResourceBag,
  ) {
    this.glass = bag.track(
      new THREE.MeshStandardMaterial({ color: 0xd8e8ee, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.28, depthWrite: false }),
    );
    this.beer = bag.track(new THREE.MeshStandardMaterial({ color: 0x9a5a12, roughness: 0.15, transparent: true, opacity: 0.88, emissive: 0x2a1404 }));
    this.foam = bag.track(new THREE.MeshStandardMaterial({ color: 0xf0e6cc, roughness: 0.9 }));
    // A pint: narrow at the foot, a bulge near the lip (a nonic), 15 cm.
    const prof = [[0.0, 0], [0.03, 0], [0.032, 0.01], [0.036, 0.11], [0.04, 0.13], [0.038, 0.15]].map(([r, y]) => new THREE.Vector2(r, y));
    this.pintGeo = bag.track(new THREE.LatheGeometry(prof, 14));
    const bp = [[0.0, 0.005], [0.029, 0.005], [0.034, 0.1], [0.0, 0.1]].map(([r, y]) => new THREE.Vector2(r, y));
    this.beerGeo = bag.track(new THREE.LatheGeometry(bp, 14));
    this.matMats = ['#7a1a14', '#1a3a5a', '#d8c890'].map((col, i) =>
      k.std(0xffffff, 0.9, 0, {
        map: bag.track(
          paint(64, 64, (c, w, h) => {
            c.fillStyle = col;
            c.fillRect(0, 0, w, h);
            c.strokeStyle = i === 2 ? '#5a1a10' : '#e8dcb0';
            c.lineWidth = 4;
            c.beginPath();
            c.arc(32, 32, 20, 0, Math.PI * 2);
            c.stroke();
            c.fillStyle = c.strokeStyle;
            c.fillRect(18, 29, 28, 6);
            grime(c, w, h, 0.8);
          }),
        ),
      }),
    );
    this.ashMat = k.std(0x2a2a2a, 0.35, 0.6);
    this.buttMat = k.std(0xd8cfb8, 0.9);
  }

  /** A pint glass at (x, y, z) in the room, `fill` of it beer (0 = drained, foam lacing only). */
  pint(x: number, y: number, z: number, fill = 0.8, parent: THREE.Object3D = this.k.group): THREE.Group {
    const p = new THREE.Group();
    p.position.set(x, y, z);
    const gl = new THREE.Mesh(this.pintGeo, this.glass);
    gl.renderOrder = 2;
    p.add(gl);
    if (fill > 0.05) {
      const b = new THREE.Mesh(this.beerGeo, this.beer);
      b.scale.y = fill * 1.25;
      p.add(b);
      const head = new THREE.Mesh(this.bag.track(new THREE.CylinderGeometry(0.035, 0.034, 0.015, 14)), this.foam);
      head.position.y = 0.005 + 0.1 * fill * 1.25 + 0.006;
      p.add(head);
    }
    parent.add(p);
    return p;
  }

  /** A beer mat under where a glass goes. */
  mat(x: number, y: number, z: number): void {
    const m = this.k.block(this.k.group, this.matMats[Math.floor(Math.random() * 3)], 0.1, 0.003, 0.1, x, y, z);
    m.rotation.y = Math.random() * Math.PI;
    m.castShadow = false;
  }

  /** An ashtray with `n` stubbed-out ends in it. */
  ashtray(x: number, y: number, z: number, n = 3): void {
    const k = this.k;
    k.rod(k.group, this.ashMat, 0.06, 0.02, x, y, z);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = k.rod(k.group, this.buttMat, 0.005, 0.03, x + Math.cos(a) * 0.035, y + 0.022, z + Math.sin(a) * 0.035);
      b.rotation.z = Math.PI / 2 - 0.3;
      b.rotation.y = a;
      b.castShadow = false;
    }
  }

  /** The mirror behind the bottles: it really reflects the room (Thomas included), dimmed and a little smoky. */
  mirror(w: number, h: number, x: number, y: number, z: number, rotY: number): void {
    if (typeof document === 'undefined') return;
    const m = new Reflector(this.bag.track(new THREE.PlaneGeometry(w, h)), {
      textureWidth: 768,
      textureHeight: 384,
      color: 0x6a645a,
      clipBias: 0.003,
    });
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    this.k.group.add(m);
    // Age on the glass: a faint silvering loss round the edges, over the reflection.
    const age = paint(256, 128, (c, cw, ch) => {
      const gr = c.createRadialGradient(cw / 2, ch / 2, ch * 0.3, cw / 2, ch / 2, cw * 0.6);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(1, 'rgba(20,16,10,0.75)');
      c.fillStyle = gr;
      c.fillRect(0, 0, cw, ch);
      grime(c, cw, ch, 0.6);
    });
    const over = this.k.plane(
      this.k.group,
      this.bag.track(new THREE.MeshBasicMaterial({ map: this.bag.track(age), transparent: true, depthWrite: false })),
      w,
      h,
      x,
      y,
      z,
      rotY,
    );
    over.translateZ(0.004);
    over.castShadow = false;
  }

  /** Tobacco smoke under the ceiling: soft sheets that drift and turn, thickest round the lamps. */
  smoke(spots: readonly { x: number; z: number; y: number; r: number }[]): void {
    const tex = this.bag.track(
      paint(256, 256, (c, w, h) => {
        for (let i = 0; i < 40; i++) {
          const x = w / 2 + (Math.random() - 0.5) * w * 0.6;
          const y = h / 2 + (Math.random() - 0.5) * h * 0.6;
          const r = 20 + Math.random() * 60;
          const gr = c.createRadialGradient(x, y, 0, x, y, r);
          gr.addColorStop(0, 'rgba(255,255,255,0.10)');
          gr.addColorStop(1, 'rgba(255,255,255,0)');
          c.fillStyle = gr;
          c.fillRect(0, 0, w, h);
        }
      }),
    );
    const sheets: { m: THREE.Sprite; spin: number; bob: number; y: number }[] = [];
    for (const s of spots) {
      for (let i = 0; i < 3; i++) {
        const mat = this.bag.track(
          new THREE.SpriteMaterial({ map: tex, color: 0xb8a890, transparent: true, opacity: 0.06, depthWrite: false, rotation: Math.random() * 6 }),
        );
        const m = new THREE.Sprite(mat);
        m.scale.setScalar(s.r * (1.0 + Math.random() * 0.6));
        const y = s.y + (Math.random() - 0.5) * 0.4;
        m.position.set(s.x + (Math.random() - 0.5) * s.r * 0.6, y, s.z + (Math.random() - 0.5) * s.r * 0.6);
        m.renderOrder = 3;
        this.k.group.add(m);
        sheets.push({ m, spin: (Math.random() - 0.5) * 0.05, bob: Math.random() * 6, y });
      }
    }
    this.k.every((dt, t) => {
      for (const s of sheets) {
        s.m.material.rotation += s.spin * dt;
        s.m.position.y = s.y + Math.sin(t * 0.2 + s.bob) * 0.06;
      }
    });
  }

  /** The towel the barman wipes with, folded over the counter's edge. */
  towel(x: number, y: number, z: number): void {
    const t = this.k.block(this.k.group, this.k.std(0xe8e0d0, 0.95), 0.06, 0.004, 0.3, x, y, z);
    t.castShadow = false;
    const fold = this.k.block(this.k.group, this.k.std(0xddd4c0, 0.95), 0.004, 0.14, 0.3, x - 0.03, y - 0.14, z);
    fold.castShadow = false;
  }

  /** Yesterday's paper, folded on a table. */
  paper(x: number, y: number, z: number, rotY: number): void {
    const tex = this.bag.track(
      paint(128, 96, (c, w, h) => {
        c.fillStyle = '#d8d0b8';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#2a2622';
        c.fillRect(8, 8, w - 16, 12);
        for (let yy = 28; yy < h - 6; yy += 5) for (let col = 0; col < 3; col++) c.fillRect(8 + col * 38, yy, 32 - Math.random() * 6, 2);
        c.fillStyle = '#5a5650';
        c.fillRect(46, 28, 36, 26);
        grime(c, w, h, 0.5);
      }),
    );
    const p = this.k.block(this.k.group, this.k.std(0xffffff, 0.9, 0, { map: tex }), 0.32, 0.006, 0.24, x, y, z);
    p.rotation.y = rotY;
    p.castShadow = false;
  }
}

