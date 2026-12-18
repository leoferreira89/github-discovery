/** Thomas's guns (spec 0008): stats, and a pure state machine per gun (magazine, fire rate, reload, trigger). */

export type WeaponId = 'pistol' | 'silenced' | 'shotgun' | 'thompson';
/** How Thomas holds it: 'pistol' plays the two-handed pistol pose, 'long' is his rest pose (fore grip / pump). */
export type Grip = 'pistol' | 'long' | 'none';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  magazineSize: number;
  /** Seconds between shots. */
  fireInterval: number;
  /** Fires while the trigger is held; otherwise once per pull. */
  auto: boolean;
  reloadTime: number;
  /** Per pellet. */
  damage: number;
  pellets: number;
  range: number;
  /** Radians. For the shotgun this is the pellet cone. */
  spread: { aim: number; hip: number; movingBonus: number };
  /** Camera kick, × the base recoil. */
  kick: number;
  /** Muzzle flash size and light, × the base. */
  flash: number;
  grip: Grip;
  /** Files in public/audio/guns/ (one picked at random per shot). */
  sounds: readonly string[];
  volume: number;
  reloadSound: string;
}

export const WEAPONS: Readonly<Record<WeaponId, WeaponSpec>> = {
  pistol: {
    id: 'pistol',
    name: 'Pistol',
    magazineSize: 8,
    fireInterval: 0.16,
    auto: false,
    reloadTime: 1.3,
    damage: 34,
    pellets: 1,
    range: 110,
    spread: { aim: 0.003, hip: 0.016, movingBonus: 0.016 },
    kick: 1.3,
    flash: 1,
    grip: 'pistol',
    sounds: ['pistol_1.wav', 'pistol_2.wav', 'pistol_3.wav'],
    volume: 0.5,
    reloadSound: 'reload.wav',
  },
  silenced: {
    id: 'silenced',
    name: 'Silenced pistol',
    magazineSize: 8,
    fireInterval: 0.2,
    auto: false,
    reloadTime: 1.4,
    damage: 28,
    pellets: 1,
    range: 90,
    spread: { aim: 0.002, hip: 0.012, movingBonus: 0.012 },
    kick: 0.6,
    flash: 0.25,
    grip: 'pistol',
    // The user's own sound (2026-12-12), trimmed to start on the shot; every shot is re-pitched a little.
    sounds: ['silenced.ogg'],
    volume: 0.6,
    reloadSound: 'reload.wav',
  },
  shotgun: {
    id: 'shotgun',
    name: 'Shotgun',
    magazineSize: 6,
    fireInterval: 0.85,
    auto: false,
    reloadTime: 2.4,
    damage: 13,
    pellets: 9,
    range: 35,
    spread: { aim: 0.045, hip: 0.065, movingBonus: 0.015 },
    kick: 3,
    flash: 1.7,
    grip: 'long',
    sounds: ['shotgun_1.wav', 'shotgun_2.wav', 'shotgun_3.wav'],
    volume: 0.55,
    reloadSound: 'reload_shotgun.wav',
  },
  thompson: {
    id: 'thompson',
    name: 'Thompson',
    magazineSize: 50,
    fireInterval: 0.09,
    auto: true,
    reloadTime: 2.4,
    damage: 21,
    pellets: 1,
    range: 110,
    spread: { aim: 0.006, hip: 0.024, movingBonus: 0.02 },
    kick: 0.8,
    flash: 1.1,
    grip: 'long',
    sounds: ['tommy_1.wav', 'tommy_2.wav', 'tommy_3.wav', 'tommy_4.wav'],
    volume: 0.4,
    reloadSound: 'reload.wav',
  },
};

/** Keys 1–4 in this order; the mouse wheel cycles it. */
export const WEAPON_ORDER: readonly WeaponId[] = ['pistol', 'silenced', 'shotgun', 'thompson'];
export const START_WEAPON: WeaponId = 'pistol';
/** Seconds after switching before the new gun can fire. */
export const DRAW_TIME = 0.35;
/** A pull of a semi-automatic trigger during the cooldown still fires, if the gun is ready within this time. */
const PULL_BUFFER = 0.2;

export class Weapon {
  ammo: number;
  reloading = false;
  private cooldown = 0;
  private reloadTimer = 0;
  private held = false;
  private pull = 0;
  /** Reload time is multiplied by this: Reflexes (spec 0013). */
  reloadScale = 1;
  /** Spare rounds (spec 0016); null = never runs out (Thomas's own pistol). */
  reserve: number | null;

  constructor(
    readonly spec: WeaponSpec,
    readonly startReserve: number | null = null,
  ) {
    this.ammo = spec.magazineSize;
    this.reserve = startReserve;
  }

  update(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.pull = Math.max(0, this.pull - dt);
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        const take = Math.min(this.spec.magazineSize - this.ammo, this.reserve ?? Infinity);
        this.ammo += take;
        if (this.reserve !== null) this.reserve -= take;
      }
    }
  }

  /** Feed the trigger state every frame; returns true when a shot goes off. */
  trigger(held: boolean): boolean {
    if (held && !this.held) this.pull = PULL_BUFFER;
    this.held = held;
    const wants = this.spec.auto ? held : this.pull > 0;
    if (!wants || !this.tryFire()) return false;
    this.pull = 0;
    return true;
  }

  /** Returns true if a shot was fired. Auto-reloads on empty. */
  tryFire(): boolean {
    if (this.reloading || this.cooldown > 0) return false;
    if (this.ammo <= 0) {
      this.reload();
      return false;
    }
    this.ammo--;
    this.cooldown = this.spec.fireInterval;
    return true;
  }

  reload(): void {
    if (this.reloading || this.ammo === this.spec.magazineSize || this.reserve === 0) return;
    this.reloading = true;
    this.reloadTimer = this.spec.reloadTime * this.reloadScale;
  }

  /** How long the reload under way takes in all (s): the HUD's ring fills over it. */
  get reloadSeconds(): number {
    return this.spec.reloadTime * this.reloadScale;
  }

  /** Put away: an unfinished reload is lost. */
  holster(): void {
    this.reloading = false;
    this.reloadTimer = 0;
    this.pull = 0;
  }

  /** Taken out: ready after DRAW_TIME. A trigger already held does not count as a pull. */
  draw(triggerHeld: boolean): void {
    this.cooldown = Math.max(this.cooldown, DRAW_TIME);
    this.held = triggerHeld;
    this.pull = 0;
  }

  /** Out of rounds altogether: the magazine and the spares. */
  get dry(): boolean {
    return this.ammo === 0 && this.reserve === 0;
  }

  reset(): void {
    this.ammo = this.spec.magazineSize;
    this.reserve = this.startReserve;
    this.reloading = false;
    this.cooldown = 0;
    this.reloadTimer = 0;
    this.held = false;
    this.pull = 0;
  }
}

/**
 * All four guns, each keeping its own magazine; one is in Thomas's hands. In the story he owns only some of them
 * (spec 0031): the rest are picked up on the way, and switching skips a gun he doesn't have.
 */
export class Arsenal {
  private readonly guns: Map<WeaponId, Weapon>;
  private owned = new Set<WeaponId>(WEAPON_ORDER);
  current: Weapon;

  /** `reserves`: spare rounds each gun starts with; a gun left out never runs out. */
  constructor(reserves: Readonly<Partial<Record<WeaponId, number>>> = {}) {
    this.guns = new Map(WEAPON_ORDER.map((id) => [id, new Weapon(WEAPONS[id], reserves[id] ?? null)]));
    this.current = this.get(START_WEAPON);
  }

  get(id: WeaponId): Weapon {
    return this.guns.get(id) as Weapon;
  }

  /** Has he got this gun (always, outside the story; in it, once picked up)? */
  owns(id: WeaponId): boolean {
    return this.owned.has(id);
  }

  /** The guns he has, in WEAPON_ORDER. */
  ownedIds(): WeaponId[] {
    return WEAPON_ORDER.filter((id) => this.owned.has(id));
  }

  /** A gun picked up (it comes loaded); returns true if it is new to him. */
  grant(id: WeaponId): boolean {
    if (this.owned.has(id)) return false;
    this.owned.add(id);
    return true;
  }

  /** Returns true if the gun changed. A gun he doesn't own can't be drawn. */
  select(id: WeaponId, triggerHeld = false): boolean {
    const next = this.get(id);
    if (next === this.current || !this.owned.has(id)) return false;
    this.current.holster();
    next.draw(triggerHeld);
    this.current = next;
    return true;
  }

  /** Next (+1) or previous (-1) owned gun in WEAPON_ORDER, wrapping. */
  cycle(dir: number, triggerHeld = false): boolean {
    const n = WEAPON_ORDER.length;
    if (!this.owned.size) return false; // no gun at all yet (spec 0037)
    let i = WEAPON_ORDER.indexOf(this.current.spec.id);
    do i = (((i + Math.sign(dir)) % n) + n) % n;
    while (!this.owned.has(WEAPON_ORDER[i]));
    return this.select(WEAPON_ORDER[i], triggerHeld);
  }

  /** Rounds taken off a body; a gun that never runs out takes none. */
  addRounds(id: WeaponId, n: number): void {
    const g = this.get(id);
    if (g.reserve !== null) g.reserve += n;
  }

  /** Only the gun in hand reloads. */
  update(dt: number): void {
    this.current.update(dt);
  }

  /**
   * Every gun refilled, and the pistol in hand (holstered, if he doesn't own it yet). `owned`: the guns he has from the
   * start, maybe none (spec 0037: the story opens before the .38 is out of the drawer);
   * `reserves`: spare rounds to start with instead of the constructor's, for the guns that run out.
   */
  reset(owned: readonly WeaponId[] = WEAPON_ORDER, reserves: Readonly<Partial<Record<WeaponId, number>>> = {}): void {
    for (const g of this.guns.values()) {
      g.reset();
      const r = reserves[g.spec.id];
      if (r !== undefined && g.reserve !== null) g.reserve = r;
    }
    this.owned = new Set(owned);
    this.current = this.get(START_WEAPON);
  }
}
