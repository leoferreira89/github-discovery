import * as THREE from 'three';

/** The office's (and the rooms') painted textures: planks, plaster, door glass, the night outside, rain on glass. */

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  return g ? [c, g] : null;
}

export function tex(c: HTMLCanvasElement | undefined): THREE.Texture {
  if (!c) return new THREE.Texture();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Old dark planks: each its own shade, grain lines, nail heads. */
export function planksTexture(): THREE.Texture {
  const cg = canvas(512, 512);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  const n = 6;
  const pw = 512 / n;
  for (let i = 0; i < n; i++) {
    const shade = 34 + Math.random() * 16;
    g.fillStyle = `rgb(${shade + 22}, ${shade + 6}, ${shade - 10})`;
    g.fillRect(0, i * pw, 512, pw);
    for (let k = 0; k < 40; k++) {
      g.strokeStyle = `rgba(20, 10, 4, ${0.1 + Math.random() * 0.25})`;
      g.lineWidth = 0.6 + Math.random();
      const y = i * pw + Math.random() * pw;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(170, y + (Math.random() - 0.5) * 6, 340, y + (Math.random() - 0.5) * 6, 512, y + (Math.random() - 0.5) * 4);
      g.stroke();
    }
    const cut = Math.random() * 512;
    g.fillStyle = 'rgba(8, 4, 2, 0.9)';
    g.fillRect(cut, i * pw, 2, pw); // the joint between two boards
    g.fillRect(0, i * pw, 512, 2);
    for (const nx of [cut - 10, cut + 12]) {
      g.beginPath();
      g.arc(nx, i * pw + pw / 2, 1.6, 0, Math.PI * 2);
      g.fill();
    }
  }
  return tex(c);
}

/** Dark green-grey plaster, mottled, with damp stains. */
export function plasterTexture(): THREE.Texture {
  const cg = canvas(256, 256);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  g.fillStyle = '#454b40';
  g.fillRect(0, 0, 256, 256);
  // Soft blotches (round, wrapping at the edges so the tiles don't show), then a fine speckle.
  for (let i = 0; i < 160; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 10 + Math.random() * 34;
    const dark = Math.random() < 0.55;
    for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {
      const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      grad.addColorStop(0, dark ? 'rgba(18, 20, 16, 0.22)' : 'rgba(96, 100, 84, 0.13)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = grad;
      g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  for (let i = 0; i < 3000; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,240'}, ${Math.random() * 0.06})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 1, 1);
  }
  for (let i = 0; i < 3; i++) {
    const x = Math.random() * 256;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, 'rgba(30, 26, 16, 0.35)');
    grad.addColorStop(1, 'rgba(30, 26, 16, 0)');
    g.fillStyle = grad;
    g.fillRect(x, 0, 18 + Math.random() * 30, 140 + Math.random() * 100);
  }
  return tex(c);
}

/** Frosted glass with gilt letters. */
export function glassTexture(text: string): THREE.Texture {
  const cg = canvas(256, 256);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  g.fillStyle = '#5d6670';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1200; i++) {
    g.fillStyle = `rgba(255, 255, 255, ${Math.random() * 0.06})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  g.fillStyle = '#c9a14a';
  g.textAlign = 'center';
  const lines = text.split('\n');
  g.font = 'bold 30px Georgia, serif';
  g.fillText(lines[0], 128, 112);
  g.font = '18px Georgia, serif';
  if (lines[1]) g.fillText(lines[1], 128, 146);
  return tex(c);
}

/** Across the street: a dark block, lit windows, a diner's pink neon, the wet street below. */
export function nightTexture(): THREE.Texture {
  const cg = canvas(512, 512);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  const sky = g.createLinearGradient(0, 0, 0, 512);
  sky.addColorStop(0, '#05070d');
  sky.addColorStop(1, '#0d1426');
  g.fillStyle = sky;
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#080b14';
  g.fillRect(0, 90, 512, 330);
  for (let x = 20; x < 500; x += 46) {
    for (let y = 120; y < 380; y += 60) {
      const lit = Math.random() < 0.3;
      g.fillStyle = lit ? `rgba(255, ${190 + Math.random() * 40}, 110, 0.85)` : 'rgba(20, 28, 44, 1)';
      g.fillRect(x, y, 24, 34);
    }
  }
  g.shadowColor = '#ff3d7f';
  g.shadowBlur = 24;
  g.fillStyle = '#ff6fa0';
  g.font = 'bold 64px Georgia, serif';
  g.textAlign = 'center';
  g.fillText('DINER', 300, 250);
  g.shadowBlur = 0;
  const wet = g.createLinearGradient(0, 420, 0, 512);
  wet.addColorStop(0, '#101a30');
  wet.addColorStop(1, '#1d2a4a');
  g.fillStyle = wet;
  g.fillRect(0, 420, 512, 92);
  g.fillStyle = 'rgba(255, 90, 150, 0.25)';
  g.fillRect(220, 430, 160, 60); // the neon in the puddles
  return tex(c);
}

/** Drops and runs of rain on glass (white on clear; scrolled down). */
export function rainOnGlassTexture(): THREE.Texture {
  const cg = canvas(256, 256);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  g.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    g.fillStyle = 'rgba(200, 215, 255, 0.5)';
    g.beginPath();
    g.arc(x, y, 1 + Math.random() * 2, 0, Math.PI * 2);
    g.fill();
    if (Math.random() < 0.3) {
      g.strokeStyle = 'rgba(200, 215, 255, 0.35)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 4, y - 20 - Math.random() * 40);
      g.stroke();
    }
  }
  return tex(c);
}

/** Hart's investigator's licence. */
export function licenceTexture(): THREE.Texture {
  const cg = canvas(256, 196);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  g.fillStyle = '#d8cca8';
  g.fillRect(0, 0, 256, 196);
  g.strokeStyle = '#7a6638';
  g.lineWidth = 4;
  g.strokeRect(10, 10, 236, 176);
  g.fillStyle = '#3a2a14';
  g.textAlign = 'center';
  g.font = 'bold 18px Georgia, serif';
  g.fillText('STATE LICENSE', 128, 50);
  g.font = '13px Georgia, serif';
  g.fillText('PRIVATE INVESTIGATOR', 128, 74);
  g.font = 'italic 20px Georgia, serif';
  g.fillText('Jack Hart', 128, 112);
  g.fillStyle = '#9e1a14';
  g.beginPath();
  g.arc(200, 150, 16, 0, Math.PI * 2);
  g.fill();
  return tex(c);
}

/** A photo: the skyline at night. */
export function photoTexture(): THREE.Texture {
  const cg = canvas(196, 236);
  if (!cg) return new THREE.Texture();
  const [c, g] = cg;
  g.fillStyle = '#4a4a46';
  g.fillRect(0, 0, 196, 236);
  g.fillStyle = '#1b1b19';
  for (let x = 0; x < 196; x += 18) {
    const h = 60 + Math.random() * 110;
    g.fillRect(x, 236 - h, 16, h);
  }
  g.fillStyle = 'rgba(230, 220, 190, 0.5)';
  for (let i = 0; i < 40; i++) g.fillRect(Math.random() * 196, 120 + Math.random() * 110, 2, 3);
  return tex(c);
}
