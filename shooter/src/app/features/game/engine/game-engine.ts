import * as THREE from 'three';
import { createArena, Arena } from './arena';
import { resolveAgainstWorld } from './collision';
import { CONFIG } from './config';
import { Effects } from './effects';
import { Enemy, hasLineOfSight } from './enemy';
import { GameSink, GameStatus } from './game-events';
import { InputController } from './input';
import { Player } from './player';
import { ThirdPersonCamera } from './third-person-camera';
import { composeWave, EnemyKind, pickSpawnPoint } from './waves';
import { Weapon } from './weapon';

interface Projectile {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

/**
 * Owns the three.js renderer, scene and the game simulation.
 * Has no Angular dependency: communicates outward only through `GameSink`.
 */
export class GameEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(CONFIG.camera.hip.fov, 1, 0.05, 250);
  private readonly tps = new ThirdPersonCamera(this.camera);
  private readonly arena: Arena;
  private readonly player: Player;
  private readonly weapon = new Weapon();
  private readonly effects: Effects;
  private readonly input: InputController;
  private readonly raycaster = new THREE.Raycaster();
  private readonly resizeObserver: ResizeObserver;
  private readonly projectileGeo = new THREE.SphereGeometry(CONFIG.enemies.projectile.radius, 10, 8);
  private readonly projectileMat = new THREE.MeshBasicMaterial({ color: 0xff5cf2 });

  private enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private spawnQueue: EnemyKind[] = [];
  private spawnTimer = 0;
  private waveTimer = 1;
  private wave = 0;
  private score = 0;
  private currentStatus: GameStatus = 'menu';
  private lastTime = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly sink: GameSink,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.arena = createArena(this.scene);
    this.player = new Player(this.scene);
    this.effects = new Effects(this.scene);
    this.scene.add(this.camera);
    this.input = new InputController(canvas, (locked) => this.onLockChange(locked));

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();

    this.reset();
    this.sink.status('menu');
    this.lastTime = performance.now();
    this.renderer.setAnimationLoop((t: number) => this.frame(t));
  }

  /** Starts a new run (from menu/game over) or resumes (from pause). */
  play(): void {
    if (this.currentStatus === 'menu' || this.currentStatus === 'gameover') this.reset();
    this.input.requestLock();
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.input.dispose();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.clearEntities();
    this.effects.dispose();
    this.player.dispose(this.scene);
    this.arena.dispose();
    this.projectileGeo.dispose();
    this.projectileMat.dispose();
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------- lifecycle

  private setStatus(status: GameStatus): void {
    this.currentStatus = status;
    this.sink.status(status);
  }

  private onLockChange(locked: boolean): void {
    if (locked && this.currentStatus !== 'playing') {
      this.setStatus('playing');
    } else if (!locked && this.currentStatus === 'playing') {
      this.setStatus('paused');
    }
  }

  private reset(): void {
    this.clearEntities();
    this.player.reset();
    this.weapon.reset();
    this.tps.reset();
    this.wave = 0;
    this.score = 0;
    this.waveTimer = 1;
    this.spawnQueue = [];
    this.pushSnapshot();
  }

  private clearEntities(): void {
    this.enemies.forEach((e) => e.dispose(this.scene));
    this.enemies = [];
    this.projectiles.forEach((p) => this.scene.remove(p.mesh));
    this.projectiles = [];
    this.effects.clear();
  }

  private resize(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- main loop

  private frame(time: number): void {
    const dt = Math.min((time - this.lastTime) / 1000, CONFIG.maxFrameDelta);
    this.lastTime = time;

    if (this.currentStatus === 'playing') this.simulate(dt);
    else this.tps.update(dt, this.player.position, false, this.arena.colliders);

    this.arena.update(dt, this.player.position);
    this.effects.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  private simulate(dt: number): void {
    const { dx, dy } = this.input.consumeMouse();
    this.tps.rotate(dx, dy);
    const aiming = this.input.aiming;

    this.player.update(dt, this.input, this.tps.yaw, aiming || this.input.firing, this.arena.boxes);
    this.tps.update(dt, this.player.position, aiming, this.arena.colliders);

    this.weapon.update(dt);
    if (this.input.consumeReload()) this.weapon.reload();
    if (this.input.firing && this.weapon.tryFire()) this.fire();

    this.updateWaves(dt);
    this.updateEnemies(dt);
    this.updateProjectiles(dt);
    this.pushSnapshot();

    if (!this.player.alive) {
      this.setStatus('gameover');
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    }
  }

  private currentSpread(): number {
    const s = CONFIG.weapon.spread;
    const base = THREE.MathUtils.lerp(s.hip, s.aim, this.tps.aimBlend);
    return base + (this.player.moving ? s.movingBonus : 0);
  }

  private pushSnapshot(): void {
    const remaining = this.enemies.filter((e) => e.alive).length + this.spawnQueue.length;
    this.sink.snapshot({
      health: Math.ceil(this.player.health),
      ammo: this.weapon.ammo,
      reloading: this.weapon.reloading,
      score: this.score,
      wave: this.wave,
      enemiesRemaining: remaining,
      spread: Math.round(this.currentSpread() * 1000) / 1000,
      aiming: this.input.aiming,
    });
  }

  // ---------------------------------------------------------------- shooting

  private fire(): void {
    const spread = this.currentSpread();
    const dir = this.tps.getForward(tmpA);
    dir.x += (Math.random() * 2 - 1) * spread;
    dir.y += (Math.random() * 2 - 1) * spread;
    dir.z += (Math.random() * 2 - 1) * spread;
    dir.normalize();

    const targets: THREE.Object3D[] = [...this.arena.colliders];
    for (const e of this.enemies) if (e.alive) targets.push(...e.model.hitMeshes);

    // 1) Screen-centre ray → aim point. Ignore anything between camera and the player.
    const camPos = this.camera.position;
    this.raycaster.set(camPos, dir);
    this.raycaster.near = camPos.distanceTo(this.player.position) * 0.9;
    this.raycaster.far = CONFIG.weapon.range;
    const aimHit = this.raycaster.intersectObjects(targets, false)[0];
    const aimPoint = aimHit ? aimHit.point.clone() : camPos.clone().addScaledVector(dir, CONFIG.weapon.range);

    // 2) Muzzle → aim point; first thing on that path takes the hit.
    const muzzle = this.player.muzzle.getWorldPosition(tmpB);
    const shotDir = tmpC.subVectors(aimPoint, muzzle);
    const shotLen = shotDir.length();
    shotDir.normalize();
    this.raycaster.set(muzzle, shotDir);
    this.raycaster.near = 0;
    this.raycaster.far = shotLen + 0.05;
    const hit = this.raycaster.intersectObjects(targets, false)[0];
    const end = hit ? hit.point : aimPoint;

    this.effects.muzzleFlash(muzzle);
    this.effects.tracer(muzzle, end);
    this.tps.kick();

    const enemy = hit?.object.userData['enemy'] as Enemy | undefined;
    if (enemy) {
      const killed = enemy.hit(CONFIG.weapon.damage);
      this.effects.spark(end, 0xff6a5c);
      if (killed) this.score += enemy.stats.score;
      this.sink.event({ type: 'hit', kill: killed });
    } else if (hit) {
      this.effects.spark(end);
    }
  }

  // ---------------------------------------------------------------- waves & AI

  private updateWaves(dt: number): void {
    if (this.spawnQueue.length) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const kind = this.spawnQueue.shift() as EnemyKind;
        const p = pickSpawnPoint(this.player.position, this.arena.spawnPoints);
        this.enemies.push(new Enemy(kind, this.scene, p.x, p.z));
        this.spawnTimer = 0.45;
      }
      return;
    }
    if (this.enemies.some((e) => e.alive)) return;
    this.waveTimer -= dt;
    if (this.waveTimer <= 0) {
      this.wave++;
      this.spawnQueue = composeWave(this.wave);
      this.spawnTimer = 0;
      this.waveTimer = CONFIG.waves.interWaveDelay;
      this.sink.event({ type: 'wave-start', wave: this.wave });
    }
  }

  private updateEnemies(dt: number): void {
    const player = this.player;
    const pr = CONFIG.player.radius;
    const chest = player.chest(new THREE.Vector3());

    for (const e of this.enemies) {
      if (!e.alive) {
        e.updateVisuals(dt, false);
        continue;
      }
      const toX = player.position.x - e.position.x;
      const toZ = player.position.z - e.position.z;
      const dist = Math.hypot(toX, toZ) || 0.0001;
      const nx = toX / dist;
      const nz = toZ / dist;

      let mx = nx;
      let mz = nz;
      if (e.kind === 'gunner') {
        const pref = CONFIG.enemies.gunner.preferredRange;
        e.strafeTimer -= dt;
        if (e.strafeTimer <= 0) {
          e.strafeSign = Math.random() < 0.5 ? 1 : -1;
          e.strafeTimer = 1.5 + Math.random() * 1.5;
        }
        if (dist < pref - 3) {
          mx = -nx;
          mz = -nz;
        } else if (dist < pref + 2) {
          mx = -nz * e.strafeSign;
          mz = nx * e.strafeSign;
        }
      }
      if (e.detourTimer > 0) {
        e.detourTimer -= dt;
        // Blend forward with a perpendicular to slide around cover.
        const px = -mz * e.detourSign;
        const pz = mx * e.detourSign;
        mx = mx * 0.3 + px;
        mz = mz * 0.3 + pz;
        const l = Math.hypot(mx, mz);
        mx /= l;
        mz /= l;
      }

      const reach = e.kind === 'grunt' ? CONFIG.enemies.grunt.meleeRange + pr - 0.2 : 0;
      const wantsMove = dist > reach;
      const step = wantsMove ? e.stats.speed * dt : 0;
      const before = { x: e.position.x, z: e.position.z };
      const pos = { x: e.position.x + mx * step, z: e.position.z + mz * step };
      resolveAgainstWorld(pos, e.stats.radius, this.arena.boxes, CONFIG.arenaHalfSize);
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
      e.stride += moved * 1.8;
      e.facing = Math.atan2(-nx, -nz);

      e.attackCooldown -= dt;
      if (e.kind === 'grunt') {
        const g = CONFIG.enemies.grunt;
        if (dist < g.meleeRange + pr && Math.abs(player.position.y - e.position.y) < 1.5 && e.attackCooldown <= 0) {
          e.attackCooldown = g.meleeCooldown;
          this.damagePlayer(g.meleeDamage);
        }
      } else if (e.attackCooldown <= 0 && dist < 40) {
        const eye = tmpA.set(e.position.x, e.position.y + 1.45, e.position.z);
        if (hasLineOfSight(eye, chest, this.arena.boxes)) {
          e.attackCooldown = CONFIG.enemies.gunner.fireCooldown;
          this.spawnProjectile(eye, chest);
        } else {
          e.attackCooldown = 0.3;
        }
      }
      e.updateVisuals(dt, moved > 0.001);
    }

    this.separateEnemies();
    this.enemies = this.enemies.filter((e) => {
      if (!e.finished) return true;
      e.dispose(this.scene);
      return false;
    });
  }

  private separateEnemies(): void {
    const alive = this.enemies.filter((e) => e.alive);
    const minD = CONFIG.enemies.separation;
    const pr = CONFIG.player.radius;
    for (let i = 0; i < alive.length; i++) {
      const a = alive[i];
      for (let j = i + 1; j < alive.length; j++) {
        const b = alive[j];
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.0001 && d < minD) {
          const push = (minD - d) / 2;
          a.position.x -= (dx / d) * push;
          a.position.z -= (dz / d) * push;
          b.position.x += (dx / d) * push;
          b.position.z += (dz / d) * push;
        }
      }
      // Don't overlap the player either.
      const dx = a.position.x - this.player.position.x;
      const dz = a.position.z - this.player.position.z;
      const d = Math.hypot(dx, dz);
      const min = a.stats.radius + pr;
      if (d > 0.0001 && d < min && this.player.position.y < 1) {
        a.position.x += (dx / d) * (min - d);
        a.position.z += (dz / d) * (min - d);
      }
    }
    // Separation may push enemies into cover: resolve again and sync visuals.
    for (const e of alive) {
      const pos = { x: e.position.x, z: e.position.z };
      resolveAgainstWorld(pos, e.stats.radius, this.arena.boxes, CONFIG.arenaHalfSize);
      e.position.x = pos.x;
      e.position.z = pos.z;
      e.model.root.position.copy(e.position);
    }
  }

  private spawnProjectile(from: THREE.Vector3, to: THREE.Vector3): void {
    const mesh = new THREE.Mesh(this.projectileGeo, this.projectileMat);
    mesh.position.copy(from);
    const velocity = new THREE.Vector3().subVectors(to, from).normalize().multiplyScalar(CONFIG.enemies.projectile.speed);
    this.scene.add(mesh);
    this.projectiles.push({ mesh, velocity, life: CONFIG.enemies.projectile.lifetime });
  }

  private updateProjectiles(dt: number): void {
    const P = CONFIG.enemies.projectile;
    const pp = this.player.position;
    this.projectiles = this.projectiles.filter((p) => {
      p.life -= dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      const pos = p.mesh.position;

      // Hit test against the player's vertical capsule.
      const cy = THREE.MathUtils.clamp(pos.y, pp.y + 0.3, pp.y + 1.5);
      const hitPlayer = Math.hypot(pos.x - pp.x, pos.y - cy, pos.z - pp.z) < P.radius + CONFIG.player.radius;
      const hitWorld =
        pos.y <= 0 ||
        this.arena.boxes.some((b) => pos.x > b.minX && pos.x < b.maxX && pos.z > b.minZ && pos.z < b.maxZ && pos.y < b.maxY);

      if (hitPlayer) this.damagePlayer(P.damage);
      if (hitPlayer || hitWorld || p.life <= 0) {
        if (hitWorld) this.effects.spark(pos, 0xff5cf2);
        this.scene.remove(p.mesh);
        return false;
      }
      return true;
    });
  }

  private damagePlayer(amount: number): void {
    if (!this.player.alive) return;
    this.player.damage(amount);
    this.sink.event({ type: 'damaged', amount });
  }
}
