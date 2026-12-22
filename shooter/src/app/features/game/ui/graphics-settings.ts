import { Component, computed, signal } from '@angular/core';
import { type GraphicsQuality, gpuName, graphicsQuality, isWeakGpu, motionBlur, setGraphicsQuality, setMotionBlur } from '../engine/graphics';

/**
 * The Graphics setting (spec 0035 #6): High or Low, kept between visits, and what the game is drawn on, with a word
 * when that's an integrated GPU. Shown on the title screen's controls panel and the pause screen.
 */
@Component({
  selector: 'app-graphics-settings',
  template: `
    <fieldset>
      <legend>Graphics</legend>
      <div class="choices">
        @for (q of qualities; track q.id) {
          <label [class.on]="quality() === q.id">
            <input type="radio" name="graphics-quality" [value]="q.id" [checked]="quality() === q.id" (change)="choose(q.id)" />
            <span>{{ q.label }}</span>
          </label>
        }
      </div>
      <label class="blur" [class.on]="blur()">
        <input type="checkbox" [checked]="blur()" [disabled]="quality() === 'low'" (change)="toggleBlur()" />
        <span>Motion blur{{ quality() === 'low' ? ' (High only)' : '' }}</span>
      </label>
      <p class="gpu">GPU: {{ gpu() ?? 'unknown' }}</p>
      @if (weak()) {
        <p class="warn" role="note">This looks like an integrated GPU. Choose Low, or set the browser to your discrete GPU (Windows: Settings → Display → Graphics → High performance).</p>
      }
    </fieldset>
  `,
  styles: `
    :host {
      display: block;
      margin: 0 0 1rem;
    }
    fieldset {
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      padding: 0;
      margin-bottom: 0.3rem;
      color: rgb(233 233 238);
      letter-spacing: 0.06em;
    }
    .choices {
      display: flex;
      gap: 0.5rem;
    }
    label {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0.1rem 0.7rem;
      border: 1px solid rgb(255 255 255 / 18%);
      background: rgb(255 255 255 / 4%);
      color: rgb(233 233 238);
      letter-spacing: 0.05em;
      cursor: pointer;
    }
    .blur {
      margin-top: 0.5rem;
    }
    label.on {
      border-color: rgb(199 51 51);
    }
    label:focus-within {
      outline: 2px solid rgb(199 51 51);
      outline-offset: 2px;
    }
    input {
      accent-color: rgb(199 51 51);
      margin: 0;
    }
    .gpu {
      margin: 0.4rem 0 0;
      color: rgb(170 172 182);
      font-size: 0.8em;
      word-break: break-word;
    }
    .warn {
      margin: 0.3rem 0 0;
      color: rgb(240 200 120);
      font-size: 0.8em;
    }
  `,
})
export class GraphicsSettings {
  protected readonly qualities: readonly { id: GraphicsQuality; label: string }[] = [
    { id: 'high', label: 'High' },
    { id: 'low', label: 'Low' },
  ];
  protected readonly quality = signal(graphicsQuality());
  protected readonly gpu = signal(gpuName());
  protected readonly weak = computed(() => isWeakGpu(this.gpu()));

  protected readonly blur = signal(motionBlur());

  protected toggleBlur(): void {
    setMotionBlur(!this.blur());
    this.blur.set(motionBlur());
  }

  protected choose(q: GraphicsQuality): void {
    setGraphicsQuality(q);
    this.quality.set(q);
  }
}
