import { Component } from '@angular/core';
import { Game } from './features/game/game';

@Component({
  selector: 'app-root',
  imports: [Game],
  template: '<app-game />',
})
export class App {}
