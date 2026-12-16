import * as THREE from 'three';
import { Aabb, resolveAgainstWorld } from '../collision';
import { CONFIG } from '../config';
import { Enemy, hasLineOfSight } from '../enemy';
import { YARD_X } from '../map/layout';
import type { Physics } from '../physics';
import type { Player } from '../player';
import type { ThugLibrary } from '../thug-model';
import type { LootItem } from '../loot';
import { EnemyKind } from '../waves';

/**
 * The Eye's men in Chapter 1 (spec 0011), after VESPER's guards (`scripts/enemies/enemy.gd`):
 * - **lookouts** stand on the public street, watch Thomas and say something; they fight only once the peace is broken
 *   (a loud shot on the street, or one of them hurt);
 * - **yard** guards hold Delancey Freight: the first to see Thomas inside gives one warning, then they fight;
 * - **ambush** men come out of the black car hunting him, and leave after a while.
 * Guards see in a cone, less far in the dark (a shot-out lamp makes more of it, spec 0025) and less well when he crouches; they hear gunfire; they search where
 * they last saw him; a guard who sees a man go down comes running. Right behind one who hasn't seen him, [F] takes
 * him down without a sound.
 */
/** 'room': one of the Eye's men in a room of theirs (spec 0025): he sees Thomas, he draws. No warning. */
export type GuardRole = 'lookout' | 'yard' | 'ambush' | 'room';
export type GuardState = 'post' | 'patrol' | 'walk' | 'watch' | 'warn' | 'alert' | 'search' | 'leave';

export interface GuardSpec {
  id: string;
  role: GuardRole;
  x: number;
  z: number;
  /** Where he looks when nothing is happening (yaw, radians; see `yawTo`). */
  facing: number;
  kind: EnemyKind;
  /** VESPER's guard voice 1–5. */
  voice: number;
  gun?: 'pistol' | 'tommy';
  /** What a lookout says when Thomas walks by. */
  lines?: readonly string[];
  /** Clue in his pocket, found by searching the body. */
  carries?: string;
  /** Beat to walk, back and forth. */
  patrol?: readonly { x: number; z: number }[];
}

export class Guard {
  readonly enemy: Enemy;
  state: GuardState;
  role: GuardRole;
  post: { x: number; z: number; facing: number };
  target: { x: number; z: number } | null = null;
  lastSeen = new THREE.Vector3();
  /** Seconds since he last saw Thomas (in a fight). */
  unseen = 0;
  /** Seconds in the current state. */
  stateTime = 0;
  lineCooldown = 2 + Math.random() * 3;
  fireCooldown = 0.8 + Math.random() * 0.8;
  burst = 0;
  patrolIndex = 0;
  pause = 0;
  marker: THREE.Sprite;
  /** What is left in his pockets once he is down (spec 0016); null while he lives. */
  loot: LootItem[] | null = null;

  constructor(
    readonly spec: GuardSpec,
    enemy: Enemy,
    marker: THREE.Sprite,
  ) {
    this.enemy = enemy;
    this.role = spec.role;
    this.post = { x: spec.x, z: spec.z, facing: spec.facing };
    this.state = spec.patrol?.length ? 'patrol' : 'post';
    this.marker = marker;
    enemy.facing = spec.facing;
  }

  get alive(): boolean {
    return this.enemy.alive;
  }

  /** Hasn't noticed Thomas: a takedown works, and a silenced shot hits harder. */
  get unaware(): boolean {
    return this.state === 'post' || this.state === 'patrol' || this.state === 'walk' || this.state === 'watch';
  }

  setState(s: GuardState): void {
    if (this.state === s) return;
    this.state = s;
    this.stateTime = 0;
  }
}

/** Yaw that turns a model (front at −z) toward (dx, dz). */
export const yawTo = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

export interface GuardHost {
  readonly scene: THREE.Scene;
  readonly player: Player;
  readonly boxes: readonly Aabb[];
  readonly thugs: ThugLibrary;
  physics(): Physics | null;
  /** A spoken line over the guard's head and as a subtitle. */
  say(guard: Guard, text: string): void;
  /** A bark with no subtitle ("There he is!"): voice only. */
  bark(guard: Guard, words: string): void;
  /** Gunshot sound / tracer / flash from a guard's muzzle toward `to`. */
  shoot(guard: Guard, from: THREE.Vector3, to: THREE.Vector3, hit: boolean): void;
  damagePlayer(amount: number): void;
  addEnemy(e: Enemy): void;
  removeEnemy(e: Enemy): void;
  /** A guard noticed Thomas (for the chapter's "times spotted"). */
  spotted(guard: Guard): void;
  /** The street's truce ended (spec 0011: lookouts fight). */
  peaceBroken(): void;
  /** Is (x, z) in a working lamp's light (spec 0025)? */
  litAt(x: number, z: number): boolean;
}

const SIGHT_RANGE = 24;
const DARK_FACTOR = 0.42;
const CROUCH_FACTOR = 0.6;
/** How far a guard in a fight still sees Thomas once he's in the dark (spec 0025). */
const DARK_ALERT_RANGE = 18;
const VIEW_COS = Math.cos(THREE.MathUtils.degToRad(62));
const WARN_TIME = 5;
const GIVE_UP = 7;
const SEARCH_TIME = 4;
const SHOUT_RANGE = 26;
/** A man in a room is sure of Thomas at once this close; further off, after staring this long (spec 0027). */
const ROOM_SURE = 6;
const ROOM_STARE = 1.2;
const LOUD_SHOT = 45;
const QUIET_SHOT = 5;
const TAKEDOWN_RANGE = 1.7;

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

function markerTexture(char: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.font = 'bold 52px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.strokeText(char, 32, 34);
    ctx.fillStyle = color;
    ctx.fillText(char, 32, 34);
  }
  return new THREE.CanvasTexture(c);
}

export class GuardSystem {
  readonly guards: Guard[] = [];
  /** The street's truce: lookouts only watch while it holds. */
  peace = true;
  /** The yard's one warning has been given and heeded; next time they fight. */
  yardWarned = false;
  /** Seconds since Thomas's muzzle last lit him up. */
  private sinceFlash = 99;
  private readonly markerMats: Record<'warn' | 'alert', THREE.SpriteMaterial>;

  constructor(private readonly host: GuardHost) {
    const mk = (ch: string, col: string) => new THREE.SpriteMaterial({ map: markerTexture(ch, col), depthTest: false, transparent: true });
    this.markerMats = { warn: mk('?', '#e8c070'), alert: mk('!', '#d83a2a') };
  }

  spawn(spec: GuardSpec): Guard {
    const h = this.host;
    const enemy = new Enemy(spec.kind, h.scene, spec.x, spec.z, h.thugs.pick(spec.kind, () => (spec.voice * 0.37) % 1));
    enemy.keepBody = true;
    enemy.facing = spec.facing;
    const physics = h.physics();
    enemy.character = physics?.addCharacter(enemy.stats.radius, enemy.stats.height, spec.x, 0, spec.z) ?? null;
    const marker = new THREE.Sprite(this.markerMats.warn);
    marker.scale.set(0.45, 0.45, 0.45);
    marker.position.y = enemy.stats.height + 0.55;
    marker.visible = false;
    enemy.model.root.add(marker);
    const g = new Guard(spec, enemy, marker);
    this.guards.push(g);
    h.addEnemy(enemy);
    return g;
  }

  /** Physics arrived after the guards: give each a capsule. */
  attachPhysics(physics: Physics): void {
    for (const g of this.guards) {
      const e = g.enemy;
      if (e.alive && !e.character) e.character = physics.addCharacter(e.stats.radius, e.stats.height, e.position.x, 0, e.position.z);
    }
  }

  find(enemy: Enemy): Guard | undefined {
    return this.guards.find((g) => g.enemy === enemy);
  }

  remove(g: Guard): void {
    const i = this.guards.indexOf(g);
    if (i >= 0) this.guards.splice(i, 1);
    this.host.removeEnemy(g.enemy);
  }

  /** The engine disposes the enemies themselves. */
  dispose(): void {
    this.guards.length = 0;
    for (const m of Object.values(this.markerMats)) {
      m.map?.dispose();
      m.dispose();
    }
  }

  /** The most a guard knows about Thomas, for the HUD. */
  awareness(): 'hidden' | 'watched' | 'warned' | 'combat' {
    let a: 'hidden' | 'watched' | 'warned' | 'combat' = 'hidden';
    for (const g of this.guards) {
      if (!g.alive) continue;
      if (g.state === 'alert') return 'combat';
      if (g.state === 'warn' || g.state === 'search') a = 'warned';
      else if (g.state === 'watch' && a === 'hidden') a = 'watched';
    }
    return a;
  }

  // ---------------------------------------------------------------- events from the engine

  /** Thomas fired: loud shots carry, a silenced one is heard only right next to it. */
  onPlayerShot(silenced: boolean): void {
    this.sinceFlash = 0;
    const p = this.host.player.position;
    const radius = silenced ? QUIET_SHOT : LOUD_SHOT;
    const inPublic = p.x < YARD_X;
    for (const g of this.guards) {
      if (!g.alive) continue;
      const d = Math.hypot(g.enemy.position.x - p.x, g.enemy.position.z - p.z);
      if (d > radius) continue;
      if (g.role === 'lookout' && this.peace) {
        if (inPublic) this.breakPeace();
      } else if (g.role !== 'lookout' && silenced && g.unaware) {
        // A silenced shot close by: he heard something, and goes to look (spec 0012).
        g.lastSeen.copy(p);
        g.setState('search');
        this.host.bark(g, 'What was that?');
      } else if (g.role !== 'lookout' && (g.unaware || g.state === 'warn')) {
        // Shots from the street don't bring the yard out unless they're close.
        if (!inPublic || d < 15) this.alert(g, true);
      }
    }
  }

  /**
   * A sound at (x, z) that carries `radius` metres (spec 0023): Thomas's whistle, a punch, running feet. A guard who
   * hasn't noticed him and hears it turns from his beat and goes to look; a lookout too, while the street's at peace
   * (he only looks). Then they go back to what they were doing.
   */
  hearNoise(x: number, z: number, radius: number, kind: 'whistle' | 'punch' | 'steps'): Guard[] {
    const heard: Guard[] = [];
    for (const g of this.guards) {
      if (!g.alive || !g.unaware || g.role === 'ambush') continue;
      if (Math.hypot(g.enemy.position.x - x, g.enemy.position.z - z) > radius) continue;
      if (g.role === 'lookout' && !this.peace) continue;
      g.lastSeen.set(x, 0, z);
      g.setState('search');
      heard.push(g);
      if (g.lineCooldown <= 0 || kind !== 'steps') {
        const words = kind === 'whistle' ? (Math.random() < 0.5 ? "Who's there?" : 'Hello?') : Math.random() < 0.5 ? 'Huh?' : 'What was that?';
        this.host.bark(g, words);
        g.lineCooldown = 4;
      }
    }
    return heard;
  }

  /** How much harder a shot lands: a silenced round on a man who hasn't seen it coming. */
  damageScale(enemy: Enemy, silenced: boolean): number {
    const g = this.find(enemy);
    return g && silenced && g.unaware ? 4 : 1;
  }

  /** A guard was hit (after damage); `killed` if it dropped him. */
  onGuardHit(enemy: Enemy, killed: boolean): void {
    const g = this.find(enemy);
    if (!g) return;
    if (g.role === 'lookout' && this.peace) this.breakPeace();
    if (!killed && g.state !== 'alert') this.alert(g, true);
    if (killed) this.witnesses(g);
  }

  /** [F] right behind a guard who hasn't seen him: a silent kill. Returns the guard, or null. */
  tryTakedown(): Guard | null {
    const p = this.host.player.position;
    for (const g of this.guards) {
      if (!g.alive || !g.unaware) continue;
      const e = g.enemy;
      const dx = p.x - e.position.x;
      const dz = p.z - e.position.z;
      const d = Math.hypot(dx, dz);
      if (d > TAKEDOWN_RANGE) continue;
      const fx = -Math.sin(e.facing);
      const fz = -Math.cos(e.facing);
      if ((fx * dx + fz * dz) / (d || 1) > -0.25) continue; // he must be behind him
      e.hit(e.health + 1);
      e.releaseCharacter();
      g.marker.visible = false;
      this.witnesses(g);
      return g;
    }
    return null;
  }

  /** Whether a takedown is possible now (for the prompt). */
  canTakedown(): boolean {
    const p = this.host.player.position;
    return this.guards.some((g) => {
      if (!g.alive || !g.unaware) return false;
      const e = g.enemy;
      const dx = p.x - e.position.x;
      const dz = p.z - e.position.z;
      const d = Math.hypot(dx, dz);
      return d <= TAKEDOWN_RANGE && (-Math.sin(e.facing) * dx - Math.cos(e.facing) * dz) / (d || 1) <= -0.25;
    });
  }

  breakPeace(): void {
    if (!this.peace) return;
    this.peace = false;
    this.host.peaceBroken();
    for (const g of this.guards) if (g.alive && g.role === 'lookout') this.alert(g, false);
  }

  /** Sends a guard to stand somewhere else (talked off his post). */
  sendTo(g: Guard, x: number, z: number, role: GuardRole): void {
    g.role = role;
    g.post = { x, z, facing: g.post.facing };
    g.target = { x, z };
    g.setState('walk');
  }

  /** The ambush is over: survivors walk back to (x, z) and are gone. */
  withdraw(role: GuardRole, x: number, z: number): void {
    for (const g of this.guards) {
      if (g.alive && g.role === role) {
        g.target = { x, z };
        g.setState('leave');
      }
    }
  }

  // ---------------------------------------------------------------- per frame

  update(dt: number): void {
    this.sinceFlash += dt;
    for (const g of [...this.guards]) {
      const e = g.enemy;
      if (!e.alive) {
        g.marker.visible = false;
        e.updateVisuals(dt, 0);
        continue;
      }
      g.stateTime += dt;
      g.lineCooldown -= dt;
      const before = { x: e.position.x, z: e.position.z };
      this.think(g, dt);
      // The gun comes out only when he's threatened, or hunting (spec 0024).
      e.model.setArmed?.(g.role === 'ambush' || g.state === 'alert' || g.state === 'search' || g.state === 'warn' || g.state === 'leave');
      const moved = Math.hypot(e.position.x - before.x, e.position.z - before.z);
      e.stride += moved * 1.8;
      e.updateVisuals(dt, dt > 0 ? moved / dt : 0);
      this.updateMarker(g);
    }
    // Ambush men who reached the car are gone.
    for (const g of [...this.guards]) if (g.alive && g.state === 'leave' && g.stateTime > 0 && !g.target) this.remove(g);
  }

  private think(g: Guard, dt: number): void {
    const p = this.host.player;
    const e = g.enemy;
    const dx = p.position.x - e.position.x;
    const dz = p.position.z - e.position.z;
    const dist = Math.hypot(dx, dz);
    const sees = p.alive && this.sees(g, dist, dx, dz);
    const inYard = p.position.x > YARD_X + 0.5;

    switch (g.state) {
      case 'post':
      case 'patrol':
      case 'watch': {
        if (g.role === 'lookout') {
          if (!this.peace) return this.alert(g, false);
          if (sees && dist < 16) {
            g.setState('watch');
            this.turnToward(g, yawTo(dx, dz), dt, 3);
            if (dist < 6.5 && g.lineCooldown <= 0 && g.spec.lines?.length) {
              this.host.say(g, g.spec.lines[Math.floor(Math.random() * g.spec.lines.length)]);
              g.lineCooldown = 11 + Math.random() * 6;
            }
          } else {
            if (g.state === 'watch' && g.stateTime > 2) g.setState(g.spec.patrol?.length ? 'patrol' : 'post');
            if (g.state === 'patrol') this.patrol(g, dt);
            else if (g.state === 'post') this.returnToPost(g, dt);
          }
          return;
        }
        // Indoors (spec 0027): close up he fires at once; further off he stops, stares, and only then is sure.
        if (sees && g.role === 'room') {
          if (dist < ROOM_SURE || (g.state === 'watch' && g.stateTime > ROOM_STARE)) return this.alert(g, true);
          if (g.state !== 'watch') g.setState('watch');
          this.turnToward(g, yawTo(dx, dz), dt, 2);
          return;
        }
        if (sees && inYard) {
          if (this.yardWarned) return this.alert(g, true);
          this.warn(g);
          return;
        }
        if (sees && dist < 14) {
          g.setState('watch');
          this.turnToward(g, yawTo(dx, dz), dt, 3);
          return;
        }
        if (g.state === 'watch' && g.stateTime > 2.5) g.setState(g.spec.patrol?.length ? 'patrol' : 'post');
        if (g.state === 'patrol') this.patrol(g, dt);
        else if (g.state === 'post') this.returnToPost(g, dt);
        return;
      }
      case 'walk': {
        if (!this.peace && g.role === 'lookout') return this.alert(g, false);
        if (sees && g.role === 'room') return this.alert(g, true);
        if (sees && inYard && g.role === 'yard') {
          if (this.yardWarned) return this.alert(g, true);
          return this.warn(g);
        }
        if (g.target && this.walkTo(g, g.target.x, g.target.z, 1.6, dt)) {
          g.target = null;
          // Back on his beat, if he walks one.
          g.setState(g.spec.patrol?.length ? 'patrol' : 'post');
        }
        return;
      }
      case 'warn': {
        if (sees) this.turnToward(g, yawTo(dx, dz), dt, 4);
        if (!inYard) {
          // He backed out: the whole yard stands down.
          for (const o of this.guards) if (o.alive && o.state === 'warn') o.setState(o.spec.patrol?.length ? 'patrol' : 'post');
          this.host.say(g, 'Smart.');
          this.yardWarned = true;
          return;
        }
        if (g.stateTime > WARN_TIME) {
          for (const o of this.guards) if (o.alive && o.state === 'warn') this.alert(o, o === g);
        }
        return;
      }
      case 'alert':
        return this.fight(g, dt, sees, dist, dx, dz);
      case 'search': {
        // A lookout who came to see what the noise was, finds Thomas: on the public street, he only watches.
        if (sees && g.role === 'lookout' && this.peace) {
          g.setState('watch');
          if (g.lineCooldown <= 0) {
            this.host.say(g, Math.random() < 0.5 ? 'Jumpy tonight.' : 'Evening, detective.');
            g.lineCooldown = 8;
          }
          return;
        }
        if (sees) return this.alert(g, true);
        if (this.walkTo(g, g.lastSeen.x, g.lastSeen.z, 2.4, dt)) {
          // Look both ways, then give up.
          this.turnToward(g, g.enemy.facing + dt * 1.4 * (Math.floor(g.stateTime) % 2 ? 1 : -1), dt, 8);
          if (g.stateTime > SEARCH_TIME + 3) {
            if (g.role !== 'ambush') this.host.bark(g, Math.random() < 0.5 ? "Must've been the rain." : 'Nothing.');
            g.target = { x: g.post.x, z: g.post.z };
            g.setState(g.role === 'ambush' ? 'alert' : 'walk');
          }
        }
        return;
      }
      case 'leave': {
        if (g.target && this.walkTo(g, g.target.x, g.target.z, 3.2, dt)) g.target = null;
        return;
      }
    }
  }

  private warn(g: Guard): void {
    const first = !this.guards.some((o) => o.alive && o.state === 'warn');
    g.setState('warn');
    if (first) {
      this.host.say(g, 'Private yard, pal. Turn around.');
      this.host.spotted(g);
    }
  }

  /** Into the fight; `shout` brings his own crew within earshot. */
  alert(g: Guard, shout: boolean): void {
    if (!g.alive) return;
    const wasCalm = g.state !== 'alert' && g.state !== 'search';
    g.setState('alert');
    g.unseen = 0;
    g.lastSeen.copy(this.host.player.position);
    g.fireCooldown = Math.max(g.fireCooldown, 0.7 + Math.random() * 0.6);
    if (wasCalm) {
      this.host.spotted(g);
      // The car's men come with their own lines ("Alive, he said!", spec 0031 #11): no generic shout over them.
      if (g.role !== 'ambush') this.host.bark(g, Math.random() < 0.5 ? 'There he is!' : 'Get him!');
    }
    if (!shout) return;
    for (const o of this.guards) {
      if (o === g || !o.alive || o.role !== g.role || o.state === 'alert') continue;
      if (o.enemy.position.distanceTo(g.enemy.position) < SHOUT_RANGE) this.alert(o, false);
    }
  }

  /** Guards who saw a man drop come running. */
  private witnesses(victim: Guard): void {
    const at = tmpC.copy(victim.enemy.position).setY(1);
    for (const o of this.guards) {
      if (o === victim || !o.alive) continue;
      const e = o.enemy;
      const dx = at.x - e.position.x;
      const dz = at.z - e.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 18) continue;
      const fwd = (-Math.sin(e.facing) * dx - Math.cos(e.facing) * dz) / (d || 1);
      if (fwd < VIEW_COS && o.state !== 'alert') continue;
      if (!hasLineOfSight(tmpA.set(e.position.x, 1.6, e.position.z), at, this.host.boxes)) continue;
      if (o.role === 'lookout') this.breakPeace();
      else {
        this.host.bark(o, 'Man down!');
        this.alert(o, true);
      }
    }
  }

  private sees(g: Guard, dist: number, dx: number, dz: number): boolean {
    const p = this.host.player;
    const e = g.enemy;
    let range = SIGHT_RANGE * (this.lit() ? 1 : DARK_FACTOR) * (p.crouching ? CROUCH_FACTOR : 1);
    // In a fight they look harder, but the dark still hides him (spec 0025).
    if (g.state === 'alert' || g.state === 'search') range = this.lit() ? 45 : DARK_ALERT_RANGE * (p.crouching ? CROUCH_FACTOR : 1);
    if (dist > range) return false;
    if (g.state !== 'alert' && g.state !== 'warn') {
      const fwd = (-Math.sin(e.facing) * dx - Math.cos(e.facing) * dz) / (dist || 1);
      // Right behind him he feels a man standing there, but not one creeping up crouched (spec 0027).
      if (fwd < VIEW_COS && (dist > 2 || p.crouching)) return false;
    }
    return hasLineOfSight(tmpA.set(e.position.x, e.position.y + 1.6, e.position.z), p.chest(tmpB), this.host.boxes);
  }

  /** Near a lamp that still works, or his own muzzle flash just lit him up. */
  private lit(): boolean {
    if (this.sinceFlash < 0.4) return true;
    const p = this.host.player.position;
    return this.host.litAt(p.x, p.z);
  }

  private fight(g: Guard, dt: number, sees: boolean, dist: number, dx: number, dz: number): void {
    const p = this.host.player;
    const e = g.enemy;
    if (sees) {
      g.unseen = 0;
      g.lastSeen.copy(p.position);
    } else {
      g.unseen += dt;
      if (g.unseen > GIVE_UP && g.role !== 'ambush') {
        this.host.bark(g, "Where'd he go?");
        g.setState('search');
        return;
      }
    }
    const tx = sees ? p.position.x : g.lastSeen.x;
    const tz = sees ? p.position.z : g.lastSeen.z;
    const nx = (tx - e.position.x) / (Math.hypot(tx - e.position.x, tz - e.position.z) || 1);
    const nz = (tz - e.position.z) / (Math.hypot(tx - e.position.x, tz - e.position.z) || 1);

    if (e.kind === 'grunt') {
      // The knife man: straight at him, and slash up close.
      if (dist > 1.4 || !sees) this.move(g, nx, nz, 5.2, dt);
      e.facing = yawTo(dx, dz);
      g.fireCooldown -= dt;
      if (sees && dist < 1.6 && g.fireCooldown <= 0 && Math.abs(p.position.y - e.position.y) < 1.5) {
        g.fireCooldown = 1.2;
        e.attack();
        this.host.damagePlayer(12);
      }
      return;
    }

    // Gunmen keep their distance, side-step, and fire when they have a line.
    const pref = 11;
    let mx = nx;
    let mz = nz;
    g.pause -= dt;
    if (g.pause <= 0) {
      e.strafeSign = Math.random() < 0.5 ? 1 : -1;
      g.pause = 1.4 + Math.random() * 1.6;
    }
    if (sees && dist < pref - 3) {
      mx = -nx;
      mz = -nz;
    } else if (sees && dist < pref + 3) {
      mx = -nz * e.strafeSign;
      mz = nx * e.strafeSign;
    }
    this.move(g, mx, mz, sees ? 2.4 : 3.4, dt);
    e.facing = yawTo(sees ? dx : nx, sees ? dz : nz);

    g.fireCooldown -= dt;
    if (!sees || g.fireCooldown > 0 || dist > 38) return;
    const tommy = g.spec.gun === 'tommy';
    if (tommy) {
      g.burst = g.burst > 0 ? g.burst - 1 : 3;
      g.fireCooldown = g.burst > 1 ? 0.11 : 1.7 + Math.random() * 0.6;
    } else {
      g.fireCooldown = 1.1 + Math.random() * 0.7;
    }
    e.attack();
    // Aim settles over the first moments of a fight; moving, diving and crouching all make him harder to hit.
    let chance = 0.5 - dist * 0.012;
    if (p.moving) chance -= 0.15;
    if (p.diving !== null) chance -= 0.35;
    if (p.crouching) chance -= 0.1;
    if (!this.lit()) chance *= 0.55; // shooting at a shape in the dark
    if (g.stateTime < 1.5) chance *= 0.5;
    if (tommy) chance *= 0.7;
    const hit = Math.random() < THREE.MathUtils.clamp(chance, 0.06, 0.7);
    const eye = tmpA.set(e.position.x, e.position.y + 1.45, e.position.z);
    const from = e.model.muzzle ? e.model.muzzle.getWorldPosition(tmpC) : eye;
    const to = p.chest(tmpB);
    if (!hit) to.add(new THREE.Vector3((Math.random() - 0.5) * 2.2, (Math.random() - 0.3) * 1.4, (Math.random() - 0.5) * 2.2));
    this.host.shoot(g, from, to, hit);
    if (hit) this.host.damagePlayer(tommy ? 6 : 9);
  }

  private patrol(g: Guard, dt: number): void {
    const pts = g.spec.patrol;
    if (!pts?.length) return;
    if (g.pause > 0) {
      g.pause -= dt;
      return;
    }
    const t = pts[g.patrolIndex % pts.length];
    if (this.walkTo(g, t.x, t.z, 1.3, dt)) {
      g.patrolIndex++;
      g.pause = 2 + Math.random() * 2;
    }
  }

  private returnToPost(g: Guard, dt: number): void {
    const e = g.enemy;
    if (Math.hypot(g.post.x - e.position.x, g.post.z - e.position.z) > 0.6) this.walkTo(g, g.post.x, g.post.z, 1.4, dt);
    else this.turnToward(g, g.post.facing, dt, 1.5);
  }

  /** Walks toward (x, z); true once there. */
  private walkTo(g: Guard, x: number, z: number, speed: number, dt: number): boolean {
    const e = g.enemy;
    const dx = x - e.position.x;
    const dz = z - e.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.5) return true;
    this.move(g, dx / d, dz / d, speed, dt);
    this.turnToward(g, yawTo(dx, dz), dt, 6);
    return false;
  }

  private turnToward(g: Guard, yaw: number, dt: number, rate: number): void {
    const e = g.enemy;
    let diff = yaw - e.facing;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    e.facing += THREE.MathUtils.clamp(diff, -rate * dt, rate * dt);
  }

  /** Steps along (mx, mz) at `speed`, sliding round cover (as the arena's enemies do). */
  private move(g: Guard, mx: number, mz: number, speed: number, dt: number): void {
    const e = g.enemy;
    if (e.detourTimer > 0) {
      e.detourTimer -= dt;
      const px = -mz * e.detourSign;
      const pz = mx * e.detourSign;
      mx = mx * 0.3 + px;
      mz = mz * 0.3 + pz;
      const l = Math.hypot(mx, mz) || 1;
      mx /= l;
      mz /= l;
    }
    const step = speed * dt;
    const before = { x: e.position.x, z: e.position.z };
    const pos = { x: e.position.x + mx * step, z: e.position.z + mz * step };
    if (e.character) {
      const res = e.character.move({ x: mx * step, y: -0.05, z: mz * step });
      pos.x = res.x;
      pos.z = res.z;
      e.position.y = res.y;
    } else {
      resolveAgainstWorld(pos, e.stats.radius, this.host.boxes, CONFIG.arenaHalfSize + 40);
    }
    e.position.x = pos.x;
    e.position.z = pos.z;
    const moved = Math.hypot(pos.x - before.x, pos.z - before.z);
    if (step > 0 && moved < step * 0.35) {
      e.stuckTime += dt;
      if (e.stuckTime > 0.3) {
        e.detourTimer = 1.2;
        e.stuckTime = 0;
        if (Math.random() < 0.3) e.detourSign = e.detourSign === 1 ? -1 : 1;
      }
    } else {
      e.stuckTime = 0;
    }
  }

  private updateMarker(g: Guard): void {
    const m = g.marker;
    if (g.state === 'warn' || g.state === 'search') {
      m.material = this.markerMats.warn;
      m.visible = true;
    } else if (g.state === 'alert' && g.stateTime < 2) {
      m.material = this.markerMats.alert;
      m.visible = true;
    } else {
      m.visible = false;
    }
  }
}
