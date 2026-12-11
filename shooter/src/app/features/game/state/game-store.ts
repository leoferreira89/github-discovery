import { computed, Service, signal } from '@angular/core';
import { GameEvent, GameSink, GameStatus, HudSnapshot } from '../engine/game-events';
import { CONFIG } from '../engine/config';

/**
 * Single source of UI truth for the game. The engine writes through the `GameSink`
 * methods; components only read the exposed signals.
 */
@Service()
export class GameStore implements GameSink {
  readonly gameStatus = signal<GameStatus>('menu');
  readonly health = signal<number>(CONFIG.player.maxHealth);
  readonly ammo = signal<number>(CONFIG.weapon.magazineSize);
  readonly reloading = signal(false);
  readonly score = signal(0);
  readonly wave = signal(0);
  readonly enemiesRemaining = signal(0);
  readonly spread = signal<number>(CONFIG.weapon.spread.hip);
  readonly aiming = signal(false);
  /** Incremented per event so the UI can restart CSS animations. */
  readonly hitMarker = signal({ id: 0, kill: false });
  readonly damageFlash = signal(0);
  readonly waveBanner = signal({ id: 0, wave: 0 });

  readonly bestScore = signal(0);
  readonly healthPercent = computed(() => (this.health() / CONFIG.player.maxHealth) * 100);
  readonly lowHealth = computed(() => this.healthPercent() <= 30);
  readonly magazineSize = CONFIG.weapon.magazineSize;

  status(status: GameStatus): void {
    this.gameStatus.set(status);
    if (status === 'gameover') this.bestScore.update((b) => Math.max(b, this.score()));
  }

  snapshot(s: HudSnapshot): void {
    this.health.set(s.health);
    this.ammo.set(s.ammo);
    this.reloading.set(s.reloading);
    this.score.set(s.score);
    this.wave.set(s.wave);
    this.enemiesRemaining.set(s.enemiesRemaining);
    this.spread.set(s.spread);
    this.aiming.set(s.aiming);
  }

  event(e: GameEvent): void {
    switch (e.type) {
      case 'hit':
        this.hitMarker.update((h) => ({ id: h.id + 1, kill: e.kill }));
        break;
      case 'damaged':
        this.damageFlash.update((n) => n + 1);
        break;
      case 'wave-start':
        this.waveBanner.update((b) => ({ id: b.id + 1, wave: e.wave }));
        break;
    }
  }
}
