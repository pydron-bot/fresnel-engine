// Live Tactical Minimap / Radar (Phase 4): cached offscreen map footprint
// canvas + dynamic overlay for player cone, teammates/squad, spotted or firing
// enemies, objectives, vehicles, deployed Bastions, spawn beacons, and pings.

import type { GameMap } from '../sim/map.ts';
import { squadIndexOf } from '../sim/squad.ts';
import type { VehicleKind } from '../sim/vehicles.ts';
import type { Player, World } from '../sim/world.ts';

export interface MapBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cz: number;
  span: number;
}

export function computeMapBounds(map: GameMap): MapBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  if (map.terrain) {
    minX = map.terrain.x0;
    minZ = map.terrain.z0;
    maxX = map.terrain.x0 + (map.terrain.nx - 1) * map.terrain.cell;
    maxZ = map.terrain.z0 + (map.terrain.nz - 1) * map.terrain.cell;
  } else {
    for (const b of map.boxes) {
      if (b.kind === 'floor') continue;
      minX = Math.min(minX, b.min.x);
      maxX = Math.max(maxX, b.max.x);
      minZ = Math.min(minZ, b.min.z);
      maxZ = Math.max(maxZ, b.max.z);
    }
    if (!Number.isFinite(minX)) {
      minX = -40;
      maxX = 40;
      minZ = -40;
      maxZ = 40;
    }
  }
  const pad = Math.max(6, (maxX - minX) * 0.04);
  minX -= pad;
  maxX += pad;
  minZ -= pad;
  maxZ += pad;
  const span = Math.max(maxX - minX, maxZ - minZ, 24);
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    cx: (minX + maxX) * 0.5,
    cz: (minZ + maxZ) * 0.5,
    span,
  };
}

/** Bake static map architecture once per map id into an offscreen canvas. */
export function buildMapFootprint(map: GameMap, size = 256): { canvas: HTMLCanvasElement; bounds: MapBounds } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const bounds = computeMapBounds(map);
  const toX = (x: number) => ((x - bounds.cx) / bounds.span + 0.5) * size;
  const toY = (z: number) => ((z - bounds.cz) / bounds.span + 0.5) * size;
  const scale = size / bounds.span;

  ctx.fillStyle = '#090e14';
  ctx.fillRect(0, 0, size, size);

  // Subtle tactical grid lines.
  ctx.strokeStyle = 'rgba(110, 155, 195, 0.09)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 8; i++) {
    const p = (i / 8) * size;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Terrain elevation tint if present.
  if (map.terrain) {
    const t = map.terrain;
    const stepX = Math.max(1, Math.floor(t.nx / 64));
    const stepZ = Math.max(1, Math.floor(t.nz / 64));
    const cw = Math.max(2, Math.ceil(t.cell * stepX * scale) + 1);
    const ch = Math.max(2, Math.ceil(t.cell * stepZ * scale) + 1);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < t.h.length; i++) {
      const h = t.h[i];
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    const range = Math.max(1, hi - lo);
    for (let iz = 0; iz < t.nz; iz += stepZ) {
      for (let ix = 0; ix < t.nx; ix += stepX) {
        const h = t.h[iz * t.nx + ix];
        const k = (h - lo) / range;
        const v = Math.round(18 + k * 42);
        ctx.fillStyle = `rgb(${v}, ${v + 4}, ${v + 10})`;
        ctx.fillRect(toX(t.x0 + ix * t.cell), toY(t.z0 + iz * t.cell), cw, ch);
      }
    }
  }

  // Draw boxes bottom-to-top by role.
  for (const b of map.boxes) {
    if (b.kind === 'floor') continue;
    const x = toX(b.min.x);
    const y = toY(b.min.z);
    const w = Math.max(1.5, (b.max.x - b.min.x) * scale);
    const h = Math.max(1.5, (b.max.z - b.min.z) * scale);
    if (b.kind === 'deck' || b.kind === 'step' || b.kind === 'catwalk') {
      ctx.fillStyle = b.team === 0 ? 'rgba(65, 160, 235, 0.25)' : b.team === 1 ? 'rgba(240, 120, 62, 0.25)' : 'rgba(130, 150, 175, 0.22)';
    } else if (b.kind === 'wall' || b.kind === 'tower' || b.kind === 'pillar') {
      ctx.fillStyle = 'rgba(148, 166, 188, 0.34)';
    } else if (b.kind === 'rock') {
      ctx.fillStyle = 'rgba(120, 108, 96, 0.55)';
    } else {
      ctx.fillStyle = 'rgba(175, 188, 205, 0.22)';
    }
    ctx.fillRect(x, y, w, h);
  }

  return { canvas, bounds };
}

export function drawVehicleGlyph(ctx: CanvasRenderingContext2D, kind: VehicleKind, x: number, y: number, yaw: number, color: string, scale = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-yaw);
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(8, 12, 18, 0.9)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  if (kind === 'kestrel') {
    ctx.moveTo(0, -6.5 * scale);
    ctx.lineTo(6.2 * scale, 2.5 * scale);
    ctx.lineTo(1.8 * scale, 1.5 * scale);
    ctx.lineTo(0, 5.2 * scale);
    ctx.lineTo(-1.8 * scale, 1.5 * scale);
    ctx.lineTo(-6.2 * scale, 2.5 * scale);
    ctx.closePath();
  } else if (kind === 'tank') {
    ctx.rect(-4.2 * scale, -5.2 * scale, 8.4 * scale, 10.4 * scale);
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(-1.1 * scale, -8.2 * scale, 2.2 * scale, 6 * scale);
    ctx.restore();
    return;
  } else if (kind === 'apc') {
    ctx.rect(-3.6 * scale, -5.0 * scale, 7.2 * scale, 10.0 * scale);
  } else if (kind === 'hammer') {
    ctx.moveTo(0, -5.2 * scale);
    ctx.lineTo(3.8 * scale, 3.8 * scale);
    ctx.lineTo(0, 1.8 * scale);
    ctx.lineTo(-3.8 * scale, 3.8 * scale);
    ctx.closePath();
  } else {
    ctx.moveTo(0, -4.4 * scale);
    ctx.lineTo(2.7 * scale, 3.4 * scale);
    ctx.lineTo(-2.7 * scale, 3.4 * scale);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** The two sides on both maps, in the palette the player picked (`setTeamHex`). */
export const TEAM_HEX: [string, string] = ['#4fc8ff', '#ff7a42'];
export function setTeamHex(union: string, company: string): void {
  TEAM_HEX[0] = union;
  TEAM_HEX[1] = company;
}

export class Minimap {
  readonly root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private rotBtn: HTMLButtonElement;
  private hint: HTMLElement;
  private cachedMapId = '';
  private cachedBoxes = -1;
  private footprint: { canvas: HTMLCanvasElement; bounds: MapBounds } | null = null;
  rotating = true;
  /** The Bastion Radar Tag certificate: names your side's deployed Bastions. */
  tagBastions = false;
  private size = 160;
  private dpr = 1;

  constructor(parent: HTMLElement, onOpenTactical: () => void) {
    this.root = document.createElement('div');
    this.root.className = 'minimap hidden';
    this.canvas = document.createElement('canvas');
    this.canvas.title = 'Open Tactical Map';
    this.canvas.addEventListener('click', (e) => {
      e.stopPropagation();
      onOpenTactical();
    });
    this.rotBtn = document.createElement('button');
    this.rotBtn.className = 'mm-rot';
    this.rotBtn.type = 'button';
    this.rotBtn.textContent = 'ROT';
    this.rotBtn.title = 'Toggle Rotating / North-Up';
    this.rotBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.rotating = !this.rotating;
      this.rotBtn.textContent = this.rotating ? 'ROT' : 'N↑';
    });
    const hint = document.createElement('div');
    hint.className = 'mm-hint';
    hint.textContent = 'MAP';
    this.hint = hint;
    this.root.appendChild(this.canvas);
    this.root.appendChild(this.rotBtn);
    this.root.appendChild(hint);
    parent.appendChild(this.root);
    this.ctx = this.canvas.getContext('2d')!;
    this.resize(false);
  }

  resize(touch: boolean): void {
    const s = touch ? 122 : 164;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (s === this.size && dpr === this.dpr && this.canvas.width === s * dpr) return;
    this.size = s;
    this.dpr = dpr;
    this.canvas.width = s * dpr;
    this.canvas.height = s * dpr;
    this.canvas.style.width = `${s}px`;
    this.canvas.style.height = `${s}px`;
  }

  /** The key that opens the full map ('' on touch and a controller). */
  setKey(key: string): void {
    const text = key ? `${key} MAP` : 'MAP';
    if (this.hint.textContent !== text) this.hint.textContent = text;
  }

  show(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
  }

  update(world: World, me: Player | null, touch: boolean): void {
    this.resize(touch);
    const map = world.map;
    if (!this.footprint || this.cachedMapId !== map.id || this.cachedBoxes !== map.boxes.length) {
      this.cachedMapId = map.id;
      this.cachedBoxes = map.boxes.length;
      this.footprint = buildMapFootprint(map, 256);
    }
    const ctx = this.ctx;
    const S = this.size;
    const fp = this.footprint;
    const b = fp.bounds;
    const rangeM = map.terrain ? 115 : Math.min(72, b.span * 0.65);
    const pxPerM = S / (rangeM * 2);

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, S, S);

    // Clip to rounded tactical radar square.
    ctx.beginPath();
    ctx.rect(0, 0, S, S);
    ctx.clip();
    ctx.fillStyle = '#070b10';
    ctx.fillRect(0, 0, S, S);

    const cx = me ? me.pos.x : 0;
    const cz = me ? me.pos.z : 0;
    const yaw = me && this.rotating ? me.yaw : 0;
    const myTeam = me ? me.team : 0;
    const mySquad = me ? squadIndexOf(me) : -1;

    ctx.save();
    ctx.translate(S * 0.5, S * 0.5);
    if (this.rotating && me) ctx.rotate(yaw);

    // Draw cached footprint transformed around viewer.
    const drawW = b.span * pxPerM;
    const ox = (b.cx - b.span * 0.5 - cx) * pxPerM;
    const oz = (b.cz - b.span * 0.5 - cz) * pxPerM;
    ctx.globalAlpha = 0.92;
    ctx.drawImage(fp.canvas, ox, oz, drawW, drawW);
    ctx.globalAlpha = 1;

    const toPx = (wx: number, wz: number): [number, number] => [(wx - cx) * pxPerM, (wz - cz) * pxPerM];

    // Active Relay ring.
    if (world.relay) {
      const [rx, ry] = toPx(world.relay.x, world.relay.z);
      ctx.beginPath();
      ctx.arc(rx, ry, Math.max(6, 7 * pxPerM), 0, Math.PI * 2);
      const rCol = world.relay.owner === 0 ? TEAM_HEX[0] : world.relay.owner === 1 ? TEAM_HEX[1] : world.relay.owner === -2 ? '#c07aff' : '#ffcf6e';
      ctx.strokeStyle = rCol;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 207, 110, 0.14)';
      ctx.fill();
    }

    // Assault objective.
    if (world.assault) {
      const ob = world.assault.objective.box;
      const [ax, ay] = toPx((ob.min.x + ob.max.x) * 0.5, (ob.min.z + ob.max.z) * 0.5);
      ctx.strokeStyle = '#ffcf6e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ax, ay - 6);
      ctx.lineTo(ax + 6, ay);
      ctx.lineTo(ax, ay + 6);
      ctx.lineTo(ax - 6, ay);
      ctx.closePath();
      ctx.stroke();
    }

    // Spawn beacons.
    for (const bn of world.beacons) {
      if (bn.dead || bn.team !== myTeam) continue;
      const [bx, by] = toPx(bn.pos.x, bn.pos.z);
      ctx.strokeStyle = '#62f0ff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(bx, by, 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#62f0ff';
      ctx.fillRect(bx - 1.5, by - 1.5, 3, 3);
    }

    // Vehicles.
    for (const v of world.vehicles) {
      if (v.dead) continue;
      const [vx, vy] = toPx(v.pos.x, v.pos.z);
      const col = v.team === 0 ? TEAM_HEX[0] : v.team === 1 ? TEAM_HEX[1] : '#d4d8de';
      if (v.deployed && v.team === myTeam) {
        const pulse = 0.5 + 0.5 * Math.sin(world.time * 5);
        ctx.strokeStyle = `rgba(98, 240, 255, ${0.35 + pulse * 0.45})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(vx, vy, 9 + pulse * 3, 0, Math.PI * 2);
        ctx.stroke();
        if (this.tagBastions) {
          ctx.save();
          ctx.translate(vx, vy);
          if (this.rotating && me) ctx.rotate(-yaw);
          ctx.fillStyle = '#9ff5ff';
          ctx.font = 'bold 9px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('BASTION', 0, -14);
          ctx.restore();
        }
      }
      drawVehicleGlyph(ctx, v.kind, vx, vy, v.yaw, col, 0.85);
    }

    // Players (teammates + spotted/firing enemies).
    const spottedEnemies = new Set<number>();
    for (const pg of world.pings) {
      if (pg.team === myTeam && pg.kind === 'enemy' && pg.targetId >= 0) spottedEnemies.add(pg.targetId);
    }
    for (const q of world.players) {
      if (!q.alive || (me && q.id === me.id) || q.vehicle >= 0) continue;
      const ally = q.team === myTeam;
      const firing = world.time - q.lastFireT < 2.2;
      const spotted = spottedEnemies.has(q.id);
      if (!ally && (!firing && !spotted || world.cloakedTo(q, me ? me.pos : q.pos))) continue;
      const [qx, qy] = toPx(q.pos.x, q.pos.z);
      const squadMate = ally && squadIndexOf(q) === mySquad;
      ctx.beginPath();
      ctx.arc(qx, qy, squadMate ? 3.5 : 2.8, 0, Math.PI * 2);
      ctx.fillStyle = ally ? TEAM_HEX[myTeam] : '#ff4040';
      ctx.fill();
      if (squadMate) {
        ctx.strokeStyle = '#ffd666';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
    }

    // Tactical pings.
    for (const pg of world.pings) {
      if (pg.team !== myTeam) continue;
      const [px, py] = toPx(pg.pos.x, pg.pos.z);
      const pulse = (world.time * 2 + pg.id) % 1;
      const pCol = pg.kind === 'enemy' || pg.kind === 'vehicle' ? '#ff5555' : pg.kind === 'repair' ? '#3ef2b0' : '#ffd25a';
      ctx.strokeStyle = pCol;
      ctx.globalAlpha = 1 - pulse * 0.65;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, 4 + pulse * 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = pCol;
      ctx.fillRect(px - 2, py - 2, 4, 4);
    }

    ctx.restore();

    // Viewer FOV cone at center.
    if (me) {
      ctx.save();
      ctx.translate(S * 0.5, S * 0.5);
      if (!this.rotating) ctx.rotate(-me.yaw);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 26, -Math.PI * 0.5 - 0.52, -Math.PI * 0.5 + 0.52);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(3.5, 4);
      ctx.lineTo(0, 2);
      ctx.lineTo(-3.5, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Radar sweep rings.
    ctx.strokeStyle = 'rgba(130, 195, 240, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(S * 0.5, S * 0.5, S * 0.34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
