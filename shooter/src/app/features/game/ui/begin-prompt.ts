import { Component, output } from '@angular/core';

/**
 * "CLICK TO BEGIN" (spec 0011), at the end of the prologue and of the loading screen: the click (or Enter / Space) is
 * the user gesture the pointer lock needs, so whatever starts play must run inside `begin`.
 */
@Component({
  selector: 'app-begin-prompt',
  host: { '(window:keydown)': 'onKey($event)' },
  template: `<button type="button" (click)="begin.emit(); $event.stopPropagation()">CLICK TO BEGIN</button>`,
  styles: `
    button {
      font: inherit;
      font-family: 'Courier New', Courier, monospace;
      font-size: 0.85rem;
      letter-spacing: 0.3em;
      color: rgb(247 242 230);
      background: transparent;
      border: 0;
      border-bottom: 2px solid rgb(184 20 20);
      padding: 0.3rem 0.1rem;
      cursor: pointer;
      animation: blink 1.4s ease-in-out infinite alternate;
    }
    @keyframes blink {
      to {
        opacity: 0.5;
      }
    }
  `,
})
export class BeginPrompt {
  readonly begin = output<void>();

  protected onKey(e: KeyboardEvent): void {
    if (e.repeat || (e.code !== 'Enter' && e.code !== 'Space')) return;
    e.preventDefault();
    this.begin.emit();
  }
}
