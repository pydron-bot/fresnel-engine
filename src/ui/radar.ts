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
}

export interface RadarRenderState {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  route?: readonly { x: number; z: number }[];
  blips?: readonly RadarBlip[];
  objective?: { x: number; z: number } | null;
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

  constructor(
    private readonly graph: RoadGraph,
    opts: { size?: number; worldRadius?: number; headingUp?: boolean } = {},
  ) {
    this.size = opts.size ?? 164;
    this.worldRadius = opts.worldRadius ?? 110;
    this.headingUp = opts.headingUp ?? true;

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size;
    this.canvas.height = this.size;
    this.canvas.style.cssText = `width:${this.size}px;height:${this.size}px;border-radius:16px;border:1px solid rgba(127,216,255,0.35);box-shadow:0 8px 28px rgba(0,0,0,0.48);display:block;`;
    this.ctx = this.canvas.getContext('2d')!;
  }

  render(state: RadarRenderState): void {
    const ctx = this.ctx;
    const half = this.size * 0.5;
    const proj = (x: number, z: number) =>
      projectToRadar(x, z, state.playerX, state.playerZ, state.playerYaw, this.worldRadius, half, this.headingUp);

    ctx.clearRect(0, 0, this.size, this.size);
    ctx.fillStyle = 'rgba(10, 15, 25, 0.86)';
    ctx.fillRect(0, 0, this.size, this.size);

    // Subtle range rings
    ctx.strokeStyle = 'rgba(127, 216, 255, 0.12)';
    ctx.lineWidth = 1;
    for (const f of [0.38, 0.72]) {
      ctx.beginPath();
      ctx.arc(half, half, half * f, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Road network
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const e of this.graph.edges) {
      if (e.from > e.to) continue; // draw bidirectional streets once
      const a = this.graph.nodes[e.from];
      const b = this.graph.nodes[e.to];
      const pa = proj(a.x, a.z);
      const pb = proj(b.x, b.z);
      ctx.moveTo(pa.px, pa.py);
      ctx.lineTo(pb.px, pb.py);
    }
    ctx.stroke();

    // Active A* GPS route polyline
    if (state.route && state.route.length > 1) {
      ctx.strokeStyle = '#38e8ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      state.route.forEach((pt, i) => {
        const p = proj(pt.x, pt.z);
        if (i === 0) ctx.moveTo(p.px, p.py);
        else ctx.lineTo(p.px, p.py);
      });
      ctx.stroke();
    }

    // Traffic / police blips
    if (state.blips) {
      for (const b of state.blips) {
        const p = proj(b.x, b.z);
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(p.px, p.py, b.radius ?? 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Objective / delivery beacon (clamped to radar edge if off-screen!)
    if (state.objective) {
      const p = proj(state.objective.x, state.objective.z);
      const vx = p.px - half;
      const vy = p.py - half;
      const d = Math.hypot(vx, vy);
      const maxR = half - 10;
      const ox = d > maxR ? half + (vx / d) * maxR : p.px;
      const oy = d > maxR ? half + (vy / d) * maxR : p.py;
      const pulse = 5.5 + Math.sin((state.simTime ?? 0) * 6) * 1.8;
      ctx.strokeStyle = '#ff4fd8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ox, oy, pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ffe066';
      ctx.beginPath();
      ctx.arc(ox, oy, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player heading chevron at center
    ctx.save();
    ctx.translate(half, half);
    if (!this.headingUp) ctx.rotate(-state.playerYaw);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(4.8, 5.2);
    ctx.lineTo(0, 2.6);
    ctx.lineTo(-4.8, 5.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  dispose(): void {
    this.canvas.remove();
  }
}
