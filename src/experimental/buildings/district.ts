import { bayer4 } from '../../webgpu/foliage/impostor';
import { landmarkFront } from './landmarks';
import { cityFront } from './city';
import { millFront } from './works';
import { towerGlass } from './tower';
import * as T from 'three/webgpu';
import { interiorRoom } from '../../world/interiorRoom';
import {
  attribute,
  screenCoordinate,
  select,
  Fn,
  If,
  float,
  cameraPosition,
  positionWorld,
  dot,
  fwidth,
  mix,
  texture,
  smoothstep,
  vec2,
  vec3,
} from 'three/tsl';
import { hex, streetFront } from './fronts';
import { tone, type Face, type Parcel } from './parcel';
import type { Point } from './layout';
import type { Distance } from './surface';
import type { Steps } from '../../core/steps';

export type Lot = { building: Parcel; x: number; z: number; y?: number; turn?: number; force?: Distance; priority?: number };
type Rect = [number, number, number, number];
const views = 8;

function paintFacade(
  c: CanvasRenderingContext2D,
  site: Parcel,
  w: Parcel['facades'][number],
  rect: Rect,
  hour: number,
) {
  const [a, b, width, height] = rect;
  c.save();
  c.translate(a, b);
  c.scale(width / w.width, height / w.height);
  c.beginPath();
  c.rect(0, 0, w.width, w.height);
  c.clip();
  if (site.recipe.kind === 'tower' || site.recipe.kind === 'stone')
    towerGlass(c, site.recipe, w.width, w.height, hour);
  else if (site.recipe.kind === 'factory') millFront(c, site, w, hour);
  else if (w.finish === 'landmark' || w.finish === 'sign') landmarkFront(c, site, w, hour);
  else if (w.finish) cityFront(c, site, w, hour);
  else streetFront(c, site, w, hour);
  c.restore();
}

function paintPortrait(
  c: CanvasRenderingContext2D,
  atlasCanvas: HTMLCanvasElement,
  site: Parcel,
  walls: Rect[],
  rect: Rect,
  viewIdx: number,
  hour: number,
) {
  const [a, b, w, h] = rect,
    angle = (viewIdx * 2 * Math.PI) / views,
    sn = Math.sin(angle),
    cs = Math.cos(angle);
  const depth = (f: Face) => f.p.reduce((n, [x, , z]) => n + x * sn + z * cs, 0) / f.p.length;
  const proj = ([x, y, z]: Point) => [
    a + w * (0.5 + (x * cs - z * sn) / site.width),
    b + h * (1 - y / site.height),
  ];
  c.save();
  c.beginPath();
  c.rect(a, b, w, h);
  c.clip();
  for (const face of site.levels[2].slice().sort((x, y) => depth(x) - depth(y))) {
    const pts = face.p.map(proj);
    if (face.tile !== undefined) {
      const [[l, bottom], [r], [, top]] = pts;
      const [u, v, sw, sh] = walls[face.tile];
      if (r > l) c.drawImage(atlasCanvas, u, v, sw, sh, l, top, r - l, bottom - top);
    } else {
      c.fillStyle = hex(hour >= 18 || hour < 7 ? tone(face.color, 0.54) : face.color);
      c.beginPath();
      pts.forEach(([u, v]) => c.lineTo(u, v));
      c.closePath();
      c.fill();
    }
  }
  c.restore();
}

/** Shelf-pack weighted rectangles into `[0, maxW] x [0, maxH]` with uniform scale binary search. */
function packWeightedSlots(
  items: { w: number; h: number }[],
  maxW: number,
  maxH: number,
  pad = 2,
): Rect[] {
  const tryPack = (scale: number): Rect[] | null => {
    const order = items.map((it, idx) => ({ idx, rw: Math.max(4, Math.floor(it.w * scale)), rh: Math.max(4, Math.floor(it.h * scale)) }));
    order.sort((a, b) => b.rh - a.rh || b.rw - a.rw);
    const out = new Array<Rect>(items.length);
    let x = pad, y = pad, rowH = 0;
    for (const o of order) {
      if (o.rw + pad * 2 > maxW) return null;
      if (x + o.rw + pad > maxW) {
        x = pad;
        y += rowH + pad;
        rowH = 0;
      }
      if (y + o.rh + pad > maxH) return null;
      out[o.idx] = [x, y, o.rw, o.rh];
      x += o.rw + pad;
      if (o.rh > rowH) rowH = o.rh;
    }
    return out;
  };
  let lo = 0.05, hi = 30;
  let best = tryPack(lo);
  for (let it = 0; it < 18; it++) {
    const mid = (lo + hi) * 0.5;
    const packed = tryPack(mid);
    if (packed) {
      best = packed;
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return best ?? items.map(() => [0, 0, 4, 4]);
}
// Two rows of elevations and eight views around each plot. No extra
// material or render target is needed when a plot becomes a billboard.
function atlas(
  c: CanvasRenderingContext2D,
  scratch: CanvasRenderingContext2D,
  site: Parcel,
  square: Rect,
  hour: number,
) {
  const [x, y, size] = square;
  const cell = (i: number, n: number, top: number, h: number): Rect => [
    x + ((i % n) * size) / n + 2,
    y + top + Math.floor(i / n) * h + 2,
    size / n - 4,
    h - 4,
  ];
  const columns = site.recipe.kind === 'tower' ? 4 : 3;
  const rows = Math.ceil(site.facades.length / columns);
  scratch.clearRect(0, 0, size, size);
  const walls = site.facades.map((w, i) => {
    const rect = cell(i, columns, 0, (size * 0.6) / rows),
      [a, b, width, height] = rect;
    scratch.save();
    scratch.translate(a - x, b - y);
    scratch.scale(width / w.width, height / w.height);
    scratch.beginPath();
    scratch.rect(0, 0, w.width, w.height);
    scratch.clip();
    if (site.recipe.kind === 'tower' || site.recipe.kind === 'stone')
      towerGlass(scratch, site.recipe, w.width, w.height, hour);
    else if (site.recipe.kind === 'factory') millFront(scratch, site, w, hour);
    else if (w.finish === 'landmark' || w.finish === 'sign') landmarkFront(scratch,site,w,hour);
    else if (w.finish) cityFront(scratch, site, w, hour);
    else streetFront(scratch, site, w, hour);
    scratch.restore();
    return rect;
  });
  c.drawImage(scratch.canvas, x, y);
  const pictures = Array.from({ length: views }, (_, i) => {
    const rect = cell(i, 4, size * 0.6, size * 0.2);
    const [a, b, w, h] = rect,
      angle = (i * 2 * Math.PI) / views,
      sn = Math.sin(angle),
      cs = Math.cos(angle);
    const depth = (f: Face) => f.p.reduce((n, [x, , z]) => n + x * sn + z * cs, 0) / f.p.length;
    const proj = ([x, y, z]: Point) => [
      a + w * (0.5 + (x * cs - z * sn) / site.width),
      b + h * (1 - y / site.height),
    ];
    c.save();
    c.beginPath();
    c.rect(a, b, w, h);
    c.clip();
    for (const face of site.levels[2].slice().sort((a, b) => depth(a) - depth(b))) {
      const pts = face.p.map(proj);
      if (face.tile !== undefined) {
        const [[l, bottom], [r], [, top]] = pts;
        const [u, v, sw, sh] = walls[face.tile];
        if (r > l) c.drawImage(scratch.canvas, u - x, v - y, sw, sh, l, top, r - l, bottom - top);
      } else {
        c.fillStyle = hex(hour >= 18 || hour < 7 ? tone(face.color, 0.54) : face.color);
        c.beginPath();
        pts.forEach(([u, v]) => c.lineTo(u, v));
        c.closePath();
        c.fill();
      }
    }
    c.restore();
    return rect;
  });
  return { walls, pictures };
}
export interface DistrictOptions {
  /** Optional smaller atlas for the phone town preview. */
  atlasSide?: 768 | 1536 | 2048 | 4096;
  /** Optional live night blend for a daylight atlas. Zero at noon, one at night. */
  night?: T.Node<'float'>;
  /** Multiplies the painted colour: a shadow term, for example. The paint already carries the light of each side. */
  shade?: T.Node<'vec3'> | T.Node<'float'>;
  /**
   * Shelf-pack main-street front facades with higher texel density and far/back facades smaller
   * within the same `atlasSide` memory budget.
   */
  prioritizeFronts?: boolean;
  /** Optional physical wall shader receiving `(surfaceTint, emissiveMask)` for true lamp-driven night shading. */
  wallShade?: (surface: T.Node<'vec3'>, emissive: T.Node<'float'>) => T.Node<'vec3'>;
  /** Anisotropy on the district facade sheet texture. */
  anisotropy?: number;
}
export function* districtSteps(
  sites: Lot[],
  hour = 13,
  options: DistrictOptions = {},
): Steps<ReturnType<typeof finish>> {
  if (!sites.length || sites.length > 60 || !Number.isFinite(hour) || hour < 0 || hour >= 24)
    throw Error('Use 1–60 lots and hour 0–23');
  const canvas = document.createElement('canvas'),
    side = options.atlasSide ?? (sites.length <= 4 ? 1536 : 4096);
  const across = Math.ceil(Math.sqrt(sites.length)),
    size = Math.floor((side - 8) / across / 12) * 12;
  canvas.width = canvas.height = side;
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  const small = document.createElement('canvas');
  small.width = size;
  small.height = Math.ceil(size * 0.6);
  const scratch = small.getContext('2d', { willReadFrequently: true })!;
  c.fillStyle = 'white';
  c.fillRect(side - 8, side - 8, 8, 8);
  const positions: number[] = [],
    masonry: number[] = [],
    panes: number[] = [],
    colors: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const ink = new T.Color(),
    dusk = hour >= 18 || hour < 7;
  let packedWalls: Rect[][] | null = null;
  let packedPortraits: Rect[][] | null = null;
  if (options.prioritizeFronts) {
    const items: { w: number; h: number }[] = [];
    const wallMap: number[][] = [];
    const portMap: number[][] = [];
    for (const { building: p, priority = 1 } of sites) {
      const wm: number[] = [];
      for (const [fi, f] of p.facades.entries()) {
        const aspect = Math.max(0.45, Math.min(3.5, f.width / Math.max(1, f.height)));
        const isSign = f.finish === 'sign';
        const weight = isSign
          ? 2.2
          : priority >= 3
            ? (f.front ? 3.2 : fi === 2 ? 0.40 : 2.15)
            : priority >= 2
              ? (f.front ? 1.50 : fi === 2 ? 0.38 : 0.72)
              : (f.front ? 0.56 : 0.32);
        const h = weight * (f.height > 7 ? 1.0 : 0.85);
        wm.push(items.push({ w: h * aspect, h }) - 1);
      }
      wallMap.push(wm);
      const pm: number[] = [];
      const pWeight = priority >= 3 ? 0.28 : 0.20;
      for (let v = 0; v < views; v++) pm.push(items.push({ w: pWeight, h: pWeight * 0.78 }) - 1);
      portMap.push(pm);
    }
    const slots = packWeightedSlots(items, side - 12, side - 12, 2);
    packedWalls = wallMap.map((row) => row.map((idx) => slots[idx]));
    packedPortraits = portMap.map((row) => row.map((idx) => slots[idx]));
  }
  const data = [];
  for (const [i, { x, y = 0, z, turn = 0, building: p }] of sites.entries()) {
    let walls: Rect[];
    let pictures: Rect[];
    if (packedWalls && packedPortraits) {
      walls = packedWalls[i];
      for (const [fi, f] of p.facades.entries()) paintFacade(c, p, f, walls[fi], hour);
      pictures = packedPortraits[i];
      for (let v = 0; v < views; v++) paintPortrait(c, canvas, p, walls, pictures[v], v, hour);
    } else {
      ({ walls, pictures } = atlas(
        c,
        scratch,
        p,
        [(i % across) * size, Math.floor(i / across) * size, size, size],
        hour,
      ));
    }
    // Each dusk tower gets a strip in the atlas gutter, one texel per
    // floor. Average in linear light so the skyline keeps its brightness.
    const strip = i * 60;
    if (dusk && p.recipe.kind === 'tower') {
      const [u, v, w, h] = walls[0];
      const width = Math.floor(w),
        height = Math.floor(h);
      const pixels = scratch.getImageData(
        Math.floor(u) % size,
        Math.floor(v) - Math.floor(i / across) * size,
        width,
        height,
      ).data;
      const toneMap = Array.from(
          { length: 256 },
          (_, i) => new T.Color().setRGB(i / 255, 0, 0, T.SRGBColorSpace).r,
        ),
        sum = new T.Color();
      for (let floor = 0; floor < p.recipe.floors; floor++) {
        const y0 = height - Math.round(((floor + 1) * height) / p.recipe.floors);
        const y1 = height - Math.round((floor * height) / p.recipe.floors);
        sum.setRGB(0, 0, 0);
        for (let k = y0 * width * 4; k < y1 * width * 4; k += 4) {
          sum.r += toneMap[pixels[k]];
          sum.g += toneMap[pixels[k + 1]];
          sum.b += toneMap[pixels[k + 2]];
        }
        c.fillStyle = sum.multiplyScalar(1 / (width * (y1 - y0))).getStyle();
        c.fillRect(strip + floor, side - 3, 1, 3);
      }
      c.fillRect(strip + p.recipe.floors, side - 3, 60 - p.recipe.floors, 3);
    }
    const cs = Math.cos(turn),
      sn = Math.sin(turn);
    // A directional colour and roof angle per elevation, baked once. The
    // reflected sky line then follows the eye without a second scene pass.
    const horizon =
      p.recipe.kind === 'tower'
        ? p.facades.map((_, side) => {
            const angle = turn + (side * Math.PI) / 2,
              nx = Math.sin(angle),
              nz = Math.cos(angle);
            let reach = 140,
              height = 0,
              tint = 0x405667;
            for (const other of sites) {
              const dx = other.x - x,
                dz = other.z - z,
                along = nx * dx + nz * dz;
              if (along <= 0 || along >= reach || Math.abs(dx * nz - dz * nx) > other.building.width * 0.6)
                continue;
              reach = along;
              height = other.building.height + (other.y ?? 0);
              const k = other.building.recipe.kind;
              tint = k === 'brick' || k === 'factory' ? 0x965646 : k === 'tower' ? 0x52758d : 0xb5a58a;
            }
            return { nx, nz, reach, height, tint };
          })
        : [];
    const ranges = p.levels.map((faces) => {
      const start = indices.length,
        first = positions.length / 3;
      for (const f of faces) {
        const base = positions.length / 3;
        const [l, b, r, t] = f.uv ?? [0, 0, 1, 1];
        const tile = f.tile === undefined ? undefined : walls[f.tile];
        const reflected = f.tile !== undefined && !f.pane ? horizon[f.tile] : undefined;
        ink.setHex(
          reflected ? reflected.tint : dusk && !tile && f.color !== 0xff3526 ? tone(f.color, 0.54) : f.color,
        );
        for (const [k, [a, h, d]] of f.p.entries()) {
          positions.push(x + cs * a + sn * d, h + y, z + cs * d - sn * a);
          colors.push(ink.r, ink.g, ink.b);
          const facade = f.tile === undefined ? undefined : p.facades[f.tile];
          const brick = facade?.finish === 'brick' || facade?.finish === 'works';
          if (reflected) {
            panes.push(reflected.nx, reflected.nz, (reflected.height - h - y) / reflected.reach, p.recipe.glass);
            masonry.push(
              (k === 0 || k === 3 ? l : r) * (p.recipe.spacing && facade ? facade.bays : p.recipe.bays),
              h / p.recipe.storey,
              -2 - strip,
            );
          } else if (f.pane) {
            const [w, height] = f.pane;
            const tx = (f.p[1][0] - f.p[0][0]) / w,
              tz = (f.p[1][2] - f.p[0][2]) / w;
            panes.push(cs * tx + sn * tz, cs * tz - sn * tx, w, height);
            masonry.push(k === 0 || k === 3 ? 0 : 1, k < 2 ? 0 : 1, -1);
          } else {
            panes.push(0, 0, 0, 0);
            masonry.push(brick ? facade.width * (k === 0 || k === 3 ? l : r) : 0, h, brick ? 1 : 0);
          }
          if (tile) {
            const [u, v, w, h] = tile;
            uv.push(
              (u + 0.5 + (w - 1) * (k === 0 || k === 3 ? l : r)) / side,
              1 - (v + 0.5 + (h - 1) * (1 - (k < 2 ? b : t))) / side,
            );
          } else uv.push(1 - 4 / side, 4 / side);
          if (k >= 2) indices.push(base, base + k - 1, base + k);
        }
      }
      return { start, end: indices.length, first, limit: positions.length / 3 };
    });
    const vertex = positions.length / 3;
    for (let j = 0; j < 4; j++) {
      positions.push(0, 0, 0);
      uv.push(0, 0);
      colors.push(1, 1, 1);
      masonry.push(0, 0, 0);
      panes.push(0, 0, 0, 0);
    }
    ranges.push({ start: indices.length, end: indices.length + 6, first: vertex, limit: vertex + 4 });
    indices.push(vertex, vertex + 1, vertex + 2, vertex, vertex + 2, vertex + 3);
    data.push({ ranges, pictures, vertex });
    yield 'Paint lot ' + (i + 1);
  }
  return finish(
    sites,
    canvas,
    data,
    positions,
    colors,
    uv,
    masonry,
    panes,
    dusk,
    new Uint32Array(indices),
    options.shade,
    options.night,
    options.wallShade,
    options.anisotropy,
  );
}
export function createDistrictMaterial(
  sheet: T.Texture,
  atlasWidth: number,
  atlasHeight: number,
  dusk: boolean,
  shade?: DistrictOptions['shade'],
  night?: DistrictOptions['night'],
  wallShade?: DistrictOptions['wallShade'],
) {
  const mat = new T.MeshBasicNodeMaterial({ side: T.DoubleSide, alphaTest: 0.35 });
  const paint = texture(sheet);
  const phase = attribute<'float'>('transition', 'float'),
    threshold = bayer4(screenCoordinate.xy);
  const keep = select(
    phase.greaterThanEqual(0),
    phase.greaterThan(threshold),
    phase.abs().lessThanEqual(threshold),
  );
  mat.opacityNode = select(keep, paint.a, 0);
  mat.colorNode = Fn(() => {
    const wall = attribute<'vec3'>('masonry', 'vec3');
    // 215 × 65 mm face, 10 mm bed and head joints. Work in metres, so
    // packing forty facades never scales up a brick to the atlas pixel size.
    const row = wall.y.div(0.075);
    const col = wall.x.div(0.225).add(row.floor().mod(2).mul(0.5));
    const size = fwidth(wall.xy).div(vec2(0.225, 0.075));
    const resolved = smoothstep(0.11, 0.32, size.x.max(size.y)).oneMinus().mul(wall.z);
    const clay = smoothstep(0.045, 0.115, paint.r.sub(paint.g)).mul(smoothstep(0.4, 0.68, paint.g).oneMinus());
    const joint = smoothstep(0.04, 0.09, row.fract().sub(0.5).abs().oneMinus().sub(0.5)).mul(
      smoothstep(0.01, 0.035, col.fract().sub(0.5).abs().oneMinus().sub(0.5)),
    );
    const shadeVal = row.floor().mul(13).add(col.floor().mul(7)).mod(11).mul(0.018).add(0.89);
    const pigment = mix(paint.rgb.mul(0.68).add(vec3(0.13, 0.12, 0.105)), paint.rgb.mul(shadeVal), joint);
    const surface = mix(paint.rgb, pigment, resolved.max(0).mul(clay)).toVar();
    const pane = attribute<'vec4'>('pane', 'vec4');
    const delta = positionWorld.sub(cameraPosition);
    const dist = delta.length();
    If(wall.z.add(1).abs().lessThan(0.5).and(dist.lessThan(28)), () => {
      const ray = delta.normalize();
      const room = interiorRoom({
        gx: wall.x.sub(0.5).mul(pane.z),
        gy: wall.y.mul(pane.w).add(0.7),
        width: pane.z.add(1.4),
        height: pane.w.add(1.16),
        depth: 3.6,
        rx: dot(ray, vec3(pane.x, 0, pane.y)),
        ry: ray.y,
        rz: dot(ray, vec3(pane.y, 0, pane.x.negate())),
        h1: pane.z.mul(7.63).fract(),
        h2: pane.w.mul(2.13).fract(),
        h3: pane.z.mul(5.23).fract(),
        night: night ?? float(dusk ? 1 : 0),
        time: float(0),
        lit: night
          ? mix(float(0.1), smoothstep(0.25, 0.72, pane.z.mul(7.63).fract()), night)
          : dusk
            ? smoothstep(0.15, 0.55, paint.r)
            : float(0.1),
        dayGain: 0.46,
        lampGain: 1.42,
        half: pane.z.mul(0.5),
        lo: float(0.7),
        hi: pane.w.add(0.7),
      });
      const depth = smoothstep(12, 28, dist).oneMinus().mul(0.68);
      surface.assign(mix(surface, room.radiance, depth));
    });
    // Derivatives must be evaluated outside the divergent glass branch.
    const span = fwidth(wall.xy).toVar();
    const tint = attribute<'vec3'>('color', 'vec3');
    const result = surface.mul(tint).toVar();
    // Varyings are perspective interpolated, even for a constant pane ID.
    If(wall.z.lessThan(-1.5), () => {
      const ray = delta.normalize();
      const variation = wall.x.floor().mul(0.337).add(wall.y.floor().mul(0.749)).fract();
      const cosine = dot(ray, vec3(pane.x, 0, pane.y))
        .abs()
        .max(0.14);
      const slope = ray.y.div(cosine).sub(pane.z).add(variation.sub(0.5).mul(0.06));
      const sky = dusk ? vec3(0.14, 0.15, 0.29) : vec3(0.53, 0.79, 0.96);
      const reflected = mix(tint.mul(dusk ? 0.12 : 0.56), sky, smoothstep(-0.08, 0.12, slope));
      const weight = cosine.oneMinus().mul(0.36).add(0.21).add(variation.mul(0.12));
      const glass = smoothstep(0.02, 0.08, pane.w.sub(wall.y.fract())).mul(
        smoothstep(0.25, 0.6, paint.r).oneMinus(),
      );
      result.assign(mix(surface, reflected, weight.mul(glass)));
      if (dusk) {
        // Begin at four pixels per bay. Below two pixels, filter the
        // floor strip vertically too, including on the non-mipmapped atlas.
        const small = smoothstep(0.25, 0.5, span.x.max(span.y));
        const x = wall.z.negate().sub(2).add(wall.y.max(0.5).min(59.5));
        const mean = texture(sheet, vec2(x.div(atlasWidth), 1.5 / atlasHeight)).level(float(0));
        // Retain some mullions and reflected colour even on a narrow face.
        result.assign(mix(result, mean.rgb, small.mul(0.72)));
      }
    });
    if (night) {
      const window = wall.z.add(1).abs().lessThan(0.5);
      const warm = smoothstep(0.34, 0.62, pane.w.mul(7.63).fract());
      const face = result.mul(vec3(0.32, 0.29, 0.43));
      const lit = face.add(vec3(0.88, 0.44, 0.14).mul(warm));
      result.assign(mix(result, select(window, lit, face), night));
    }
    if (wallShade) {
      // Separate glowing warm windows/storefronts & backlit shop signs from painted pastel walls.
      const warmGlass = smoothstep(0.70, 0.88, paint.r)
        .mul(smoothstep(0.45, 0.62, paint.g))
        .mul(smoothstep(0.24, 0.38, paint.r.sub(paint.b)))
        .mul(smoothstep(0.68, 0.50, paint.b));
      const signCream = smoothstep(0.78, 0.92, paint.r)
        .mul(smoothstep(0.72, 0.88, paint.g))
        .mul(smoothstep(0.18, 0.32, paint.r.sub(paint.b)));
      const isWindow = wall.z.add(1).abs().lessThan(0.5);
      const emissive = select(isWindow, warmGlass.max(smoothstep(0.32, 0.65, paint.r)), warmGlass.max(signCream));
      result.assign(wallShade(result, emissive));
    } else if (shade) result.mulAssign(shade);
    return result;
  })();
  return mat;
}
function finish(
  sites: Lot[],
  canvas: HTMLCanvasElement,
  data: {
    ranges: { start: number; end: number; first: number; limit: number }[];
    pictures: Rect[];
    vertex: number;
  }[],
  positions: number[],
  colors: number[],
  uv: number[],
  masonry: number[],
  panes: number[],
  dusk: boolean,
  all: Uint32Array,
  shade: DistrictOptions['shade'],
  night: DistrictOptions['night'],
  wallShade?: DistrictOptions['wallShade'],
  anisotropy?: number,
) {
  const sheet = new T.CanvasTexture(canvas);
  sheet.colorSpace = T.SRGBColorSpace;
  // Filter subpixel glazing at oblique angles. Keep the existing 64 MiB
  // ceiling for full streets. Their smaller atlas slots already prefilter.
  sheet.generateMipmaps = canvas.width < 4096;
  sheet.minFilter = sheet.generateMipmaps ? T.LinearMipmapLinearFilter : T.LinearFilter;
  if (anisotropy) sheet.anisotropy = anisotropy;
  const mat = createDistrictMaterial(sheet, canvas.width, canvas.height, dusk, shade, night, wallShade);
  const g = new T.BufferGeometry();
  const pos = new T.Float32BufferAttribute(positions, 3),
    tex = new T.Float32BufferAttribute(uv, 2),
    index = new T.BufferAttribute(new Uint32Array(all.length), 1);
  g.setAttribute('position', pos);
  g.setAttribute('pane', new T.Float32BufferAttribute(panes, 4));
  g.setAttribute('masonry', new T.Float32BufferAttribute(masonry, 3));
  g.setAttribute('uv', tex);
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  // Complementary ordered masks give every pixel to exactly one level.
  // Only the vertices of lots in the eight metre band change on a walk.
  const phaseBuffer = new T.BufferAttribute(new Float32Array(pos.count).fill(1), 1);
  g.setAttribute('transition', phaseBuffer);
  g.setIndex(index);
  const mesh = new T.Mesh(g, mat);
  mesh.frustumCulled = false;
  // What each lot last showed. Every frame reuses these, so walking down a street makes nothing to collect.
  const n = sites.length,
    phases = new Int8Array(n).fill(-1),
    shown = new Int8Array(n).fill(-1),
    portraits = new Float32Array(n).fill(NaN);
  function setBlend(i: number, phase: number) {
    if (phase === phases[i]) return;
    if (phase !== 16 || phases[i] !== -1) {
      for (let k = 0; k < 2; k++) {
        const { first, limit } = data[i].ranges[k];
        phaseBuffer.array.fill(k === 0 || phase === 16 ? phase / 16 : -phase / 16, first, limit);
        phaseBuffer.addUpdateRange(first, limit - first);
      }
      phaseBuffer.needsUpdate = true;
    }
    phases[i] = phase;
  }
  /** Turn the flat picture of a distant lot to the eye. */
  function turnPortrait(i: number, a: number) {
    if (portraits[i] === a) return;
    portraits[i] = a;
    const { x, y = 0, z, turn = 0, building: p } = sites[i],
      { pictures, vertex } = data[i],
      k = Math.round(((a - turn) * views) / (2 * Math.PI)),
      picture = pictures[((k % views) + views) % views];
    for (let j = 0; j < 4; j++) {
      const left = j === 0 || j === 3,
        offset = (left ? -0.5 : 0.5) * p.width;
      pos.setXYZ(vertex + j, x + offset * Math.cos(a), y + (j < 2 ? 0 : p.height), z - offset * Math.sin(a));
      tex.setXY(
        vertex + j,
        (picture[0] + (left ? 0 : picture[2])) / canvas.width,
        1 - (picture[1] + (j < 2 ? picture[3] : 0)) / canvas.height,
      );
    }
    pos.addUpdateRange(vertex * 3, 12);
    tex.addUpdateRange(vertex * 2, 8);
    pos.needsUpdate = tex.needsUpdate = true;
  }
  /** Choose the detail of every lot for this eye. `only` gives all of them the same, for a shadow map drawn once. */
  function update(camera: T.Camera, only?: Distance) {
    let changed = false;
    const eye = camera.position;
    for (let i = 0; i < n; i++) {
      const { x, z, y = 0, force = only, building: p } = sites[i];
      const dx = eye.x - x,
        dz = eye.z - z,
        d = Math.hypot(dx, dz, Math.max(0, eye.y - y - p.height)),
        radius = p.width * 0.5;
      const level =
        force ??
        (d < radius + 21
          ? 0
          : d < radius + (p.recipe.kind === 'factory' ? 108 : 52)
            ? 1
            : d < Math.max(185, p.height * 6)
              ? 2
              : 3);
      const blend = force === undefined && Math.abs(d - radius - 21) < 4;
      const next = blend ? 4 : level;
      if (shown[i] !== next) changed = true;
      shown[i] = next;
      setBlend(i, blend ? Math.min(15, Math.max(1, Math.round(2 * (radius + 25 - d)))) : 16);
      if (next === 3) turnPortrait(i, Math.atan2(dx, dz));
    }
    if (changed) {
      let count = 0;
      for (let i = 0; i < n; i++) {
        const ranges = data[i].ranges,
          from = shown[i] === 4 ? 0 : shown[i],
          to = shown[i] === 4 ? 1 : shown[i];
        for (let k = from; k <= to; k++) {
          index.array.set(all.subarray(ranges[k].start, ranges[k].end), count);
          count += ranges[k].end - ranges[k].start;
        }
      }
      g.setDrawRange(0, count);
      index.clearUpdateRanges();
      index.addUpdateRange(0, count);
      index.needsUpdate = true;
    }
    return g.drawRange.count / 3;
  }
  return {
    mesh,
    sheet,
    update,
    dispose() {
      mesh.removeFromParent();
      g.dispose();
      sheet.dispose();
      mat.dispose();
      canvas.width = canvas.height = 1;
    },
  };
}
