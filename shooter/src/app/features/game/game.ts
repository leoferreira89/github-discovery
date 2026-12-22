import { afterNextRender, Component, DestroyRef, effect, ElementRef, inject, viewChild } from '@angular/core';
import { GameEngine } from './engine/game-engine';
import { preloadBakedTextures } from './engine/map/baked-textures';
import { GameStore } from './state/game-store';
import type { GameMode } from './engine/game-events';
import { ChapterResultsScreen } from './ui/chapter-results';
import { ComicCutscene } from './ui/comic';
import { Cutscene } from './ui/cutscene';
import { GameOverlay } from './ui/game-overlay';
import { LootPanel } from './ui/loot-panel';
import { ShopPanel } from './ui/shop-panel';
import { TalkPanel } from './ui/talk-panel';
import { ReadingOverlay } from './ui/reading-overlay';
import { StoryHud } from './ui/story-hud';
import { Hud } from './ui/hud';
import { IntroOverlay } from './ui/intro-overlay';
import { FadeCard } from './ui/fade-card';
import { MenuAudio } from './ui/menu-audio';
import { TitleScreen } from './ui/title-screen';
import { LoadingScreen } from './ui/loading-screen';

/** Hosts the WebGL canvas and wires the engine to the signal store. */
@Component({
  selector: 'app-game',
  imports: [Hud, GameOverlay, TitleScreen, IntroOverlay, FadeCard, Cutscene, ComicCutscene, StoryHud, ReadingOverlay, LootPanel, ShopPanel, TalkPanel, ChapterResultsScreen, LoadingScreen],
  template: `
    <canvas #canvas aria-label="Game view" role="img"></canvas>
    @switch (store.gameStatus()) {
      @case ('menu') {
        <app-title-screen (start)="start($event)" (devStart)="engine?.load({ mode: 'story', map: $event })" />
      }
      @case ('loading') {
        <app-loading-screen (begin)="engine?.begin()" />
      }
      @case ('cutscene') {
        <app-cutscene (done)="play()" />
      }
      @case ('intro') {
        @if (store.fadeCard() !== null) {
          <app-fade-card />
        } @else {
          <app-intro-overlay />
        }
      }
      @case ('chapter-end') {
        <app-chapter-results (menu)="toMenu()" (next)="engine?.nextChapter()" />
      }
      @case ('reading') {
        <app-story-hud />
        <app-comic (done)="engine?.comicDone($event)" />
        <app-talk-panel (choose)="engine?.chooseTalk($event)" (next)="engine?.talkNext()" (leave)="engine?.closeTalk($event)" />
        <app-loot-panel
          (take)="engine?.takeLoot($event)"
          (takeAll)="engine?.takeAllLoot()"
          (leave)="engine?.closeLoot($event)"
        />
        <app-shop-panel (buy)="engine?.buy($event)" (leave)="engine?.closeShop($event)" />
        <app-reading-overlay
          (hotspot)="engine?.useHotspot($event)"
          (closeClue)="engine?.closeClue($event)"
          (leaveRoom)="engine?.leaveRoom($event)"
        />
      }
      @default {
        <app-hud />
        @if (store.mode() === 'story') {
          <app-story-hud />
        }
        @if (store.loadingCover() && store.gameStatus() === 'playing') {
          <app-loading-screen cover />
        }
      }
    }
    <app-game-overlay
      (playRequested)="play()"
      (menuRequested)="toMenu()"
      (spendAttribute)="engine?.spendAttribute($event)"
      (spendSkill)="engine?.spendSkill($event)"
      (useItem)="engine?.startHeal($event)"
    />
  `,
  styles: `
    :host {
      position: fixed;
      inset: 0;
      display: block;
      overflow: hidden;
      background: #0b1018;
    }
    canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
  `,
})
export class Game {
  protected readonly store = inject(GameStore);
  private readonly audio = inject(MenuAudio);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  protected engine?: GameEngine;

  constructor() {
    const destroyRef = inject(DestroyRef);
    let gone = false;
    afterNextRender(() => {
      // The baked canvas textures first (spec 0056 M1): the maps take them instead of painting their own.
      void preloadBakedTextures().then(() => {
        if (!gone) this.engine = new GameEngine(this.canvas().nativeElement, this.store);
      });
    });
    // Ctrl crouches (spec 0024), and Ctrl+W would close the tab mid-game: in fullscreen the keyboard is locked to the
    // game; otherwise the browser asks before leaving while a game is on.
    const keepTab = (e: BeforeUnloadEvent) => {
      if (this.store.gameStatus() !== 'menu') e.preventDefault();
    };
    const lockKeys = () => {
      const kb = (navigator as Navigator & { keyboard?: { lock?: (keys?: string[]) => Promise<void>; unlock?: () => void } }).keyboard;
      if (document.fullscreenElement) void kb?.lock?.().catch(() => undefined);
      else kb?.unlock?.();
    };
    window.addEventListener('beforeunload', keepTab);
    document.addEventListener('fullscreenchange', lockKeys);
    destroyRef.onDestroy(() => {
      gone = true;
      window.removeEventListener('beforeunload', keepTab);
      document.removeEventListener('fullscreenchange', lockKeys);
      this.engine?.dispose();
      this.audio.stopAll();
    });
    // Back on the title screen (from pause or game over) the theme starts again.
    let last = this.store.gameStatus();
    effect(() => {
      const status = this.store.gameStatus();
      if (status === 'menu' && last !== 'menu') this.audio.startMenu();
      last = status;
    });
  }

  /** From the title, through the loading screen: the story then starts with its prologue, the arena on a click. */
  protected start(mode: GameMode): void {
    void this.engine?.load({ mode });
  }

  protected play(): void {
    this.engine?.play();
  }

  protected toMenu(): void {
    this.engine?.toMenu();
  }
}
