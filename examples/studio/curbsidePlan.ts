import { strokePoint } from '../../tools/editor/streetStroke';
import type { MapFile, MapEdge } from '../curbside-city/workshop/mapFile';
import { DISTRICTS, type District } from '../curbside-city/workshop/mapContent';
import {
  applyStreet,
  outline,
  uniqueId,
  xy,
  centreLine,
  closest,
  gap,
  removeStreet,
  snapToStreet,
  type Point,
} from './curbsideMaker';

type Host = {
  building: () => void;
  map: () => MapFile;
  draw: () => void;
  unit: () => number;
  screen: (q: Point) => { x: number; y: number };
  edit: (fn: (m: MapFile) => void) => boolean;
  say: (s: string) => void;
};
export class StreetPlan {
  private area?: 'areas' | 'surfaces';
  private editing = false;
  private points: Point[] = [];
  private profile?: MapEdge;
  private stroke?: { before: Point[]; index: number; pointer: number; grab?: { at: Point; dot: Point } };
  private side = 1;
  constructor(
    private panel: HTMLElement,
    private host: Host,
  ) {}
  location() {
    return {
      area: this.area,
      road: this.profile?.id,
      outline: this.area && this.open ? this.get('outline').value : undefined,
    };
  }
  get open() {
    return !this.panel.hidden;
  }
  private get(id: string) {
    return this.panel.querySelector<HTMLInputElement>('#' + id)!;
  }
  private get radius() {
    return Math.max(1, Math.min(12, 12 / this.host.unit()));
  }
  close() {
    this.panel.hidden = true;
    this.stroke = undefined;
    this.points = [];
    this.profile = undefined;
  }
  private layers() {
    const row = document.createElement('div');
    row.className = 'row';
    for (const [k, label] of [
      ['roads', 'Roads'],
      ['surfaces', 'Land'],
      ['areas', 'Districts'],
    ] as const) {
      const b = document.createElement('button');
      b.textContent = label;
      b.setAttribute('aria-pressed', String(k === (this.area ?? 'roads')));
      b.onclick = () => (k === 'roads' ? this.show() : this.boundary(k));
      row.append(b);
    }
    const b = document.createElement('button');
    b.textContent = '+ Building';
    b.onclick = this.host.building;
    this.panel.prepend(row, b);
  }
  boundary(group: 'areas' | 'surfaces', id = '') {
    this.panel.hidden = false;
    this.stroke = undefined;
    this.area = group;
    this.profile = undefined;
    const areas = group === 'areas';
    const h = this.host,
      list = h.map()[group],
      item = list.find((v) => v.id === id);
    this.editing = !!item;
    this.points = item?.poly.map(xy) ?? [];
    this.panel.innerHTML = `
   <div class="row"><button id="newOutline">+ Outline</button><button id="applyPlan" class="accent">Finish</button></div>
   <label>Outline<select id="outline"></select></label>
   <label>Kind<select id="ground"></select></label>
   <label id="areaName">Name<input id="districtName" maxlength="30"></label>
   <div class="row"><button id="rewind">− Point</button><button id="dropOutline">Delete</button></div>
   <p>Trace or tap three or more corners. Drag a dot to move it. Tap an existing outline to insert a corner.</p>`;
    this.layers();
    const select = this.panel.querySelector<HTMLSelectElement>('#outline')!,
      kind = this.panel.querySelector<HTMLSelectElement>('#ground')!;
    select.add(new Option('New outline', ''));
    for (const v of list) select.add(new Option('name' in v ? v.name : v.id + ' · ' + v.kind, v.id));
    select.value = id;
    select.onchange = () => this.boundary(group, select.value);
    const types = areas ? [...DISTRICTS] : ['land', 'sand', 'park', 'water'];
    const current = item ? ('kind' in item ? item.kind : item.style) : types[0];
    if (!(types as string[]).includes(current)) (types as string[]).push(current);
    for (const value of types) kind.add(new Option(value === 'sand' ? 'Beach' : value, value));
    kind.value = current;
    kind.onchange = () => h.draw();
    this.get('areaName').hidden = !areas;
    const label = this.get('districtName');
    label.value = item && 'name' in item ? item.name : 'New district';
    this.get('newOutline').onclick = () => this.boundary(group);
    this.get('dropOutline').disabled = !item;
    this.get('dropOutline').onclick = () => {
      if (
        h.edit((m) => {
          if (m[group].length === 1) throw Error('Keep one district and one surface.');
          m[group].splice(
            m[group].findIndex((i) => i.id === id),
            1,
          );
        })
      )
        this.boundary(group);
    };
    this.get('rewind').onclick = () => {
      if (!item || this.points.length > 3) this.points.pop();
      h.draw();
    };
    this.get('applyPlan').onclick = () => {
      const key = id || uniqueId(h.map()[group], areas ? 'district' : 'land');
      if (
        h.edit((m) => {
          const poly = outline(this.points, item?.poly);
          if (group === 'areas') {
            const record = { id: key, name: label.value.trim(), poly, style: kind.value as District };
            if (item)
              Object.assign(
                m.areas.find((a) => a.id === id)!,
                record,
              );
            else m.areas.push(record);
          } else {
            const record = { id: key, poly, kind: kind.value as MapFile['surfaces'][number]['kind'] };
            if (item)
              Object.assign(
                m.surfaces.find((a) => a.id === id)!,
                record,
              );
            else m.surfaces.push(record);
          }
        })
      )
        this.boundary(group, key);
    };
    this.panel.parentElement!.scrollTop = 0;
    h.say('Draw the boundary · Finish saves');
    h.draw();
  }
  show(id = '') {
    this.area = undefined;
    this.editing = !!id;
    this.panel.hidden = false;
    this.stroke = undefined;
    const h = this.host,
      m = h.map(),
      road = m.roads.edges.find((e) => e.id === id);
    this.profile = road
      ? structuredClone(road)
      : { id: '', style: 'street', width: 16, lanes: [1, 1], a: '', b: '' };
    const p = this.profile;
    this.points = road ? centreLine(m, road) : [];
    this.panel.innerHTML = `
  <div class="row"><button id="drawStreet">+ Road</button><button id="applyPlan" class="accent">Finish</button></div>
  <label>Road<select id="routes"></select></label>
  <div class="row"><button id="rewind">− Point</button><button id="dropRoad">Delete road</button></div>
  <label>Kind<select id="kind"></select></label>
  <label>Width · m<input id="breadth" type="number" min="3" max="100" step=".5"></label>
  <label>Lanes each way<select id="laneCount"></select></label>
  <label>Bridge · m<input id="level" type="number" min="0" max="12" step=".25"></label>
  <label>Barriers<select id="barriers"></select></label>
  <label>Highlight<select id="bank"></select></label>
  <p>Tap or trace a road. Drag a dot to bend it. End on a street to join it. Bridge height stays locked. Zero follows the ground.</p>`;
    this.layers();
    const menu = (id: string, entries: string[][], value: string, fn: (s: string) => void) => {
      const select = this.panel.querySelector<HTMLSelectElement>('#' + id)!;
      for (const [key, label] of entries) select.add(new Option(label, key));
      select.value = value;
      select.onchange = () => {
        fn(select.value);
        h.draw();
      };
    };
    menu('routes', [['', 'New road'], ...m.roads.edges.map((e) => [e.id, e.id])], id, (s) => this.show(s));
    menu(
      'kind',
      [
        ['lane', 'Lane'],
        ['street', 'Street'],
        ['boulevard', 'Avenue'],
        ['highway', 'Highway'],
        ['causeway', 'Causeway'],
        ['gravel', 'Gravel'],
        ['dirt', 'Dirt'],
      ],
      p.style,
      (s) => (p.style = s as MapEdge['style']),
    );
    const lanes = ['1', '2', '3', '4'].map((n) => [n + ',' + n, n]);
    if (!p.lanes[0] || !p.lanes[1]) lanes.push([p.lanes.join(','), 'One way']);
    menu('laneCount', lanes, p.lanes.join(','), (s) => (p.lanes = s.split(',').map(Number) as [number, number]));
    menu(
      'barriers',
      [
        ['open', 'None'],
        ['closed', 'Both ends'],
        ['pedestrian', 'Pedestrian'],
      ],
      p.access ?? 'open',
      (s) => {
        if (s === 'open') delete p.access;
        else p.access = s as MapEdge['access'];
      },
    );
    menu(
      'bank',
      [
        ['-1', 'Left'],
        ['1', 'Right'],
      ],
      String(this.side),
      (s) => (this.side = Number(s)),
    );
    const width = this.get('breadth'),
      level = this.get('level');
    width.value = String(p.width);
    level.value = String(p.deck?.height ?? 0);
    width.oninput = () => {
      p.width = width.valueAsNumber;
      h.draw();
    };
    level.oninput = () => {
      const height = level.valueAsNumber;
      if (height) p.deck = { height, ramp: [7 * height, 7 * height] };
      else delete p.deck;
      h.draw();
    };
    this.get('dropRoad').disabled = !road;
    this.get('dropRoad').onclick = () => {
      if (h.edit((n) => removeStreet(n, p.id))) this.show();
    };
    this.get('rewind').onclick = () => {
      if (!road || this.points.length > 2) this.points.splice(road ? -2 : -1, 1);
      h.draw();
    };
    this.get('drawStreet').onclick = () => this.show();
    this.get('applyPlan').onclick = () => {
      if (!width.checkValidity() || !level.checkValidity() || !Number.isFinite(p.width) || !level.value)
        return h.say('Check the width and deck height.');
      let next = '';
      if (
        h.edit((n) => {
          next = applyStreet(n, this.points, p, this.radius);
        })
      )
        this.show(next);
    };
    this.panel.parentElement!.scrollTop = 0;
    h.say(road ? 'Drag a dot or tap a new bend · Finish saves' : 'Tap points or draw a road · Finish saves');
    h.draw();
  }
  down(pointer: number, q: Point) {
    if (this.stroke) {
      this.cancel();
      return;
    }
    const index = this.points.findIndex((p) => gap(p, q) * this.host.unit() <= 12);
    // A dot moves by as much as the finger does, once that is a drag: a tap leaves it where it is.
    const grab = index < 0 ? undefined : { at: q, dot: this.points[index] };
    this.stroke = { before: this.points.slice(), index, pointer, grab };
    if (index < 0) {
      if (this.editing) {
        const { i } = closest(this.area ? [...this.points, this.points[0]] : this.points, q);
        this.points.splice(i, 0, q);
        this.stroke.index = i;
      } else strokePoint(this.points, q, 'down');
    }
    this.host.draw();
  }
  move(pointer: number, q: Point, up = false) {
    const s = this.stroke;
    if (!s || s.pointer !== pointer) return;
    if (s.index >= 0) {
      const { at, dot } = s.grab ?? { at: q, dot: q };
      if (this.points[s.index] !== dot || gap(at, q) * this.host.unit() > 5)
        this.points[s.index] = { x: dot.x + q.x - at.x, z: dot.z + q.z - at.z };
    }
    else strokePoint(this.points, q, up ? 'up' : 'move');
    if (up) {
      this.stroke = undefined;
      if (!this.area && !this.profile?.id) {
        const i = this.points.length - 1;
        for (const k of [0, i]) {
          const { x, z } = snapToStreet(this.host.map(), this.points[k], this.radius).point;
          this.points[k] = { x, z };
        }
      }
    }
    this.host.draw();
  }
  cancel() {
    if (this.stroke) this.points = this.stroke.before;
    this.stroke = undefined;
    this.host.draw();
  }
  draw(ctx: CanvasRenderingContext2D) {
    if (!this.open) return;
    const p = this.profile;
    const pts = this.points.map(this.host.screen);
    const half = Math.max(2, (Math.min(100, p?.width || 3) * this.host.unit()) / 2);
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    const line = (v: typeof pts, color: string, w: number) => {
      ctx.beginPath();
      for (const q of v) ctx.lineTo(q.x, q.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.stroke();
    };
    if (!p) {
      line(pts, '#83ffe0', 2);
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle =
        this.area === 'areas' ? '#ffd06944' : this.get('ground').value === 'water' ? '#27bdf880' : '#76d59066';
      ctx.fill();
    } else {
      line(pts, p.deck ? '#ffbc52' : '#d7e6ee', half * 2 + 3);
      line(pts, p.access ? '#a44742' : '#32566c', half * 2);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1],
          b = pts[i],
          r = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const x = (b.x - a.x) / r,
          y = (b.y - a.y) / r;
        line(
          [a, b].map((q) => ({ x: q.x - y * half * this.side, y: q.y + x * half * this.side })),
          '#62ffce',
          3,
        );
        if (r < 24) continue;
        ctx.save();
        ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
        ctx.rotate(Math.atan2(y, x));
        line(
          [
            { x: -4, y: -4 },
            { x: 4, y: 0 },
            { x: -4, y: 4 },
          ],
          '#ffda8c',
          2,
        );
        ctx.restore();
      }
    }
    pts.forEach((q, i) => {
      ctx.beginPath();
      ctx.arc(q.x, q.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = i ? '#84ffde' : '#ffbd57';
      ctx.fill();
      ctx.strokeStyle = '#112a33';
      ctx.lineWidth = 2;
      ctx.stroke();
    });
    ctx.restore();
    this.get('rewind').disabled = pts.length <= (this.editing ? (p ? 2 : 3) : 0);
  }
}
