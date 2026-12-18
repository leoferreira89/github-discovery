import * as THREE from 'three';

export interface LoadCounts {
  done: number;
  total: number;
}

/**
 * What is still on its way (the loading screen): every three.js loader here is made without a manager, so the GLB
 * models, their Draco and KTX2 decoders and the textures all count on DefaultLoadingManager; the model libraries'
 * own promises are added on top, since some of them still build things (the rooms' people) after the files are in.
 */
export class LoadTracker {
  private loaded = 0;
  private total = 0;
  /** The manager has items in flight. Exact even when `total` lags: its count only reaches us when an item ends. */
  private busy = false;
  private promises = 0;
  private settled = 0;

  constructor(private readonly manager: THREE.LoadingManager = THREE.DefaultLoadingManager) {
    manager.onStart = (_url, loaded, total) => {
      this.busy = true;
      this.note(loaded, total);
    };
    manager.onProgress = (_url, loaded, total) => this.note(loaded, total);
    manager.onLoad = () => {
      this.busy = false;
      this.loaded = this.total;
    };
  }

  /** Counts `p` until it settles, whichever way. */
  track(p: Promise<unknown>): void {
    this.promises++;
    void p.then(
      () => this.settled++,
      () => this.settled++,
    );
  }

  /** Files and promises in, and how many there are so far (the total grows as models ask for their textures). */
  counts(): LoadCounts {
    const done = this.loaded + this.settled;
    const total = Math.max(this.total, this.loaded + (this.busy ? 1 : 0)) + this.promises;
    return { done, total };
  }

  get pending(): boolean {
    return this.busy || this.settled < this.promises;
  }

  dispose(): void {
    this.manager.onStart = undefined;
    this.manager.onProgress = () => undefined;
    this.manager.onLoad = () => undefined;
  }

  private note(loaded: number, total: number): void {
    this.loaded = loaded;
    this.total = total;
  }
}

/**
 * Waits until `counts` says everything is in (and stays so for a few polls: one load can start the next a moment
 * after it ends), reporting the fraction done as it goes. Resolves false if `timeoutMs` runs out first: the game
 * goes on without what is missing rather than hang on a file that never comes.
 */
export function settle(counts: () => LoadCounts, report: (fraction: number) => void, timeoutMs: number): Promise<boolean> {
  const until = performance.now() + timeoutMs;
  let quiet = 0;
  return new Promise((resolve) => {
    const poll = (): void => {
      const { done, total } = counts();
      report(total > 0 ? Math.min(1, done / total) : 1);
      quiet = done >= total ? quiet + 1 : 0;
      if (quiet >= 3) return resolve(true);
      if (performance.now() >= until) return resolve(false);
      setTimeout(poll, 100);
    };
    poll();
  });
}
