/**
 * The town map: the streets drawn as they are, dragged and pinched like any map, with a cross in the middle that
 * says what is under it. From there: set a route, go there now, or step back to the world map. The game waits while
 * it is up.
 */
import './tokens.css';
import './menu.css';
import './townMap.css';
import {
  MenuNav,
  mapClampView,
  mapOpenView,
  mapPanView,
  mapToScreen,
  mapToWorld,
  mapZoomView,
  menuButton,
  textSetter,
  type MapBounds2D,
  type MapView2D,
  type NavCommand,
  type Panel,
} from '../../../src/index';
import { properName } from './words';
import { FRONT_DOOR_ICONS } from './icons';
import { MARKERS, drawMarker, tokenColours, type Marker, type MarkerKind } from './markers';
import { NOOP_FRONT_DOOR_AUDIO, type FrontDoorAudio } from './types';

export interface TownMapStreets {
  nodes: readonly { x: number; z: number }[];
  edges: readonly { from: number; to: number; width?: number }[];
}

export interface TownMapLot {
  x: number;
  z: number;
  /** Turn about the vertical, rad. */
  rot?: number;
  w: number;
  d: number;
  h?: number;
}

/** Footprints by height, m: sheds and houses, blocks, towers. */
const ROOFS = ['#2b3639', '#354347', '#435358'] as const;
const roofOf = (height: number): number => (height < 5 ? 0 : height < 8 ? 1 : 2);

export interface TownMapOptions {
  name: string;
  streets: TownMapStreets;
  bounds: MapBounds2D;
  areas: readonly { name: string; poly: readonly (readonly [number, number])[] }[];
  surfaces: readonly { kind: string; poly: readonly (readonly [number, number])[] }[];
  /** Buildings and the like, drawn as their footprints. */
  lots?: readonly TownMapLot[];
  /** What the map shows now; read as it opens. */
  markers(): Marker[];
  /** Where the player is: the map opens there. */
  at(): { x: number; z: number };
  /** A point on a road was picked: a route there, or straight there. */
  onPick(x: number, z: number, travel: boolean): void;
  onWorldMap?(): void;
  /** Opened and closed by the game's own key as well as its buttons. */
  onOpen(): void;
  onClose(): void;
}

export interface TownMapInput {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  route?: readonly { x: number; z: number }[];
  objective?: { x: number; z: number } | null;
}

/** The markers within this many px of the cross are named by it. */
const REACH_PX = 26;
/** px the map moves for a press of an arrow. */
const STEP_PX = 70;

/** What the cross is on: the nearest marker within reach, else the district. Pure. */
export function underCross(
  view: MapView2D,
  markers: readonly Marker[],
  areas: TownMapOptions['areas'],
): { marker: Marker | null; area: string } {
  const at = mapToWorld(view, view.width / 2, view.height / 2);
  let marker: Marker | null = null;
  let best = REACH_PX / view.scale;
  for (const m of markers) {
    const d = Math.hypot(m.x - at.x, m.z - at.z);
    if (d <= best) {
      best = d;
      marker = m;
    }
  }
  const area = areas.find((a) => inPoly(a.poly, at.x, at.z))?.name ?? '';
  return { marker, area };
}

function inPoly(poly: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** The menu keys on a map: arrows move it, confirm goes to the buttons, and up from the buttons goes back to it. */
class MapNav extends MenuNav {
  onMap = true;
  constructor(root: HTMLElement, private readonly pan: (dx: number, dy: number) => void, private readonly first: () => HTMLElement, private readonly side: HTMLElement) {
    super(root);
  }
  override handle(cmd: Exclude<NavCommand, 'back'>): void {
    this.showFocus(true);
    if (this.onMap) {
      if (cmd === 'confirm') this.leaveMap();
      else this.pan(cmd === 'left' ? -STEP_PX : cmd === 'right' ? STEP_PX : 0, cmd === 'up' ? -STEP_PX : cmd === 'down' ? STEP_PX : 0);
      return;
    }
    const before = this.focusedItem;
    super.handle(cmd);
    if ((cmd === 'left' || (cmd === 'up' && this.focusedItem === before)) && this.focusedItem === before) this.toMap();
  }
  leaveMap(): void {
    this.onMap = false;
    this.side.classList.add('focused');
    this.focusElement(this.first());
    MenuNav.feedback?.('move');
  }
  toMap(): void {
    this.onMap = true;
    this.side.classList.remove('focused');
    this.focusedItem?.el.classList.remove('nav-focus');
  }
}

export class TownMap implements Panel {
  readonly root: HTMLElement;
  readonly nav: MapNav;
  readonly sheet = true;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly setWhat: (s: string) => void;
  private readonly setWhere: (s: string) => void;
  private readonly legend: HTMLElement;
  private view: MapView2D;
  private markers: Marker[] = [];
  private colour = (token: string): string => token;
  private input: TownMapInput = { playerX: 0, playerZ: 0, playerYaw: 0 };
  private drawn = '';
  private ratio = 1;
  /** px, so what is written on the map keeps up with the screen and the text size. */
  private rem = 16;
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private readonly opts: TownMapOptions;
  /** The four corners of every footprint, x and z in turn, by `ROOFS`. */
  private readonly roofs: number[][] = ROOFS.map(() => []);

  constructor(parent: HTMLElement, opts: TownMapOptions, private readonly audio: FrontDoorAudio = NOOP_FRONT_DOOR_AUDIO) {
    this.opts = { ...opts, areas: opts.areas.map((a) => ({ name: properName(a.name), poly: a.poly })) };
    for (const l of opts.lots ?? []) {
      const c = Math.cos(l.rot ?? 0);
      const s = Math.sin(l.rot ?? 0);
      const roof = this.roofs[roofOf(l.h ?? 0)];
      for (const [i, j] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) roof.push(l.x + i * l.w * c + j * l.d * s, l.z - i * l.w * s + j * l.d * c);
    }
    const root = document.createElement('div');
    root.id = 'town-map';
    root.className = 'ui-overlay';
    root.hidden = true;
    root.innerHTML = `
      <div class="tm-map"><canvas></canvas><div class="tm-cross" aria-hidden="true"></div></div>
      <div class="tm-side">
        <h2></h2>
        <div class="tm-at"><b></b><span></span></div>
        <div class="tm-legend" data-scroll></div>
        <div class="tm-buttons"></div>
      </div>`;
    root.querySelector('h2')!.textContent = opts.name;
    parent.append(root);
    this.root = root;
    this.canvas = root.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.legend = root.querySelector('.tm-legend')!;
    this.setWhat = textSetter(root.querySelector('.tm-at b')!);
    this.setWhere = textSetter(root.querySelector('.tm-at span')!);
    this.view = mapOpenView(1, 1, opts.bounds, 0, 0);

    const route = menuButton('Set route', { primary: true, iconSvg: FRONT_DOOR_ICONS.map });
    const travel = menuButton('Go there now', { iconSvg: FRONT_DOOR_ICONS.play });
    const world = menuButton('World map', { iconSvg: FRONT_DOOR_ICONS.globe });
    const close = menuButton('Back', { iconSvg: FRONT_DOOR_ICONS.close });
    root.querySelector('.tm-buttons')!.append(route, travel, ...(opts.onWorldMap ? [world] : []), close);
    this.nav = new MapNav(root, (dx, dy) => this.pan(-dx, -dy), () => route, root.querySelector('.tm-side')!);
    this.nav.add({ el: route, activate: () => this.pick(false) });
    this.nav.add({ el: travel, activate: () => this.pick(true) });
    if (opts.onWorldMap) this.nav.add({ el: world, activate: () => opts.onWorldMap!() });
    this.nav.add({ el: close, activate: () => this.back() });
    this.listen();
    // The canvas can only use a face that has arrived: draw again with it.
    void document.fonts?.load("800 20px 'Barlow Condensed'").then(() => (this.drawn = ''));
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  toggle(): boolean {
    if (this.open) this.back();
    else this.show();
    return this.open;
  }

  show(showFocus = false): void {
    this.markers = this.opts.markers();
    this.colour = tokenColours();
    this.fillLegend();
    this.root.hidden = false;
    const { x, z } = this.opts.at();
    this.input = { ...this.input, playerX: x, playerZ: z };
    this.nav.toMap();
    this.nav.showFocus(showFocus);
    this.opts.onOpen();
    this.resize(true);
  }

  hide(): void {
    this.root.hidden = true;
    this.fingers.clear();
  }

  back(): void {
    if (!this.open) return;
    this.audio.ui('back');
    this.hide();
    this.opts.onClose();
  }

  /** The player, the route and the job, once a frame while it is open. Draws only when something moved. */
  render(input: TownMapInput): void {
    this.input = input;
    if (!this.open) return;
    this.resize(false);
    this.draw();
  }

  private fillLegend(): void {
    const kinds = [...new Set(this.markers.map((m) => m.kind))];
    this.legend.replaceChildren(
      ...(Object.keys(MARKERS) as MarkerKind[])
        .filter((k) => kinds.includes(k))
        .map((k) => {
          const row = document.createElement('div');
          const chip = document.createElement('i');
          chip.className = `tm-chip ${MARKERS[k].shape}`;
          chip.style.setProperty('--paint', `var(${MARKERS[k].token})`);
          const glyph = document.createElement('span');
          glyph.textContent = MARKERS[k].glyph;
          chip.append(glyph);
          row.append(chip, document.createTextNode(MARKERS[k].label));
          return row;
        }),
    );
  }

  private pick(travel: boolean): void {
    const { marker } = underCross(this.view, this.markers, this.opts.areas);
    const at = marker ?? mapToWorld(this.view, this.view.width / 2, this.view.height / 2);
    this.audio.ui('confirm');
    this.opts.onPick(at.x, at.z, travel);
    this.hide();
    this.opts.onClose();
  }

  private pan(dx: number, dy: number): void {
    mapPanView(this.view, dx, dy, this.opts.bounds);
    this.draw();
  }

  private resize(recentre: boolean): void {
    const box = this.canvas.parentElement!;
    const width = box.clientWidth;
    const height = box.clientHeight;
    if (width === 0 || height === 0) return;
    if (!recentre && width === this.view.width && height === this.view.height) return;
    this.ratio = Math.min(2, window.devicePixelRatio || 1);
    this.rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    this.canvas.width = Math.round(width * this.ratio);
    this.canvas.height = Math.round(height * this.ratio);
    if (recentre) this.view = mapOpenView(width, height, this.opts.bounds, this.input.playerX, this.input.playerZ);
    else {
      this.view.width = width;
      this.view.height = height;
      mapClampView(this.view, this.opts.bounds);
    }
    this.drawn = '';
  }

  private listen(): void {
    const c = this.canvas;
    const at = (e: PointerEvent | WheelEvent): { x: number; y: number } => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture?.(e.pointerId);
      if (this.fingers.size === 0) this.moved = 0;
      this.fingers.set(e.pointerId, at(e));
      this.nav.toMap();
    });
    c.addEventListener('pointermove', (e) => {
      const was = this.fingers.get(e.pointerId);
      if (!was) return;
      const now = at(e);
      const other = [...this.fingers].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(was.x - other.x, was.y - other.y);
        const after = Math.hypot(now.x - other.x, now.y - other.y);
        if (before > 8) mapZoomView(this.view, (now.x + other.x) / 2, (now.y + other.y) / 2, after / before, this.opts.bounds);
        mapPanView(this.view, (now.x - was.x) / 2, (now.y - was.y) / 2, this.opts.bounds);
        this.moved = 99;
      } else {
        this.moved += Math.hypot(now.x - was.x, now.y - was.y);
        mapPanView(this.view, now.x - was.x, now.y - was.y, this.opts.bounds);
      }
      this.fingers.set(e.pointerId, now);
    });
    const up = (e: PointerEvent): void => {
      const p = this.fingers.get(e.pointerId);
      this.fingers.delete(e.pointerId);
      // A tap brings that spot under the cross.
      if (p && e.type === 'pointerup' && this.fingers.size === 0 && this.moved < 8) {
        const w = mapToWorld(this.view, p.x, p.y);
        this.view.cx = w.x;
        this.view.cz = w.z;
        mapClampView(this.view, this.opts.bounds);
        this.audio.ui('move');
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const p = at(e);
        mapZoomView(this.view, p.x, p.y, Math.exp(-Math.sign(e.deltaY) * Math.min(60, Math.abs(e.deltaY)) * 0.004), this.opts.bounds);
      },
      { passive: false },
    );
  }

  private draw(): void {
    const { view: v, input } = this;
    const key = [v.cx, v.cz, v.scale, v.width, input.playerX, input.playerZ, input.playerYaw].map((n) => n.toFixed(2)).join() + (input.route?.length ?? 0);
    if (key === this.drawn) return;
    this.drawn = key;
    const { ctx, colour } = this;
    const on = (x: number, z: number): { sx: number; sy: number } => mapToScreen(v, x, z);
    const trace = (poly: readonly (readonly [number, number])[]): void => {
      ctx.beginPath();
      poly.forEach(([x, z], i) => {
        const p = on(x, z);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.closePath();
    };
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    ctx.fillStyle = '#0e2229';
    ctx.fillRect(0, 0, v.width, v.height);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const a of this.opts.areas) {
      if (a.poly.length < 3) continue;
      trace(a.poly);
      ctx.strokeStyle = '#2b5561';
      ctx.lineWidth = 9;
      ctx.stroke();
    }
    ctx.fillStyle = '#20292b';
    for (const a of this.opts.areas) {
      if (a.poly.length < 3) continue;
      trace(a.poly);
      ctx.fill();
    }
    for (const s of this.opts.surfaces) {
      if (s.kind !== 'park' && s.kind !== 'plaza' && s.kind !== 'water') continue;
      ctx.fillStyle = s.kind === 'park' ? '#28493a' : s.kind === 'water' ? '#1d4450' : '#2f3a3d';
      trace(s.poly);
      ctx.fill();
    }
    ROOFS.forEach((colour, n) => {
      const c = this.roofs[n];
      ctx.beginPath();
      for (let i = 0; i < c.length; i += 8) {
        const first = on(c[i], c[i + 1]);
        if (first.sx < -60 || first.sx > v.width + 60 || first.sy < -60 || first.sy > v.height + 60) continue;
        ctx.moveTo(first.sx, first.sy);
        for (let k = 2; k < 8; k += 2) {
          const p = on(c[i + k], c[i + k + 1]);
          ctx.lineTo(p.sx, p.sy);
        }
        ctx.closePath();
      }
      ctx.fillStyle = colour;
      ctx.fill();
    });
    // Every kerb first, then every road, so a side street opens into the main one.
    const widths = [...new Set(this.opts.streets.edges.map((e) => e.width ?? 12))];
    for (const [style, kerb] of [['#0b1113', 1], ['#5d6c72', 0]] as const) {
      ctx.strokeStyle = style;
      for (const w of widths) {
        const road = Math.max(2.5, w * 0.62 * v.scale);
        ctx.lineWidth = road + kerb * Math.max(2, road * 0.3);
        ctx.beginPath();
        for (const e of this.opts.streets.edges) {
          if ((e.width ?? 12) !== w) continue;
          const a = this.opts.streets.nodes[e.from];
          const b = this.opts.streets.nodes[e.to];
          const p = on(a.x, a.z);
          const q = on(b.x, b.z);
          if (Math.max(p.sx, q.sx) < -20 || Math.min(p.sx, q.sx) > v.width + 20 || Math.max(p.sy, q.sy) < -20 || Math.min(p.sy, q.sy) > v.height + 20) continue;
          ctx.moveTo(p.sx, p.sy);
          ctx.lineTo(q.sx, q.sy);
        }
        ctx.stroke();
      }
    }

    if (input.route && input.route.length > 1) {
      ctx.beginPath();
      input.route.forEach((r, i) => {
        const p = on(r.x, r.z);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.strokeStyle = colour('--yellow');
      ctx.lineWidth = Math.max(4, 5.5 * v.scale);
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${this.rem * Math.max(1, Math.min(1.6, v.scale))}px 'Barlow Condensed', sans-serif`;
    for (const a of this.opts.areas) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of a.poly) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
      const p = on((x0 + x1) / 2, (z0 + z1) / 2);
      // Clear of the cross, which has the card to say where it is.
      if (Math.abs(p.sx - v.width / 2) < 7 * this.rem && Math.abs(p.sy - v.height / 2) < 2.6 * this.rem) p.sy = v.height / 2 - 2.6 * this.rem;
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgb(14 20 22 / 0.8)';
      ctx.strokeText(a.name, p.sx, p.sy);
      ctx.fillStyle = '#f3efe4';
      ctx.fillText(a.name, p.sx, p.sy);
    }

    const r = this.rem * Math.max(0.55, Math.min(0.8, 0.6 * v.scale));
    for (const m of this.markers) {
      const p = on(m.x, m.z);
      if (p.sx < -20 || p.sx > v.width + 20 || p.sy < -20 || p.sy > v.height + 20) continue;
      drawMarker(ctx, MARKERS[m.kind], colour(MARKERS[m.kind].token), p.sx, p.sy, m.kind === 'package' ? r * 0.8 : r);
    }
    if (input.objective) {
      const p = on(input.objective.x, input.objective.z);
      for (const [c, w] of [['#090c0e', 8], [colour('--yellow'), 4]] as const) {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r + 5, 0, Math.PI * 2);
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.stroke();
      }
    }

    const me = on(input.playerX, input.playerZ);
    ctx.save();
    ctx.translate(me.sx, me.sy);
    ctx.rotate(-input.playerYaw + Math.PI);
    ctx.scale(this.rem / 16, this.rem / 16);
    ctx.beginPath();
    ctx.moveTo(0, -15);
    ctx.lineTo(11, 12);
    ctx.lineTo(0, 6);
    ctx.lineTo(-11, 12);
    ctx.closePath();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#090c0e';
    ctx.stroke();
    ctx.fillStyle = '#f3efe4';
    ctx.fill();
    ctx.restore();

    const { marker, area } = underCross(v, this.markers, this.opts.areas);
    this.setWhat(marker ? (marker.name ?? MARKERS[marker.kind].label) : area || 'Out of town');
    const at = mapToWorld(v, v.width / 2, v.height / 2);
    const metres = Math.hypot(at.x - input.playerX, at.z - input.playerZ);
    this.setWhere(metres < 15 ? 'You are here' : `${marker && area ? `${area}, ` : ''}${Math.round(metres / 10) * 10} m away`);
  }
}
