import { TestBed } from '@angular/core/testing';
import { GameStore } from './game-store';

describe('GameStore', () => {
  let store: GameStore;
  beforeEach(() => {
    store = TestBed.inject(GameStore);
  });

  it('applies snapshots and derives health state', () => {
    store.snapshot({ health: 25, ammo: 12, reloading: false, score: 300, wave: 2, enemiesRemaining: 4, spread: 0.02, aiming: true });
    expect(store.ammo()).toBe(12);
    expect(store.healthPercent()).toBe(25);
    expect(store.lowHealth()).toBe(true);
  });

  it('turns events into incrementing UI triggers', () => {
    store.event({ type: 'hit', kill: true });
    store.event({ type: 'damaged', amount: 10 });
    store.event({ type: 'wave-start', wave: 3 });
    expect(store.hitMarker()).toEqual({ id: 1, kill: true });
    expect(store.damageFlash()).toBe(1);
    expect(store.waveBanner()).toEqual({ id: 1, wave: 3 });
  });

  it('records best score on game over', () => {
    store.snapshot({ health: 0, ammo: 0, reloading: false, score: 900, wave: 4, enemiesRemaining: 1, spread: 0, aiming: false });
    store.status('gameover');
    expect(store.bestScore()).toBe(900);
  });
});
