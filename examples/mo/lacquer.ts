/**
 * Job 205 b: Vietnamese lacquer (sơn mài) environment matching `docs/roadmap/mo/stage-a.jpg` (`feat/mo-art`).
 * Pure WebGPU / WebGL 2 TSL (no `.assign()`/`toVar()` outside Fn(), zero external assets).
 *
 * Non-pond rooms (classroom, kitchen, lantern street, market, chapel, etc.) show a clean
 * black-lacquer floor with thin inlaid gold lines — NO pond, NO church, NO pavilion, NO trees.
 *
 * Faith & motif rules:
 *   - Pavilion (thủy đình): straight terracotta tiled roof, 4 vermilion pillars, 3 olive bamboo screens.
 *   - Small stone church & bell tower (after Phát Diệm): upright, pale weathered limestone, further back
 *     on the far right shore, reflected softly on the pond — quiet scenery only.
 *   - ZERO Buddhist motifs (no Buddha, pagoda, temple eaves, monk, lotus throne, or prayer beads).
 */
import * as T from 'three/webgpu';
import {
  abs,
  color,
  cos,
  float,
  mix,
  positionWorld,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
} from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface LacquerEnv {
  readonly group: T.Group;
  readonly materialCount: number;
  readonly waterMat: T.MeshBasicNodeMaterial;
  setReveal(t01: number): void;
  setPondVisible(visible: boolean): void;
  update(time: number, camX: number): void;
  dispose(): void;
}

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Smooth velvety black lacquer sky with a breath of warm umber (NO planks, NO rows of dots!). */
function createSkyTexture(): T.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20551);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#070403');
  grad.addColorStop(0.55, '#0b0604');
  grad.addColorStop(0.88, '#120906');
  grad.addColorStop(1.0, '#0d0704');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // ultra-soft organic radial lacquer warmth (no streaks, no rows)
  for (let i = 0; i < 28; i++) {
    const cx = rnd() * w;
    const cy = rnd() * h;
    const r = 45 + rnd() * 90;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    g.addColorStop(0, rnd() > 0.5 ? 'rgba(34,18,10,0.12)' : 'rgba(4,2,1,0.18)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Delicate crushed eggshell (cẩn trứng) craquelure for moon & pale weathered church limestone. */
function createEggshellTexture(): T.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const rnd = makeRng(20511);
  const count = 175;
  const pts: Array<[number, number, number]> = [];
  for (let i = 0; i < count; i++) pts.push([rnd() * size, rnd() * size, 0.90 + rnd() * 0.10]);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let d1 = 1e9;
      let d2 = 1e9;
      let shade = 1;
      for (let i = 0; i < count; i++) {
        let dx = Math.abs(x - pts[i][0]);
        let dy = Math.abs(y - pts[i][1]);
        if (dx > size * 0.5) dx = size - dx;
        if (dy > size * 0.5) dy = size - dy;
        const d = dx * dx + dy * dy;
        if (d < d1) {
          d2 = d1;
          d1 = d;
          shade = pts[i][2];
        } else if (d < d2) {
          d2 = d;
        }
      }
      const edge = Math.sqrt(d2) - Math.sqrt(d1);
      const crack = edge < 0.85 ? 0.42 : edge < 1.55 ? 0.84 : 1.0;
      const o = (y * size + x) * 4;
      img.data[o] = Math.round(234 * shade * crack);
      img.data[o + 1] = Math.round(224 * shade * crack);
      img.data[o + 2] = Math.round(198 * shade * crack);
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Organic beaten gold leaf (dát vàng) used for the beloved gold-first rubbed-in arrival! */
function createGoldLeafTexture(): T.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20522);
  ctx.fillStyle = '#c89b3c';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 90; i++) {
    const cx = rnd() * size;
    const cy = rnd() * size;
    const rad = 22 + rnd() * 54;
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
    g.addColorStop(0, rnd() > 0.45 ? 'rgba(242,208,118,0.22)' : 'rgba(138,94,30,0.20)');
    g.addColorStop(1, 'rgba(200,155,58,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = rnd() > 0.42 ? 'rgba(28,18,9,0.20)' : 'rgba(255,235,172,0.18)';
    ctx.fillRect(rnd() * size, rnd() * size, 2 + rnd() * 14, 1 + rnd() * 1.4);
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Hundreds of short, thin, broken silver-white horizontal strokes — dense at far shore, sparse near us! */
function createMoonPathTexture(): T.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  const rnd = makeRng(20566);
  // 1,150 ultra-delicate horizontal silver-white strokes (v=0 far shore -> dense & bright, v=1 camera -> sparse!)
  for (let i = 0; i < 1150; i++) {
    const v = Math.pow(rnd(), 1.65);
    const spread = 0.06 + (1 - v) * 0.03 + v * 0.16;
    const u = 0.5 + ((rnd() + rnd() + rnd()) / 3 - 0.5) * 2.1 * spread;
    const px = u * w;
    const py = v * h;
    const len = (4 + rnd() * 20) * (0.55 + (1 - v) * 0.85);
    const thick = 0.65 + rnd() * (v < 0.30 ? 1.55 : 0.95);
    const alpha = (0.12 + rnd() * 0.48) * (1.0 - v * 0.62);
    const warm = rnd() > 0.3;
    ctx.fillStyle = warm
      ? `rgba(232,224,198,${alpha.toFixed(3)})`
      : `rgba(196,192,178,${alpha.toFixed(3)})`;
    ctx.fillRect(px - len * 0.5, py - thick * 0.5, len, thick);
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = T.ClampToEdgeWrapping;
  tex.wrapT = T.ClampToEdgeWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Tapered lacquer cloud ribbon filled with delicate eggshell craquelure. */
function createCloudTexture(): T.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20544);
  ctx.clearRect(0, 0, w, h);
  const lobes: Array<[number, number, number, number]> = [
    [46, 40, 32, 8], [84, 32, 42, 13], [128, 28, 46, 15],
    [170, 33, 42, 12], [208, 40, 32, 7], [118, 42, 60, 8],
  ];
  ctx.fillStyle = '#ddd4bc';
  for (const [x, y, rx, ry] of lobes) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-atop';
  ctx.strokeStyle = 'rgba(38,26,18,0.36)';
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 65; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 24, y + (rnd() - 0.5) * 16);
    ctx.stroke();
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/**
 * Painted foliage atlas (`512×512`):
 *   - Top half: rich layered *sơn mài* leaf crown (240 small leaves in muted silver, sage, olive & umber w/ dark ink outlines!)
 *   - Bottom half: broad curving Vietnamese banana fronds flanking the pavilion.
 */
function createFoliageAtlasTexture(): T.CanvasTexture {
  const s = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);
  const rnd = makeRng(20577);

  // ---- Top half (y: 0..256): dark interior canopy mass + branching twigs + 240 muted leaves ----
  ctx.fillStyle = 'rgba(20,16,12,0.88)';
  for (const [cx, cy, rx, ry] of [[256, 134, 178, 78], [160, 148, 92, 54], [352, 144, 96, 56]]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = '#18110b';
  ctx.lineWidth = 4.0;
  for (const [bx, by, tx, ty] of [[256, 250, 118, 128], [256, 250, 254, 72], [256, 250, 392, 132]]) {
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo((bx + tx) * 0.5, (by + ty) * 0.5 + 16, tx, ty);
    ctx.stroke();
  }
  const darkLeafCols = ['#2f3025', '#3d392a', '#4a432f', '#36362b'];
  const litLeafCols = ['#747160', '#87806a', '#63604b', '#7b6844', '#565540', '#968f78'];
  for (let i = 0; i < 240; i++) {
    const isLit = i >= 105;
    const a = rnd() * Math.PI * 2;
    const distX = Math.pow(rnd(), 0.58) * (isLit ? 205 : 192);
    const distY = Math.pow(rnd(), 0.65) * (isLit ? 96 : 86);
    const cx = 256 + Math.cos(a) * distX;
    const cy = 132 + Math.sin(a) * distY;
    const lw = 6 + rnd() * 9;
    const lh = 10 + rnd() * 11;
    const rot = (cx - 256) * 0.005 + (rnd() - 0.5) * 1.5;
    const col = isLit
      ? litLeafCols[Math.floor(rnd() * (cy < 118 ? litLeafCols.length : litLeafCols.length - 1))]
      : darkLeafCols[Math.floor(rnd() * darkLeafCols.length)];
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.ellipse(0, 0, lw, lh, 0, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = '#120c08';
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -lh * 0.72);
    ctx.lineTo(0, lh * 0.72);
    ctx.strokeStyle = 'rgba(18,12,8,0.48)';
    ctx.lineWidth = 0.85;
    ctx.stroke();
    ctx.restore();
  }

  // ---- Bottom half (y: 256..512): broad arching tropical banana fronds ----
  const fronds: Array<[number, number, number, number, number]> = [
    [256, 496, 52, 344, 34],
    [256, 496, 118, 286, 38],
    [256, 496, 212, 266, 36],
    [256, 496, 314, 268, 36],
    [256, 496, 404, 294, 38],
    [256, 496, 462, 356, 32],
  ];
  for (const [sx, sy, ex, ey, halfW] of fronds) {
    const mx = (sx + ex) * 0.5 + (ex - sx) * 0.10;
    const my = (sy + ey) * 0.5 - 52;
    const ang = Math.atan2(ey - my, ex - mx);
    const nx = -Math.sin(ang);
    const ny = Math.cos(ang);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(mx + nx * halfW, my + ny * halfW, ex, ey);
    ctx.quadraticCurveTo(mx - nx * halfW, my - ny * halfW, sx, sy);
    ctx.fillStyle = rnd() > 0.45 ? '#585d38' : '#6c6a43';
    ctx.fill();
    ctx.strokeStyle = '#140e09';
    ctx.lineWidth = 2.0;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.strokeStyle = '#242514';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Dark charcoal stone pond rim curb with crushed eggshell craquelure flecks (NO orange frame!). */
function createDarkCurbTexture(): T.CanvasTexture {
  const w = 512;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20588);
  ctx.fillStyle = '#201a15';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 380; i++) {
    const r = rnd();
    ctx.fillStyle = r > 0.62
      ? `rgba(205,194,166,${0.18 + rnd() * 0.34})` // crushed eggshell flecks
      : r > 0.44
        ? `rgba(176,142,68,${0.14 + rnd() * 0.22})` // faint dull gold dust
        : `rgba(14,10,8,${0.35 + rnd() * 0.35})`;
    ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 9, 1 + rnd() * 4);
  }
  // stone block seam ticks
  ctx.strokeStyle = 'rgba(10,7,5,0.65)';
  ctx.lineWidth = 2;
  for (let x = 64; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + (rnd() - 0.5) * 4, h);
    ctx.stroke();
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = T.RepeatWrapping;
  tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Olive split-bamboo screen slats for the thủy đình water puppet pavilion! */
function createPavilionBambooTexture(): T.CanvasTexture {
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20591);
  ctx.fillStyle = '#4c4f2e';
  ctx.fillRect(0, 0, s, s);
  const slats = 20;
  const sh = s / slats;
  for (let i = 0; i < slats; i++) {
    const t = 0.86 + rnd() * 0.28;
    const g = ctx.createLinearGradient(0, i * sh, 0, (i + 1) * sh);
    g.addColorStop(0.0, `rgb(${Math.round(126 * t)},${Math.round(128 * t)},${Math.round(78 * t)})`);
    g.addColorStop(0.75, `rgb(${Math.round(92 * t)},${Math.round(94 * t)},${Math.round(54 * t)})`);
    g.addColorStop(1.0, '#1e1f11');
    ctx.fillStyle = g;
    ctx.fillRect(0, i * sh, s, sh - 1);
  }
  // Vertical cord lashing & subtle bamboo shade under eave
  ctx.fillStyle = 'rgba(28,22,12,0.55)';
  for (const cx of [38, 128, 218]) ctx.fillRect(cx - 1.5, 0, 3, s);
  const topShadow = ctx.createLinearGradient(0, 0, 0, s * 0.35);
  topShadow.addColorStop(0, 'rgba(10,7,4,0.58)');
  topShadow.addColorStop(1, 'rgba(10,7,4,0)');
  ctx.fillStyle = topShadow;
  ctx.fillRect(0, 0, s, s * 0.35);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Muted Vietnamese terracotta clay tile courses for pavilion & church roofs. */
function createRoofTileTexture(): T.CanvasTexture {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20533);
  ctx.fillStyle = '#2d120c';
  ctx.fillRect(0, 0, s, s);
  const rows = 8;
  const cols = 10;
  const rh = s / rows;
  const cw = s / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const t = 0.80 + rnd() * 0.30;
      ctx.fillStyle = `rgb(${Math.round(148 * t)},${Math.round(62 * t)},${Math.round(38 * t)})`;
      ctx.fillRect(c * cw + 1, r * rh + 1, cw - 2, rh - 2);
      ctx.fillStyle = 'rgba(220,178,104,0.12)';
      ctx.fillRect(c * cw + 1, r * rh + rh - 2.5, cw - 2, 1.5);
    }
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(3, 1.5);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Vertically flipped lacquer reflection atlas (left = pavilion, right = stone church & bell tower). */
function createReflectionTexture(): T.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Left half: Pavilion (y=0 = shoreline, fading downward)
  const gPav = ctx.createLinearGradient(0, 0, 0, h);
  gPav.addColorStop(0.0, 'rgba(130,126,74,0.52)');
  gPav.addColorStop(0.55, 'rgba(148,62,38,0.34)');
  gPav.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = gPav;
  ctx.fillRect(24, 0, 208, 128);
  // 4 red pillar streaks
  ctx.fillStyle = 'rgba(155,54,32,0.58)';
  for (const px of [24, 92, 160, 224]) ctx.fillRect(px, 0, 10, 138);
  ctx.fillStyle = 'rgba(135,48,30,0.42)';
  ctx.fillRect(16, 108, 224, 62);

  // Right half: Pale limestone church + tall bell tower reflection
  ctx.fillStyle = 'rgba(198,190,168,0.42)';
  ctx.beginPath();
  ctx.moveTo(286, 0);
  ctx.lineTo(398, 0);
  ctx.lineTo(398, 76);
  ctx.lineTo(342, 126);
  ctx.lineTo(286, 76);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(18,14,10,0.45)';
  ctx.fillRect(330, 0, 24, 48); // door reflection
  // Tower + belfry + cross
  ctx.fillStyle = 'rgba(202,194,174,0.44)';
  ctx.fillRect(410, 0, 44, 185);
  ctx.fillStyle = 'rgba(18,14,10,0.48)';
  ctx.fillRect(422, 118, 20, 32);
  ctx.fillStyle = 'rgba(202,194,174,0.40)';
  ctx.fillRect(429, 188, 6, 36);
  ctx.fillRect(418, 204, 28, 6);
  // Soft fade out along bottom
  ctx.globalCompositeOperation = 'destination-in';
  const fade = ctx.createLinearGradient(0, 0, 0, h);
  fade.addColorStop(0.0, 'rgba(255,255,255,0.85)');
  fade.addColorStop(0.55, 'rgba(255,255,255,0.42)');
  fade.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);

  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Plain black-warm-brown lacquer floor with thin inlaid gold lines for non-pond rooms! */
function createOtherRoomFloorTexture(): T.CanvasTexture {
  const s = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20611);
  ctx.fillStyle = '#0c0806';
  ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 40; i++) {
    const cx = rnd() * s;
    const cy = rnd() * s;
    const r = 40 + rnd() * 110;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    g.addColorStop(0, 'rgba(32,20,12,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(202,162,76,0.44)';
  ctx.lineWidth = 2.0;
  ctx.strokeRect(18, 18, s - 36, s - 36);
  ctx.strokeStyle = 'rgba(202,162,76,0.20)';
  ctx.lineWidth = 1.2;
  for (let p = 128; p < s; p += 128) {
    ctx.beginPath();
    ctx.moveTo(p, 18); ctx.lineTo(p, s - 18);
    ctx.moveTo(18, p); ctx.lineTo(s - 18, p);
    ctx.stroke();
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

export function buildLacquerPond(roomHalfW: number, roomHalfH: number): LacquerEnv {
  const group = new T.Group();
  const pondGroup = new T.Group();
  group.add(pondGroup);

  const skyTex = createSkyTexture();
  const eggshellTex = createEggshellTexture();
  const goldTex = createGoldLeafTexture();
  const moonPathTex = createMoonPathTexture();
  const cloudTex = createCloudTexture();
  const foliageTex = createFoliageAtlasTexture();
  const curbTex = createDarkCurbTexture();
  const bambooTex = createPavilionBambooTexture();
  const tileTex = createRoofTileTexture();
  const reflTex = createReflectionTexture();
  const otherFloorTex = createOtherRoomFloorTexture();

  const uTime: N = uniform(0);
  const uReveal: N = uniform(1.0); // KEPT EXACT: 0 -> 1 rubbed-in arrival (gold first, then lacquer!)
  const uCamX: N = uniform(0);

  // ---- 15 compact shared materials (16 base + 4 crayon + 2 moGirl + 15 lacquer = 37 <= 40!) ----
  const waterMat = new T.MeshBasicNodeMaterial();
  const q: N = uv();
  const wp: N = positionWorld;

  // EXACT beloved gold-first rubbed-in arrival formula from `50fb0fee`!
  const warp: N = sin(wp.x.mul(0.85).add(wp.z.mul(1.1))).mul(0.09)
    .add(cos(wp.x.mul(1.9).sub(wp.z.mul(1.4))).mul(0.045));
  const rDist: N = wp.xz.length().div(14.0).add(warp);
  const revealGold: N = smoothstep(rDist.sub(0.20), rDist.add(0.05), uReveal.mul(1.40));
  const revealColor: N = smoothstep(rDist.sub(0.04), rDist.add(0.16), uReveal.mul(1.16));

  const waveA: N = sin(wp.z.mul(1.9).add(uTime.mul(1.05)).add(wp.x.mul(0.35))).mul(0.018);
  const waveB: N = cos(wp.x.mul(1.3).sub(uTime.mul(0.85)).add(wp.z.mul(0.45))).mul(0.016);
  const goldSample: N = texture(goldTex, q.mul(vec2(3.8, 3.2)).add(vec2(waveA, waveB))).rgb;

  // Deep obsidian olive-black lacquer pond base (matches stage-a.jpg!)
  const edgeFade: N = smoothstep(0.55, 1.0, abs(q.x.sub(0.5)).mul(2.0).max(abs(q.y.sub(0.5)).mul(2.0)));
  const jadeNoise: N = sin(wp.x.mul(0.38).add(wp.z.mul(0.29))).mul(0.5).add(0.5);
  const jade: N = mix(mix(color(0x101711), color(0x181f16), jadeNoise.mul(0.55)), color(0x090b08), edgeFade);

  // Silver-white broken-stroke moon path (flipped V so dense bright band hugs far shore under the moon!)
  const mpCenter: N = float(0.705).add(uCamX.mul(0.012));
  const mpU1: N = q.x.sub(mpCenter).mul(1.55).add(0.5).add(sin(wp.z.mul(1.4).add(uTime.mul(0.45))).mul(0.010));
  const mpV1: N = q.y; // flipY=true -> v=1 is top of canvas (dense far shore -Z!), v=0 is bottom (sparse camera!)
  const mpU2: N = q.x.sub(mpCenter).mul(1.85).add(0.5).add(cos(wp.z.mul(2.1).sub(uTime.mul(0.32))).mul(0.012));
  const mpV2: N = q.y.sub(uTime.mul(0.008)).mod(1.0);
  const mp1: N = texture(moonPathTex, vec2(mpU1, mpV1));
  const mp2: N = texture(moonPathTex, vec2(mpU2, mpV2));
  const moonStrokes: N = mp1.rgb.mul(mp1.a).add(mp2.rgb.mul(mp2.a).mul(0.32)).mul(0.90);

  // Subtle pinpoint reflection gleams right beneath the 4 calm shore water fires (NO ovals, NO rings!)
  const fireCoords: Array<[number, number]> = [
    [-8.1, -2.6], [-6.8, 3.8], [7.8, -5.2], [7.2, 4.4],
  ];
  let fireGlow: N = float(0);
  for (const [fx, fz] of fireCoords) {
    const fd: N = wp.xz.sub(vec2(fx, fz)).mul(vec2(3.4, 0.92)).length();
    fireGlow = fireGlow.add(smoothstep(1.05, 0.0, fd).mul(0.28));
  }

  const lacquerBase: N = jade
    .add(moonStrokes)
    .add(color(0xd8a84a).mul(fireGlow));

  const arrivalGoldRim: N = revealGold.sub(revealColor).max(0);
  waterMat.colorNode = mix(
    color(0x080503),
    mix(goldSample.mul(0.68), lacquerBase, revealColor),
    revealGold,
  ).add(goldSample.mul(arrivalGoldRim.mul(0.85)));

  // 2. Non-pond room floor (plain black lacquer with thin gold lines!)
  const otherFloorMat = new T.MeshBasicNodeMaterial();
  otherFloorMat.colorNode = texture(otherFloorTex, uv()).rgb;

  // 3. Velvety obsidian-black sky with breath of brown (no planks, no rows!)
  const skyMat = new T.MeshBasicNodeMaterial();
  skyMat.colorNode = texture(skyTex, uv()).rgb;

  // 4. Ivory crushed eggshell moon
  const moonMat = new T.MeshBasicNodeMaterial();
  moonMat.colorNode = texture(eggshellTex, uv().mul(1.25)).rgb.mul(color(0xf7edd2));

  // 5. Eggshell cloud ribbon
  const cloudMat = new T.MeshBasicNodeMaterial({ transparent: true, opacity: 0.90, depthWrite: false });
  const cSample: N = texture(cloudTex, uv());
  cloudMat.colorNode = cSample.rgb;
  cloudMat.opacityNode = cSample.a.mul(0.88);

  // 6. Dark stone pond rim inlaid with crushed eggshell (NOT orange!)
  const rimMat = new T.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.14 });
  rimMat.colorNode = texture(curbTex, uv()).rgb;

  // 7. Thủy đình pavilion olive split-bamboo screens
  const pavBambooMat = new T.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.72 });
  pavBambooMat.colorNode = texture(bambooTex, uv()).rgb;

  // 8. Thủy đình vermilion lacquer pillars
  const pavRedMat = new T.MeshStandardNodeMaterial({ color: 0x8a3020, roughness: 0.45, metalness: 0.08 });

  // 9. Terracotta clay roof tiles (shared by pavilion & church!)
  const roofTileMat = new T.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.60 });
  roofTileMat.colorNode = texture(tileTex, uv()).rgb;

  // 10. Pale weathered crushed-eggshell limestone for upright church & bell tower
  const stoneMat = new T.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.76 });
  stoneMat.colorNode = texture(eggshellTex, uv().mul(2.2)).rgb.mul(color(0xbab19f));

  // 11. Dark charcoal-umber trunks, branches, door/window/belfry recesses
  const darkWoodMat = new T.MeshStandardNodeMaterial({ color: 0x1a130e, roughness: 0.80 });

  // 12. Painted foliage atlas (silver/sage/umber leaf clusters + banana fronds!)
  const foliageMat = new T.MeshBasicNodeMaterial({ alphaTest: 0.38, side: T.DoubleSide });
  const fSample: N = texture(foliageTex, uv());
  foliageMat.colorNode = fSample.rgb;
  foliageMat.opacityNode = fSample.a;

  // 13. Plain dark olive pond lily pads
  const padMat = new T.MeshStandardNodeMaterial({ color: 0x2c3624, roughness: 0.56, side: T.DoubleSide });

  // 14. Tiny calm shore water-fire teardrop flames (NO gold ring!)
  const flameMat = new T.MeshBasicNodeMaterial({ color: 0xffd272, transparent: true, opacity: 0.94, depthWrite: false });

  // 15. Rippled pavilion & church pond reflections (broken horizontal scanlines matching stage-a.jpg!)
  const reflMat = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide });
  const rRip: N = sin(wp.z.mul(14.0).add(uTime.mul(1.6))).mul(0.014);
  const rLine: N = smoothstep(0.18, 0.72, sin(wp.z.mul(21.0).add(sin(wp.x.mul(2.2)).mul(2.2)).sub(uTime.mul(1.2))).mul(0.5).add(0.5));
  const rSample: N = texture(reflTex, vec2(uv().x.add(rRip), uv().y));
  reflMat.colorNode = rSample.rgb;
  reflMat.opacityNode = rSample.a.mul(rLine).mul(0.66);

  // ---- Non-pond room plain black lacquer floor with gold lines ----
  const otherFloor = new T.Mesh(new T.PlaneGeometry(roomHalfW * 2 + 1.0, roomHalfH * 2 + 1.0), otherFloorMat);
  otherFloor.rotation.x = -Math.PI / 2;
  otherFloor.position.y = -0.025;
  otherFloor.visible = false;
  group.add(otherFloor);

  // ---- Pond surface ----
  const pond = new T.Mesh(new T.PlaneGeometry(roomHalfW * 2 + 0.8, roomHalfH * 2 + 0.8), waterMat);
  pond.rotation.x = -Math.PI / 2;
  pond.position.y = -0.025;
  pondGroup.add(pond);

  // ---- Slim dark stone + eggshell pond curb (InstancedMesh = 1 draw!) ----
  const tmpM = new T.Object3D();
  const curbH = 0.24;
  const curbW = 0.42;
  const curbGeo = new T.BoxGeometry(1, curbH, 1);
  const curbs: Array<[number, number, number, number]> = [
    [0, -roomHalfH - curbW * 0.5, roomHalfW * 2 + curbW * 2, curbW],
    [0, roomHalfH + curbW * 0.5, roomHalfW * 2 + curbW * 2, curbW],
    [-roomHalfW - curbW * 0.5, 0, curbW, roomHalfH * 2],
    [roomHalfW + curbW * 0.5, 0, curbW, roomHalfH * 2],
  ];
  const curbIM = new T.InstancedMesh(curbGeo, rimMat, curbs.length);
  curbs.forEach(([cx, cz, sx, sz], i) => {
    tmpM.position.set(cx, curbH * 0.25, cz);
    tmpM.rotation.set(0, 0, 0);
    tmpM.scale.set(sx, 1, sz);
    tmpM.updateMatrix();
    curbIM.setMatrixAt(i, tmpM.matrix);
  });
  curbIM.instanceMatrix.needsUpdate = true;
  pondGroup.add(curbIM);

  // ---- Smooth black sky backdrop, eggshell moon & drifting cloud ribbons ----
  const skyBackdrop = new T.Mesh(new T.PlaneGeometry(76, 22), skyMat);
  skyBackdrop.position.set(0, 4.6, -19.2);
  pondGroup.add(skyBackdrop);

  const moon = new T.Mesh(new T.CircleGeometry(1.12, 32), moonMat);
  moon.position.set(4.55, 4.65, -17.2);
  pondGroup.add(moon);

  const cloudGeo = new T.PlaneGeometry(1, 1);
  const clouds: Array<[number, number, number, number]> = [
    [-2.4, 4.55, 4.8, 0.95],
    [0.8, 3.85, 3.1, 0.62],
    [9.2, 4.45, 3.6, 0.72],
  ];
  const cloudMeshes: T.Mesh[] = [];
  for (const [x, y, w, h] of clouds) {
    const c = new T.Mesh(cloudGeo, cloudMat);
    c.position.set(x, y, -16.9);
    c.scale.set(w, h, 1);
    pondGroup.add(c);
    cloudMeshes.push(c);
  }

  // ---- Thủy đình water puppet pavilion (built from the new stage-a.jpg: straight tiled roof + 3 bamboo screens!) ----
  const pav = new T.Group();
  pav.position.set(-1.8, 0.12, -roomHalfH - 0.55);
  const bayW = 2.05;
  const pavH = 1.95;
  const screenGeo = new T.PlaneGeometry(bayW - 0.16, pavH);
  const screenIM = new T.InstancedMesh(screenGeo, pavBambooMat, 3);
  [-bayW, 0, bayW].forEach((bx, i) => {
    tmpM.position.set(bx, pavH * 0.5 + 0.08, 0.02);
    tmpM.rotation.set(0, 0, 0);
    tmpM.scale.set(1, 1, 1);
    tmpM.updateMatrix();
    screenIM.setMatrixAt(i, tmpM.matrix);
  });
  screenIM.instanceMatrix.needsUpdate = true;
  pav.add(screenIM);

  const pillarGeo = new T.BoxGeometry(0.18, pavH + 0.12, 0.20);
  const pillarIM = new T.InstancedMesh(pillarGeo, pavRedMat, 4);
  [-bayW * 1.5, -bayW * 0.5, bayW * 0.5, bayW * 1.5].forEach((px, i) => {
    tmpM.position.set(px, pavH * 0.5 + 0.06, 0.06);
    tmpM.rotation.set(0, 0, 0);
    tmpM.scale.set(1, 1, 1);
    tmpM.updateMatrix();
    pillarIM.setMatrixAt(i, tmpM.matrix);
  });
  pillarIM.instanceMatrix.needsUpdate = true;
  pav.add(pillarIM);

  // Straight pitched terracotta tiled roof overhanging the 3 bamboo bays cleanly (NO upturned eaves!)
  const pavRoofFront = new T.Mesh(new T.BoxGeometry(bayW * 3 + 0.72, 0.12, 1.45), roofTileMat);
  pavRoofFront.position.set(0, pavH + 0.42, 0.42);
  pavRoofFront.rotation.x = 0.46;
  const pavRoofBack = new T.Mesh(new T.BoxGeometry(bayW * 3 + 0.72, 0.12, 1.45), roofTileMat);
  pavRoofBack.position.set(0, pavH + 0.42, -0.62);
  pavRoofBack.rotation.x = -0.46;
  pav.add(pavRoofFront, pavRoofBack);
  pondGroup.add(pav);

  // Pavilion reflection plane mapped cleanly to left half of reflection atlas (`u ∈ [0, 0.5]`)
  const pavReflGeo = new T.PlaneGeometry(6.6, 3.2);
  const prUv = pavReflGeo.attributes.uv;
  for (let i = 0; i < prUv.count; i++) prUv.setX(i, prUv.getX(i) * 0.5);
  const pavRefl = new T.Mesh(pavReflGeo, reflMat);
  pavRefl.rotation.x = -Math.PI / 2;
  pavRefl.position.set(-1.8, -0.006, -roomHalfH + 1.55);
  pondGroup.add(pavRefl);

  // ---- Small upright Phát Diệm stone church & bell tower (further back, pale stone, straight up, with reflection!) ----
  const church = new T.Group();
  church.position.set(8.3, 0.08, -roomHalfH - 7.6); // further back!
  church.scale.setScalar(0.62);
  church.rotation.y = -0.22; // strictly upright (zero tilt!)

  const nave = new T.Mesh(new T.BoxGeometry(3.0, 1.75, 4.4), stoneMat);
  nave.position.y = 0.87;
  const gableShape = new T.Shape();
  gableShape.moveTo(-1.5, 0);
  gableShape.lineTo(1.5, 0);
  gableShape.lineTo(0, 1.15);
  gableShape.closePath();
  const gableGeo = new T.ExtrudeGeometry(gableShape, { depth: 4.4, bevelEnabled: false });
  gableGeo.translate(0, 1.75, -2.2);
  const gableBody = new T.Mesh(gableGeo, stoneMat);
  const cRoofGeo = new T.BoxGeometry(2.05, 0.12, 4.7);
  const cRoofL = new T.Mesh(cRoofGeo, roofTileMat);
  cRoofL.position.set(-0.88, 2.26, 0);
  cRoofL.rotation.z = 0.65;
  const cRoofR = new T.Mesh(cRoofGeo, roofTileMat);
  cRoofR.position.set(0.88, 2.26, 0);
  cRoofR.rotation.z = -0.65;
  const door = new T.Mesh(new T.PlaneGeometry(0.62, 1.0), darkWoodMat);
  door.position.set(0, 0.50, 2.215);
  const oculus = new T.Mesh(new T.CircleGeometry(0.20, 14), darkWoodMat);
  oculus.position.set(0, 1.94, 2.215);
  const tower = new T.Mesh(new T.BoxGeometry(1.12, 3.85, 1.12), stoneMat);
  tower.position.set(1.58, 1.92, -0.75);
  const belfry = new T.Mesh(new T.PlaneGeometry(0.52, 0.78), darkWoodMat);
  belfry.position.set(1.58, 3.16, -0.18);
  const towerCap = new T.Mesh(new T.ConeGeometry(0.90, 0.52, 4), stoneMat);
  towerCap.rotation.y = Math.PI / 4;
  towerCap.position.set(1.58, 4.08, -0.75);
  const crossV = new T.Mesh(new T.BoxGeometry(0.11, 0.80, 0.11), stoneMat);
  crossV.position.set(1.58, 4.68, -0.75);
  const crossH = new T.Mesh(new T.BoxGeometry(0.52, 0.11, 0.11), stoneMat);
  crossH.position.set(1.58, 4.82, -0.75);
  church.add(nave, gableBody, cRoofL, cRoofR, door, oculus, tower, belfry, towerCap, crossV, crossH);
  pondGroup.add(church);

  // Church reflection mapped cleanly to right half of reflection atlas (`u ∈ [0.5, 1.0]`)
  const chReflGeo = new T.PlaneGeometry(4.2, 4.2);
  const crUv = chReflGeo.attributes.uv;
  for (let i = 0; i < crUv.count; i++) crUv.setX(i, 0.5 + crUv.getX(i) * 0.5);
  const chRefl = new T.Mesh(chReflGeo, reflMat);
  chRefl.rotation.x = -Math.PI / 2;
  chRefl.position.set(8.2, -0.006, -roomHalfH + 1.95);
  pondGroup.add(chRefl);

  // ---- Branching painted lacquer trees + overhanging corner sprays + banana fronds (2 InstancedMesh draws!) ----
  const branchGeo = new T.CylinderGeometry(0.06, 0.16, 1.0, 6);
  const branches: Array<[number, number, number, number, number, number]> = [
    // Left foreground leaning tree with splitting boughs over upper-left pond corner
    [-11.8, 1.15, -7.8, -0.34, 2.8, 1.0],
    [-10.4, 2.6, -7.4, -0.72, 2.3, 0.68],
    [-12.2, 2.5, -8.3, 0.25, 1.9, 0.62],
    // Back-left & right-shore branching trunks
    [-8.4, 1.1, -9.8, -0.18, 2.5, 0.72],
    [-12.5, 1.0, -2.5, -0.45, 2.2, 0.70],
    [12.4, 1.2, -7.6, 0.28, 2.7, 0.85],
    [12.9, 1.0, -2.2, 0.36, 2.1, 0.65],
    [5.2, 0.9, -11.6, 0.16, 1.9, 0.55],
  ];
  const branchIM = new T.InstancedMesh(branchGeo, darkWoodMat, branches.length);
  branches.forEach(([bx, by, bz, rz, len, sc], i) => {
    tmpM.position.set(bx, by, bz);
    tmpM.rotation.set(0, 0, rz);
    tmpM.scale.set(sc, len, sc);
    tmpM.updateMatrix();
    branchIM.setMatrixAt(i, tmpM.matrix);
  });
  branchIM.instanceMatrix.needsUpdate = true;
  pondGroup.add(branchIM);

  // Ground the far-shore church cleanly on a low dark islet bank (never floating in black void!)
  const churchBank = new T.Mesh(new T.BoxGeometry(5.6, 0.34, 3.8), darkWoodMat);
  churchBank.position.set(8.2, 0.02, -roomHalfH - 7.3);
  pondGroup.add(churchBank);

  // Leaf-cluster cards (top half of foliage atlas: v ∈ [0.5, 1.0]) + shore hedge grounding church & pavilion!
  const leafCardGeo = new T.PlaneGeometry(1, 1);
  const lcUv = leafCardGeo.attributes.uv;
  for (let i = 0; i < lcUv.count; i++) lcUv.setY(i, 0.5 + lcUv.getY(i) * 0.5);
  const leafCards: Array<[number, number, number, number, number, number]> = [
    // Overhanging left-corner sprays reaching gracefully over the pond edge!
    [-9.2, 3.35, -7.0, 4.4, 2.3, 0.08],
    [-11.2, 3.85, -7.9, 4.6, 2.4, -0.06],
    [-11.8, 2.45, -2.8, 3.8, 2.0, 0.12],
    [-7.6, 2.75, -9.8, 3.6, 1.8, -0.05],
    // Continuous low dark shore line behind pavilion & grounding church!
    [-5.2, 2.35, -10.8, 4.2, 2.1, 0.03],
    [4.4, 1.65, -11.5, 4.4, 2.2, -0.04],
    [6.6, 1.25, -12.6, 4.8, 2.0, 0.03],
    [10.8, 1.35, -12.2, 4.4, 2.0, -0.05],
    [11.4, 2.65, -9.6, 4.2, 2.1, -0.08],
    [12.2, 2.25, -2.8, 3.6, 1.8, 0.08],
    [11.8, 3.25, -7.2, 4.2, 2.1, -0.06],
  ];
  const leafIM = new T.InstancedMesh(leafCardGeo, foliageMat, leafCards.length);
  leafCards.forEach(([x, y, z, w, h, ry], i) => {
    tmpM.position.set(x, y, z);
    tmpM.rotation.set(-0.22, ry, 0);
    tmpM.scale.set(w, h, 1);
    tmpM.updateMatrix();
    leafIM.setMatrixAt(i, tmpM.matrix);
  });
  leafIM.instanceMatrix.needsUpdate = true;
  pondGroup.add(leafIM);

  // Banana plants flanking the thủy đình pavilion (bottom half of SAME foliage atlas: v ∈ [0.0, 0.5]!)
  const bananaGeo = new T.PlaneGeometry(1, 1);
  const bUv = bananaGeo.attributes.uv;
  for (let i = 0; i < bUv.count; i++) bUv.setY(i, bUv.getY(i) * 0.5);
  const bananaIM = new T.InstancedMesh(bananaGeo, foliageMat, 2);
  [[-5.8, 1.22, -roomHalfH - 0.55, 2.5, 2.35], [2.25, 1.32, -roomHalfH - 0.55, 2.8, 2.55]].forEach(([x, y, z, w, h], i) => {
    tmpM.position.set(x, y, z);
    tmpM.rotation.set(0, 0, 0);
    tmpM.scale.set(w, h, 1);
    tmpM.updateMatrix();
    bananaIM.setMatrixAt(i, tmpM.matrix);
  });
  bananaIM.instanceMatrix.needsUpdate = true;
  pondGroup.add(bananaIM);

  // ---- Corner water-lily pads (plain dark leaves clear of combat, instanced = 1 draw!) ----
  const padGeo = new T.CircleGeometry(0.56, 14, 0.18, Math.PI * 1.88);
  const padSpots: Array<[number, number, number]> = [
    [-9.6, 6.2, 1.0], [-8.4, 6.5, 0.72], [-10.0, 4.8, 0.76],
    [9.6, 6.1, 1.04], [8.4, 6.4, 0.74], [9.9, 4.6, 0.68],
    [-9.7, -6.1, 0.88], [-8.6, -6.4, 0.68], [9.5, -6.2, 0.82],
  ];
  const padIM = new T.InstancedMesh(padGeo, padMat, padSpots.length);
  padSpots.forEach(([px, pz, sc], i) => {
    tmpM.position.set(px, 0.012, pz);
    tmpM.rotation.set(-Math.PI / 2, 0, px * 0.7);
    tmpM.scale.setScalar(sc);
    tmpM.updateMatrix();
    padIM.setMatrixAt(i, tmpM.matrix);
  });
  padIM.instanceMatrix.needsUpdate = true;
  pondGroup.add(padIM);

  // ---- 4 calm ambient shore water fires (small teardrop flame, NO gold ring — distinct from hazard fires!) ----
  const flameGeo = new T.ConeGeometry(0.09, 0.28, 10);
  const flameIM = new T.InstancedMesh(flameGeo, flameMat, fireCoords.length);
  fireCoords.forEach(([fx, fz], i) => {
    tmpM.position.set(fx, 0.14, fz);
    tmpM.rotation.set(0, 0, 0);
    tmpM.scale.set(1, 1, 1);
    tmpM.updateMatrix();
    flameIM.setMatrixAt(i, tmpM.matrix);
  });
  flameIM.instanceMatrix.needsUpdate = true;
  pondGroup.add(flameIM);

  const materialCount = 15;
  return {
    group,
    materialCount,
    waterMat,
    setReveal(t01: number) {
      uReveal.value = Math.max(0, Math.min(1, t01));
    },
    setPondVisible(visible: boolean) {
      pondGroup.visible = visible;
      otherFloor.visible = !visible;
    },
    update(time: number, camX: number) {
      uTime.value = time;
      uCamX.value = camX;
      cloudMeshes[0].position.x = -2.4 + Math.sin(time * 0.07) * 0.45;
      cloudMeshes[1].position.x = 0.8 + Math.cos(time * 0.05) * 0.35;
      cloudMeshes[2].position.x = 9.2 + Math.sin(time * 0.06 + 1) * 0.3;
      for (let i = 0; i < fireCoords.length; i++) {
        const [fx, fz] = fireCoords[i];
        const flick = 0.90 + Math.sin(time * 6.5 + i * 2.1) * 0.14 + Math.cos(time * 11.2 + i) * 0.06;
        tmpM.position.set(fx, 0.14 * flick, fz);
        tmpM.rotation.set(0, 0, 0);
        tmpM.scale.set(0.95, flick, 0.95);
        tmpM.updateMatrix();
        flameIM.setMatrixAt(i, tmpM.matrix);
      }
      flameIM.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      skyTex.dispose(); eggshellTex.dispose(); goldTex.dispose(); moonPathTex.dispose();
      cloudTex.dispose(); foliageTex.dispose(); curbTex.dispose(); bambooTex.dispose();
      tileTex.dispose(); reflTex.dispose(); otherFloorTex.dispose();
      waterMat.dispose(); otherFloorMat.dispose(); skyMat.dispose(); moonMat.dispose();
      cloudMat.dispose(); rimMat.dispose(); pavBambooMat.dispose(); pavRedMat.dispose();
      roofTileMat.dispose(); stoneMat.dispose(); darkWoodMat.dispose(); foliageMat.dispose();
      padMat.dispose(); flameMat.dispose(); reflMat.dispose();
    },
  };
}
