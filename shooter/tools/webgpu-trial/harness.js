import { breathe } from './breathe.js';
import { buildScene } from './scene.js';

/**
 * What the two pages share: the query, the clock of the load, and the timing runs on window.trial. A side hands over
 * `make()`: its renderer, once it is ready, and what is its own:
 *   frame()     draws one frame (scene, shadow, post);
 *   sync()      resolves once the GPU has finished all that was sent;
 *   gpuTime()   draws one frame and gives its GPU time from timestamps (ms), or null;
 *   info()      the counts of the last frame.
 */
const q = new URLSearchParams(location.search);
export const options = {
  v: q.get('v') ?? 'webgl',
  w: Number(q.get('w') ?? 1920),
  h: Number(q.get('h') ?? 1080),
  /** 0: the scene straight to a HalfFloat target and out; 1: bloom and grade; 2: and SMAA. */
  post: Number(q.get('post') ?? 2),
  power: q.get('power') ?? 'high-performance',
  /** Not 0: a term too small to see, different every load, in every material: no shader cache can know the result. */
  nonce: Number(q.get('nonce') ?? 0) * 1e-9,
  compile: q.get('compile') === '1',
  /** Record the still scenery once (WebGPU's render bundles). */
  bundle: q.get('bundle') === '1',
};

export const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[s.length >> 1] : (s[(s.length >> 1) - 1] + s[s.length >> 1]) / 2;
};
const round = (x) => Math.round(x * 1000) / 1000;
const stats = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return {
    med: round(median(s)),
    p10: round(s[Math.floor(s.length * 0.1)]),
    p90: round(s[Math.floor(s.length * 0.9)]),
  };
};

export async function run(make) {
  const marks = {};
  let last = performance.now();
  const mark = (name) => {
    const t = performance.now();
    marks[name] = round(t - last);
    last = t;
  };
  marks['page to script'] = round(last);
  const canvas = document.getElementById('c');
  canvas.width = options.w;
  canvas.height = options.h;
  const begin = await make.renderer(canvas);
  mark('renderer');
  const world = await buildScene(begin, mark);
  const side = await make.side(begin, world, options);
  world.update(1 / 60);
  mark('post');
  if (options.compile) {
    await side.compile();
    mark('compileAsync');
  }
  side.frame();
  mark('first frame, script');
  await side.sync();
  mark('first frame, gpu');
  side.frame();
  await side.sync();
  mark('second frame');
  marks['total'] = round(performance.now());

  const DT = 1 / 60;
  const step = () => {
    world.update(DT);
    side.frame();
  };
  const api = {
    options,
    marks,
    world,
    side,
    info: () => side.info(),
    /**
     * One set of numbers, `n` frames each:
     *   cpu:    the script's time in the draw, each frame waited for before the next;
     *   synced: draw to GPU done, one frame at a time (it carries the wait's own latency);
     *   flat:   `n` frames sent back to back (a turn of the event loop between them), then waited for, over n: the
     *           slowest of script (the update with it), GPU process and GPU;
     *   update: the game's side of the frame (animation and so on), not in cpu or synced.
     */
    async time(n = 120) {
      const cpu = [];
      const synced = [];
      const upd = [];
      for (let i = 0; i < n; i++) {
        const u = performance.now();
        world.update(DT);
        const t0 = performance.now();
        side.frame();
        const t1 = performance.now();
        await side.sync();
        upd.push(t0 - u);
        cpu.push(t1 - t0);
        synced.push(performance.now() - t0);
      }
      const t = performance.now();
      for (let i = 0; i < n; i++) {
        step();
        await breathe();
      }
      await side.sync();
      const flat = (performance.now() - t) / n;
      const gpu = [];
      for (let i = 0; i < 40; i++) {
        world.update(DT);
        // Two frames ahead of it, so the GPU is busy up to its first command: no idle gap in its time.
        side.frame();
        side.frame();
        const g = await side.gpuTime();
        if (g !== null) gpu.push(g);
      }
      return {
        cpu: stats(cpu),
        synced: stats(synced),
        flat: round(flat),
        update: stats(upd),
        gpu: gpu.length ? stats(gpu) : null,
      };
    },
    /** `reps` sets; the median of their medians, and the spread. */
    async bench(reps = 5, n = 120) {
      // Long enough for the GPU to come up from its idle clock (a quarter of its speed: it would spoil the first set).
      for (const from = performance.now(); performance.now() - from < 1500;) {
        for (let i = 0; i < 10; i++) step();
        await side.sync();
      }
      const sets = [];
      for (let i = 0; i < reps; i++) sets.push(await api.time(n));
      const of = (f) => {
        const a = sets.map(f).filter((x) => x !== null);
        return a.length
          ? `${round(median(a))} [${round(Math.min(...a))}..${round(Math.max(...a))}]`
          : null;
      };
      return {
        cpu: of((s) => s.cpu.med),
        flat: of((s) => s.flat),
        synced: of((s) => s.synced.med),
        gpu: of((s) => s.gpu?.med ?? null),
        update: of((s) => s.update.med),
        info: side.info(),
      };
    },
    /** The frame at a fixed moment, posted to the server as docs/specs/0056-shots/<name>.jpg. */
    async shot(name) {
      side.frame();
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.92));
      return (await fetch(`/shot?name=${name}`, { method: 'POST', body: blob })).text();
    },
  };
  window.trial = api;
  if (parent !== window) parent.postMessage('ready', location.origin);
  document.getElementById('out').textContent = JSON.stringify(
    { options, marks, info: side.info() },
    null,
    1,
  );
}
