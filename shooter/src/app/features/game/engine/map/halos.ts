import * as THREE from 'three';

/** A lamp for the halos and the water's streaks: where its glass is, its light (for when it is shot or flickers). */
export interface GlowLamp {
  at: THREE.Vector3;
  light: THREE.PointLight;
  /** Its light's working intensity. */
  base: number;
}

/** The halo's size (m across) and strength at the street's fog (0.016), and how both grow with the fog. */
const HALO = { size: 2.2, perFog: 60, opacity: 0.1, opacityPerFog: 9, maxOpacity: 0.3 } as const;

/**
 * Fog halos (spec 0056 A3): a soft sphere of lit mist round every lamp's glass, all in one draw (points), each its
 * lamp's colour and as bright as its light (out when it is shot, dim when it flickers), sized and brightened by the
 * fog's density. They make the glow round a lamp a halo in the air, not the bloom's smear, so the bloom could go
 * down. Faded by the fog between it and the eye (it is added light: three's fog would add the fog's colour). The
 * dock has its own (dock.ts, for its harbour fog); these are the street's and the Whitlock's.
 */
export class Halos {
  readonly points: THREE.Points;
  private readonly colours: THREE.BufferAttribute;
  private readonly lit: number[];
  private readonly texture = glowTexture();
  private readonly material: THREE.ShaderMaterial;

  constructor(private readonly lamps: readonly GlowLamp[]) {
    const pos = new Float32Array(lamps.length * 3);
    lamps.forEach((l, i) => pos.set([l.at.x, l.at.y, l.at.z], i * 3));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.colours = new THREE.BufferAttribute(new Float32Array(lamps.length * 3), 3);
    geo.setAttribute('color', this.colours);
    this.lit = lamps.map(() => -1);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: this.texture },
        size: { value: HALO.size },
        opacity: { value: HALO.opacity },
        scale: { value: 500 },
        density: { value: 0.016 },
      },
      vertexShader: /* glsl */ `
        uniform float size;
        uniform float scale;
        uniform float density;
        attribute vec3 color;
        varying vec3 vColour;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float d = -mv.z;
          // The fog between: its transmittance, as the fog chunk works it out (plain exponential squared).
          vColour = color * exp(-density * density * d * d);
          gl_PointSize = size * scale / max(d, 0.5);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        uniform float opacity;
        varying vec3 vColour;
        void main() {
          gl_FragColor = vec4(vColour * texture2D(map, gl_PointCoord).a * opacity, 1.0);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false; // spread over the maps; one draw
    this.points.renderOrder = 1001; // over the sky
    this.points.raycast = () => undefined;
    this.points.userData['noBatch'] = true;
    // Sized in the pixels of what it is drawn into (the composer's target, smaller under dynamic resolution).
    const buffer = new THREE.Vector2();
    this.points.onBeforeRender = (renderer) => {
      const rt = renderer.getRenderTarget();
      this.material.uniforms['scale'].value = (rt ? rt.height : renderer.getDrawingBufferSize(buffer).y) / 2;
    };
  }

  /** The fog's density outdoors: the halos grow and brighten with it. */
  setFog(density: number): void {
    const extra = Math.max(0, density - 0.016);
    this.material.uniforms['size'].value = HALO.size + extra * HALO.perFog;
    this.material.uniforms['opacity'].value = Math.min(HALO.maxOpacity, HALO.opacity + extra * HALO.opacityPerFog);
  }

  /** Each frame: the fog's density now, each lamp's light. */
  update(density: number): void {
    this.material.uniforms['density'].value = density;
    let dirty = false;
    for (let i = 0; i < this.lamps.length; i++) {
      const l = this.lamps[i];
      const k = l.light.visible || l.light.intensity > 0 ? Math.min(1, l.light.intensity / (l.base || 1)) : 0;
      if (Math.abs(k - this.lit[i]) < 0.02) continue;
      this.lit[i] = k;
      this.colours.setXYZ(i, l.light.color.r * k, l.light.color.g * k, l.light.color.b * k);
      dirty = true;
    }
    if (dirty) this.colours.needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}

/** A soft round glow, bright at the heart (alpha only). */
export function glowTexture(): THREE.Texture {
  const N = 64;
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const r = Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) / (N / 2);
      const a = Math.max(0, 1 - r);
      const i = (y * N + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * a * a);
    }
  }
  const t = new THREE.DataTexture(data, N, N);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
