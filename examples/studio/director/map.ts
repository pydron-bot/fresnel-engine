import { mapExtent, type MapFile } from '../../curbside-city/workshop/mapFile';
import type { DirectorMission } from '../../../src/experimental/director';
export class RouteMap {
  scale = 1;
  x = 0;
  z = 0;
  zoom = 1;
  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly map: MapFile,
  ) {}
  point(e: MouseEvent) {
    return {
      x: Math.round(this.x + (e.offsetX - this.canvas.clientWidth / 2) / this.scale),
      z: Math.round(this.z + (e.offsetY - this.canvas.clientHeight / 2) / this.scale),
    };
  }
  draw(m: DirectorMission, index: number) {
    const c = this.canvas,
      ctx = c.getContext('2d')!,
      w = c.clientWidth,
      h = c.clientHeight,
      dpr = Math.min(devicePixelRatio, 2);
    if (!w || !h) return;
    c.width = w * dpr;
    c.height = h * dpr;
    const b = mapExtent(this.map),
      focus = this.zoom === 1 ? { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 } : m.goals[index];
    this.x = focus.x;
    this.z = focus.z;
    const s = (this.scale = Math.min(w / (b.maxX - b.minX || 1), h / (b.maxZ - b.minZ || 1)) * 0.84 * this.zoom);
    ctx.scale(dpr, dpr);
    ctx.translate(w / 2, h / 2);
    ctx.scale(s, s);
    ctx.translate(-this.x, -this.z);
    for (const surface of this.map.surfaces) {
      ctx.fillStyle = surface.kind === 'water' ? '#11324e' : surface.kind === 'woods' ? '#1d4145' : '#213645';
      ctx.beginPath();
      for (const p of surface.poly) ctx.lineTo(...p);
      ctx.fill();
    }
    ctx.fillStyle = '#445463';
    for (const l of this.map.lots) {
      ctx.save();
      ctx.translate(l.x, l.z);
      ctx.rotate(-l.rot);
      ctx.fillRect(-l.w / 2, -l.d / 2, l.w, l.d);
      ctx.restore();
    }
    const nodes = new Map(this.map.roads.nodes.map((n) => [n.id, n]));
    ctx.lineCap = 'round';
    for (const edge of this.map.roads.edges) {
      const a = nodes.get(edge.a)!,
        b = nodes.get(edge.b)!;
      ctx.beginPath();
      ctx.moveTo(a.x, a.z);
      for (const p of edge.via ?? []) ctx.lineTo(...p);
      ctx.lineTo(b.x, b.z);
      ctx.strokeStyle = '#617584';
      ctx.lineWidth = Math.max(1 / s, edge.width);
      ctx.stroke();
      ctx.strokeStyle = '#92a4ab';
      ctx.lineWidth = 0.8 / s;
      ctx.stroke();
    }
    const start = this.map.places.spawn;
    ctx.strokeStyle = '#ffc276';
    ctx.lineWidth = 2 / s;
    ctx.setLineDash([5 / s, 5 / s]);
    ctx.beginPath();
    ctx.moveTo(start.x, start.z);
    for (const p of m.goals) ctx.lineTo(p.x, p.z);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold ' + 12 / s + 'px system-ui';
    [start, ...m.goals].forEach((p, i) => {
      const selected = i === index + 1;
      if (selected) {
        ctx.fillStyle = '#ffc27655';
        ctx.beginPath();
        ctx.arc(p.x, p.z, m.goals[index].radius, 0, 7);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = i === 0 ? '#7ef2dc' : selected ? '#ffc276' : '#dfebf8';
      ctx.beginPath();
      ctx.arc(p.x, p.z, (selected ? 15 : 11) / s, 0, 7);
      ctx.fill();
      ctx.fillStyle = '#0f202c';
      ctx.fillText(i ? String(i) : 'S', p.x, p.z);
    });
  }
}
