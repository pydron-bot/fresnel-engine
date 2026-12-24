// Full Tactical Map ('M') & "Cassius Frontier" 8-sector lattice campaign UI (Phase 4).
// Two tabs:
//  - Sector Map: full overhead canvas, click-to-drop Orbital Drop Pod, spawn
//    selector (Base / Bastion / Beacon / Drop Pod), Scrap vehicle call-ins.
//  - Cassius Frontier: SVG lattice graph linking all 8 shipped arenas with live
//    ownership colors, frontline indicators, campaign stats, and sector switch.

import {
  FRONTIER_SECTORS,
  isFrontline,
  sectorCounts,
  type CampaignState,
} from '../sim/campaign.ts';
import type { V3 } from '../sim/math.ts';
import { QUICK_CHAT, SCRAP_COSTS, type SpawnTarget } from '../sim/squad.ts';
import { VEHICLES, type VehicleKind } from '../sim/vehicles.ts';
import { TEAM_NAMES, type Player, type World } from '../sim/world.ts';
import { buildMapFootprint, drawVehicleGlyph, TEAM_HEX, type MapBounds } from './minimap.ts';

export interface TacticalCallbacks {
  onClose: () => void;
  onSelectSpawn: (target: SpawnTarget, dropPos?: V3) => void;
  onCallVehicle: (kind: VehicleKind) => void;
  /** Mark what you look at, put down a beacon, or say one of the callouts: the whole squad kit without a keyboard. */
  onPing: () => void;
  onBeacon: () => void;
  onQuickChat: (index: number) => void;
  onSelectSector: (mapId: string) => void;
  onResetCampaign: () => void;
}

/** A rectangle on the page. */
interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where a press on the map canvas is in the canvas's own pixels. The picture keeps its shape inside the element
 * (`object-fit: contain`), so on a phone there are empty bands beside it.
 */
export function canvasPoint(rect: Rect, w: number, h: number, x: number, y: number): { x: number; y: number } {
  const k = Math.min(rect.width / w, rect.height / h) || 1;
  return { x: (x - rect.left - (rect.width - w * k) / 2) / k, y: (y - rect.top - (rect.height - h * k) / 2) / k };
}

/** A point on the map canvas in the arena, or null beside the arena. */
export function mapPoint(b: Pick<MapBounds, 'cx' | 'cz' | 'span'>, w: number, h: number, at: { x: number; y: number }): V3 | null {
  const size = Math.min(w, h);
  const nx = (at.x - (w - size) / 2) / size;
  const nz = (at.y - (h - size) / 2) / size;
  if (nx < 0 || nx > 1 || nz < 0 || nz > 1) return null;
  return { x: b.cx + (nx - 0.5) * b.span, y: 0, z: b.cz + (nz - 0.5) * b.span };
}

const CALL_LIST: VehicleKind[] = ['bike', 'hammer', 'apc', 'kestrel', 'tank'];

export class TacticalMap {
  readonly root: HTMLElement;
  private tabSector: HTMLButtonElement;
  private tabWar: HTMLButtonElement;
  private sectorPane: HTMLElement;
  private warPane: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private scrapLabel: HTMLElement;
  private spawnBtns = new Map<SpawnTarget, HTMLButtonElement>();
  private callBtns = new Map<VehicleKind, HTMLButtonElement>();
  private warHost: HTMLElement;
  private warMeta: HTMLElement;
  private cachedMapId = '';
  private cachedBoxes = -1;
  private footprint: { canvas: HTMLCanvasElement; bounds: MapBounds } | null = null;
  private dropPreview: V3 | null = null;
  private note: HTMLElement;
  private squadBtns: HTMLButtonElement[] = [];
  private lastWar = '';
  private lastMeta = '';
  open = false;
  tab: 'sector' | 'frontier' = 'sector';

  constructor(parent: HTMLElement, cb: TacticalCallbacks) {
    this.root = document.createElement('div');
    this.root.id = 'tactical';
    this.root.className = 'tac-overlay hidden';
    this.root.innerHTML = `
      <div class="tac-card" role="dialog" aria-label="Tactical Map">
        <header class="tac-head">
          <div class="tac-tabs">
            <button type="button" data-tab="sector" class="on">SECTOR MAP</button>
            <button type="button" data-tab="frontier">CASSIUS FRONTIER</button>
          </div>
          <div class="tac-scrap">SCRAP <b>120</b></div>
          <button type="button" class="tac-close" aria-label="Close">Close</button>
        </header>
        <div class="tac-body tac-sector">
          <div class="tac-canvas-wrap">
            <canvas width="520" height="360"></canvas>
            <div class="tac-canvas-note"></div>
          </div>
          <aside class="tac-side">
            <section>
              <h4>DEPLOY TARGET</h4>
              <div class="tac-list tac-spawns"></div>
            </section>
            <section>
              <h4>VEHICLE REQUISITION</h4>
              <div class="tac-list tac-calls"></div>
            </section>
            <section>
              <h4>SQUAD</h4>
              <div class="tac-list tac-squad"></div>
            </section>
          </aside>
        </div>
        <div class="tac-body tac-war hidden">
          <div class="tac-war-meta"></div>
          <div class="tac-war-graph"></div>
          <div class="tac-war-foot">
            <span>Pick any sector to deploy there. A win moves the front only at a glowing sector on it (matches against bots).</span>
            <button type="button" class="tac-reset">Reset Campaign</button>
          </div>
        </div>
      </div>
    `;
    parent.appendChild(this.root);

    this.tabSector = this.root.querySelector('[data-tab="sector"]')!;
    this.tabWar = this.root.querySelector('[data-tab="frontier"]')!;
    this.sectorPane = this.root.querySelector('.tac-sector')!;
    this.warPane = this.root.querySelector('.tac-war')!;
    this.canvas = this.root.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.scrapLabel = this.root.querySelector('.tac-scrap b')!;
    this.warHost = this.root.querySelector('.tac-war-graph')!;
    this.warMeta = this.root.querySelector('.tac-war-meta')!;
    this.note = this.root.querySelector('.tac-canvas-note')!;

    this.tabSector.addEventListener('click', () => this.setTab('sector'));
    this.tabWar.addEventListener('click', () => this.setTab('frontier'));
    this.root.querySelector('.tac-close')!.addEventListener('click', () => cb.onClose());
    this.root.querySelector('.tac-reset')!.addEventListener('click', () => cb.onResetCampaign());

    const spawnList = this.root.querySelector('.tac-spawns')!;
    for (const [id, label] of [
      ['auto', 'Auto (Forward)'],
      ['base', 'Home Base'],
      ['apc', 'Deployed Bastion'],
      ['beacon', 'Squad Beacon'],
      ['drop', 'Orbital Drop Pod'],
    ] as [SpawnTarget, string][]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.addEventListener('click', () => {
        if (id === 'drop') this.dropPreview ??= { x: 0, y: 0, z: 0 };
        else this.dropPreview = null;
        cb.onSelectSpawn(id, this.dropPreview ?? undefined);
      });
      spawnList.appendChild(btn);
      this.spawnBtns.set(id, btn);
    }

    const callList = this.root.querySelector('.tac-calls')!;
    for (const kind of CALL_LIST) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = `<span>${VEHICLES[kind].name}</span><b>${SCRAP_COSTS[kind]}</b>`;
      btn.addEventListener('click', () => cb.onCallVehicle(kind));
      callList.appendChild(btn);
      this.callBtns.set(kind, btn);
    }

    const squadList = this.root.querySelector('.tac-squad')!;
    const squad = (label: string, run: () => void) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.addEventListener('click', run);
      squadList.appendChild(btn);
      this.squadBtns.push(btn);
    };
    squad('Place a beacon', () => cb.onBeacon());
    squad('Mark what I look at', () => cb.onPing());
    QUICK_CHAT.forEach((q, i) => squad(q.label, () => cb.onQuickChat(i)));

    this.canvas.addEventListener('click', (e) => {
      if (!this.footprint || this.spawnBtns.get('drop')!.disabled) return;
      const { width, height } = this.canvas;
      const at = mapPoint(this.footprint.bounds, width, height, canvasPoint(this.canvas.getBoundingClientRect(), width, height, e.clientX, e.clientY));
      if (!at) return;
      this.dropPreview = at;
      cb.onSelectSpawn('drop', at);
    });
    // One listener on the graph, which outlives every redraw of it.
    const pick = (e: Event) => {
      const mapId = (e.target as Element).closest('.lat-node')?.getAttribute('data-map');
      if (mapId) cb.onSelectSector(mapId);
    };
    this.warHost.addEventListener('click', pick);
    this.warHost.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      pick(e);
    });
  }

  setTab(tab: 'sector' | 'frontier'): void {
    this.tab = tab;
    this.tabSector.classList.toggle('on', tab === 'sector');
    this.tabWar.classList.toggle('on', tab === 'frontier');
    this.sectorPane.classList.toggle('hidden', tab !== 'sector');
    this.warPane.classList.toggle('hidden', tab !== 'frontier');
  }

  show(on: boolean, tab?: 'sector' | 'frontier'): void {
    if (!on) this.dropPreview = null;
    this.open = on;
    if (tab) this.setTab(tab);
    this.root.classList.toggle('hidden', !on);
  }

  /** `linked`: an online match, which has no place for these orders (a room replays the plain controls on both sides). */
  update(world: World, me: Player | null, campaign: CampaignState, activeMapId: string, playing: boolean, linked = false): void {
    if (!this.open) return;
    this.tabSector.disabled = !playing;
    if (!playing && this.tab === 'sector') this.setTab('frontier');

    const scrap = Math.floor(me ? me.scrap : 0);
    this.scrapLabel.textContent = String(scrap);

    const myTeam = me ? me.team : 0;
    const hasApc = world.spawnVehicles(myTeam).length > 0;
    const hasBeacon = world.beacons.some((bn) => !bn.dead && bn.team === myTeam);
    const chosen: SpawnTarget = me?.spawnTarget ?? 'base';
    for (const [id, btn] of this.spawnBtns) {
      btn.classList.toggle('on', chosen === id);
      btn.disabled = !me || linked || (id === 'apc' && !hasApc) || (id === 'beacon' && !hasBeacon) || (id === 'drop' && !!world.assault);
    }
    for (const kind of CALL_LIST) {
      const btn = this.callBtns.get(kind)!;
      btn.disabled = !me || linked || !me.alive || scrap < SCRAP_COSTS[kind] || !world.canCall(kind);
    }
    for (const btn of this.squadBtns) btn.disabled = !me || linked || !me.alive;
    const note = linked
      ? 'Spawn picks, vehicle calls and callouts are for matches against bots: not in online rooms'
      : world.assault
        ? 'No drop pods or aircraft calls in attack / defend: the gates have to fall first'
        : 'Pick a spot on the map for an Orbital Drop Pod';
    if (this.note.textContent !== note) this.note.textContent = note;

    if (this.tab === 'sector') this.drawSector(world, me);
    else this.renderFrontier(campaign, activeMapId);
  }

  private drawSector(world: World, me: Player | null): void {
    const map = world.map;
    if (!this.footprint || this.cachedMapId !== map.id || this.cachedBoxes !== map.boxes.length) {
      this.cachedMapId = map.id;
      this.cachedBoxes = map.boxes.length;
      this.footprint = buildMapFootprint(map, 512);
    }
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const fp = this.footprint;
    const b = fp.bounds;
    const size = Math.min(W, H);
    const ox0 = (W - size) * 0.5;
    const oy0 = (H - size) * 0.5;
    const toX = (x: number) => ox0 + ((x - b.cx) / b.span + 0.5) * size;
    const toY = (z: number) => oy0 + ((z - b.cz) / b.span + 0.5) * size;
    const myTeam = me ? me.team : 0;

    ctx.fillStyle = '#090e14';
    ctx.fillRect(0, 0, W, H);
    ctx.drawImage(fp.canvas, ox0, oy0, size, size);

    // Relay zone.
    if (world.relay) {
      const rx = toX(world.relay.x);
      const ry = toY(world.relay.z);
      ctx.strokeStyle = world.relay.owner === 0 ? TEAM_HEX[0] : world.relay.owner === 1 ? TEAM_HEX[1] : '#ffd25a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(rx, ry, 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`RELAY ${'ABC'[world.relay.index]}`, rx, ry - 18);
    }

    // Assault objective.
    if (world.assault) {
      const ob = world.assault.objective.box;
      const ox = toX((ob.min.x + ob.max.x) * 0.5);
      const oy = toY((ob.min.z + ob.max.z) * 0.5);
      ctx.strokeStyle = '#ffd25a';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(ox - 8, oy - 8, 16, 16);
      ctx.fillStyle = '#ffd25a';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(world.assault.objective.kind.toUpperCase(), ox, oy - 13);
    }

    // Spawn beacons.
    for (const bn of world.beacons) {
      if (bn.dead || bn.team !== myTeam) continue;
      const bx = toX(bn.pos.x);
      const by = toY(bn.pos.z);
      ctx.strokeStyle = '#62f0ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, by, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#62f0ff';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('BEACON', bx, by + 20);
    }

    // Vehicles.
    for (const v of world.vehicles) {
      if (v.dead) continue;
      const vx = toX(v.pos.x);
      const vy = toY(v.pos.z);
      const col = v.team === 0 ? TEAM_HEX[0] : v.team === 1 ? TEAM_HEX[1] : '#d4d8de';
      drawVehicleGlyph(ctx, v.kind, vx, vy, v.yaw, col, 1.35);
      if (v.deployed && v.team === myTeam) {
        ctx.strokeStyle = '#62f0ff';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(vx, vy, 15, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Teammates + spotted enemies.
    const spotted = new Set<number>();
    for (const pg of world.pings) if (pg.team === myTeam && pg.kind === 'enemy' && pg.targetId >= 0) spotted.add(pg.targetId);
    for (const q of world.players) {
      if (!q.alive || q.vehicle >= 0) continue;
      const ally = q.team === myTeam;
      if (!ally && !spotted.has(q.id) && world.time - q.lastFireT > 2.5) continue;
      const qx = toX(q.pos.x);
      const qy = toY(q.pos.z);
      ctx.beginPath();
      ctx.arc(qx, qy, me && q.id === me.id ? 6 : 4, 0, Math.PI * 2);
      ctx.fillStyle = me && q.id === me.id ? '#fff' : ally ? TEAM_HEX[myTeam] : '#ff4646';
      ctx.fill();
      ctx.strokeStyle = '#070b10';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Pings.
    for (const pg of world.pings) {
      if (pg.team !== myTeam) continue;
      const px = toX(pg.pos.x);
      const py = toY(pg.pos.z);
      const col = pg.kind === 'enemy' || pg.kind === 'vehicle' ? '#ff5555' : pg.kind === 'repair' ? '#3ef2b0' : '#ffd25a';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(pg.label, px, py - 12);
    }

    // Drop-pod target reticle.
    const dp = this.dropPreview ?? me?.dropPos;
    if (dp) {
      const dx = toX(dp.x);
      const dy = toY(dp.z);
      ctx.strokeStyle = '#ffab4e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(dx, dy, 12, 0, Math.PI * 2);
      ctx.moveTo(dx - 18, dy);
      ctx.lineTo(dx + 18, dy);
      ctx.moveTo(dx, dy - 18);
      ctx.lineTo(dx, dy + 18);
      ctx.stroke();
      ctx.fillStyle = '#ffab4e';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('DROP POD', dx, dy + 25);
    }
  }

  private renderFrontier(state: CampaignState, activeMapId: string): void {
    const [c0, c1] = sectorCounts(state);
    const meta =
      `<span>CYCLE <b>${state.cycle}</b> · TURN <b>${state.turn}</b></span>` +
      `<span class="t0">${TEAM_NAMES[0]}: <b>${c0}/8</b></span>` +
      `<span class="t1">${TEAM_NAMES[1]}: <b>${c1}/8</b></span>` +
      (state.lastTheaterWinner === 0 || state.lastTheaterWinner === 1 ? `<span class="win">LAST WAR: ${TEAM_NAMES[state.lastTheaterWinner]}</span>` : '');
    if (meta !== this.lastMeta) this.warMeta.innerHTML = this.lastMeta = meta;

    const W = 760;
    const H = 310;
    const edges = new Set<string>();
    const lines: string[] = [];
    for (const s of FRONTIER_SECTORS) {
      for (const l of s.links) {
        const key = s.id < l ? `${s.id}:${l}` : `${l}:${s.id}`;
        if (edges.has(key)) continue;
        edges.add(key);
        const o = FRONTIER_SECTORS.find((x) => x.id === l)!;
        const hot = state.owners[s.id] !== state.owners[o.id];
        lines.push(
          `<line x1="${s.x * W}" y1="${s.y * H}" x2="${o.x * W}" y2="${o.y * H}" class="lat-link${hot ? ' hot' : ''}" />`,
        );
      }
    }
    const nodes = FRONTIER_SECTORS.map((s) => {
      const owner = state.owners[s.id];
      const hot = isFrontline(state, s.id);
      const cur = s.map === activeMapId;
      const cx = s.x * W;
      const cy = s.y * H;
      return `
        <g class="lat-node t${owner}${hot ? ' hot' : ''}${cur ? ' cur' : ''}" data-map="${s.map}" tabindex="0" role="button" aria-label="${s.name}" transform="translate(${cx},${cy})">
          <circle r="${s.hq !== undefined ? 26 : 21}" />
          <text y="-3" class="lat-short">${s.short}</text>
          <text y="11" class="lat-mode">${s.hq !== undefined ? 'HQ' : s.mode}</text>
          <text y="${s.hq !== undefined ? 42 : 37}" class="lat-name">${s.name}</text>
        </g>
      `;
    }).join('');
    // Drawn again only when the war moved: a press must find the same node it started on.
    const svg = `<svg viewBox="0 0 ${W} ${H}" aria-label="Cassius Frontier Lattice">${lines.join('')}${nodes}</svg>`;
    if (svg !== this.lastWar) this.warHost.innerHTML = this.lastWar = svg;
  }
}
