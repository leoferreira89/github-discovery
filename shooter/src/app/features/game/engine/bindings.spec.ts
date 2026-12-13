import { describe, expect, it } from 'vitest';
import { actionsFor, bind, bindings, codeLabel, DEFAULT_BINDINGS, resetBindings } from './bindings';

describe('key bindings (spec 0024)', () => {
  it('defaults: Ctrl crouches, right click slows time; either Ctrl works', () => {
    resetBindings();
    expect(DEFAULT_BINDINGS.crouch).toBe('ControlLeft');
    expect(actionsFor('ControlRight')).toEqual(['crouch']);
    expect(actionsFor('Mouse2')).toEqual(['slowmo']);
    expect(codeLabel('Mouse2')).toBe('Right click');
    expect(codeLabel('KeyW')).toBe('W');
  });

  it('a key taken by another action swaps with it', () => {
    resetBindings();
    bind('crouch', 'KeyQ');
    expect(bindings().crouch).toBe('KeyQ');
    expect(bindings().dive).toBe('ControlLeft');
    resetBindings();
  });
});
