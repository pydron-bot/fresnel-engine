/**
 * Real-Time 2D Canvas GPS Minimap / Radar (`MinimapRadar`) for Fresnel Engine:
 *  - Renders RoadGraph street grid, glowing A* GPS route line, traffic/police blips,
 *    objective beacon, and heading-up or north-up player chevron
 */
import type { RoadGraph } from '../ai/roadGraph';

export interface RadarBlip {
  x: number;
  z: number;
  color: string;
  radius?: number;
  pulse?: boolean;
  /** One character drawn on a disc of `color`, so a place is told by its letter and not by colour alone. */
  glyph?: string;
  /** `square` for places, `diamond` for things to find; a plain dot by default. */
  shape?: 'dot' | 'square' | 'diamond';
  /** Beyond the radar's reach it stays on the rim, showing the way. */
  clamp?: boolean;
}

/** The radar's colours; any left out keep the default look. */
export interface RadarTheme {
  ground: string;
  /** Lakes and rivers, when the radar is given any. */
  water: string;
  rings: string;
  road: string;
  /** Under each road, a little wider: its edge. */
  roadEdge: string;
  route: string;
  objective: string;
  player: string;
  /** What a glyph is drawn in, over its marker's own colour. */
  ink: string;
  glyphFont: string;
}

export const RADAR_THEME: Readonly<RadarTheme> = {
  ground: 'rgba(10, 15, 25, 0.86)',
  water: 'rgba(56, 132, 168, 0.5)',
  rings: 'rgba(127, 216, 255, 0.12)',
  road: 'rgba(148, 163, 184, 0.38)',
  roadEdge: 'transparent',
  route: '#38e8ff',
  objective: '#ffe066',
  player: '#ffffff',
  ink: '#0a0f19',
  glyphFont: 'system-ui, sans-serif',
};

export interface RadarRenderState {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  route?: readonly { x: number; z: number }[];
  blips?: readonly RadarBlip[];
  objective?: { x: number; z: number } | null;
  /** Optional police search-zone circle (world center + radius in meters). */
  searchCircle?: { x: number; z: number; radius: number } | null;
  simTime?: number;
}

/** Pure world-to-radar projection (heading-up by default so forward is always UP). */
export function projectToRadar(
  wx: number,
  wz: number,
  playerX: number,
  playerZ: number,
  playerYaw: number,
  worldRadius: number,
  pixelRadius: number,
  headingUp = true,
): { px: number; py: number } {
  const dx = wx - playerX;
  const dz = wz - playerZ;
  let rx = dx;
  let rz = dz;
  if (headingUp) {
    // Player forward vector is (sin(yaw), cos(yaw)) -> maps to canvas UP (0, -1).
    // Player right vector is (-cos(yaw), sin(yaw)) -> maps to canvas RIGHT (+1, 0).
    const sy = Math.sin(playerYaw);
    const cy = Math.cos(playerYaw);
    const fwd = dx * sy + dz * cy;
    const right = -dx * cy + dz * sy;
    rx = right;
    rz = -fwd;
  }
  const scale = pixelRadius / Math.max(1, worldRadius);
  return {
    px: pixelRadius + rx * scale,
    py: pixelRadius + rz * scale,
  };
}

export class MinimapRadar {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly size: number;
  worldRadius: number;
  headingUp: boolean;
  readonly theme: RadarTheme;
  private readonly water: readonly (readonly (readonly number[])[])[];

  // Offscreen static road network cache (eliminates 545-road Canvas2D stroke + 1,250 allocs/frame!)
  private roadCache: HTMLCanvasElement | null = null;
  private cacheMinX = 0;
  private cacheMinZ = 0;
  private cacheSpan = 1;
  private cachePxSize = 512;

  constructor(
    private readonly graph: RoadGraph,
    opts: {
      size?: number;
      worldRadius?: number;
      headingUp?: boolean;
      /** Canvas pixels per CSS pixel (default 1): a phone's screen shows the letters sharp at 2. */
      pixelRatio?: number;
      theme?: Partial<RadarTheme>;
      /** Drop the built-in border, corner radius and shadow: the page's own CSS frames the canvas. */
      frameless?: boolean;
      /** Outlines of lakes and rivers, as [x, z] corners, drawn under the roads. */
      water?: readonly (readonly (readonly number[])[])[];
    } = {},
  ) {
    this.size = opts.size ?? 164;
    this.worldRadius = opts.worldRadius ?? 110;
    this.headingUp = opts.headingUp ?? true;
    this.theme = { ...RADAR_THEME, ...opts.theme };
    this.water = opts.water ?? [];

    this.canvas = document.createElement('canvas');
    const ratio = opts.pixelRatio ?? 1;
    this.canvas.width = Math.round(this.size * ratio);
    this.canvas.height = Math.round(this.size * ratio);
    this.canvas.style.cssText = opts.frameless
      ? `width:${this.size}px;height:${this.size}px;display:block;`
      : `width:${this.size}px;height:${this.size}px;border-radius:16px;border:1px solid rgba(127,216,255,0.35);box-shadow:0 8px 28px rgba(0,0,0,0.48);display:block;`;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(ratio, ratio);
    this.bakeRoadCache();
  }

  /** Re-bake the offscreen static road cache (call if graph changes). */
  bakeRoadCache(): void {
    if (typeof document === 'undefined' || this.graph.nodes.length === 0) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < this.graph.nodes.length; i++) {
      const n = this.graph.nodes[i];
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.z < minZ) minZ = n.z;
      if (n.z > maxZ) maxZ = n.z;
    }
    const pad = 24;
    minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
    const span = Math.max(40, maxX - minX, maxZ - minZ);
    this.cacheMinX = minX;
    this.cacheMinZ = minZ;
    this.cacheSpan = span;

    const pxSize = Math.min(1024, Math.max(512, Math.round(span * 0.75)));
    this.cachePxSize = pxSize;
    const off = document.createElement('canvas');
    off.width = pxSize;
    off.height = pxSize;
    const octx = off.getContext('2d');
    if (!octx) return;

    const toPx = pxSize / span;
    if (this.water.length) {
      octx.fillStyle = this.theme.water;
      octx.beginPath();
      for (const shore of this.water) {
        shore.forEach(([x, z], i) => (i ? octx.lineTo((x - minX) * toPx, (z - minZ) * toPx) : octx.moveTo((x - minX) * toPx, (z - minZ) * toPx)));
        octx.closePath();
      }
      octx.fill();
    }
    const width = Math.max(2.2, 6.2 * toPx);
    octx.lineCap = 'round';
    octx.beginPath();
    for (let i = 0; i < this.graph.edges.length; i++) {
      const e = this.graph.edges[i];
      if (e.from > e.to) continue;
      const a = this.graph.nodes[e.from];
      const b = this.graph.nodes[e.to];
      octx.moveTo((a.x - minX) * toPx, (a.z - minZ) * toPx);
      octx.lineTo((b.x - minX) * toPx, (b.z - minZ) * toPx);
    }
    if (this.theme.roadEdge !== 'transparent') {
      octx.strokeStyle = this.theme.roadEdge;
      octx.lineWidth = width * 1.7;
      octx.stroke();
    }
    octx.strokeStyle = this.theme.road;
    octx.lineWidth = width;
    octx.stroke();
    this.roadCache = off;
  }

  render(state: RadarRenderState): void {
    const ctx = this.ctx;
    const half = this.size * 0.5;
    const scale = half / Math.max(1, this.worldRadius);
    const pX = state.playerX;
    const pZ = state.playerZ;
    const yaw = state.playerYaw;
    const sy = this.headingUp ? Math.sin(yaw) : 0;
    const cy = this.headingUp ? Math.cos(yaw) : 1;

    ctx.clearRect(0, 0, this.size, this.size);
    ctx.fillStyle = this.theme.ground;
    ctx.fillRect(0, 0, this.size, this.size);

    // Subtle range rings
    ctx.strokeStyle = this.theme.rings;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.38, 0, Math.PI * 2);
    ctx.moveTo(half + half * 0.72, half);
    ctx.arc(half, half, half * 0.72, 0, Math.PI * 2);
    ctx.stroke();

    // 1-drawImage offscreen cached road network (zero per-edge strokes & zero GC!)
    if (this.roadCache) {
      ctx.save();
      ctx.translate(half, half);
      if (this.headingUp) ctx.rotate(yaw + Math.PI);
      const drawW = this.cacheSpan * scale;
      const ox = (this.cacheMinX - pX) * scale;
      const oz = (this.cacheMinZ - pZ) * scale;
      ctx.drawImage(this.roadCache, ox, oz, drawW, drawW);
      ctx.restore();
    }

    // Optional police search area circle
    if (state.searchCircle) {
      const sc = state.searchCircle;
      const dx = sc.x - pX;
      const dz = sc.z - pZ;
      const sx = this.headingUp ? half + (-dx * cy + dz * sy) * scale : half + dx * scale;
      const sz = this.headingUp ? half + (-dx * sy - dz * cy) * scale : half + dz * scale;
      const sr = sc.radius * scale;
      ctx.save();
      ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(sx, sz, sr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Active A* GPS route polyline (hoisted trig, zero allocs)
    if (state.route && state.route.length > 1) {
      ctx.strokeStyle = this.theme.route;
      ctx.lineWidth = 3.4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < state.route.length; i++) {
        const pt = state.route[i];
        const dx = pt.x - pX;
        const dz = pt.z - pZ;
        const px = this.headingUp ? half + (-dx * cy + dz * sy) * scale : half + dx * scale;
        const py = this.headingUp ? half + (-dx * sy - dz * cy) * scale : half + dz * scale;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Traffic / police blips (skip off-radar blips cleanly!)
    if (state.blips) {
      const limit = half + 6;
      for (let i = 0; i < state.blips.length; i++) {
        const b = state.blips[i];
        const dx = b.x - pX;
        const dz = b.z - pZ;
        let px = this.headingUp ? half + (-dx * cy + dz * sy) * scale : half + dx * scale;
        let py = this.headingUp ? half + (-dx * sy - dz * cy) * scale : half + dz * scale;
        if (b.clamp) {
          const d = Math.hypot(px - half, py - half);
          const rim = half - (b.radius ?? 2.6) - 2;
          if (d > rim) {
            px = half + ((px - half) / d) * rim;
            py = half + ((py - half) / d) * rim;
          }
        }
        if (px < -6 || px > this.size + 6 || py < -6 || py > this.size + 6) continue;
        if (Math.abs(px - half) > limit && Math.abs(py - half) > limit) continue;
        const r = (b.radius ?? 2.6) * (b.pulse ? 1 + Math.sin((state.simTime ?? 0) * 8) * 0.18 : 1);
        ctx.fillStyle = b.color;
        ctx.beginPath();
        if (b.shape === 'square') ctx.rect(px - r, py - r, r * 2, r * 2);
        else if (b.shape === 'diamond') {
          ctx.moveTo(px, py - r * 1.25);
          ctx.lineTo(px + r * 1.25, py);
          ctx.lineTo(px, py + r * 1.25);
          ctx.lineTo(px - r * 1.25, py);
          ctx.closePath();
        } else ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
        if (b.glyph) {
          ctx.fillStyle = this.theme.ink;
          ctx.font = `800 ${(r * 1.7).toFixed(1)}px ${this.theme.glyphFont}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(b.glyph, px, py + r * 0.08);
        }
      }
    }

    // Objective / delivery beacon (clamped to radar edge if off-screen!)
    if (state.objective) {
      const dx = state.objective.x - pX;
      const dz = state.objective.z - pZ;
      const px = this.headingUp ? half + (-dx * cy + dz * sy) * scale : half + dx * scale;
      const py = this.headingUp ? half + (-dx * sy - dz * cy) * scale : half + dz * scale;
      const vx = px - half;
      const vy = py - half;
      const d = Math.hypot(vx, vy);
      const maxR = half - 10;
      const ox = d > maxR ? half + (vx / d) * maxR : px;
      const oy = d > maxR ? half + (vy / d) * maxR : py;
      const pulse = 5.5 + Math.sin((state.simTime ?? 0) * 6) * 1.8;
      ctx.strokeStyle = this.theme.objective;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ox, oy, pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = this.theme.objective;
      ctx.beginPath();
      ctx.arc(ox, oy, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player heading chevron at center
    ctx.save();
    ctx.translate(half, half);
    if (!this.headingUp) ctx.rotate(-yaw);
    ctx.fillStyle = this.theme.player;
    ctx.strokeStyle = this.theme.ink;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -7.5);
    ctx.lineTo(5.6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5.6, 6);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  dispose(): void {
    this.roadCache = null;
    this.canvas.remove();
  }
}
