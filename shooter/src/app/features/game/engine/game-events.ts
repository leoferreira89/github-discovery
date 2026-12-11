/** Contract between the framework-agnostic engine and the UI layer (see ARCHITECTURE.md). */
export type GameStatus = 'menu' | 'playing' | 'paused' | 'gameover';

export interface HudSnapshot {
  health: number;
  ammo: number;
  reloading: boolean;
  score: number;
  wave: number;
  enemiesRemaining: number;
  /** Current spread in radians (drives crosshair gap). */
  spread: number;
  aiming: boolean;
}

export type GameEvent =
  | { type: 'hit'; kill: boolean }
  | { type: 'damaged'; amount: number }
  | { type: 'wave-start'; wave: number };

export interface GameSink {
  status(status: GameStatus): void;
  snapshot(snapshot: HudSnapshot): void;
  event(event: GameEvent): void;
}
