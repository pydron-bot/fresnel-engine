/**
 * `src/ui/mapProjection.ts` — Pure 1:1 full-map pan/zoom/clamp math (`fullMapModel.ts` + `mapView.ts`)
 * and circular radar blip projection + legend. Zero DOM / Three.js dependencies.
 */

export interface MapBounds2D {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface MapView2D {
  cx: number;
  cz: number;
  scale: number;
  width: number;
  height: number;
}

export interface MapScaleLimits {
  readonly min: number;
  readonly max: number;
}

export const FULL_MAP_SCALE_MAX = 6;
export const OPEN_SPAN = 380;
export const OPEN_SCALE_MIN = 1;
const FIT_PAD = 0.92;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function mapToScreen(v: MapView2D, x: number, z: number): { sx: number; sy: number } {
  return {
    sx: v.width / 2 + (x - v.cx) * v.scale,
    sy: v.height / 2 + (z - v.cz) * v.scale,
  };
}

export function mapToWorld(v: MapView2D, sx: number, sy: number): { x: number; z: number } {
  return {
    x: v.cx + (sx - v.width / 2) / v.scale,
    z: v.cz + (sy - v.height / 2) / v.scale,
  };
}

export function mapScaleLimits(width: number, height: number, bounds: MapBounds2D): MapScaleLimits {
  const w = Math.max(1, bounds.maxX - bounds.minX);
  const h = Math.max(1, bounds.maxZ - bounds.minZ);
  const fit = Math.min(width / w, height / h) * FIT_PAD;
  return { min: Math.min(fit, FULL_MAP_SCALE_MAX), max: FULL_MAP_SCALE_MAX };
}

export function mapClampView(v: MapView2D, bounds: MapBounds2D): MapView2D {
  v.cx = (bounds.maxX - bounds.minX) * v.scale <= v.width ? (bounds.minX + bounds.maxX) / 2 : clamp(v.cx, bounds.minX, bounds.maxX);
  v.cz = (bounds.maxZ - bounds.minZ) * v.scale <= v.height ? (bounds.minZ + bounds.maxZ) / 2 : clamp(v.cz, bounds.minZ, bounds.maxZ);
  return v;
}

export function mapOpenView(width: number, height: number, bounds: MapBounds2D, x: number, z: number): MapView2D {
  const lim = mapScaleLimits(width, height, bounds);
  const v: MapView2D = {
    cx: x,
    cz: z,
    scale: clamp(Math.max(OPEN_SCALE_MIN, Math.min(width, height) / OPEN_SPAN), lim.min, lim.max),
    width,
    height,
  };
  return mapClampView(v, bounds);
}

export function mapZoomView(v: MapView2D, sx: number, sy: number, factor: number, bounds: MapBounds2D): MapView2D {
  const lim = mapScaleLimits(v.width, v.height, bounds);
  const before = mapToWorld(v, sx, sy);
  v.scale = clamp(v.scale * factor, lim.min, lim.max);
  const after = mapToWorld(v, sx, sy);
  v.cx += before.x - after.x;
  v.cz += before.z - after.z;
  return mapClampView(v, bounds);
}

export function mapPanView(v: MapView2D, dx: number, dy: number, bounds: MapBounds2D): MapView2D {
  v.cx -= dx / v.scale;
  v.cz -= dy / v.scale;
  return mapClampView(v, bounds);
}

export function mapZoomStep(v: MapView2D, bounds: MapBounds2D): MapView2D {
  const lim = mapScaleLimits(v.width, v.height, bounds);
  if (v.scale >= lim.max * 0.99) {
    v.scale = lim.min;
    v.cx = (bounds.minX + bounds.maxX) / 2;
    v.cz = (bounds.minZ + bounds.maxZ) / 2;
    return v;
  }
  return mapZoomView(v, v.width / 2, v.height / 2, 2, bounds);
}

export interface RadarBlipProjection {
  readonly x: number;
  readonly y: number;
  readonly clamped: boolean;
  readonly distance: number;
}

/**
 * Project a world blip `(blipX, blipZ)` onto a circular radar centred at `(0, 0)` with pixel radius
 * `radiusPx` and world range `rangeMeters`. When `rotateWithHeading` is true, rotates so forward is `-Y`.
 */
export function projectRadarBlip(
  playerX: number,
  playerZ: number,
  headingRad: number,
  blipX: number,
  blipZ: number,
  rangeMeters: number,
  radiusPx: number,
  rotateWithHeading = false,
): RadarBlipProjection {
  const dx = blipX - playerX;
  const dz = blipZ - playerZ;
  const distance = Math.hypot(dx, dz);
  let rx = dx;
  let ry = dz;
  if (rotateWithHeading) {
    const c = Math.cos(headingRad);
    const s = Math.sin(headingRad);
    rx = dx * c - dz * s;
    ry = dx * s + dz * c;
  }
  const scale = radiusPx / Math.max(1e-6, rangeMeters);
  let px = rx * scale;
  let py = ry * scale;
  const len = Math.hypot(px, py);
  const clamped = len > radiusPx;
  if (clamped && len > 1e-6) {
    px = (px / len) * radiusPx;
    py = (py / len) * radiusPx;
  }
  return { x: px, y: py, clamped, distance };
}

export interface RadarLegendEntry {
  readonly glyph: string;
  readonly color: string;
  readonly label: string;
}

export const RADAR_LEGEND: readonly RadarLegendEntry[] = [
  { glyph: 'M', color: '#facc15', label: 'Story phone (day)' },
  { glyph: '☾', color: '#c084fc', label: 'Night Shift phone' },
  { glyph: 'H', color: '#4ade80', label: 'Safehouse / Shop' },
  { glyph: 'S', color: '#38bdf8', label: "Pay 'n' Spray" },
  { glyph: '!', color: '#f97316', label: 'Frenzy / Scanner call' },
  { glyph: '●', color: '#ef4444', label: 'Police / Hostile' },
];
