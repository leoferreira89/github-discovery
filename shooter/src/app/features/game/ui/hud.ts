import { Component, computed, inject } from '@angular/core';
import { bindings, codeLabel } from '../engine/bindings';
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
  /** The keys for the two things that heal him, as they are bound now. */
  protected keys(): { syringe: string; medkit: string; eat: string } {
    return { syringe: codeLabel(bindings().syringe), medkit: codeLabel(bindings().medkit), eat: codeLabel(bindings().eat) };
  }
  protected readonly crosshairGap = computed(() => Math.round(5 + this.store.spread() * 550));
}
