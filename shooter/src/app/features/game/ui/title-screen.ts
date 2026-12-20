import {
  afterNextRender,
  afterRenderEffect,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  isDevMode,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import type { GameMode } from '../engine/game-events';
import type { RoomId } from '../engine/map/rooms';
import { ControlsList } from './controls-list';
import { GraphicsSettings } from './graphics-settings';
import { MenuAudio } from './menu-audio';

interface MenuItem {
  label: string;
  action: () => void;
}

/** Seconds of the fade to black before the run starts (the music fades with it). */
const LEAVE_SECONDS = 0.6;

/** Dev map select: where a story game can start, in the order he meets them. */
export const DEV_MAPS: readonly { id: RoomId | 'street' | 'dock' | 'whitlock'; label: string }[] = [
  { id: 'apartment', label: 'His apartment (the opening)' },
  { id: 'street', label: 'Delancey Street' },
  { id: 'office', label: 'The agency office' },
  { id: 'hartsRoom', label: "Hart's room" },
  { id: 'bar', label: 'The Last Call' },
  { id: 'backroom', label: "The Eye's back room" },
  { id: 'flat', label: 'The tenement flat' },
  { id: 'hall', label: 'The tenement hall' },
  { id: 'shaft', label: 'The air shaft' },
  { id: 'flat2', label: 'The flat across the shaft' },
  { id: 'tunnel', label: 'The tunnel' },
  { id: 'hotel', label: 'The Riverside lobby' },
  { id: 'hotel3', label: 'The Riverside, third floor' },
  { id: 'dock', label: 'Dock Seven (chapter two)' },
  { id: 'whitlock', label: 'The Whitlock (chapter three)' },
];

/**
 * Title screen (spec 0007), after VESPER's: a painted night scene drifting slowly behind rain and film grain, the
 * title in a big serif, and a plain list of options. The focused option turns white with a red rule sliding under
 * it; choosing fires a shot and flashes the screen. Piano theme and rain underneath.
 */
@Component({
  selector: 'app-title-screen',
  templateUrl: './title-screen.html',
  styleUrl: './title-screen.scss',
  imports: [ControlsList, GraphicsSettings],
  host: { '(keydown)': 'onKey($event)' },
})
export class TitleScreen {
  /** The player chose NEW GAME (the story) or ARENA (after the fade to black). */
  readonly start = output<GameMode>();
  /** Dev map select: a story game straight into this map. */
  readonly devStart = output<RoomId | 'street' | 'dock' | 'whitlock'>();

  protected readonly audio = inject(MenuAudio);
  protected readonly items: MenuItem[] = [
    { label: 'NEW GAME', action: () => this.newGame('story') },
    { label: 'ARENA', action: () => this.newGame('arena') },
    { label: 'CONTROLS', action: () => this.showControls.set(true) },
    { label: 'FULLSCREEN', action: () => this.toggleFullscreen() },
    // Dev builds only (ng serve), never in a production build.
    ...(isDevMode() ? [{ label: 'SELECT MAP', action: () => this.showMaps.set(true) }] : []),
  ];
  protected readonly maps = DEV_MAPS;
  protected readonly showMaps = signal(false);
  private readonly mapButtons = viewChildren<ElementRef<HTMLButtonElement>>('map');
  protected readonly focused = signal(0);
  protected readonly marker = signal({ x: 0, y: 0, w: 0, visible: false });
  protected readonly flash = signal(0);
  protected readonly leaving = signal(false);
  protected readonly showControls = signal(false);
  private readonly controlsList = viewChild(ControlsList);

  private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('item');
  private readonly backButton = viewChild<ElementRef<HTMLButtonElement>>('back');
  private readonly rainCanvas = viewChild.required<ElementRef<HTMLCanvasElement>>('rain');
  private rainFrame = 0;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.audio.startMenu();
      this.buttons()[0]?.nativeElement.focus();
      this.moveMarker(0); // also when the page itself has no focus yet (no focus event then)
      this.startRain();
    });
    destroyRef.onDestroy(() => cancelAnimationFrame(this.rainFrame));
    // The controls panel takes the focus while it is open.
    afterRenderEffect(() => {
      if (this.showControls()) this.backButton()?.nativeElement.focus();
      if (this.showMaps()) this.mapButtons()[0]?.nativeElement.focus();
    });
  }

  protected onFocus(i: number): void {
    if (i !== this.focused() || !this.marker().visible) this.audio.tick();
    this.focused.set(i);
    this.moveMarker(i);
  }

  /** The red rule slides under option i, as wide as its text. */
  private moveMarker(i: number): void {
    const b = this.buttons()[i]?.nativeElement;
    const label = b?.querySelector('span');
    if (!b || !label) return;
    this.marker.set({ x: b.offsetLeft, y: b.offsetTop + b.offsetHeight - 4, w: label.offsetWidth, visible: true });
  }

  protected choose(item: MenuItem): void {
    if (this.leaving()) return;
    this.audio.shot();
    this.flash.update((n) => n + 1);
    item.action();
  }

  protected closeControls(): void {
    this.showControls.set(false);
    this.buttons()[2]?.nativeElement.focus();
  }

  protected closeMaps(): void {
    this.showMaps.set(false);
    this.buttons()[this.items.length - 1]?.nativeElement.focus();
  }

  protected pickMap(id: RoomId | 'street' | 'dock' | 'whitlock'): void {
    if (this.leaving()) return;
    this.audio.shot();
    this.flash.update((n) => n + 1);
    this.leaving.set(true);
    this.audio.leaveMenu(LEAVE_SECONDS);
    setTimeout(() => this.devStart.emit(id), LEAVE_SECONDS * 1000);
  }

  protected onKey(e: KeyboardEvent): void {
    if (this.leaving()) return;
    if (this.showMaps()) {
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        this.closeMaps();
        return;
      }
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const all = this.mapButtons().map((b) => b.nativeElement);
      const i = all.indexOf(document.activeElement as HTMLButtonElement);
      all[(i + step + all.length) % all.length]?.focus();
      return;
    }
    if (this.showControls()) {
      if (this.controlsList()?.listening) return; // Esc there cancels the new key, not the panel
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        this.closeControls();
      }
      return;
    }
    const step = e.key === 'ArrowDown' || e.key === 's' ? 1 : e.key === 'ArrowUp' || e.key === 'w' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const n = this.items.length;
    this.buttons()[(this.focused() + step + n) % n]?.nativeElement.focus();
  }

  private newGame(mode: GameMode): void {
    this.leaving.set(true);
    this.audio.leaveMenu(LEAVE_SECONDS);
    // The loading screen comes next: the pointer is locked from its click to begin (or the prologue's), not this one.
    setTimeout(() => this.start.emit(mode), LEAVE_SECONDS * 1000);
  }

  private toggleFullscreen(): void {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }

  /** Slanted streaks falling over the painting (2D canvas, a few hundred drops). */
  private startRain(): void {
    const canvas = this.rainCanvas().nativeElement;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof requestAnimationFrame === 'undefined') return;
    const drops = Array.from({ length: 260 }, () => ({ x: Math.random(), y: Math.random(), v: 0.8 + Math.random() * 0.7, l: 0.5 + Math.random() }));
    let last = performance.now();
    const tick = (now: number): void => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const w = (canvas.width = canvas.clientWidth);
      const h = (canvas.height = canvas.clientHeight);
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(200, 215, 235, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const d of drops) {
        d.y += d.v * dt * 1.6;
        d.x -= d.v * dt * 0.18;
        if (d.y > 1.05) {
          d.y = -0.05;
          d.x = Math.random() * 1.1;
        }
        const x = d.x * w;
        const y = d.y * h;
        const len = 14 + d.l * 18;
        ctx.moveTo(x, y);
        ctx.lineTo(x - len * 0.11, y + len);
      }
      ctx.stroke();
      this.rainFrame = requestAnimationFrame(tick);
    };
    this.rainFrame = requestAnimationFrame(tick);
  }
}
