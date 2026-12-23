/**
 * Deterministic procedural shipping container side-wall texture atlas for Port Sterling.
 *
 * Layout: 1024 x 1280 (5 horizontal rows of 1024 x 256).
 * Each row maps directly as sRGB albedo onto one 12m x 2.65m corrugated container side.
 * Subtle rib shading is blended directly over the paint so geometry normals and baked AO
 * remain the primary lighting cues.
 */

const ATLAS_W = 1024;
const ATLAS_H = 1280;
const ROW_COUNT = 5;
const ROW_H = ATLAS_H / ROW_COUNT; // 256

// Physical side is 12m x 2.65m (4.528:1); texture row is 1024 x 256 (4.0:1).
// Scale circles/square marks horizontally by this factor so they read undistorted in 3D.
const ASPECT_X = (ATLAS_W / ROW_H) / (12 / 2.65);

// Safe layout bounds inside the structural rails and corner posts.
const POST_W = 20;
const RAIL_TOP_H = 15;
const RAIL_BOT_H = 18;
const PANEL_Y0 = RAIL_TOP_H;
const PANEL_Y1 = ROW_H - RAIL_BOT_H;
const PANEL_H = PANEL_Y1 - PANEL_Y0;
const SAFE_X0 = 46;
const SAFE_X1 = ATLAS_W - 46;

type LiveryId = 'kestrel' | 'northstar' | 'salt' | 'coil' | 'meridian';

interface RowSpec {
  readonly id: LiveryId;
  readonly seed: number;
  readonly base: string;
  readonly ink: string;
  readonly accent: string;
  readonly mutedInk: string;
  readonly name: string;
  readonly subtitle: string;
  readonly code: string;
  readonly serial: string;
  readonly check: string;
  readonly iso: string;
  readonly grossKg: string;
  readonly tareKg: string;
  readonly netKg: string;
  readonly hazardKind: 'flammable' | 'marine' | 'corrosive' | 'none';
  readonly weather: number; // 0..1 grime/rust multiplier
}

const ROWS: readonly RowSpec[] = [
  {
    id: 'kestrel',
    seed: 0x4b455331,
    base: '#bc432b',
    ink: '#f2ece1',
    accent: '#231b18',
    mutedInk: 'rgba(242, 236, 225, 0.84)',
    name: 'KESTREL',
    subtitle: 'INTERMODAL',
    code: 'KSLU',
    serial: '482910',
    check: '4',
    iso: '45G1',
    grossKg: '32,500 KG',
    tareKg: '3,820 KG',
    netKg: '28,680 KG',
    hazardKind: 'flammable',
    weather: 0.9,
  },
  {
    id: 'northstar',
    seed: 0x4e535432,
    base: '#255068',
    ink: '#eef3f5',
    accent: '#e0a53b',
    mutedInk: 'rgba(238, 243, 245, 0.84)',
    name: 'NORTHSTAR',
    subtitle: 'CONTAINER LINES',
    code: 'NSLU',
    serial: '719342',
    check: '8',
    iso: '42G1',
    grossKg: '30,480 KG',
    tareKg: '3,740 KG',
    netKg: '26,740 KG',
    hazardKind: 'marine',
    weather: 0.78,
  },
  {
    id: 'salt',
    seed: 0x53414c33,
    base: '#24887b',
    ink: '#f3f5f1',
    accent: '#153439',
    mutedInk: 'rgba(243, 245, 241, 0.86)',
    name: 'SALT',
    subtitle: 'OCEAN FREIGHT',
    code: 'SLTU',
    serial: '305817',
    check: '2',
    iso: '45G1',
    grossKg: '32,500 KG',
    tareKg: '3,880 KG',
    netKg: '28,620 KG',
    hazardKind: 'none',
    weather: 0.85,
  },
  {
    id: 'coil',
    seed: 0x434f4934,
    base: '#dc8431',
    ink: '#1d1c1a',
    accent: '#f5f0e6',
    mutedInk: 'rgba(29, 28, 26, 0.82)',
    name: 'COIL',
    subtitle: 'STEEL & CARGO',
    code: 'COLU',
    serial: '641205',
    check: '9',
    iso: '42G1',
    grossKg: '34,000 KG',
    tareKg: '3,950 KG',
    netKg: '30,050 KG',
    hazardKind: 'corrosive',
    weather: 1.0,
  },
  {
    id: 'meridian',
    seed: 0x4d455235,
    base: '#b4bdb5',
    ink: '#1c3140',
    accent: '#b8422d',
    mutedInk: 'rgba(28, 49, 64, 0.80)',
    name: 'MERIDIAN',
    subtitle: 'WORLDWIDE',
    code: 'MDNU',
    serial: '894126',
    check: '3',
    iso: '45G1',
    grossKg: '32,500 KG',
    tareKg: '3,810 KG',
    netKg: '28,690 KG',
    hazardKind: 'marine',
    weather: 0.95,
  },
];

type Rng = () => number;

function makeRng(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function hexToRgb(hex: string): readonly [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(r: number, g: number, b: number, a: number): string {
  return `rgba(${r | 0}, ${g | 0}, ${b | 0}, ${a.toFixed(3)})`;
}

function shadeHex(hex: string, delta: number, alpha = 1): string {
  const [r, g, b] = hexToRgb(hex);
  const shift = (c: number) => clamp(Math.round(c + delta), 0, 255);
  return rgba(shift(r), shift(g), shift(b), alpha);
}

/**
 * Draw tracked uppercase text cleanly in Canvas2D without relying on letterSpacing support.
 */
function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  tracking: number,
  align: 'left' | 'center' | 'right' = 'left',
): void {
  let total = 0;
  for (let i = 0; i < text.length; i++) {
    total += ctx.measureText(text[i]).width;
    if (i < text.length - 1) total += tracking;
  }
  let cursor = x;
  if (align === 'center') cursor = x - total * 0.5;
  else if (align === 'right') cursor = x - total;

  const prevAlign = ctx.textAlign;
  ctx.textAlign = 'left';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    ctx.fillText(ch, cursor, y);
    cursor += ctx.measureText(ch).width + tracking;
  }
  ctx.textAlign = prevAlign;
}

/**
 * Subtle tonal variation, sun fade, salt bloom, and occasional repainted sheet patches.
 */
function paintBaseVariation(
  ctx: CanvasRenderingContext2D,
  spec: RowSpec,
  rng: Rng,
): void {
  ctx.fillStyle = spec.base;
  ctx.fillRect(0, 0, ATLAS_W, ROW_H);

  // Subtle vertical sun-fade (slightly warmer/lighter top, slightly deeper bottom).
  const grad = ctx.createLinearGradient(0, PANEL_Y0, 0, PANEL_Y1);
  grad.addColorStop(0, 'rgba(255, 248, 232, 0.06)');
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.00)');
  grad.addColorStop(1, 'rgba(18, 22, 26, 0.075)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, PANEL_Y0, ATLAS_W, PANEL_H);

  // Broad mottled tonal patches (spray/fade aging).
  for (let i = 0; i < 24; i++) {
    const cx = rng() * ATLAS_W;
    const cy = PANEL_Y0 + rng() * PANEL_H;
    const rx = 50 + rng() * 140;
    const ry = 32 + rng() * 90;
    const lighter = rng() > 0.48;
    const alpha = 0.02 + rng() * 0.04;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const rg = ctx.createRadialGradient(0, 0, 2, 0, 0, rx);
    rg.addColorStop(0, lighter ? 'rgba(255,250,240,' + alpha.toFixed(3) + ')' : 'rgba(20,18,16,' + alpha.toFixed(3) + ')');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Subtle vertical sheet weld seams (10 panels across 12m).
  const sheetW = (ATLAS_W - POST_W * 2) / 10;
  for (let i = 1; i < 10; i++) {
    const sx = Math.round(POST_W + i * sheetW);
    // Occasional slightly fresher repaired panel.
    if (rng() < 0.24) {
      const toneShift = (rng() > 0.5 ? 1 : -1) * (5 + rng() * 9);
      ctx.fillStyle = shadeHex(spec.base, toneShift, 0.24);
      ctx.fillRect(sx, PANEL_Y0, sheetW, PANEL_H);
    }
    ctx.fillStyle = 'rgba(15, 16, 18, 0.09)';
    ctx.fillRect(sx, PANEL_Y0, 1, PANEL_H);
    ctx.fillStyle = 'rgba(255, 250, 240, 0.05)';
    ctx.fillRect(sx + 1, PANEL_Y0, 1, PANEL_H);
  }
}

/**
 * Custom crisp geometric fictional logos (aspect-compensated for 12m x 2.65m side).
 */
function drawKestrelMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  ink: string,
  accent: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(ASPECT_X, 1);

  const r = size * 0.5;
  // Bold canted iron diamond frame.
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 1.08, 0);
  ctx.lineTo(0, r);
  ctx.lineTo(-r * 1.08, 0);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(2, size * 0.055);
  ctx.stroke();

  // Swept geometric kestrel wing silhouette inside.
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(-r * 0.72, r * 0.08);
  ctx.lineTo(-r * 0.14, -r * 0.52);
  ctx.lineTo(r * 0.18, -r * 0.08);
  ctx.lineTo(r * 0.76, -r * 0.44);
  ctx.lineTo(r * 0.24, r * 0.24);
  ctx.lineTo(-r * 0.04, r * 0.02);
  ctx.lineTo(-r * 0.34, r * 0.46);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawNorthstarMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  ink: string,
  accent: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(ASPECT_X, 1);

  const r = size * 0.5;
  // Outer maritime compass ring.
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(2.5, size * 0.06);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2);
  ctx.stroke();

  // Secondary thin inner ring.
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(1.2, size * 0.025);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
  ctx.stroke();

  // Minor diagonal 4-point star.
  ctx.fillStyle = accent;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4 + Math.PI / 4;
    const rad = i % 2 === 0 ? r * 0.52 : r * 0.14;
    const px = Math.cos(ang) * rad;
    const py = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Primary cardinal 4-point compass star (elongated north spire).
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.02);
  ctx.lineTo(r * 0.16, -r * 0.16);
  ctx.lineTo(r * 0.84, 0);
  ctx.lineTo(r * 0.16, r * 0.16);
  ctx.lineTo(0, r * 0.84);
  ctx.lineTo(-r * 0.16, r * 0.16);
  ctx.lineTo(-r * 0.84, 0);
  ctx.lineTo(-r * 0.16, -r * 0.16);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.09, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawSaltMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  ink: string,
  accent: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(ASPECT_X, 1);

  const r = size * 0.5;
  // Crisp hexagon crystal backing.
  ctx.fillStyle = accent;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const ang = (i * Math.PI) / 3 - Math.PI / 6;
    const px = Math.cos(ang) * r * 0.96;
    const py = Math.sin(ang) * r * 0.96;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Inner salt crystal diamond.
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.62);
  ctx.lineTo(r * 0.54, -r * 0.06);
  ctx.lineTo(0, r * 0.24);
  ctx.lineTo(-r * 0.54, -r * 0.06);
  ctx.closePath();
  ctx.fill();

  // Stylized wave bar cut beneath crystal.
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(3, size * 0.085);
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(-r * 0.56, r * 0.30);
  ctx.quadraticCurveTo(-r * 0.28, r * 0.14, 0, r * 0.30);
  ctx.quadraticCurveTo(r * 0.28, r * 0.46, r * 0.56, r * 0.30);
  ctx.stroke();

  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(2, size * 0.055);
  ctx.beginPath();
  ctx.moveTo(-r * 0.44, r * 0.54);
  ctx.quadraticCurveTo(-r * 0.22, r * 0.41, 0, r * 0.54);
  ctx.quadraticCurveTo(r * 0.22, r * 0.67, r * 0.44, r * 0.54);
  ctx.stroke();

  ctx.restore();
}

function drawCoilMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  ink: string,
  accent: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(ASPECT_X, 1);

  const r = size * 0.5;
  // Bold rounded square industrial badge.
  const b = r * 0.94;
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(-b + 10, -b);
  ctx.lineTo(b - 10, -b);
  ctx.quadraticCurveTo(b, -b, b, -b + 10);
  ctx.lineTo(b, b - 10);
  ctx.quadraticCurveTo(b, b, b - 10, b);
  ctx.lineTo(-b + 10, b);
  ctx.quadraticCurveTo(-b, b, -b, b - 10);
  ctx.lineTo(-b, -b + 10);
  ctx.quadraticCurveTo(-b, -b, -b + 10, -b);
  ctx.closePath();
  ctx.fill();

  // Concentric heavy industrial coil spiral in accent.
  ctx.strokeStyle = accent;
  ctx.lineCap = 'square';
  ctx.lineWidth = Math.max(4, size * 0.095);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.66, Math.PI * 0.12, Math.PI * 1.88);
  ctx.stroke();

  ctx.lineWidth = Math.max(3.5, size * 0.085);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.40, Math.PI * 0.95, Math.PI * 2.75);
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.15, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawMeridianMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  ink: string,
  accent: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(ASPECT_X, 1);

  const r = size * 0.46;
  // Crisp maritime globe outline.
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(2.5, size * 0.065);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  // Meridian ellipses.
  ctx.lineWidth = Math.max(1.8, size * 0.04);
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.48, r, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(0, r);
  ctx.stroke();

  // Latitude arcs.
  ctx.beginPath();
  ctx.moveTo(-r * 0.86, -r * 0.42);
  ctx.quadraticCurveTo(0, -r * 0.22, r * 0.86, -r * 0.42);
  ctx.moveTo(-r * 0.86, r * 0.42);
  ctx.quadraticCurveTo(0, r * 0.22, r * 0.86, r * 0.42);
  ctx.stroke();

  // Bold vermilion meridian equatorial band / prime slash.
  ctx.fillStyle = accent;
  ctx.fillRect(-r * 1.12, -r * 0.11, r * 2.24, r * 0.22);

  // Small cardinal notch dot on band.
  ctx.fillStyle = ink;
  ctx.fillRect(-r * 0.14, -r * 0.11, r * 0.28, r * 0.22);

  ctx.restore();
}

/**
 * Draw bold shipping line branding inside safe margins.
 */
function drawLivery(ctx: CanvasRenderingContext2D, spec: RowSpec): void {
  const cy = PANEL_Y0 + PANEL_H * 0.5;
  ctx.save();
  ctx.textBaseline = 'middle';

  switch (spec.id) {
    case 'kestrel': {
      // Dynamic angled accent ribbon behind bottom edge of wordmark.
      ctx.fillStyle = spec.accent;
      ctx.beginPath();
      ctx.moveTo(SAFE_X0 + 8, cy + 44);
      ctx.lineTo(SAFE_X0 + 572, cy + 44);
      ctx.lineTo(SAFE_X0 + 556, cy + 56);
      ctx.lineTo(SAFE_X0 + 8, cy + 56);
      ctx.closePath();
      ctx.fill();

      drawKestrelMark(ctx, SAFE_X0 + 74, cy - 6, 128, spec.ink, spec.accent);

      ctx.fillStyle = spec.ink;
      ctx.font = '900 94px "Arial Black", Impact, "Helvetica Neue", Arial, sans-serif';
      drawTrackedText(ctx, spec.name, SAFE_X0 + 150, cy - 8, 4.5, 'left');

      ctx.fillStyle = spec.mutedInk;
      ctx.font = '700 18px "Helvetica Neue", Arial, sans-serif';
      drawTrackedText(ctx, spec.subtitle, SAFE_X0 + 154, cy + 31, 6.5, 'left');
      break;
    }

    case 'northstar': {
      // Clean maritime double bar framing the wordmark.
      ctx.fillStyle = spec.accent;
      ctx.fillRect(SAFE_X0 + 150, cy - 58, 520, 4);
      ctx.fillRect(SAFE_X0 + 150, cy + 52, 520, 4);

      drawNorthstarMark(ctx, SAFE_X0 + 72, cy - 2, 126, spec.ink, spec.accent);

      ctx.fillStyle = spec.ink;
      ctx.font = '800 76px "Helvetica Neue", Arial, sans-serif';
      drawTrackedText(ctx, spec.name, SAFE_X0 + 150, cy - 10, 4.0, 'left');

      ctx.fillStyle = spec.accent;
      ctx.font = '700 17px "Helvetica Neue", Arial, sans-serif';
      drawTrackedText(ctx, spec.subtitle, SAFE_X0 + 152, cy + 31, 6.2, 'left');
      break;
    }

    case 'salt': {
      // Bold, unmistakable oversized short wordmark + deep slate backing band.
      ctx.fillStyle = spec.accent;
      ctx.fillRect(SAFE_X0 + 16, cy + 44, 490, 9);

      drawSaltMark(ctx, SAFE_X0 + 82, cy - 4, 134, spec.ink, spec.accent);

      ctx.fillStyle = spec.ink;
      ctx.font = '900 118px "Arial Black", Impact, "Helvetica Neue", Arial, sans-serif';
      drawTrackedText(ctx, spec.name, SAFE_X0 + 168, cy - 8, 12.0, 'left');

      ctx.fillStyle = spec.mutedInk;
      ctx.font = '700 18px "Helvetica Neue", Arial, sans-serif';
      drawTrackedText(ctx, spec.subtitle, SAFE_X0 + 174, cy + 68, 7.5, 'left');
      break;
    }

    case 'coil': {
      // High-contrast industrial twin stripe bars.
      ctx.fillStyle = spec.accent;
      ctx.fillRect(SAFE_X0 + 158, cy - 62, 415, 7);
      ctx.fillStyle = spec.ink;
      ctx.fillRect(SAFE_X0 + 158, cy + 50, 415, 9);

      drawCoilMark(ctx, SAFE_X0 + 78, cy - 4, 128, spec.ink, spec.accent);

      ctx.fillStyle = spec.ink;
      ctx.font = '900 108px "Arial Black", Impact, "Helvetica Neue", Arial, sans-serif';
      drawTrackedText(ctx, spec.name, SAFE_X0 + 158, cy - 10, 10.0, 'left');

      ctx.fillStyle = spec.mutedInk;
      ctx.font = '800 17px "Helvetica Neue", Arial, sans-serif';
      drawTrackedText(ctx, spec.subtitle, SAFE_X0 + 162, cy + 32, 6.2, 'left');
      break;
    }

    case 'meridian': {
      // Refined thin navy & vermilion rules.
      ctx.fillStyle = spec.accent;
      ctx.fillRect(SAFE_X0 + 152, cy + 39, 130, 5);
      ctx.fillStyle = spec.ink;
      ctx.fillRect(SAFE_X0 + 288, cy + 40, 326, 2.5);

      drawMeridianMark(ctx, SAFE_X0 + 74, cy - 2, 126, spec.ink, spec.accent);

      ctx.fillStyle = spec.ink;
      ctx.font = '800 78px "Helvetica Neue", Arial, sans-serif';
      drawTrackedText(ctx, spec.name, SAFE_X0 + 152, cy - 10, 5.2, 'left');

      ctx.fillStyle = spec.mutedInk;
      ctx.font = '700 17px "Helvetica Neue", Arial, sans-serif';
      drawTrackedText(ctx, spec.subtitle, SAFE_X0 + 155, cy + 62, 8.0, 'left');
      break;
    }
  }

  ctx.restore();
}

/**
 * Draw ISO reporting mark, size/type code, weight stencil block, and hazard/ID placards.
 */
function drawIdAndPanels(ctx: CanvasRenderingContext2D, spec: RowSpec): void {
  ctx.save();
  ctx.textBaseline = 'top';

  const rx = SAFE_X1 - 6;
  const topY = PANEL_Y0 + 20;

  // Owner code + serial + boxed check digit (upper-right).
  ctx.font = '700 26px "Courier New", Consolas, monospace';
  const serialText = `${spec.code} ${spec.serial}`;
  const serialW = ctx.measureText(serialText).width;
  const checkBoxW = 24;
  const checkBoxH = 26;
  const serialX = rx - checkBoxW - 6 - serialW;

  ctx.fillStyle = spec.ink;
  ctx.textAlign = 'left';
  ctx.fillText(serialText, serialX, topY + 2);

  // Check digit box.
  const bx = rx - checkBoxW;
  ctx.strokeStyle = spec.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(bx, topY, checkBoxW, checkBoxH);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 18px "Courier New", Consolas, monospace';
  ctx.fillText(spec.check, bx + checkBoxW * 0.5, topY + checkBoxH * 0.5 + 1);

  // ISO size/type code underneath.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = '700 20px "Courier New", Consolas, monospace';
  ctx.fillStyle = spec.mutedInk;
  ctx.fillText(spec.iso, serialX, topY + 32);

  // Small framed weight/capacity stencil panel (lower-right).
  const specX = rx - 156;
  const specY = PANEL_Y1 - 74;
  ctx.fillStyle = spec.mutedInk;
  ctx.font = '700 11px "Courier New", Consolas, monospace';
  ctx.fillText('MAX GROSS', specX, specY);
  ctx.fillText(spec.grossKg, specX + 78, specY);
  ctx.fillText('TARE', specX, specY + 15);
  ctx.fillText(spec.tareKg, specX + 78, specY + 15);
  ctx.fillText('NET', specX, specY + 30);
  ctx.fillText(spec.netKg, specX + 78, specY + 30);

  // Thin rule separating stencil block.
  ctx.fillRect(specX, specY + 46, 150, 1.5);
  ctx.font = '700 10px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('CU. CAP  67.7 M³', specX, specY + 51);

  // Compact metallic CSC / ACEP safety approval plate near lower-left safe margin.
  const px = SAFE_X0 + 8;
  const py = PANEL_Y1 - 40;
  ctx.fillStyle = '#c8ced1';
  ctx.fillRect(px, py, 34, 22);
  ctx.strokeStyle = 'rgba(25, 30, 34, 0.72)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(px, py, 34, 22);
  ctx.fillStyle = 'rgba(28, 34, 38, 0.72)';
  ctx.fillRect(px + 3, py + 4, 18, 2);
  ctx.fillRect(px + 3, py + 9, 27, 1.5);
  ctx.fillRect(px + 3, py + 13, 22, 1.5);
  ctx.fillRect(px + 3, py + 17, 14, 1.5);

  // High-cube / height caution stripe badge (yellow/black) on upper-right edge.
  if (spec.iso.startsWith('45')) {
    const hx = rx - 78;
    const hy = topY + 31;
    ctx.fillStyle = '#e5b832';
    ctx.fillRect(hx, hy, 78, 19);
    ctx.strokeStyle = '#1b1a18';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(hx, hy, 78, 19);

    ctx.save();
    ctx.beginPath();
    ctx.rect(hx + 1, hy + 1, 20, 17);
    ctx.clip();
    ctx.fillStyle = '#1b1a18';
    for (let sx = -10; sx < 32; sx += 9) {
      ctx.beginPath();
      ctx.moveTo(hx + sx, hy + 19);
      ctx.lineTo(hx + sx + 4, hy + 19);
      ctx.lineTo(hx + sx + 12, hy);
      ctx.lineTo(hx + sx + 8, hy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    ctx.fillStyle = '#1b1a18';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 11px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText("9'6\" HC", hx + 49, hy + 10);
  }

  // Optional IMO hazard diamond placard (aspect-compensated square rotated 45 deg).
  if (spec.hazardKind !== 'none') {
    const dx = specX - 48;
    const dy = PANEL_Y1 - 48;
    const r = 24;
    ctx.save();
    ctx.translate(dx, dy);
    ctx.scale(ASPECT_X, 1);

    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r, 0);
    ctx.closePath();

    if (spec.hazardKind === 'flammable') {
      ctx.fillStyle = '#d43d2c';
      ctx.fill();
      ctx.strokeStyle = '#f4f2ec';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Inner diamond hairline.
      ctx.strokeStyle = '#f4f2ec';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, -r + 4);
      ctx.lineTo(r - 4, 0);
      ctx.lineTo(0, r - 4);
      ctx.lineTo(-r + 4, 0);
      ctx.closePath();
      ctx.stroke();

      // Simple flame glyph.
      ctx.fillStyle = '#f4f2ec';
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.quadraticCurveTo(8, -4, 3, 4);
      ctx.quadraticCurveTo(0, 7, -3, 4);
      ctx.quadraticCurveTo(-8, -4, 0, -13);
      ctx.fill();

      ctx.font = '800 9px "Helvetica Neue", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('3', 0, 12);
    } else if (spec.hazardKind === 'marine') {
      ctx.fillStyle = '#f2f2ee';
      ctx.fill();
      ctx.strokeStyle = '#1b1d1f';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Bold black upper triangle & simple fish/wave silhouette.
      ctx.fillStyle = '#1b1d1f';
      ctx.beginPath();
      ctx.moveTo(0, -r + 4);
      ctx.lineTo(r - 6, -2);
      ctx.lineTo(-r + 6, -2);
      ctx.closePath();
      ctx.fill();

      // Minimal stylized tree/wave bars below.
      ctx.fillRect(-10, 2, 20, 2.5);
      ctx.fillRect(-7, 7, 14, 2.5);
      ctx.font = '800 7px "Helvetica Neue", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('MP', 0, 15);
    } else {
      // Corrosive class 8 (white top, black bottom).
      ctx.fillStyle = '#f2f2ee';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(-r, 0);
      ctx.lineTo(r, 0);
      ctx.lineTo(0, r);
      ctx.closePath();
      ctx.fillStyle = '#1c1d1e';
      ctx.fill();

      ctx.strokeStyle = '#1c1d1e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r, 0);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = '#f2f2ee';
      ctx.font = '800 10px "Helvetica Neue", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('8', 0, 11);

      ctx.fillStyle = '#1c1d1e';
      ctx.fillRect(-9, -9, 7, 2.5);
      ctx.fillRect(2, -9, 7, 2.5);
      ctx.fillRect(-3, -4, 6, 2);
    }

    ctx.restore();
  }

  // Subtle vent louver plates in upper corners (inside posts, outside logos).
  drawVent(ctx, POST_W + 10, PANEL_Y0 + 12);
  drawVent(ctx, ATLAS_W - POST_W - 22, PANEL_Y0 + 12);

  ctx.restore();
}

function drawVent(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = 'rgba(18, 22, 26, 0.42)';
  ctx.fillRect(x, y, 12, 22);
  ctx.strokeStyle = 'rgba(255, 250, 240, 0.16)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, 12, 22);
  ctx.fillStyle = 'rgba(10, 12, 14, 0.65)';
  for (let sy = 4; sy < 20; sy += 4) {
    ctx.fillRect(x + 2, y + sy, 8, 1.5);
  }
}

/**
 * Subtle pressed trapezoidal steel corrugation profile painted across both base coat
 * and graphics so lettering reads as paint conforming to pressed sheet steel.
 */
function drawCorrugations(ctx: CanvasRenderingContext2D): void {
  const startX = POST_W;
  const endX = ATLAS_W - POST_W;
  const span = endX - startX;
  const ribCount = 42;
  const period = span / ribCount;

  for (let i = 0; i < ribCount; i++) {
    const x0 = startX + i * period;
    const wSlopeL = period * 0.14;
    const wCrest = period * 0.36;
    const wSlopeR = period * 0.14;
    const wValley = period - wSlopeL - wCrest - wSlopeR;

    // Left angled flank catching faint top-left sky bounce.
    ctx.fillStyle = 'rgba(255, 252, 244, 0.055)';
    ctx.fillRect(x0, PANEL_Y0, wSlopeL, PANEL_H);

    // Raised flat crest.
    ctx.fillStyle = 'rgba(255, 252, 244, 0.024)';
    ctx.fillRect(x0 + wSlopeL, PANEL_Y0, wCrest, PANEL_H);

    // Hairline crease highlight at crest entry.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.fillRect(x0 + wSlopeL, PANEL_Y0, 1, PANEL_H);

    // Right angled flank gently shaded.
    ctx.fillStyle = 'rgba(14, 18, 22, 0.078)';
    ctx.fillRect(x0 + wSlopeL + wCrest, PANEL_Y0, wSlopeR, PANEL_H);

    // Recessed valley flat.
    ctx.fillStyle = 'rgba(14, 18, 22, 0.032)';
    ctx.fillRect(x0 + wSlopeL + wCrest + wSlopeR, PANEL_Y0, wValley, PANEL_H);

    // Hairline crease shadow at valley entry.
    ctx.fillStyle = 'rgba(10, 12, 16, 0.055)';
    ctx.fillRect(x0 + wSlopeL + wCrest + wSlopeR, PANEL_Y0, 1, PANEL_H);
  }
}

/**
 * Draw top header rail, bottom sill rail, end corner posts, corner castings, and forklift pockets.
 */
function drawFrameAndHardware(
  ctx: CanvasRenderingContext2D,
  spec: RowSpec,
  rng: Rng,
): void {
  // Top header rail.
  ctx.fillStyle = shadeHex(spec.base, -12, 1);
  ctx.fillRect(0, 0, ATLAS_W, RAIL_TOP_H);
  ctx.fillStyle = 'rgba(255, 252, 244, 0.14)';
  ctx.fillRect(0, 1, ATLAS_W, 1.5);
  ctx.fillStyle = 'rgba(12, 14, 16, 0.28)';
  ctx.fillRect(0, RAIL_TOP_H - 2, ATLAS_W, 2);

  // Subtle shadow directly under header lip.
  const topLip = ctx.createLinearGradient(0, RAIL_TOP_H, 0, RAIL_TOP_H + 10);
  topLip.addColorStop(0, 'rgba(14, 16, 18, 0.20)');
  topLip.addColorStop(1, 'rgba(14, 16, 18, 0)');
  ctx.fillStyle = topLip;
  ctx.fillRect(POST_W, RAIL_TOP_H, ATLAS_W - POST_W * 2, 10);

  // Bottom sill rail.
  ctx.fillStyle = shadeHex(spec.base, -18, 1);
  ctx.fillRect(0, PANEL_Y1, ATLAS_W, RAIL_BOT_H);
  ctx.fillStyle = 'rgba(255, 250, 240, 0.12)';
  ctx.fillRect(0, PANEL_Y1, ATLAS_W, 1.5);
  ctx.fillStyle = 'rgba(10, 12, 14, 0.34)';
  ctx.fillRect(0, ROW_H - 3, ATLAS_W, 3);

  // Forklift pockets along bottom rail (standard wide spacing).
  const pocketW = 36;
  const pocketH = 10;
  const pocketY = PANEL_Y1 + 5;
  for (const px of [340, 648]) {
    ctx.fillStyle = 'rgba(12, 14, 16, 0.56)';
    ctx.fillRect(px, pocketY, pocketW, pocketH);
    ctx.strokeStyle = 'rgba(220, 215, 205, 0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px, pocketY, pocketW, pocketH);

    // Tiny triangular lift chevron above pocket.
    const tx = px + pocketW * 0.5;
    ctx.fillStyle = spec.mutedInk;
    ctx.beginPath();
    ctx.moveTo(tx, PANEL_Y1 - 2);
    ctx.lineTo(tx - 4, PANEL_Y1 + 3);
    ctx.lineTo(tx + 4, PANEL_Y1 + 3);
    ctx.closePath();
    ctx.fill();
  }

  // Left and right corner posts.
  for (const side of [0, 1]) {
    const px = side === 0 ? 0 : ATLAS_W - POST_W;
    ctx.fillStyle = shadeHex(spec.base, -10, 1);
    ctx.fillRect(px, RAIL_TOP_H, POST_W, PANEL_H);

    // Vertical inner bevel separating post from corrugated field.
    const seamX = side === 0 ? POST_W - 2 : px;
    ctx.fillStyle = 'rgba(14, 16, 18, 0.30)';
    ctx.fillRect(seamX, RAIL_TOP_H, 2, PANEL_H);
    const hlX = side === 0 ? 2 : ATLAS_W - 3;
    ctx.fillStyle = 'rgba(255, 252, 244, 0.13)';
    ctx.fillRect(hlX, RAIL_TOP_H, 1.5, PANEL_H);

    // Small weld ticks along post seam.
    ctx.fillStyle = 'rgba(20, 18, 16, 0.25)';
    for (let wy = RAIL_TOP_H + 10; wy < PANEL_Y1 - 6; wy += 22) {
      if (rng() > 0.2) ctx.fillRect(seamX - 1, wy, 4, 2);
    }
  }

  // Four corner castings (bare weathered dark steel squares at extreme corners).
  const castW = 22;
  const castH = 18;
  const corners: readonly [number, number][] = [
    [0, 0],
    [ATLAS_W - castW, 0],
    [0, ROW_H - castH],
    [ATLAS_W - castW, ROW_H - castH],
  ];
  for (const [cx, cy] of corners) {
    ctx.fillStyle = '#484b4e';
    ctx.fillRect(cx, cy, castW, castH);
    ctx.strokeStyle = 'rgba(20, 22, 24, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx + 0.5, cy + 0.5, castW - 1, castH - 1);
    ctx.fillStyle = 'rgba(15, 17, 19, 0.72)';
    ctx.beginPath();
    ctx.ellipse(cx + castW * 0.5, cy + castH * 0.5, 4.5, 3, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Deterministic weathering: rain/salt streaks, fine rust drips, road grime, scuffs, and chips.
 * Uses only lightweight Canvas2D fills/gradients (no pixel readback).
 */
function applyWeathering(
  ctx: CanvasRenderingContext2D,
  spec: RowSpec,
  rng: Rng,
): void {
  const w = spec.weather;

  // Soft road-spray grime rising from the bottom sill rail.
  const grime = ctx.createLinearGradient(0, PANEL_Y1 - 76, 0, ROW_H);
  grime.addColorStop(0, 'rgba(38, 34, 28, 0)');
  grime.addColorStop(0.65, rgba(46, 40, 32, 0.14 * w));
  grime.addColorStop(1, rgba(32, 28, 22, 0.28 * w));
  ctx.fillStyle = grime;
  ctx.fillRect(0, PANEL_Y1 - 76, ATLAS_W, 76 + RAIL_BOT_H);

  // Faint upper rain-wash band from top rail.
  const wash = ctx.createLinearGradient(0, 0, 0, PANEL_Y0 + 38);
  wash.addColorStop(0, rgba(30, 26, 22, 0.18 * w));
  wash.addColorStop(1, 'rgba(30, 26, 22, 0)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, ATLAS_W, PANEL_Y0 + 38);

  // Cool vertical rain/grime streaks dripping from top rail.
  const rainCount = Math.round(42 * w);
  for (let i = 0; i < rainCount; i++) {
    const sx = POST_W + rng() * (ATLAS_W - POST_W * 2);
    const len = 26 + rng() * 145;
    const sw = 1 + rng() * 3.2;
    const alpha = (0.04 + rng() * 0.08) * w;
    const rg = ctx.createLinearGradient(sx, PANEL_Y0, sx, PANEL_Y0 + len);
    rg.addColorStop(0, rgba(34, 32, 28, alpha));
    rg.addColorStop(1, 'rgba(34, 32, 28, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(sx, PANEL_Y0, sw, len);
  }

  // Fine rust streaks weeping downward from header seam, corner seams, and occasional spots.
  const rustPalette: readonly [number, number, number][] = [
    [122, 56, 30],
    [146, 72, 34],
    [98, 44, 24],
    [164, 88, 38],
  ];
  const streakCount = Math.round(36 * w);
  for (let i = 0; i < streakCount; i++) {
    const fromTop = rng() < 0.72;
    const sx = POST_W + rng() * (ATLAS_W - POST_W * 2);
    const sy = fromTop ? PANEL_Y0 - 1 : PANEL_Y0 + rng() * (PANEL_H * 0.75);
    const len = fromTop ? 14 + rng() * 78 : 10 + rng() * 48;
    const sw = 0.8 + rng() * 2.0;
    const [r, g, b] = rustPalette[(rng() * rustPalette.length) | 0];
    const alpha = (0.14 + rng() * 0.28) * w;

    const rg = ctx.createLinearGradient(sx, sy, sx, sy + len);
    rg.addColorStop(0, rgba(r, g, b, alpha));
    rg.addColorStop(0.55, rgba(r, g, b, alpha * 0.45));
    rg.addColorStop(1, rgba(r, g, b, 0));
    ctx.fillStyle = rg;
    ctx.fillRect(sx, sy, sw, len);

    if (!fromTop && rng() < 0.55) {
      // Small rusted chip origin dot.
      ctx.fillStyle = rgba(r * 0.75, g * 0.7, b * 0.65, 0.55 * w);
      ctx.fillRect(sx - 0.5, sy - 0.5, sw + 1.5, 2);
    }
  }

  // Horizontal spreader/handling scrape marks at lower-mid height.
  const scrapeCount = Math.round(18 * w);
  for (let i = 0; i < scrapeCount; i++) {
    const sx = POST_W + rng() * (ATLAS_W - POST_W * 2 - 40);
    const sy = PANEL_Y0 + PANEL_H * (0.42 + rng() * 0.52);
    const len = 10 + rng() * 42;
    const isPrimer = rng() < 0.45;
    ctx.fillStyle = isPrimer
      ? rgba(162, 158, 148, (0.16 + rng() * 0.18) * w)
      : rgba(92, 48, 28, (0.18 + rng() * 0.22) * w);
    ctx.fillRect(sx, sy, len, 1 + (rng() < 0.3 ? 1 : 0));
  }

  // Small scattered paint chips along rail edges & corner posts.
  const chipCount = Math.round(48 * w);
  for (let i = 0; i < chipCount; i++) {
    const edge = rng();
    const cx =
      edge < 0.15
        ? POST_W - 3 + rng() * 14
        : edge < 0.3
          ? ATLAS_W - POST_W - 11 + rng() * 14
          : POST_W + rng() * (ATLAS_W - POST_W * 2);
    const cy =
      edge < 0.3
        ? PANEL_Y0 + rng() * PANEL_H
        : rng() < 0.5
          ? PANEL_Y1 - 4 + rng() * 12
          : RAIL_TOP_H - 5 + rng() * 10;
    const cw = 1.2 + rng() * 3.8;
    const ch = 1.0 + rng() * 2.2;
    const [r, g, b] = rustPalette[(rng() * rustPalette.length) | 0];
    ctx.fillStyle = rng() < 0.35
      ? rgba(128, 124, 118, 0.36 * w)
      : rgba(r, g, b, 0.42 * w);
    ctx.fillRect(cx, cy, cw, ch);
  }

  // Sparse micro-speckling for salt & matte painted metal character.
  const speckCount = 120;
  for (let i = 0; i < speckCount; i++) {
    const sx = rng() * ATLAS_W;
    const sy = rng() * ROW_H;
    const bright = rng() > 0.55;
    ctx.fillStyle = bright
      ? rgba(245, 242, 232, 0.045 + rng() * 0.045)
      : rgba(24, 22, 20, 0.05 + rng() * 0.06);
    ctx.fillRect(sx, sy, 1.5, 1.5);
  }
}

function renderRow(
  ctx: CanvasRenderingContext2D,
  rowIndex: number,
  spec: RowSpec,
): void {
  const rng = makeRng(spec.seed);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, rowIndex * ROW_H, ATLAS_W, ROW_H);
  ctx.clip();
  ctx.translate(0, rowIndex * ROW_H);

  paintBaseVariation(ctx, spec, rng);
  drawLivery(ctx, spec);
  drawIdAndPanels(ctx, spec);
  drawCorrugations(ctx);
  drawFrameAndHardware(ctx, spec, rng);
  applyWeathering(ctx, spec, rng);

  ctx.restore();
}

/**
 * Generates the deterministic 1024x1280 shipping container side-wall texture atlas.
 *
 * Rows (top to bottom):
 *   0: #bc432b  KESTREL
 *   1: #255068  NORTHSTAR
 *   2: #24887b  SALT
 *   3: #dc8431  COIL
 *   4: #b4bdb5  MERIDIAN
 */
export function freightPaint(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('freightPaint: failed to acquire 2D canvas context');
  }

  for (let i = 0; i < ROW_COUNT; i++) {
    renderRow(ctx, i, ROWS[i]);
  }

  return canvas;
}
