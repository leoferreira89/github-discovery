import * as THREE from 'three';
import { CONFIG } from './config';
import { InputController } from './input';
import { Player } from './player';

/** Falls (the user, 2026-12-21): nothing up to his highest jump, then by the metre. */
describe('Player falls', () => {
  const fallFrom = (y: number): number => {
    const player = new Player(new THREE.Scene());
    const input = new InputController(document.createElement('div'), () => undefined);
    player.teleport(0, 0, y);
    for (let i = 0; i < 400 && (i < 2 || !player.onGround); i++) player.update(1 / 60, input, 0, false, []);
    const over = player.consumeFall();
    input.dispose();
    return over;
  };
  const P = CONFIG.player;
  const v = P.jumpSpeed;
  /** Both his jumps, from the ground, untrained. */
  const highest = (v * v * (1 + P.airJumpRatio * P.airJumpRatio)) / (2 * CONFIG.gravity);

  it('does not hurt him from as high as he can jump', () => {
    expect(highest).toBeGreaterThan(2);
    expect(fallFrom(highest)).toBe(0);
  });

  it('counts what is past it, once', () => {
    const over = fallFrom(9);
    expect(over).toBeCloseTo(9 - highest - P.fall.margin, 1);
  });
});
