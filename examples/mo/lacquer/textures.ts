/**
 * Procedural Vietnamese lacquer (sơn mài) canvas textures — zero external files, zero game imports.
 * Ready to graduate directly into `src/` as reusable engine material textures.
 */
import * as T from 'three/webgpu';

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Smooth velvety black lacquer sky with a warm umber breath. */
export function createSkyTexture(): T.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20551);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#090605');
  grad.addColorStop(0.55, '#110a07');
  grad.addColorStop(0.88, '#1a100a');
  grad.addColorStop(1.0, '#120b07');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 28; i++) {
    const cx = rnd() * w;
    const cy = rnd() * h;
    const r = 45 + rnd() * 90;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    g.addColorStop(0, rnd() > 0.5 ? 'rgba(46,25,14,0.14)' : 'rgba(6,3,2,0.18)');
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

/** Crushed eggshell (cẩn trứng) craquelure for moon & pale weathered church limestone. */
export function createEggshellTexture(): T.CanvasTexture {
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
      img.data[o] = Math.round(238 * shade * crack);
      img.data[o + 1] = Math.round(228 * shade * crack);
      img.data[o + 2] = Math.round(202 * shade * crack);
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Organic beaten gold leaf (dát vàng) used for the gold-first rubbed-in arrival. */
export function createGoldLeafTexture(): T.CanvasTexture {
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
    g.addColorStop(0, rnd() > 0.45 ? 'rgba(244,212,126,0.24)' : 'rgba(138,94,30,0.22)');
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

/** 1,150 short, thin, broken silver-white horizontal strokes — dense at far shore, sparse near viewer. */
export function createMoonPathTexture(): T.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  const rnd = makeRng(20566);
  for (let i = 0; i < 1150; i++) {
    const v = Math.pow(rnd(), 1.65);
    const spread = 0.06 + (1 - v) * 0.03 + v * 0.16;
    const u = 0.5 + ((rnd() + rnd() + rnd()) / 3 - 0.5) * 2.1 * spread;
    const px = u * w;
    const py = v * h;
    const len = (4 + rnd() * 20) * (0.55 + (1 - v) * 0.85);
    const thick = 0.65 + rnd() * (v < 0.30 ? 1.55 : 0.95);
    const alpha = (0.14 + rnd() * 0.48) * (1.0 - v * 0.58);
    ctx.fillStyle = rnd() > 0.3
      ? `rgba(236,228,202,${alpha.toFixed(3)})`
      : `rgba(202,198,184,${alpha.toFixed(3)})`;
    ctx.fillRect(px - len * 0.5, py - thick * 0.5, len, thick);
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = T.ClampToEdgeWrapping;
  tex.wrapT = T.ClampToEdgeWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Tapered lacquer cloud ribbon filled with delicate eggshell craquelure. */
export function createCloudTexture(): T.CanvasTexture {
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
  ctx.fillStyle = '#e4dac2';
  for (const [x, y, rx, ry] of lobes) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-atop';
  ctx.strokeStyle = 'rgba(38,26,18,0.34)';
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
 * Painted foliage atlas (`512×512`) — updated per owner 205 b review:
 *   - Top half: **looser spreading crowns with open sky gaps**, **dark gnarled branching limbs showing
 *     clearly**, and **larger painted leaves** (`14–22 px`, muted silver/sage/olive/umber w/ crisp ink
 *     outlines & center veins — NOT tight blossom-dot balls!).
 *   - Bottom half: broad curving Vietnamese banana fronds flanking the pavilion.
 */
export function createFoliageAtlasTexture(): T.CanvasTexture {
  const s = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);
  const rnd = makeRng(20599);

  // ---- Top half (y: 0..256): open branching skeleton FIRST, NO solid oval ball! ----
  const drawLimb = (x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, w0: number, w1: number) => {
    ctx.strokeStyle = '#1d140d';
    ctx.lineCap = 'round';
    for (let t = 0; t <= 1; t += 0.1) {
      const a = 1 - t;
      const px = a * a * x0 + 2 * a * t * cx + t * t * x1;
      const py = a * a * y0 + 2 * a * t * cy + t * t * y1;
      const r = (w0 + (w1 - w0) * t) * 0.5;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = '#1e150e';
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(138,118,86,0.22)';
    ctx.lineWidth = Math.max(1, w1 * 0.3);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy - 2, x1, y1);
    ctx.stroke();
  };

  // Gnarled asymmetric main trunk + 5 open sub-boughs with sky gaps between them
  drawLimb(248, 254, 240, 200, 252, 152, 18, 12);
  drawLimb(248, 198, 178, 174, 96, 122, 11, 5);
  drawLimb(176, 170, 154, 130, 120, 82, 7, 3.5);
  drawLimb(250, 168, 232, 118, 224, 58, 9, 4);
  drawLimb(254, 186, 336, 158, 418, 108, 11, 4.5);
  drawLimb(338, 156, 356, 116, 376, 68, 6.5, 3);
  drawLimb(256, 152, 294, 112, 318, 76, 6.5, 3);

  // Separate airy sub-clusters anchored around branch tips (leaving real transparent sky gaps!)
  const clusters: Array<[number, number, number, number, number]> = [
    [94, 118, 62, 36, 14],
    [138, 74, 56, 32, 12],
    [224, 56, 64, 34, 14],
    [322, 72, 54, 30, 12],
    [408, 108, 66, 36, 14],
    [186, 116, 44, 26, 9],
    [306, 124, 46, 28, 9],
  ];

  const drawLeaf = (cx: number, cy: number, len: number, wid: number, ang: number, col: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(-len * 0.5, 0);
    ctx.quadraticCurveTo(0, -wid, len * 0.55, 0);
    ctx.quadraticCurveTo(0, wid, -len * 0.5, 0);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
    ctx.strokeStyle = '#120d09';
    ctx.lineWidth = 1.45;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-len * 0.42, 0);
    ctx.lineTo(len * 0.42, 0);
    ctx.strokeStyle = 'rgba(20,14,10,0.52)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.restore();
  };

  const darkCols = ['#2f3528', '#3c3f2e', '#46412f', '#383a2d'];
  const midCols = ['#5c6148', '#6c6a52', '#7a7257', '#615f47'];
  const litCols = ['#928d76', '#a49b80', '#848066'];

  // Back dark leaves behind upper twigs
  for (const [cx, cy, rx, ry, count] of clusters) {
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const d = 0.25 + rnd() * 0.85;
      const lx = cx + Math.cos(a) * rx * d;
      const ly = Math.min(220, Math.max(18, cy + Math.sin(a) * ry * d));
      drawLeaf(lx, ly, 24 + rnd() * 14, 9 + rnd() * 5, a + (rnd() - 0.5) * 0.6, darkCols[Math.floor(rnd() * darkCols.length)]);
    }
  }
  // Re-stroke thin inner branches lightly so boughs peek visibly through the leaves!
  ctx.strokeStyle = '#241911';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(248, 224); ctx.quadraticCurveTo(186, 174, 118, 126);
  ctx.moveTo(252, 198); ctx.quadraticCurveTo(324, 158, 396, 114);
  ctx.moveTo(250, 176); ctx.quadraticCurveTo(234, 122, 224, 68);
  ctx.stroke();

  // Mid + upper moonlight-caught larger painted leaves (still airy with gaps!)
  for (const [cx, cy, rx, ry, count] of clusters) {
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.pow(rnd(), 0.72) * 0.92;
      const lx = cx + Math.cos(a) * rx * d;
      const ly = Math.min(212, Math.max(16, cy + Math.sin(a) * ry * d));
      const lit = ly < cy - 2 && rnd() > 0.35;
      const col = lit
        ? litCols[Math.floor(rnd() * litCols.length)]
        : midCols[Math.floor(rnd() * midCols.length)];
      drawLeaf(lx, ly, 22 + rnd() * 15, 8.5 + rnd() * 5, a + (rnd() - 0.5) * 0.85, col);
    }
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
    ctx.fillStyle = rnd() > 0.45 ? '#5e653d' : '#737248';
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

/** Dark charcoal stone pond rim curb with crushed eggshell flecks — lifted one step for phone contrast! */
export function createDarkCurbTexture(): T.CanvasTexture {
  const w = 512;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20588);
  ctx.fillStyle = '#382e26';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 400; i++) {
    const r = rnd();
    ctx.fillStyle = r > 0.60
      ? `rgba(222,212,184,${0.22 + rnd() * 0.34})`
      : r > 0.42
        ? `rgba(196,158,78,${0.16 + rnd() * 0.24})`
        : `rgba(18,12,9,${0.30 + rnd() * 0.32})`;
    ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 9, 1 + rnd() * 4);
  }
  ctx.strokeStyle = 'rgba(14,10,7,0.62)';
  ctx.lineWidth = 2;
  for (let x = 64; x < w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + (rnd() - 0.5) * 4, h);
    ctx.stroke();
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(6, 1);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Olive split-bamboo screen slats for the thủy đình water puppet pavilion. */
export function createPavilionBambooTexture(): T.CanvasTexture {
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20591);
  ctx.fillStyle = '#565934';
  ctx.fillRect(0, 0, s, s);
  const slats = 20;
  const sh = s / slats;
  for (let i = 0; i < slats; i++) {
    const t = 0.88 + rnd() * 0.26;
    const g = ctx.createLinearGradient(0, i * sh, 0, (i + 1) * sh);
    g.addColorStop(0.0, `rgb(${Math.round(138 * t)},${Math.round(140 * t)},${Math.round(86 * t)})`);
    g.addColorStop(0.75, `rgb(${Math.round(102 * t)},${Math.round(104 * t)},${Math.round(62 * t)})`);
    g.addColorStop(1.0, '#222313');
    ctx.fillStyle = g;
    ctx.fillRect(0, i * sh, s, sh - 1);
  }
  ctx.fillStyle = 'rgba(28,22,12,0.55)';
  for (const cx of [38, 128, 218]) ctx.fillRect(cx - 1.5, 0, 3, s);
  const topShadow = ctx.createLinearGradient(0, 0, 0, s * 0.35);
  topShadow.addColorStop(0, 'rgba(10,7,4,0.52)');
  topShadow.addColorStop(1, 'rgba(10,7,4,0)');
  ctx.fillStyle = topShadow;
  ctx.fillRect(0, 0, s, s * 0.35);
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Muted Vietnamese terracotta clay tile courses for pavilion & church roofs. */
export function createRoofTileTexture(): T.CanvasTexture {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20533);
  ctx.fillStyle = '#33150e';
  ctx.fillRect(0, 0, s, s);
  const rows = 8;
  const cols = 10;
  const rh = s / rows;
  const cw = s / cols;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const t = 0.84 + rnd() * 0.28;
      ctx.fillStyle = `rgb(${Math.round(160 * t)},${Math.round(68 * t)},${Math.round(42 * t)})`;
      ctx.fillRect(c * cw + 1, r * rh + 1, cw - 2, rh - 2);
      ctx.fillStyle = 'rgba(228,186,112,0.14)';
      ctx.fillRect(c * cw + 1, r * rh + rh - 2.5, cw - 2, 1.5);
    }
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(3, 1.5);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Vertically flipped lacquer reflection atlas (left = pavilion, right = church). */
export function createReflectionTexture(): T.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const gPav = ctx.createLinearGradient(0, 0, 0, h);
  gPav.addColorStop(0.0, 'rgba(142,138,84,0.56)');
  gPav.addColorStop(0.55, 'rgba(158,68,42,0.36)');
  gPav.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = gPav;
  ctx.fillRect(24, 0, 208, 128);
  ctx.fillStyle = 'rgba(165,60,36,0.62)';
  for (const px of [24, 92, 160, 224]) ctx.fillRect(px, 0, 10, 138);
  ctx.fillStyle = 'rgba(148,54,34,0.44)';
  ctx.fillRect(16, 108, 224, 62);

  ctx.fillStyle = 'rgba(212,204,182,0.46)';
  ctx.beginPath();
  ctx.moveTo(286, 0); ctx.lineTo(398, 0); ctx.lineTo(398, 76); ctx.lineTo(342, 126); ctx.lineTo(286, 76);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(22,16,12,0.46)';
  ctx.fillRect(330, 0, 24, 48);
  ctx.fillStyle = 'rgba(214,206,186,0.48)';
  ctx.fillRect(410, 0, 44, 185);
  ctx.fillStyle = 'rgba(22,16,12,0.48)';
  ctx.fillRect(422, 118, 20, 32);
  ctx.fillStyle = 'rgba(214,206,186,0.42)';
  ctx.fillRect(429, 188, 6, 36);
  ctx.fillRect(418, 204, 28, 6);

  ctx.globalCompositeOperation = 'destination-in';
  const fade = ctx.createLinearGradient(0, 0, 0, h);
  fade.addColorStop(0.0, 'rgba(255,255,255,0.88)');
  fade.addColorStop(0.55, 'rgba(255,255,255,0.44)');
  fade.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);

  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

/** Plain black-warm-brown lacquer floor with thin inlaid gold lines for non-pond rooms. */
export function createOtherRoomFloorTexture(): T.CanvasTexture {
  const s = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const rnd = makeRng(20611);
  ctx.fillStyle = '#15100c';
  ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 40; i++) {
    const cx = rnd() * s;
    const cy = rnd() * s;
    const r = 40 + rnd() * 110;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    g.addColorStop(0, 'rgba(46,30,18,0.20)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(218,176,86,0.52)';
  ctx.lineWidth = 2.0;
  ctx.strokeRect(18, 18, s - 36, s - 36);
  ctx.strokeStyle = 'rgba(218,176,86,0.26)';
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
