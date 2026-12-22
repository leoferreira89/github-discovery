import type { TalkView } from '../engine/dialogue';
import type { LootView } from '../engine/loot';
import type { ShopView } from '../engine/shop';
import { computed, Service, signal } from '@angular/core';
import {
  Awareness,
  CaseNote,
  ChapterResults,
  ClueView,
  GameEvent,
  GameMode,
  GameSink,
  GameStatus,
  Pockets,
  HudSnapshot,
  RoomView,
} from '../engine/game-events';
import { CONFIG } from '../engine/config';
import type { ProgressView } from '../engine/progression';
import { START_WEAPON, WEAPON_ORDER, WEAPONS, WeaponId } from '../engine/weapon';

/**
 * Single source of UI truth for the game. The engine writes through the `GameSink`
 * methods; components only read the exposed signals.
 */
@Service()
export class GameStore implements GameSink {
  readonly gameStatus = signal<GameStatus>('menu');
  readonly health = signal<number>(CONFIG.player.maxHealth);
  readonly weapon = signal<WeaponId | 'fists'>(START_WEAPON);
  /** The guns he has (spec 0031); the HUD greys the rest. */
  readonly owned = signal<readonly WeaponId[]>(WEAPON_ORDER, { equal: (a, b) => a.join() === b.join() });
  readonly magazineSize = signal<number>(WEAPONS[START_WEAPON].magazineSize);
  readonly ammo = signal<number>(WEAPONS[START_WEAPON].magazineSize);
  readonly reloading = signal(false);
  readonly reloadSeconds = signal(1.3);
  readonly score = signal(0);
  readonly wave = signal(0);
  readonly enemiesRemaining = signal(0);
  readonly spread = signal<number>(WEAPONS[START_WEAPON].spread.hip);
  readonly aiming = signal(false);
  /** Incremented per event so the UI can restart CSS animations. */
  readonly hitMarker = signal({ id: 0, kill: false, crit: false });
  readonly damageFlash = signal(0);
  /** Where the last hit came from (spec 0044): degrees clockwise from straight ahead; null when it can't be told. */
  readonly damageFrom = signal<{ id: number; deg: number } | null>(null);
  readonly waveBanner = signal({ id: 0, wave: 0 });
  /** Caption of the current opening shot (spec 0007). */
  readonly introCaption = signal({ title: '', subtitle: '' });
  /** The fade to black's card (spec 0037), '' for black alone; null when there is no fade. */
  readonly fadeCard = signal<string | null>(null);

  // Story (spec 0011).
  readonly mode = signal<GameMode>('story');
  readonly prompt = signal<string | null>(null);
  readonly awareness = signal<Awareness>('hidden');
  /** Out of the lamps' light (spec 0025). */
  readonly shadow = signal(false);
  /** The subtitle on screen; `id` restarts its typewriter. */
  readonly subtitle = signal<{ id: number; speaker: string; text: string; seconds: number } | null>(null);
  readonly notice = signal({ id: 0, text: '' });
  /** What he has just pocketed, newest last; each slip stays a few seconds. */
  readonly gains = signal<readonly { id: number; text: string; icon: string }[]>([]);
  private gainId = 0;
  readonly objective = signal({ id: 0, text: '' });
  /** A count under the objective (spec 0043: "CRATES 4/12"), or null. */
  readonly tally = signal<string | null>(null);
  readonly clue = signal<ClueView | null>(null);
  readonly room = signal<RoomView | null>(null);
  readonly caseNotes = signal<CaseNote[]>([]);
  readonly results = signal<ChapterResults | null>(null);
  private subtitleTimer: ReturnType<typeof setTimeout> | undefined;

  // Attributes and skills (spec 0013).
  readonly maxHealth = signal<number>(CONFIG.player.maxHealth);
  readonly progress = signal<ProgressView | null>(null);
  /** Compared by value: the engine sends a fresh object every frame (spec 0035 #7). */
  readonly slowMotion = signal(
    { available: false, active: false, energy: 1 },
    { equal: (a, b) => a.available === b.available && a.active === b.active && a.energy === b.energy },
  );
  /** "+30 XP" and "LEVEL 3"; `id` restarts its animation. */
  readonly xpToast = signal({ id: 0, amount: 0, levels: 0 });
  /** The case file is open over the pause screen. */
  readonly caseFileOpen = signal(false);
  /** It was opened from play (Tab), not from the pause screen: closing it goes back to play. */
  readonly caseFileFromPlay = signal(false);
  /** Spec 0016: spare rounds for the gun in hand (null = never runs out), cash, medkits, and a body's open pockets. */
  readonly reserve = signal<number | null>(null);
  readonly money = signal(0);
  readonly medkits = signal(0);
  readonly syringes = signal(0);
  readonly bread = signal(0);
  /** A syringe or a medkit in his hands (spec 0046): the crosshair becomes its ring. */
  readonly tending = signal<{ name: string; seconds: number } | null>(null, { equal: (a, b) => a?.name === b?.name });
  /** His pockets, as the case file last opened on them. */
  readonly pockets = signal<Pockets | null>(null);
  readonly rocks = signal(0);
  readonly loot = signal<LootView | null>(null);
  readonly shop = signal<ShopView | null>(null);
  /** An open conversation (spec 0017). */
  readonly talk = signal<TalkView | null>(null);
  /** The comic-book cutscene playing over the paused street. */
  readonly comic = signal<string | null>(null);
  /** The game over is a capture (taken alive by the black car's men), not a death. */
  readonly captured = signal(false);
  /** The loading screen: how far along (0 to 1), and whether it waits for the click that begins. */
  readonly loading = signal({ progress: 0, ready: false }, { equal: (a, b) => a.progress === b.progress && a.ready === b.ready });
  /** The short cover over a room whose models are still coming in. */
  readonly loadingCover = signal(false);

  readonly bestScore = signal(0);
  readonly healthPercent = computed(() => (this.health() / this.maxHealth()) * 100);
  readonly lowHealth = computed(() => this.healthPercent() <= 30);
  readonly weaponName = computed(() => {
    const w = this.weapon();
    return w === 'fists' ? 'Fists' : WEAPONS[w].name;
  });
  /** The last fifth of a magazine (always the last round). */
  readonly lowAmmo = computed(() => this.ammo() <= Math.max(1, Math.floor(this.magazineSize() / 5)));

  status(status: GameStatus): void {
    this.gameStatus.set(status);
    if (status !== 'paused') this.caseFileOpen.set(false);
    if (status !== 'reading') {
      this.loot.set(null);
      this.talk.set(null);
      this.shop.set(null);
      this.comic.set(null);
    }
    if (status === 'gameover') this.bestScore.update((b) => Math.max(b, this.score()));
    else this.captured.set(false);
  }

  snapshot(s: HudSnapshot): void {
    this.health.set(s.health);
    this.weapon.set(s.weapon);
    this.owned.set(s.owned ?? WEAPON_ORDER);
    this.magazineSize.set(s.magazineSize);
    this.ammo.set(s.ammo);
    this.reloading.set(s.reloading);
    if (s.reloadSeconds) this.reloadSeconds.set(s.reloadSeconds);
    this.score.set(s.score);
    this.wave.set(s.wave);
    this.enemiesRemaining.set(s.enemiesRemaining);
    this.spread.set(s.spread);
    this.aiming.set(s.aiming);
    this.mode.set(s.mode);
    this.prompt.set(s.prompt);
    this.awareness.set(s.awareness);
    this.shadow.set(s.shadow ?? false);
    this.maxHealth.set(s.maxHealth);
    this.slowMotion.set(s.slowMotion);
    this.reserve.set(s.reserve);
    this.money.set(s.money);
    this.medkits.set(s.medkits);
    this.syringes.set(s.syringes ?? 0);
    this.bread.set(s.bread ?? 0);
    this.tending.set(s.tending ?? null);
    this.rocks.set(s.rocks ?? 0);
  }

  event(e: GameEvent): void {
    switch (e.type) {
      case 'hit':
        this.hitMarker.update((h) => ({ id: h.id + 1, kill: e.kill, crit: !!e.crit }));
        break;
      case 'damaged':
        this.damageFlash.update((n) => n + 1);
        this.damageFrom.update((d) => (e.bearing === undefined ? null : { id: (d?.id ?? 0) + 1, deg: Math.round((e.bearing * 180) / Math.PI) }));
        break;
      case 'intro':
        this.introCaption.set({ title: e.title, subtitle: e.subtitle });
        break;
      case 'fade':
        this.fadeCard.set(e.text);
        break;
      case 'wave-start':
        this.waveBanner.update((b) => ({ id: b.id + 1, wave: e.wave }));
        break;
      case 'say': {
        const id = (this.subtitle()?.id ?? 0) + 1;
        this.subtitle.set({ id, speaker: e.speaker, text: e.text, seconds: e.seconds });
        clearTimeout(this.subtitleTimer);
        this.subtitleTimer = setTimeout(() => {
          if (this.subtitle()?.id === id) this.subtitle.set(null);
        }, e.seconds * 1000);
        break;
      }
      case 'gain': {
        const id = ++this.gainId;
        this.gains.update((g) => [...g.slice(-3), { id, text: e.text, icon: e.icon }]);
        setTimeout(() => this.gains.update((g) => g.filter((x) => x.id !== id)), 3600);
        break;
      }
      case 'note':
        this.notice.update((n) => ({ id: n.id + 1, text: e.text }));
        break;
      case 'objective':
        this.objective.update((o) => ({ id: o.id + 1, text: e.text }));
        break;
      case 'tally':
        this.tally.set(e.text);
        break;
      case 'modal':
        this.clue.set(e.clue);
        this.room.set(e.room);
        break;
      case 'pockets':
        this.pockets.set(e.pockets);
        break;
      case 'case-notes':
        this.caseNotes.set(e.notes);
        break;
      case 'chapter-end':
        this.results.set(e.results);
        break;
      case 'progress':
        this.progress.set(e.progress);
        break;
      case 'xp':
        this.xpToast.update((t) => ({ id: t.id + 1, amount: e.amount, levels: e.levels }));
        break;
      case 'case-file':
        this.caseFileFromPlay.set(true);
        this.caseFileOpen.set(true);
        break;
      case 'loot':
        this.loot.set(e.loot);
        break;
      case 'shop':
        this.shop.set(e.shop);
        break;
      case 'talk':
        this.talk.set(e.talk);
        break;
      case 'comic':
        this.comic.set(e.comic);
        break;
      case 'captured':
        this.captured.set(true);
        break;
      case 'loading':
        this.loading.set({ progress: e.progress, ready: e.ready });
        break;
      case 'loading-cover':
        this.loadingCover.set(e.on);
        break;
    }
  }
}
