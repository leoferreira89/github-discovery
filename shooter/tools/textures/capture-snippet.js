// Spec 0056 M1: paste into the console of http://localhost:4200/?canvas once the title screen is up, with
// tools/textures/bake-canvas.mjs listening. Posts every painted canvas over 256² (and its sampler) to the bake.
(async () => {
  const painted = window.__bakeCapture;
  if (!painted) throw new Error('open the game with ?canvas');
  const E = ng.getComponent(document.querySelector('app-game')).engine;
  // Which are normal maps (UASTC): any material in the scene that takes one as its normalMap.
  const normals = new Set();
  E.scene.traverse((o) => {
    for (const m of o.material ? [o.material].flat() : []) if (m.normalMap) normals.add(m.normalMap.source);
  });
  let n = 0;
  for (const [key, t] of painted) {
    const c = t.image;
    if (!c || !c.width || c.width * c.height <= 256 * 256) continue;
    const mips = t.generateMipmaps && t.minFilter !== 1006 && t.minFilter !== 1003;
    const meta = {
      w: c.width, h: c.height, flipY: t.flipY, srgb: t.colorSpace === 'srgb', wrapS: t.wrapS, wrapT: t.wrapT,
      anisotropy: t.anisotropy, mips, normal: normals.has(t.source) || /:normal$|N$/.test(key) || key === 'dock:112',
    };
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    await fetch(`http://localhost:4299/tex?key=${encodeURIComponent(key)}&meta=${encodeURIComponent(JSON.stringify(meta))}`, { method: 'POST', body: blob });
    n++;
  }
  await fetch('http://localhost:4299/done', { method: 'POST' });
  return `${n} posted`;
})();
