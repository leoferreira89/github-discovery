/**
 * Dynamic resolution (spec 0056 E1): the render scale moves between 0.6 and 1 to hold 60 fps. It goes by the GPU's
 * own time for the frame where the browser gives it (EXT_disjoint_timer_query_webgl2), else by the time between
 * frames. Down quickly (half a second over budget), up slowly (three seconds well under it), and after a step up
 * that had to be taken back, not up again for a while: it never pumps. The grain and the bloom hide a step of 0.1.
 * Pure: the engine feeds it times and applies the scale.
 */
export const DYNAMIC_RES = {
  min: 0.6,
  max: 1,
  down: 0.1,
  up: 0.05,
  /** The frame's budget (ms): 60 fps. */
  budget: 1000 / 60,
  /** Over this share of the budget for `downAfter` s: a step down. */
  over: 1.08,
  downAfter: 0.5,
  /** Under this share (GPU time) for `upAfter` s: a step up. By frame times only: at the budget (vsync) counts. */
  underGpu: 0.72,
  underFrame: 1.03,
  upAfter: 3,
  /** After a step up was taken back: no step up again for this long (s). */
  hold: 20,
} as const;

export class DynamicResolution {
  scale = 1;
  enabled = true;
  private overFor = 0;
  private underFor = 0;
  private sinceUp = Infinity;
  private holdFor = 0;
  private ema = 0;

  /**
   * One frame: `frameMs` since the last, and the GPU's ms for it if known (null if not). Returns the new scale when it
   * changes, else null.
   */
  sample(frameMs: number, gpuMs: number | null): number | null {
    if (!this.enabled || !Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 250) return null; // a hitch or a pause: not a trend
    const D = DYNAMIC_RES;
    const ms = gpuMs ?? frameMs;
    this.ema = this.ema ? this.ema * 0.85 + ms * 0.15 : ms;
    const dt = frameMs / 1000;
    this.sinceUp += dt;
    this.holdFor = Math.max(0, this.holdFor - dt);
    const over = this.ema > D.budget * D.over;
    const under = this.ema < D.budget * (gpuMs === null ? D.underFrame : D.underGpu);
    this.overFor = over ? this.overFor + dt : 0;
    this.underFor = under ? this.underFor + dt : 0;
    if (this.overFor >= D.downAfter && this.scale > D.min) {
      // Taken back soon after a step up: that step was one too many.
      if (this.sinceUp < D.upAfter + 2) this.holdFor = D.hold;
      this.overFor = 0;
      return this.set(this.scale - D.down);
    }
    if (this.underFor >= D.upAfter && this.scale < D.max && this.holdFor <= 0) {
      this.underFor = 0;
      this.sinceUp = 0;
      return this.set(this.scale + D.up);
    }
    return null;
  }

  /** Back to full (a new map, the setting changed). */
  reset(): void {
    this.scale = 1;
    this.overFor = this.underFor = this.holdFor = this.ema = 0;
    this.sinceUp = Infinity;
  }

  private set(s: number): number | null {
    const next = Math.round(Math.min(DYNAMIC_RES.max, Math.max(DYNAMIC_RES.min, s)) * 100) / 100;
    if (next === this.scale) return null;
    this.scale = next;
    this.ema = 0; // judge the new scale on its own frames
    return next;
  }
}

/**
 * The GPU's time for what is drawn between begin() and end(), a few frames late (EXT_disjoint_timer_query_webgl2).
 * Null where the browser doesn't offer it.
 */
export class GpuTimer {
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private readonly free: WebGLQuery[] = [];
  private readonly pending: WebGLQuery[] = [];
  private active: WebGLQuery | null = null;
  /** The latest result (ms), or null. */
  last: number | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  }

  get available(): boolean {
    return !!this.ext;
  }

  begin(): void {
    if (!this.ext || this.active || this.pending.length > 4) return;
    const q = this.free.pop() ?? this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.active = q;
  }

  end(): void {
    if (!this.ext || !this.active) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
    this.poll();
  }

  private poll(): void {
    const gl = this.gl;
    while (this.pending.length) {
      const q = this.pending[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
      const disjoint = gl.getParameter(this.ext!.GPU_DISJOINT_EXT) as boolean;
      this.last = disjoint ? null : ns / 1e6;
      this.free.push(this.pending.shift()!);
    }
  }

  dispose(): void {
    for (const q of [...this.free, ...this.pending]) this.gl.deleteQuery(q);
    this.free.length = this.pending.length = 0;
  }
}
