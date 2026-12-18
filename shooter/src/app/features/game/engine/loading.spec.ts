import * as THREE from 'three';
import { LoadTracker, settle } from './loading';

describe('LoadTracker', () => {
  it('counts the manager’s files and the tracked promises, and knows when something is pending', async () => {
    const manager = new THREE.LoadingManager();
    const loads = new LoadTracker(manager);
    expect(loads.pending).toBe(false);
    manager.itemStart('a.glb');
    manager.itemStart('b.glb');
    expect(loads.pending).toBe(true);
    manager.itemEnd('a.glb');
    expect(loads.counts()).toEqual({ done: 1, total: 2 });
    let finish!: () => void;
    loads.track(new Promise<void>((r) => (finish = r)));
    manager.itemEnd('b.glb');
    expect(loads.counts()).toEqual({ done: 2, total: 3 });
    expect(loads.pending).toBe(true);
    finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(loads.pending).toBe(false);
    expect(loads.counts()).toEqual({ done: 3, total: 3 });
    loads.dispose();
  });
});

describe('settle', () => {
  afterEach(() => vi.useRealTimers());

  it('resolves true once everything is in and stays so', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    let done = 1;
    const seen: number[] = [];
    const p = settle(() => ({ done, total: 2 }), (f) => seen.push(f), 25_000);
    vi.advanceTimersByTime(300);
    done = 2;
    vi.advanceTimersByTime(300);
    await expect(p).resolves.toBe(true);
    expect(seen[0]).toBe(0.5);
    expect(seen.at(-1)).toBe(1);
  });

  it('gives up (false) when the time runs out', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const p = settle(() => ({ done: 0, total: 1 }), () => undefined, 1_000);
    vi.advanceTimersByTime(1_200);
    await expect(p).resolves.toBe(false);
  });
});
