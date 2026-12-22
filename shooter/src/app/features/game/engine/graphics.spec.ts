import { GRAPHICS_PRESETS, graphicsQuality, isWeakGpu, onGraphicsChange, pixelRatio, setGraphicsQuality } from './graphics';

describe('the Graphics setting (spec 0035 #5, #6)', () => {
  afterEach(() => setGraphicsQuality('high'));

  it('caps the pixel ratio, and Low draws at three quarters of it', () => {
    expect(pixelRatio(2, GRAPHICS_PRESETS.high)).toBe(1.25);
    expect(pixelRatio(1, GRAPHICS_PRESETS.high)).toBe(1);
    expect(pixelRatio(2, GRAPHICS_PRESETS.low)).toBeCloseTo(0.9375);
    // The pool 4 → 3 (spec 0056 L6: light cards light the far lamps' walls).
    expect(GRAPHICS_PRESETS.low).toEqual({ renderScale: 0.75, moonShadow: false, lightPool: 3, skyDrift: false, rainFull: false, splashes: 160, smokePuffs: 28, smokeScale: 0.8, flashFull: false, debris: 0.5, groundDetail: false, farCityFull: false, streetLife: [5, 4], characterDetail: false, cameraBlur: false, antialias: 'fxaa' });
  });

  it('is kept in localStorage and tells whoever listens', () => {
    const seen: string[] = [];
    const off = onGraphicsChange((q) => seen.push(q));
    setGraphicsQuality('low');
    expect(graphicsQuality()).toBe('low');
    expect(localStorage.getItem('arena-ops.graphics')).toBe('low');
    off();
    setGraphicsQuality('high');
    expect(seen).toEqual(['low']);
  });

  it('knows a discrete GPU from an integrated one', () => {
    expect(isWeakGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Ti Laptop GPU (0x00002F58) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(false);
    expect(isWeakGpu('ANGLE (AMD, AMD Radeon(TM) 610M (0x00001506) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(true);
    expect(isWeakGpu('ANGLE (AMD, AMD Radeon RX 7800 XT Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(false);
    expect(isWeakGpu('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(true);
    expect(isWeakGpu('ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(false);
    expect(isWeakGpu(null)).toBe(false);
  });
});
