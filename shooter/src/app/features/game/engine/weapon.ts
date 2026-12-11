import { CONFIG } from './config';

/** Pure weapon state machine: magazine, fire-rate and reload timing. */
export class Weapon {
  ammo: number = CONFIG.weapon.magazineSize;
  reloading = false;
  private cooldown = 0;
  private reloadTimer = 0;

  update(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        this.ammo = CONFIG.weapon.magazineSize;
      }
    }
  }

  /** Returns true if a shot was fired. Auto-reloads on empty. */
  tryFire(): boolean {
    if (this.reloading || this.cooldown > 0) return false;
    if (this.ammo <= 0) {
      this.reload();
      return false;
    }
    this.ammo--;
    this.cooldown = CONFIG.weapon.fireInterval;
    return true;
  }

  reload(): void {
    if (this.reloading || this.ammo === CONFIG.weapon.magazineSize) return;
    this.reloading = true;
    this.reloadTimer = CONFIG.weapon.reloadTime;
  }

  reset(): void {
    this.ammo = CONFIG.weapon.magazineSize;
    this.reloading = false;
    this.cooldown = 0;
    this.reloadTimer = 0;
  }
}
