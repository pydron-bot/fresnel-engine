/**
 * Procedural 4×2 street-decal PBR atlas (albedo, tangent-space OpenGL +Y normal, roughness) for `examples/features/decals/`.
 * Zero downloads, deterministic seeded art: oil stain, grime drip, yellow curb paint, weathered poster,
 * painted stencil arrow, damp patch, plaster crack, and chalk tag.
 */
import * as T from 'three/webgpu';
import type { PlacedDecalAtlas } from '../../../src/experimental/decals';

export const STREET_DECAL_ATLAS: PlacedDecalAtlas = {
  id: 'street-corner-atlas',
  albedo: 'procedural://albedo',
  normal: 'procedural://normal',
  roughness: 'procedural://roughness',
  cols: 4,
  rows: 2,
  entries: [
    { id: 'oil_stain', col: 0, row: 0, defaultSize: [1.5, 1.8, 0.5], defaultLayer: 0 },
    { id: 'grime_drip', col: 1, row: 0, defaultSize: [1.1, 1.8, 0.6], defaultLayer: 1 },
    { id: 'curb_paint', col: 2, row: 0, defaultSize: [2.2, 0.48, 0.7], defaultLayer: 2 },
    { id: 'poster_a', col: 3, row: 0, defaultSize: [0.78, 1.08, 0.5], defaultLayer: 3 },
    { id: 'arrow_stencil', col: 0, row: 1, defaultSize: [1.4, 2.0, 0.5], defaultLayer: 2 },
    { id: 'damp_patch', col: 1, row: 1, defaultSize: [1.9, 1.6, 0.6], defaultLayer: 0 },
    { id: 'plaster_crack', col: 2, row: 1, defaultSize: [1.2, 1.3, 0.6], defaultLayer: 1 },
    { id: 'chalk_tag', col: 3, row: 1, defaultSize: [1.3, 0.9, 0.5], defaultLayer: 3 },
  ],
};

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildStreetDecalTextures(): { albedo: T.CanvasTexture; normal: T.CanvasTexture; roughness: T.CanvasTexture; dispose(): void } {
  const CW = 256;
  const CH = 256;
  const W = CW * 4;
  const H = CH * 2;
  const alb = document.createElement('canvas');
  alb.width = W; alb.height = H;
  const ga = alb.getContext('2d')!;
  const rgh = document.createElement('canvas');
  rgh.width = W; rgh.height = H;
  const gr = rgh.getContext('2d')!;
  gr.fillStyle = '#c8c8c8';
  gr.fillRect(0, 0, W, H);
  const hgt = document.createElement('canvas');
  hgt.width = W; hgt.height = H;
  const gh = hgt.getContext('2d')!;
  gh.fillStyle = '#808080';
  gh.fillRect(0, 0, W, H);

  const cell = (col: number, row: number, fn: (a: CanvasRenderingContext2D, r: CanvasRenderingContext2D, h: CanvasRenderingContext2D, rand: () => number) => void, seed: number) => {
    const ox = col * CW;
    const oy = row * CH;
    for (const ctx of [ga, gr, gh]) { ctx.save(); ctx.translate(ox, oy); ctx.beginPath(); ctx.rect(0, 0, CW, CH); ctx.clip(); }
    fn(ga, gr, gh, mulberry(seed));
    for (const ctx of [ga, gr, gh]) ctx.restore();
  };

  // (0,0) oil_stain — glossy dark hydrocarbon spill with soft feathered edges
  cell(0, 0, (a, r, h, rand) => {
    for (let i = 0; i < 16; i++) {
      const x = 128 + (rand() - 0.5) * 76;
      const y = 128 + (rand() - 0.5) * 76;
      const rad = 28 + rand() * 54;
      const grad = a.createRadialGradient(x, y, 4, x, y, rad);
      grad.addColorStop(0, 'rgba(26,24,22,0.88)');
      grad.addColorStop(0.55, 'rgba(38,34,29,0.52)');
      grad.addColorStop(1, 'rgba(42,38,32,0)');
      a.fillStyle = grad;
      a.beginPath(); a.arc(x, y, rad, 0, Math.PI * 2); a.fill();

      const rg = r.createRadialGradient(x, y, 2, x, y, rad);
      rg.addColorStop(0, 'rgba(28,28,28,0.95)');
      rg.addColorStop(1, 'rgba(200,200,200,0)');
      r.fillStyle = rg;
      r.beginPath(); r.arc(x, y, rad, 0, Math.PI * 2); r.fill();
    }
    h.fillStyle = 'rgba(116,116,116,0.35)';
    h.beginPath(); h.arc(128, 128, 86, 0, Math.PI * 2); h.fill();
  }, 101);

  // (1,0) grime_drip — vertical rainwater soot streaks down wall/curb
  cell(1, 0, (a, r, h, rand) => {
    for (let i = 0; i < 28; i++) {
      const x = 22 + rand() * 212;
      const w = 6 + rand() * 18;
      const len = 80 + rand() * 162;
      const grad = a.createLinearGradient(0, 8, 0, len);
      grad.addColorStop(0, 'rgba(34,32,27,0.78)');
      grad.addColorStop(0.65, 'rgba(48,44,36,0.34)');
      grad.addColorStop(1, 'rgba(48,44,36,0)');
      a.fillStyle = grad;
      a.fillRect(x, 6, w, len);
      r.fillStyle = 'rgba(155,155,155,0.4)';
      r.fillRect(x, 6, w, len * 0.7);
      h.fillStyle = 'rgba(104,104,104,0.3)';
      h.fillRect(x, 6, w, len * 0.6);
    }
  }, 202);

  // (2,0) curb_paint — chipped warm hazard yellow curb stripe
  cell(2, 0, (a, r, h, rand) => {
    a.fillStyle = '#d9a42e';
    a.fillRect(8, 36, 240, 184);
    r.fillStyle = '#b4b4b4';
    r.fillRect(8, 36, 240, 184);
    h.fillStyle = '#9c9c9c';
    h.fillRect(8, 36, 240, 184);
    // Chipped edges for grounded realism
    a.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 95; i++) {
      const x = rand() * 256;
      const y = rand() < 0.5 ? 28 + rand() * 34 : 192 + rand() * 36;
      a.beginPath(); a.ellipse(x, y, 4 + rand() * 14, 3 + rand() * 8, rand() * 3, 0, Math.PI * 2); a.fill();
    }
    a.globalCompositeOperation = 'source-over';
  }, 303);

  // (3,0) poster_a — weathered neighborhood market poster (purely invented graphic art, no real brands)
  cell(3, 0, (a, r, h, rand) => {
    a.fillStyle = '#dfd5be';
    a.fillRect(28, 18, 200, 220);
    a.fillStyle = '#245863';
    a.fillRect(38, 28, 180, 92);
    a.fillStyle = '#e07a3c';
    a.beginPath(); a.arc(128, 74, 30, 0, Math.PI * 2); a.fill();
    a.fillStyle = '#2d2924';
    for (let row = 0; row < 4; row++) a.fillRect(46, 140 + row * 18, 152 - (row % 2) * 32, 9);
    // Fold creases in height map
    h.fillStyle = '#a4a4a4';
    h.fillRect(28, 18, 200, 220);
    h.strokeStyle = '#686868'; h.lineWidth = 4;
    h.beginPath(); h.moveTo(28, 128); h.lineTo(228, 126); h.stroke();
    r.fillStyle = '#e4e4e4';
    r.fillRect(28, 18, 200, 220);
    a.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 16; i++) {
      a.beginPath(); a.arc(rand() < 0.5 ? 28 + rand() * 14 : 228 - rand() * 14, 24 + rand() * 208, 6 + rand() * 12, 0, Math.PI * 2); a.fill();
    }
    a.globalCompositeOperation = 'source-over';
  }, 404);

  // (0,1) arrow_stencil — weathered white lane arrow
  cell(0, 1, (a, r, h, rand) => {
    a.fillStyle = '#e6e2d5';
    a.beginPath();
    a.moveTo(128, 26); a.lineTo(206, 114); a.lineTo(160, 114);
    a.lineTo(160, 228); a.lineTo(96, 228); a.lineTo(96, 114); a.lineTo(50, 114);
    a.closePath(); a.fill();
    h.fillStyle = '#929292'; a.fillRect(40, 20, 176, 216);
    r.fillStyle = '#b0b0b0'; r.fillRect(40, 20, 176, 216);
    a.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 70; i++) {
      a.fillStyle = `rgba(0,0,0,${0.25 + rand() * 0.45})`;
      a.fillRect(rand() * 256, rand() * 256, 3 + rand() * 18, 2 + rand() * 7);
    }
    a.globalCompositeOperation = 'source-over';
  }, 505);

  // (1,1) damp_patch — subtle dark glossy water stain
  cell(1, 1, (a, r, h, rand) => {
    for (let i = 0; i < 12; i++) {
      const x = 128 + (rand() - 0.5) * 68;
      const y = 128 + (rand() - 0.5) * 68;
      const rad = 36 + rand() * 54;
      const grad = a.createRadialGradient(x, y, 8, x, y, rad);
      grad.addColorStop(0, 'rgba(38,44,48,0.52)');
      grad.addColorStop(1, 'rgba(38,44,48,0)');
      a.fillStyle = grad; a.beginPath(); a.arc(x, y, rad, 0, Math.PI * 2); a.fill();
      const rg = r.createRadialGradient(x, y, 4, x, y, rad);
      rg.addColorStop(0, 'rgba(20,20,20,0.95)');
      rg.addColorStop(1, 'rgba(200,200,200,0)');
      r.fillStyle = rg; r.beginPath(); r.arc(x, y, rad, 0, Math.PI * 2); r.fill();
    }
  }, 606);

  // (2,1) plaster_crack — branching hairline masonry crack
  cell(2, 1, (a, r, h, rand) => {
    a.strokeStyle = 'rgba(24,20,16,0.88)';
    h.strokeStyle = '#1f1f1f';
    for (let b = 0; b < 4; b++) {
      let x = 128, y = 128;
      const baseAng = (b / 4) * Math.PI * 2 + rand() * 0.8;
      a.lineWidth = h.lineWidth = 4.5 - b * 0.6;
      a.beginPath(); a.moveTo(x, y);
      h.beginPath(); h.moveTo(x, y);
      for (let s = 0; s < 10; s++) {
        x += Math.cos(baseAng + (rand() - 0.5) * 1.1) * 12;
        y += Math.sin(baseAng + (rand() - 0.5) * 1.1) * 12;
        a.lineTo(x, y); h.lineTo(x, y);
      }
      a.stroke(); h.stroke();
    }
    r.fillStyle = '#e8e8e8'; r.fillRect(0, 0, 256, 256);
  }, 707);

  // (3,1) chalk_tag — clean invented geometric emblem (zero text/real brands)
  cell(3, 1, (a, r, _h, rand) => {
    a.strokeStyle = 'rgba(92,202,216,0.92)';
    a.lineWidth = 10;
    a.lineCap = 'round';
    a.beginPath(); a.arc(128, 128, 66, 0.25, Math.PI * 1.85); a.stroke();
    a.strokeStyle = 'rgba(246,192,84,0.92)';
    a.lineWidth = 8;
    a.beginPath(); a.moveTo(74, 152); a.lineTo(128, 72); a.lineTo(182, 152); a.stroke();
    a.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 80; i++) {
      a.fillRect(rand() * 256, rand() * 256, 2 + rand() * 5, 2 + rand() * 5);
    }
    a.globalCompositeOperation = 'source-over';
    r.fillStyle = '#f0f0f0'; r.fillRect(0, 0, 256, 256);
  }, 808);

  // Convert height canvas to OpenGL +Y tangent-space normal canvas
  const hData = gh.getImageData(0, 0, W, H).data;
  const nrm = document.createElement('canvas');
  nrm.width = W; nrm.height = H;
  const gn = nrm.getContext('2d')!;
  const nImg = gn.createImageData(W, H);
  const nd = nImg.data;
  const strength = 2.4;
  for (let y = 0; y < H; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(H - 1, y + 1);
    for (let x = 0; x < W; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(W - 1, x + 1);
      const dx = (hData[(y * W + xp) * 4] - hData[(y * W + xm) * 4]) / 255 * strength;
      const dy = (hData[(yp * W + x) * 4] - hData[(ym * W + x) * 4]) / 255 * strength;
      let nx = -dx, ny = dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * W + x) * 4;
      nd[i] = Math.round((nx + 1) * 127.5);
      nd[i + 1] = Math.round((ny + 1) * 127.5);
      nd[i + 2] = Math.round((nz + 1) * 127.5);
      nd[i + 3] = 255;
    }
  }
  gn.putImageData(nImg, 0, 0);

  const mkTex = (c: HTMLCanvasElement, srgb: boolean) => {
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
    tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = T.LinearMipmapLinearFilter;
    tex.magFilter = T.LinearFilter;
    return tex;
  };
  const albedo = mkTex(alb, true);
  const normal = mkTex(nrm, false);
  const roughness = mkTex(rgh, false);
  return {
    albedo,
    normal,
    roughness,
    dispose: () => { albedo.dispose(); normal.dispose(); roughness.dispose(); },
  };
}
