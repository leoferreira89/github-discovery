import type { Enemy } from '../enemy';
import type { Trace } from '../detective';
import type { CaseNote } from '../game-events';
import type { Highlightable } from '../interact-highlight';
import type { GuardSystem } from './guards';

/**
 * What the engine needs of a chapter of the story (spec 0043: there are two now, Delancey Street and Dock Seven). The
 * chapter owns its guards, its things to use, its clues and its ending; the engine feeds it the player's doings and
 * shows what it asks to be shown (`StoryHost`, chapter1.ts).
 */
export interface Chapter {
  readonly guards: GuardSystem;
  /** What [E] can be used on, for the highlight. */
  readonly interactables: readonly Highlightable[];
  /** What someone left, seen only in detective mode (spec 0052); and what the mission does when he reads one. */
  readonly traces?: readonly Trace[];
  onTraceRead?(trace: Trace): void;
  /** "[E] READ THE LOG", "[F] TAKE HIM DOWN", or null. */
  readonly prompt: string | null;
  update(dt: number): void;
  /** [E] and [F]. */
  interact(): void;
  takedown(): void;
  /** He shot out a lamp; he fired; a man was hit. */
  onLightOut(): void;
  onShot(silenced: boolean): void;
  damageScale(enemy: Enemy, silenced: boolean): number;
  onEnemyHit(enemy: Enemy, killed: boolean): void;
  // The open clue, room, conversation, comic and pockets (the UI's answers).
  useHotspot(id: string): void;
  closeClue(): void;
  leaveRoom(): void;
  chooseTalk(i: number): void;
  talkNext(): void;
  closeTalk(): void;
  comicDone(): void;
  takeLoot(i: number): void;
  takeAllLoot(): void;
  closeLoot(): void;
  dispose(): void;
}

/** What he carries from one chapter into the next, and back to a checkpoint (spec 0043). */
export interface Carry {
  guns: { id: string; ammo: number; reserve: number | null }[];
  current: string;
  unarmed: boolean;
  money: number;
  medkits: number;
  syringes?: number;
  rocks: number;
  knuckles: boolean;
}

/**
 * Where a chapter after Delancey starts, and at which zone (spec 0043; spec 0055 made it every chapter's). Dock Seven:
 * by the road (he followed the car) or in its boot (the car's men took him). The Whitlock: 'night' (night two).
 */
export interface DockStart {
  from: 'road' | 'trunk' | 'night';
  /** Index into DOCK_ZONES: 0 at the start, later ones after a checkpoint. */
  zone: number;
  /** A checkpoint's restart (no opening, no card). */
  restart: boolean;
  /** How the chapter stood at the checkpoint. */
  saved?: DockSaved;
}

/** Dock Seven's own tallies at a checkpoint: a restart goes on from them. */
export interface DockSaved {
  time: number;
  kills: number;
  takedowns: number;
  spotted: number;
  shots: number;
  /** He has his gun (out of the boot he starts without it). */
  armed: boolean;
  notes: CaseNote[];
  found: string[];
  seen: string[];
}
