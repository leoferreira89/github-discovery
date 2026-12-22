/** Contract between the framework-agnostic engine and the UI layer (see ARCHITECTURE.md). */
import type { TalkView } from './dialogue';
import type { LootView } from './loot';
import type { ShopView } from './shop';
import type { ProgressView } from './progression';
import type { WeaponId } from './weapon';
import type { RoomId } from './map/rooms';

/** 'story': Chapter 1 (spec 0011); 'arena': the endless waves of spec 0001. */
export type GameMode = 'story' | 'arena';

/**
 * 'loading': the loading screen, between the menu and the start (the prologue, or a click to begin).
 * 'cutscene': the prologue's painted panels (spec 0011), before the pointer is locked.
 * 'intro': the opening camera flight (spec 0007), between the menu and play.
 * 'reading': a clue or a room is open over the paused street (spec 0011).
 * 'chapter-end': the chapter's results.
 */
export type GameStatus = 'menu' | 'loading' | 'cutscene' | 'intro' | 'playing' | 'reading' | 'paused' | 'gameover' | 'chapter-end';

/** How much the guards know about Thomas right now (story mode HUD). */
export type Awareness = 'hidden' | 'watched' | 'warned' | 'combat';

export interface HudSnapshot {
  health: number;
  /** The gun in hand (spec 0008). */
  /** 'fists': bare hands (spec 0023). */
  weapon: WeaponId | 'fists';
  /** The guns he has (spec 0031: the story starts with the pistol only). Optional: all four when absent. */
  owned?: readonly WeaponId[];
  magazineSize: number;
  ammo: number;
  reloading: boolean;
  score: number;
  wave: number;
  enemiesRemaining: number;
  /** Current spread in radians (drives crosshair gap). */
  spread: number;
  aiming: boolean;
  mode: GameMode;
  /** What [E] would do here ("READ THE POSTER"), or null. */
  prompt: string | null;
  awareness: Awareness;
  /** In the story, outdoors, out of every working lamp's light (spec 0025). Optional: false when absent. */
  shadow?: boolean;
  maxHealth: number;
  /** Spare rounds for the gun in hand; null = never runs out (spec 0016). */
  reserve: number | null;
  /** Cash and medkits from the dead (spec 0016). */
  money: number;
  medkits: number;
  /** Syringes (spec 0046; optional: 0 when absent). */
  syringes?: number;
  /** Rolls and crullers from the Linden Diner (optional: 0 when absent). */
  bread?: number;
  /** A syringe or a medkit in his hands: which, and how long it takes (for the crosshair's ring). */
  tending?: { name: string; seconds: number } | null;
  /** A reload's length (s), for the crosshair's ring (optional). */
  reloadSeconds?: number;
  /** Rocks in his pockets (optional: 0 when absent). */
  rocks?: number;
  /** The slow-motion meter (spec 0013): shown once the skill is bought. */
  slowMotion: { available: boolean; active: boolean; energy: number };
}

/** A clue or a thing looked at: the painting full screen, and what Thomas makes of it. */
export interface ClueView {
  title: string;
  /** Picture URL, or null for text only. */
  picture: string | null;
  text: string;
  /** Shown as "NEW CLUE" when it goes on the case notes. */
  isClue: boolean;
}

/** A spot to use in a painted room, in percent of the painting. */
export interface Hotspot {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RoomView {
  title: string;
  picture: string;
  hotspots: Hotspot[];
}

/** His guns and what else he carries (the case file's POCKETS page). */
export interface Pockets {
  guns: { name: string; loaded: number; spare: number | null; inHand: boolean }[];
  money: number;
  syringes: number;
  medkits: number;
  bread?: number;
  rocks: number;
  knuckles: boolean;
}

export interface CaseNote {
  id: string;
  title: string;
  text: string;
  picture: string | null;
}

export interface ChapterResults {
  chapter: string;
  title: string;
  outro: string;
  time: number;
  kills: number;
  takedowns: number;
  clues: number;
  cluesTotal: number;
  spotted: number;
  bonuses: string[];
  /** How he left Delancey Street (spec 0042): 'THE RIVER ROAD', or 'THE TRUNK' if the car's men took him. */
  exit: string;
  /** The line under the tally ("TO BE CONTINUED: ..."); the default is Delancey's. */
  next?: string;
  /** There is a chapter after this one to go on to (spec 0043): the results offer CONTINUE. */
  canContinue?: boolean;
  /** An extra row of the tally (Dock Seven: "CRATES LOADED", "9 / 12"). */
  extra?: { label: string; value: string };
}

export type GameEvent =
  | { type: 'hit'; kill: boolean; crit?: boolean }
  | { type: 'damaged'; amount: number; bearing?: number }
  | { type: 'wave-start'; wave: number }
  | { type: 'intro'; title: string; subtitle: string }
  /** A fade to black with a card over it (spec 0037: "GARNET STREET → DELANCEY"; '' for black alone), or null when it lifts. */
  | { type: 'fade'; text: string | null }
  /** A spoken line or a thought, as a subtitle. */
  | { type: 'say'; speaker: string; text: string; seconds: number }
  /** A short notice: "NEW CLUE: THE MATCHBOOK". */
  | { type: 'note'; text: string }
  /** Something into his pockets (2026-12-19): a slip on the HUD with its picture, and a sound. */
  | { type: 'gain'; text: string; icon: string }
  | { type: 'objective'; text: string }
  /** A count kept on the HUD under the objective (spec 0043: "CRATES 4/12"), or null to take it away. */
  | { type: 'tally'; text: string | null }
  /** The open clue and room (either may be null). */
  | { type: 'modal'; clue: ClueView | null; room: RoomView | null }
  | { type: 'case-notes'; notes: CaseNote[] }
  /** What is in his pockets, for the case file's second spread (spec 0046): sent as it opens. */
  | { type: 'pockets'; pockets: Pockets }
  | { type: 'chapter-end'; results: ChapterResults }
  /** Level, XP, points, attributes and skills changed (spec 0013). */
  | { type: 'progress'; progress: ProgressView }
  /** XP earned: "+30 XP", and how many levels it gave. */
  | { type: 'xp'; amount: number; levels: number }
  /** Tab in play: pause on the case file. */
  | { type: 'case-file' }
  /** A searched body's pockets (spec 0016), or null when put away. */
  | { type: 'loot'; loot: LootView | null }
  /** Morelli's counter (spec 0023); null closes it. */
  | { type: 'shop'; shop: ShopView | null }
  /** A conversation (spec 0017), or null when it's over. */
  | { type: 'talk'; talk: TalkView | null }
  /** A comic-book cutscene (public/cutscenes/<id>/comic.json), or null when it's over. */
  | { type: 'comic'; comic: string | null }
  /** The black car's men brought Thomas down alive (spec 0031 #11): the game over that follows is a capture, not a death. */
  | { type: 'captured' }
  /** The loading screen's bar (0 to 1); `ready`: all in, waiting for the click that begins (and locks the pointer). */
  | { type: 'loading'; progress: number; ready: boolean }
  /** A room was entered with models still on their way: a short cover until they are in (or it gives up). */
  | { type: 'loading-cover'; on: boolean };

/** Where a game from the title screen starts: the story (its prologue, or a dev map with none), or the arena. */
export interface GameStart {
  mode: GameMode;
  map?: RoomId | 'street' | 'dock' | 'whitlock';
}

export interface GameSink {
  status(status: GameStatus): void;
  snapshot(snapshot: HudSnapshot): void;
  event(event: GameEvent): void;
}
