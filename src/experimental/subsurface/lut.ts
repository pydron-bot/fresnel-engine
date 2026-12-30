/**
 * Pre-integrated Burley subsurface scattering curvature LUT (`128×64` RGBA8 `DataTexture`).
 *   - U axis: `(N·L) * 0.5 + 0.5` (`0` = fully backlit, `0.5` = terminator, `1` = head-on lit)
 *   - V axis: normalized curvature (`0` = flat plane, `1` = tight curved nose / ear / finger)
 * Integrates Christensen & Burley (2015) normalized diffusion profile `exp(-r/d) + exp(-r/(3d))` along a
 * spherical cross-section for RGB mean-free-path ratio `[1.0, 0.34, 0.17]` so red wraps warmly into the shadow
 * terminator while green and blue tighten cleanly! Zero downloads; bakes once on CPU in ~3 ms.
 */
import * as THREE from 'three/webgpu';

let cachedLut: THREE.DataTexture | null = null;

function burleyProfile(r: number, d: number): number {
  const s = Math.max(d, 1e-4);
  return (Math.exp(-r / s) + Math.exp(-r / (3 * s))) / (8 * Math.PI * s);
}

/** Returns the shared pre-integrated Burley skin/SSS LUT (`RGBA8`, linear, clamp-to-edge). */
export function getPreIntegratedSssLut(width = 128, height = 64): THREE.DataTexture {
  if (cachedLut) return cachedLut;

  const data = new Uint8Array(width * height * 4);
  const steps = 96;
  const dRgb: [number, number, number] = [1.0, 0.34, 0.17];

  for (let y = 0; y < height; y++) {
    // Radius in scaled MFP units: high curvature (y -> height-1) gives tight small radius (strong warm wrap).
    const curv = Math.max(0.06, (y + 0.5) / height);
    const radius = 1.0 / curv;
    for (let x = 0; x < width; x++) {
      const ndl = (x / (width - 1)) * 2 - 1;
      const theta = Math.acos(Math.max(-1, Math.min(1, ndl)));

      let rAcc = 0, gAcc = 0, bAcc = 0;
      let rW = 0, gW = 0, bW = 0;
      for (let s = 0; s < steps; s++) {
        const phi = ((s + 0.5) / steps - 0.5) * Math.PI * 1.9;
        const arcDist = Math.abs(phi) * radius * 0.42;
        const nDotL = Math.max(0, Math.cos(theta + phi));
        const wr = burleyProfile(arcDist, dRgb[0]);
        const wg = burleyProfile(arcDist, dRgb[1]);
        const wb = burleyProfile(arcDist, dRgb[2]);
        rAcc += nDotL * wr; rW += wr;
        gAcc += nDotL * wg; gW += wg;
        bAcc += nDotL * wb; bW += wb;
      }
      // Subtract standard Lambert `max(ndl, 0)` so LUT stores the pure additive scattered energy wrapped across terminator!
      const lambert = Math.max(0, ndl);
      const rDiff = Math.max(0, rAcc / Math.max(rW, 1e-6) - lambert);
      const gDiff = Math.max(0, gAcc / Math.max(gW, 1e-6) - lambert);
      const bDiff = Math.max(0, bAcc / Math.max(bW, 1e-6) - lambert);

      const o = (y * width + x) * 4;
      // Scale up by 2.4 to use full 8-bit dynamic range cleanly (unscaled in shader).
      data[o] = Math.min(255, Math.round(rDiff * 2.4 * 255));
      data[o + 1] = Math.min(255, Math.round(gDiff * 2.4 * 255));
      data[o + 2] = Math.min(255, Math.round(bDiff * 2.4 * 255));
      data[o + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  cachedLut = tex;
  return tex;
}
