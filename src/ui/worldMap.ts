/**
 * Interactive Full-City Overview & Fast-Travel Map Overlay (`WorldMapOverlay`) for Fresnel Engine:
 *  - Renders full 1024m+ district polygons, parks/plazas, road network, landmarks, collectibles & GPS route
 *  - Click anywhere on the map to set a GPS waypoint or fast-travel to the nearest road intersection
 */
import { onTap } from './tap';
import type { RoadGraph } from '../ai/roadGraph';
import type { MapAreaDef, MapSurfaceDef } from '../world/cityMap';

export interface WorldMapMarker {
  x: number;
  z: number;
  color: string;
  label?: string;
  radius?: number;
}

export interface WorldMapBounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export function worldToMapPixel(
  wx: number,
  wz: number,
  bounds: WorldMapBounds,
  size: number,
  pad = 22,
): { px: number; py: number } {
  const usable = Math.max(1, size - pad * 2);
  const ux = (wx - bounds.minX) / Math.max(1, bounds.maxX - bounds.minX);
  const uz = (wz - bounds.minZ) / Math.max(1, bounds.maxZ - bounds.minZ);
  return { px: pad + ux * usable, py: pad + uz * usable };
}

export function mapPixelToWorld(
  px: number,
  py: number,
  bounds: WorldMapBounds,
  size: number,
  pad = 22,
): { x: number; z: number } {
  const usable = Math.max(1, size - pad * 2);
  const ux = Math.max(0, Math.min(1, (px - pad) / usable));
  const uz = Math.max(0, Math.min(1, (py - pad) / usable));
  return {
    x: bounds.minX + ux * (bounds.maxX - bounds.minX),
    z: bounds.minZ + uz * (bounds.maxZ - bounds.minZ),
  };
}

export interface WorldMapRenderInput {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  route?: readonly { x: number; z: number }[];
  markers?: readonly WorldMapMarker[];
  objective?: { x: number; z: number } | null;
}

const AREA_FILLS: Record<string, string> = {
  downtown: 'rgba(56, 232, 255, 0.12)',
  oldtown: 'rgba(255, 170, 56, 0.12)',
  arts: 'rgba(255, 79, 216, 0.13)',
  industrial: 'rgba(148, 163, 184, 0.12)',
  residential: 'rgba(62, 240, 160, 0.11)',
};

export class WorldMapOverlay {
  readonly root: HTMLDivElement;
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly size = 560;
  private _open = false;
  private teleportMode = true;

  constructor(
    private readonly graph: RoadGraph,
    private readonly bounds: WorldMapBounds,
    private readonly areas: readonly MapAreaDef[],
    private readonly surfaces: readonly MapSurfaceDef[],
    private readonly onPick: (x: number, z: number, teleport: boolean) => void,
  ) {
    this.root = document.createElement('div');
    this.root.style.cssText =
      'position:fixed;inset:0;z-index:28;background:rgba(5,9,18,0.86);backdrop-filter:blur(10px);display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:16px;';

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:center;color:#eef4fc;font-size:13px;';
    const title = document.createElement('strong');
    title.textContent = 'CURBSIDE CITY · 1:1 WORLD MAP';
    title.style.color = '#38e8ff';
    title.style.letterSpacing = '1px';

    const modeBtn = document.createElement('button');
    modeBtn.type = 'button';
    modeBtn.textContent = 'Click Action: Fast Travel';
    modeBtn.style.cssText = 'background:#1d6fe2;color:#fff;border:1px solid #6ab5ff;border-radius:8px;padding:5px 10px;font-size:11.5px;cursor:pointer;';
    onTap(modeBtn, () => {
      this.teleportMode = !this.teleportMode;
      modeBtn.textContent = this.teleportMode ? 'Click Action: Fast Travel' : 'Click Action: Set GPS Waypoint';
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '✕ Close (M)';
    closeBtn.style.cssText = 'background:rgba(255,255,255,0.12);color:#eef4fc;border:1px solid rgba(255,255,255,0.2);border-radius:8px;padding:5px 10px;font-size:11.5px;cursor:pointer;';
    onTap(closeBtn, () => this.setOpen(false));
    header.append(title, modeBtn, closeBtn);

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size;
    this.canvas.height = this.size;
    this.canvas.style.cssText =
      'width:min(82vw, 76vh, 560px);height:min(82vw, 76vh, 560px);border-radius:14px;border:1px solid rgba(56,232,255,0.4);background:#090f1c;cursor:crosshair;box-shadow:0 16px 48px rgba(0,0,0,0.65);';
    this.ctx = this.canvas.getContext('2d')!;

    onTap(this.canvas, (event) => {
      const e = event as MouseEvent;
      const rect = this.canvas.getBoundingClientRect();
      const px = ((e.clientX - rect.left) / rect.width) * this.size;
      const py = ((e.clientY - rect.top) / rect.height) * this.size;
      const w = mapPixelToWorld(px, py, this.bounds, this.size);
      const nearest = this.graph.nearestNode(w.x, w.z);
      this.onPick(nearest ? nearest.x : w.x, nearest ? nearest.z : w.z, this.teleportMode);
      this.setOpen(false);
    });

    const legend = document.createElement('div');
    legend.style.cssText = 'font-size:11px;color:#a8bad0;display:flex;gap:12px;flex-wrap:wrap;justify-content:center;';
    legend.innerHTML =
      '<span style="color:#3ef0a0">● Pay \'n\' Spray</span><span style="color:#3b82f6">● Police</span><span style="color:#ef4444">● Fire</span><span style="color:#e2e8f0">● Hospital</span><span style="color:#38e8ff">● Payphone</span><span style="color:#ffd166">● Hidden Package</span><span style="color:#ff4fd8">● Objective</span>';

    this.root.append(header, this.canvas, legend);
    document.body.appendChild(this.root);
  }

  get open(): boolean {
    return this._open;
  }

  setOpen(on: boolean): void {
    this._open = on;
    this.root.style.display = on ? 'flex' : 'none';
  }

  toggle(): boolean {
    this.setOpen(!this._open);
    return this._open;
  }

  private staticCanvas: HTMLCanvasElement | null = null;

  private ensureStaticLayer(): void {
    if (this.staticCanvas || typeof document === 'undefined') return;
    const S = this.size;
    const off = document.createElement('canvas');
    off.width = S;
    off.height = S;
    const ctx = off.getContext('2d');
    if (!ctx) return;
    const toPx = (x: number, z: number) => worldToMapPixel(x, z, this.bounds, S);

    ctx.fillStyle = '#090f1c';
    ctx.fillRect(0, 0, S, S);

    // 1. Named District Polygons
    const areaLabels: { name: string; px: number; py: number }[] = [];
    for (const a of this.areas) {
      if (a.poly.length < 3) continue;
      ctx.fillStyle = AREA_FILLS[a.style] ?? 'rgba(148,163,184,0.1)';
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      let minAx = Infinity, maxAx = -Infinity, minAz = Infinity, maxAz = -Infinity;
      a.poly.forEach(([x, z], i) => {
        if (x < minAx) minAx = x;
        if (x > maxAx) maxAx = x;
        if (z < minAz) minAz = z;
        if (z > maxAz) maxAz = z;
        const p = toPx(x, z);
        if (i === 0) ctx.moveTo(p.px, p.py);
        else ctx.lineTo(p.px, p.py);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      const c = toPx((minAx + maxAx) * 0.5, (minAz + maxAz) * 0.5);
      areaLabels.push({ name: a.name, px: c.px, py: c.py });
    }

    // 2. Parks & Plazas
    for (const s of this.surfaces) {
      if (s.kind !== 'park' && s.kind !== 'plaza') continue;
      ctx.fillStyle = s.kind === 'park' ? 'rgba(59, 130, 74, 0.55)' : 'rgba(148, 163, 184, 0.35)';
      ctx.beginPath();
      s.poly.forEach(([x, z], i) => {
        const p = toPx(x, z);
        if (i === 0) ctx.moveTo(p.px, p.py);
        else ctx.lineTo(p.px, p.py);
      });
      ctx.closePath();
      ctx.fill();
    }

    // 3. Full Road Street Lattice
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (const e of [...this.graph.edges, ...this.graph.shut]) {
      if (e.from > e.to) continue;
      const a = toPx(this.graph.nodes[e.from].x, this.graph.nodes[e.from].z);
      const b = toPx(this.graph.nodes[e.to].x, this.graph.nodes[e.to].z);
      ctx.moveTo(a.px, a.py);
      ctx.lineTo(b.px, b.py);
    }
    ctx.stroke();

    // 3b. District Labels
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const lbl of areaLabels) {
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(9, 15, 28, 0.85)';
      ctx.strokeText(lbl.name, lbl.px, lbl.py);
      ctx.fillStyle = 'rgba(226, 238, 255, 0.78)';
      ctx.fillText(lbl.name, lbl.px, lbl.py);
    }
    this.staticCanvas = off;
  }

  render(inp: WorldMapRenderInput): void {
    if (!this._open) return;
    this.ensureStaticLayer();
    const ctx = this.ctx;
    const S = this.size;
    const toPx = (x: number, z: number) => worldToMapPixel(x, z, this.bounds, S);

    if (this.staticCanvas) {
      ctx.drawImage(this.staticCanvas, 0, 0);
    } else {
      ctx.fillStyle = '#090f1c';
      ctx.fillRect(0, 0, S, S);
    }

    // 4. Active A* GPS Route
    if (inp.route && inp.route.length > 1) {
      ctx.strokeStyle = '#38e8ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      inp.route.forEach((pt, i) => {
        const p = toPx(pt.x, pt.z);
        if (i === 0) ctx.moveTo(p.px, p.py);
        else ctx.lineTo(p.px, p.py);
      });
      ctx.stroke();
    }

    // 5. Landmarks, Packages, Payphones & Objective
    if (inp.markers) {
      for (const m of inp.markers) {
        const p = toPx(m.x, m.z);
        ctx.fillStyle = m.color;
        ctx.beginPath();
        ctx.arc(p.px, p.py, m.radius ?? 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (inp.objective) {
      const o = toPx(inp.objective.x, inp.objective.z);
      ctx.strokeStyle = '#ff4fd8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(o.px, o.py, 7.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 6. Player Arrow
    const pl = toPx(inp.playerX, inp.playerZ);
    ctx.save();
    ctx.translate(pl.px, pl.py);
    ctx.rotate(-inp.playerYaw + Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5, 5.5);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  dispose(): void {
    this.root.remove();
  }
}
