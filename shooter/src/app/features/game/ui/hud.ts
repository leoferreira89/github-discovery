import { Component, computed, inject } from '@angular/core';
import { bindings, codeLabel } from '../engine/bindings';
import { type HealKind, healWith } from '../engine/loot';
import { WEAPON_ORDER, WEAPONS } from '../engine/weapon';
import { GameStore } from '../state/game-store';

/** In-game heads-up display. Pure presentation over `GameStore` signals. */
@Component({
  selector: 'app-hud',
  templateUrl: './hud.html',
  styleUrl: './hud.scss',
  host: { class: 'hud', '[class.aiming]': 'store.aiming()' },
})
export class Hud {
  protected readonly store = inject(GameStore);
  protected readonly guns = WEAPON_ORDER.map((id) => WEAPONS[id]);
  /** Crosshair arm offset in px, derived from weapon spread. */
  /** The healing key, as it is bound now, shown by whichever it would use. */
  protected healKey(kind: HealKind): string {
    const s = this.store;
    const next = healWith({ syringes: s.syringes(), medkits: s.medkits() }, s.health(), s.maxHealth());
    return next === kind ? ` · ${codeLabel(bindings().heal)}` : '';
  }
  protected readonly crosshairGap = computed(() => Math.round(5 + this.store.spread() * 550));
}
