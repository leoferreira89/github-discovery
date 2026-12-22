import * as THREE from 'three';
import type { Aabb } from '../collision';
import type { Player } from '../player';
import type { Guard, GuardSystem } from './guards';
import { AWARE, EYE_HEIGHT, forwardOf } from './perception';
import { sightPast, soundPast } from './sight-grid';

/**
 * What the enemies sense, drawn over the game (spec 0057 P13): for us, never for the player. Loaded only when asked
 * for, from the console: `engine.ai.overlay(true)`, `engine.ai.explain('walker')`.
 *
 * - on the ground, each man's cone: yellow where he looks, grey the corner of his eye;
 * - from his eyes to Thomas's head, chest and hips: green clear, yellow through wire, red blocked;
 * - over his head, how sure he is (the bar), and what holds it back;
 * - every box near Thomas: white hides him, yellow is seen through, blue is an invisible wall;
 * - along the ground, the way he is walking: blue, red while he is stuck;
 * - each sound a ring where it was made; a line to every man who heard it.
 */
const BOXES_WITHIN = 25;
const NOISE_STAYS = 2.5;
const LOG = 40;

const COLOR = { clear: 0x40ff60, part: 0xffd040, blocked: 0xff4030, focus: 0xffe070, side: 0x808890, hides: 0xffffff, unseen: 0x4080ff, noise: 0xff80ff, path: 0x40e0ff } as const;

interface Noise {
  x: number;
  y: number;
  z: number;
  radius: number;
  heard: readonly Guard[];
  age: number;
}

export class AiDebug {
  private readonly lines: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly tint = new THREE.Color();
  private noises: Noise[] = [];
  private readonly log = new Map<string, string[]>();
  private readonly last = new Map<Guard, { state: string; step: number }>();
  private time = 0;
  private hooked: GuardSystem | null = null;

  constructor(private readonly scene: THREE.Scene) {
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.6, fog: false, toneMapped: false }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 999;
    scene.add(this.lines);
  }

  /** What each man has been thinking, newest last. */
  explain(id: string): string {
    return (this.log.get(id) ?? ['nothing yet']).join('\n');
  }

  update(dt: number, guards: GuardSystem, player: Player, boxes: readonly Aabb[]): void {
    this.time += dt;
    if (this.hooked !== guards) {
      this.hooked = guards;
      this.last.clear();
      this.log.clear();
      guards.onNoise = (x, y, z, radius, heard) => {
        this.noises.push({ x, y, z, radius, heard, age: 0 });
        for (const g of heard) this.write(g, `heard something ${Math.hypot(g.enemy.position.x - x, g.enemy.position.z - z).toFixed(1)} m off (it carries ${radius.toFixed(1)})`);
      };
    }
    this.pos.length = this.col.length = 0;
    for (const g of guards.guards) if (g.alive) this.man(g, player);
    this.solids(player.position, boxes, guards.world.loose);
    this.noises = this.noises.filter((n) => (n.age += dt) < NOISE_STAYS);
    for (const n of this.noises) {
      this.ring(n.x, n.y + 0.1, n.z, n.radius, COLOR.noise);
      for (const g of n.heard) this.line(n.x, n.y + 0.3, n.z, g.enemy.position.x, g.enemy.position.y + EYE_HEIGHT, g.enemy.position.z, COLOR.noise);
    }
    const geo = this.lines.geometry;
    geo.dispose(); // (its size changes every frame)
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
  }

  dispose(): void {
    if (this.hooked) this.hooked.onNoise = null;
    this.scene.remove(this.lines);
    this.lines.geometry.dispose();
    this.lines.material.dispose();
  }

  private man(g: Guard, player: Player): void {
    const e = g.enemy.position;
    const v = g.view;
    const fighting = g.state === 'alert' || g.state === 'warn';
    const cone = fighting ? AWARE.fight : AWARE.calm;
    this.fan(e, g.enemy.facing, cone.edge, 9, COLOR.side);
    this.fan(e, g.enemy.facing, cone.focus, 9, COLOR.focus);
    if (v.chest >= 0) {
      const at = new THREE.Vector3();
      for (const [see, point] of [[v.head, player.head(at).clone()], [v.chest, player.chest(at).clone()], [v.hips, player.hips(at).clone()]] as const) {
        this.line(e.x, e.y + EYE_HEIGHT, e.z, point.x, point.y, point.z, see === 0 ? COLOR.blocked : see < 1 ? COLOR.part : COLOR.clear);
      }
    }
    // The way he is walking, and how long he has made no headway.
    let from: { x: number; z: number } = e;
    for (const q of g.path) {
      this.line(from.x, e.y + 0.15, from.z, q.x, (q.y ?? e.y) + 0.15, q.z, g.stuck > 0.5 ? COLOR.blocked : COLOR.path);
      from = q;
    }
    // The meter: a bar 1 m long over his head, with a tick at "?" and at "goes to see".
    const f = forwardOf(g.enemy.facing + Math.PI / 2);
    const top = e.y + 2.25;
    const at = (k: number): [number, number, number] => [e.x + f.x * (k - 0.5), top, e.z + f.z * (k - 0.5)];
    const sure = g.state === 'alert' ? 1 : g.notice;
    this.line(...at(0), ...at(1), COLOR.side);
    if (sure > 0) for (const up of [0, 0.02, 0.04]) this.line(at(0)[0], top + up, at(0)[2], at(sure)[0], top + up, at(sure)[2], sure >= AWARE.go ? COLOR.blocked : COLOR.focus);
    for (const k of [AWARE.look, AWARE.go]) this.line(at(k)[0], top - 0.05, at(k)[2], at(k)[0], top + 0.1, at(k)[2], COLOR.hides);

    const step = g.notice >= AWARE.go ? 2 : g.notice >= AWARE.look ? 1 : 0;
    const was = this.last.get(g);
    if (!was || was.state !== g.state || was.step !== step) {
      if (was) this.write(g, `${was.state} -> ${g.state}, ${Math.round(g.notice * 100)}% sure: ${this.why(g)}`);
      this.last.set(g, { state: g.state, step });
    }
  }

  /** What he makes of Thomas now, in words. */
  private why(g: Guard): string {
    const v = g.view;
    if (v.felt) return 'feels him behind him';
    if (v.cone === 0) return 'not looking that way';
    if (v.chest < 0) return 'too far off to see';
    if (!v.seen) return 'hidden';
    const f = (n: number): string => n.toFixed(2);
    return `sees head ${f(v.head)} chest ${f(v.chest)} hips ${f(v.hips)}; eye ${f(v.cone * v.pitch)} light ${f(v.light)} stance ${f(v.stance)} motion ${f(v.motion)} = ${f(v.rate)}${v.clear ? ', a clear shot' : ''}`;
  }

  private write(g: Guard, text: string): void {
    const id = g.spec.id;
    const l = this.log.get(id) ?? [];
    l.push(`${this.time.toFixed(1)} s  ${text}`);
    if (l.length > LOG) l.shift();
    this.log.set(id, l);
  }

  private solids(p: THREE.Vector3, boxes: readonly Aabb[], loose: readonly Aabb[]): void {
    for (const b of [...boxes, ...loose]) {
      if (b.maxX < p.x - BOXES_WITHIN || b.minX > p.x + BOXES_WITHIN || b.maxZ < p.z - BOXES_WITHIN || b.minZ > p.z + BOXES_WITHIN) continue;
      const c = b.unseen ? COLOR.unseen : sightPast(b) > 0 ? COLOR.part : soundPast(b, p.y + EYE_HEIGHT) < 1 ? COLOR.hides : COLOR.side;
      const X = [b.minX, b.maxX];
      const Y = [b.minY, Math.min(b.maxY, 12)];
      const Z = [b.minZ, b.maxZ];
      for (const i of [0, 1]) {
        for (const j of [0, 1]) {
          this.line(X[0], Y[i], Z[j], X[1], Y[i], Z[j], c);
          this.line(X[i], Y[0], Z[j], X[i], Y[1], Z[j], c);
          this.line(X[i], Y[j], Z[0], X[i], Y[j], Z[1], c);
        }
      }
    }
  }

  private fan(at: THREE.Vector3, facing: number, half: number, r: number, color: number): void {
    const n = 8;
    let px = at.x;
    let pz = at.z;
    for (let i = 0; i <= n + 1; i++) {
      const f = forwardOf(facing - half + (2 * half * i) / n);
      const x = i > n ? at.x : at.x + f.x * r;
      const z = i > n ? at.z : at.z + f.z * r;
      this.line(px, at.y + 0.08, pz, x, at.y + 0.08, z, color);
      px = x;
      pz = z;
    }
  }

  private ring(x: number, y: number, z: number, r: number, color: number): void {
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const b = ((i + 1) / 32) * Math.PI * 2;
      this.line(x + Math.cos(a) * r, y, z + Math.sin(a) * r, x + Math.cos(b) * r, y, z + Math.sin(b) * r, color);
    }
  }

  private line(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number): void {
    this.pos.push(x0, y0, z0, x1, y1, z1);
    const c = this.tint.setHex(color);
    this.col.push(c.r, c.g, c.b, c.r, c.g, c.b);
  }
}
