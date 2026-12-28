/**
 * Procedural seamless textures for the closed evening meadow (Job 118):
 * 1. `buildMeadowNoiseTexture()`: 256×256 RGBA8 mipmapped periodic value noise (macro/meso/patch/fine).
 * 2. `buildMeadowFiberTexture()`: 512×512 RGBA8 mipmapped woven dark/light grass-fiber tile (18,000 toroidal
 *    micro-blades) so the ground itself looks like a rich green meadow with grass hidden from 20 m away!
 */
import * as THREE from 'three/webgpu';

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildMeadowNoiseTexture(): THREE.DataTexture {
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  const h = (ix: number, iy: number, seed: number): number => {
    let n = (Math.imul(ix & 255, 374761393) + Math.imul(iy & 255, 668265263) + Math.imul(seed, 1442695041)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const samplePeriodic = (u: number, v: number, freq: number, seed: number): number => {
    const x = u * freq, y = v * freq;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const ix0 = ((x0 % freq) + freq) % freq, ix1 = (ix0 + 1) % freq;
    const iy0 = ((y0 % freq) + freq) % freq, iy1 = (iy0 + 1) % freq;
    const a = h(ix0, iy0, seed), b = h(ix1, iy0, seed);
    const c = h(ix0, iy1, seed), d = h(ix1, iy1, seed);
    return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S, v = (y + 0.5) / S;
      const o = (y * S + x) * 4;
      const r = samplePeriodic(u, v, 4, 1) * 0.65 + samplePeriodic(u, v, 8, 2) * 0.35;
      const g = samplePeriodic(u, v, 8, 3) * 0.6 + samplePeriodic(u, v, 16, 4) * 0.4;
      const b = samplePeriodic(u, v, 16, 5) * 0.55 + samplePeriodic(u, v, 32, 6) * 0.45;
      const a = samplePeriodic(u, v, 32, 7) * 0.5 + samplePeriodic(u, v, 64, 8) * 0.5;
      data[o] = Math.round(r * 255);
      data[o + 1] = Math.round(g * 255);
      data[o + 2] = Math.round(b * 255);
      data[o + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Seamless 512×512 fibrous green meadow ground tile (sRGB encoded bytes -> linear in shader via SRGBColorSpace).
 * Draws ~18,000 toroidal short dark/light grass fibers so close-up ground and 20 m hidden-grass views
 * read as lush woven turf instead of a flat sandy floor.
 */
export function buildMeadowFiberTexture(): THREE.DataTexture {
  const S = 512;
  const rng = mulberry(0x2026118);
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const ctx = cv.getContext('2d')!;

  // Deep cool-emerald meadow thatch base (zero sand!).
  ctx.fillStyle = '#1b3510';
  ctx.fillRect(0, 0, S, S);

  // Stronger mossy/turf under-dapple blotches (wrapped seamlessly) so 20 m mipmaps stay richly textured!
  for (let i = 0; i < 680; i++) {
    const cx = rng() * S, cy = rng() * S;
    const rad = 8 + rng() * 38;
    const dark = rng() < 0.50;
    const col = dark ? 'rgba(10, 26, 6, 0.30)' : 'rgba(52, 92, 26, 0.24)';
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const px = cx + ox, py = cy + oy;
        if (px + rad < 0 || px - rad > S || py + rad < 0 || py - rad > S) continue;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Palette of muted natural meadow grass fibers (stronger dark-to-light contrast for turf texture at 20 m).
  const palette = [
    '#0e2007', // deep root shadow fiber
    '#162d0b', // cool dark turf
    '#1f3d12', // base meadow green
    '#2a4f17', // healthy lush green
    '#36611e', // sunlit green blade
    '#436e24', // fresh green blade
    '#4c702c', // calm sage tip
    '#5c6b32', // rare subtle dry olive strand
  ];
  const weights = [0.16, 0.18, 0.19, 0.18, 0.13, 0.08, 0.05, 0.03];
  const pickCol = (): string => {
    let r = rng();
    for (let i = 0; i < palette.length; i++) {
      r -= weights[i];
      if (r <= 0) return palette[i];
    }
    return palette[3];
  };

  ctx.lineCap = 'round';
  const fibers = 16_000;
  for (let i = 0; i < fibers; i++) {
    const x0 = rng() * S;
    const y0 = rng() * S;
    const ang = rng() * Math.PI * 2;
    const len = 4 + rng() * 14;
    const bend = (rng() - 0.5) * 5.0;
    const dx = Math.cos(ang) * len, dy = Math.sin(ang) * len;
    const nx = -Math.sin(ang) * bend, ny = Math.cos(ang) * bend;
    ctx.strokeStyle = pickCol();
    ctx.lineWidth = 0.8 + rng() * 1.4;
    ctx.globalAlpha = 0.55 + rng() * 0.42;

    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const px = x0 + ox, py = y0 + oy;
        if (px < -18 || px > S + 18 || py < -18 || py > S + 18) continue;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.quadraticCurveTo(px + dx * 0.5 + nx, py + dy * 0.5 + ny, px + dx, py + dy);
        ctx.stroke();
      }
    }
  }
  ctx.globalAlpha = 1;

  const img = ctx.getImageData(0, 0, S, S);
  const tex = new THREE.DataTexture(new Uint8Array(img.data.buffer), S, S, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
