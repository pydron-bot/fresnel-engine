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
import { SCRAP_COSTS, type SpawnTarget } from '../sim/squad.ts';
import { VEHICLES, type VehicleKind } from '../sim/vehicles.ts';
import { TEAM_NAMES, type Player, type World } from '../sim/world.ts';
import { buildMapFootprint, drawVehicleGlyph, TEAM_HEX, type MapBounds } from './minimap.ts';

export interface TacticalCallbacks {
  onClose: () => void;
  onSelectSpawn: (target: SpawnTarget, dropPos?: V3) => void;
  onCallVehicle: (kind: VehicleKind) => void;
  onSelectSector: (mapId: string) => void;
  onResetCampaign: () => void;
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
  open = false;
  tab: 'sector' | 'frontier' = 'sector';

  constructor(parent: HTMLElement, private cb: TacticalCallbacks) {
    this.root = document.createElement('div');
    this.root.className = 'tac-overlay hidden';
    this.root.innerHTML = `
      <div class="tac-card" role="dialog" aria-label="Tactical Map">
        <header class="tac-head">
          <div class="tac-tabs">
            <button type="button" data-tab="sector" class="on">SECTOR MAP</button>
            <button type="button" data-tab="frontier">CASSIUS FRONTIER</button>
          </div>
          <div class="tac-scrap">SCRAP <b>120</b></div>
          <button type="button" class="tac-close" aria-label="Close">ESC / M</button>
        </header>
        <div class="tac-body tac-sector">
          <div class="tac-canvas-wrap">
            <canvas width="520" height="360"></canvas>
            <div class="tac-canvas-note">Click anywhere on the sector map to plot an Orbital Drop Pod target</div>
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
          </aside>
        </div>
        <div class="tac-body tac-war hidden">
          <div class="tac-war-meta"></div>
          <div class="tac-war-graph"></div>
          <div class="tac-war-foot">
            <span>Click any sector to deploy there (offline campaign updates automatically after each match)</span>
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
        if (id === 'drop' && !this.dropPreview) {
          this.dropPreview = { x: 0, y: 0, z: 0 };
        }
        cb.onSelectSpawn(id, id === 'drop' && this.dropPreview ? this.dropPreview : undefined);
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

    this.canvas.addEventListener('click', (e) => {
      if (!this.footprint) return;
      const rect = this.canvas.getBoundingClientRect();
      const size = Math.min(this.canvas.width, this.canvas.height);
      const ox0 = (this.canvas.width - size) * 0.5;
      const oy0 = (this.canvas.height - size) * 0.5;
      const px = (e.clientX - rect.left) * (this.canvas.width / rect.width);
      const py = (e.clientY - rect.top) * (this.canvas.height / rect.height);
      const nx = (px - ox0) / size;
      const nz = (py - oy0) / size;
      const b = this.footprint.bounds;
      const wx = b.cx + (nx - 0.5) * b.span;
      const wz = b.cz + (nz - 0.5) * b.span;
      this.dropPreview = { x: wx, y: 0, z: wz };
      cb.onSelectSpawn('drop', this.dropPreview);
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
    this.open = on;
    if (tab) this.setTab(tab);
    this.root.classList.toggle('hidden', !on);
  }

  update(world: World, me: Player | null, campaign: CampaignState, activeMapId: string, playing: boolean): void {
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
      btn.disabled = !me || (id === 'apc' && !hasApc) || (id === 'beacon' && !hasBeacon);
    }
    for (const kind of CALL_LIST) {
      const btn = this.callBtns.get(kind)!;
      btn.disabled = !me || !me.alive || scrap < SCRAP_COSTS[kind];
    }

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
    this.warMeta.innerHTML =
      `<span>CYCLE <b>${state.cycle}</b> · TURN <b>${state.turn}</b></span>` +
      `<span class="t0">${TEAM_NAMES[0]}: <b>${c0}/8</b></span>` +
      `<span class="t1">${TEAM_NAMES[1]}: <b>${c1}/8</b></span>` +
      (state.lastTheaterWinner === 0 || state.lastTheaterWinner === 1 ? `<span class="win">LAST WAR: ${TEAM_NAMES[state.lastTheaterWinner]}</span>` : '');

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
        <g class="lat-node t${owner}${hot ? ' hot' : ''}${cur ? ' cur' : ''}" data-map="${s.map}" transform="translate(${cx},${cy})">
          <circle r="${s.hq !== undefined ? 26 : 21}" />
          <text y="-3" class="lat-short">${s.short}</text>
          <text y="11" class="lat-mode">${s.hq !== undefined ? 'HQ' : s.mode}</text>
          <text y="${s.hq !== undefined ? 42 : 37}" class="lat-name">${s.name}</text>
        </g>
      `;
    }).join('');
    this.warHost.innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-label="Cassius Frontier Lattice">${lines.join('')}${nodes}</svg>`;
    for (const el of this.warHost.querySelectorAll('.lat-node')) {
      el.addEventListener('click', () => {
        const mapId = el.getAttribute('data-map');
        if (mapId) this.cb.onSelectSector(mapId);
      });
    }
  }
}
