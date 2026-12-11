import { CONFIG } from './config';
import { Weapon } from './weapon';

const W = CONFIG.weapon;

describe('Weapon', () => {
  it('respects fire rate', () => {
    const w = new Weapon();
    expect(w.tryFire()).toBe(true);
    expect(w.tryFire()).toBe(false);
    w.update(W.fireInterval);
    expect(w.tryFire()).toBe(true);
    expect(w.ammo).toBe(W.magazineSize - 2);
  });

  it('auto-reloads when empty and refills after reload time', () => {
    const w = new Weapon();
    for (let i = 0; i < W.magazineSize; i++) {
      expect(w.tryFire()).toBe(true);
      w.update(W.fireInterval);
    }
    expect(w.ammo).toBe(0);
    expect(w.tryFire()).toBe(false);
    expect(w.reloading).toBe(true);
    w.update(W.reloadTime / 2);
    expect(w.tryFire()).toBe(false);
    w.update(W.reloadTime / 2 + 0.01);
    expect(w.reloading).toBe(false);
    expect(w.ammo).toBe(W.magazineSize);
  });

  it('ignores reload with a full magazine', () => {
    const w = new Weapon();
    w.reload();
    expect(w.reloading).toBe(false);
  });
});
