import * as T from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  dot,
  float,
  Fn,
  If,
  frontFacing,
  smoothstep,
  mix,
  positionWorld,
  positionLocal,
  modelViewMatrix,
  cameraProjectionMatrix,
  screenCoordinate,
  select,
  texture,
  uv,
  vec3,
  vec4,
} from 'three/tsl';
import { bayer4 } from '../../webgpu/foliage/impostor';
import { interiorRoom } from '../../world/interiorRoom';
import { sample } from './layout';
import {
  atlasSide,
  bakeHouse,
  extent,
  materialPixels,
  patch,
  tint,
  turns,
  weather,
  uvCorners,
  type Cottage,
  type Patch,
} from './paint';
import type { Distance, Panel } from './surface';
import type { Steps } from '../../core/steps';

export interface CottageSite {
  house: Cottage;
  x: number;
  y: number;
  z: number;
  turn?: number;
  force?: Distance;
}
type Batch = 'shell' | 'glass' | 'picture' | 'elevation';
interface Range {
  house: number;
  level: Distance;
  first: number;
  end: number;
  lo: number;
  hi: number;
  last: number;
}
function finish(kind: Batch, sheet: T.DataTexture, night: boolean) {
  const mat = new T.MeshBasicNodeMaterial({ side: T.DoubleSide, alphaTest: 0.4 });
  const fade = attribute<'float'>('fade', 'float'),
    threshold = bayer4(screenCoordinate.xy);
  const keep = select(fade.greaterThanEqual(0), fade.greaterThan(threshold), fade.abs().lessThanEqual(threshold));
  const color = attribute<'vec3'>('tint', 'vec3');
  const painted = texture(sheet, uv());
  if (kind === 'elevation' || kind === 'picture') {
    // A moving checkerboard is visible across a doorway even at 60 metres.
    // Lay the painted elevation over the intact mesh instead. Moving toward
    // the eye along each sightline keeps the footprint exactly registered.
    mat.transparent = true;
    mat.side = T.FrontSide;
    mat.depthWrite = kind === 'picture';
    mat.alphaTest = 0.002;
    const view = modelViewMatrix.mul(vec4(positionLocal, 1));
    const bias = kind === 'elevation' ? float(0.008) : select(fade.lessThan(1), 0.065, 0);
    mat.vertexNode = cameraProjectionMatrix.mul(vec4(view.xyz.mul(float(1).sub(bias)), 1));
  }
  if (kind === 'elevation') {
    mat.colorNode = painted.rgb;
    mat.opacityNode = fade;
  } else if (kind === 'glass') {
    const ray = positionWorld.sub(cameraPosition).normalize();
    const pane = attribute<'vec4'>('pane', 'vec4');
    mat.colorNode = Fn(() => {
      const room = interiorRoom({
        gx: uv().x.sub(0.5).mul(pane.z),
        gy: uv().y.mul(pane.w).add(0.87),
        width: pane.z.add(1.7),
        height: float(2.7),
        depth: 3.3,
        rx: dot(ray, vec3(pane.x, 0, pane.y)),
        ry: ray.y,
        rz: dot(ray, vec3(pane.y, 0, pane.x.negate())),
        h1: color.x,
        h2: color.y,
        h3: color.z,
        night: float(night ? 1 : 0),
        time: float(0),
        lit: float(night ? 1 : 0.09),
        dayGain: 0.26,
        lampGain: 1.35,
        half: pane.z.mul(0.5),
        lo: float(0.87),
        hi: pane.w.add(0.87),
      });
      return room.radiance.add(vec3(0.032, 0.047, 0.065).mul(uv().y));
    })();
    mat.opacityNode = select(keep, 1, 0);
  } else if (kind === 'picture') {
    const other = texture(sheet, attribute<'vec2'>('nextView', 'vec2'));
    const two = mix(painted, other, color.x);
    mat.colorNode = two.rgb.div(two.a.max(0.25));
    mat.opacityNode = two.a.mul(fade);
  } else {
    const stain = attribute<'vec3'>('weather', 'vec3');
    const room = attribute<'vec4'>('daylight', 'vec4');
    mat.colorNode = Fn(() => {
      const surface = painted.rgb
        .mul(color)
        .mul(mix(stain, vec3(1), painted.a))
        .toVar();
      if (!night) {
        // Only the floor and the inside of the rear plaster receive this
        // inexpensive projection. The timber grain stays visible in the light.
        const x = room.x.mul(10),
          depth = room.y.mul(10);
        If(room.z.greaterThan(0.5), () => {
          const edge = x.sub(depth.mul(0.34)).abs();
          const beam = smoothstep(0.38, 0.6, edge)
            .oneMinus()
            .mul(smoothstep(3.1, 4.3, depth).oneMinus());
          const spill = float(1).div(x.mul(x).add(depth.mul(depth)).mul(0.27).add(1));
          surface.assign(
            painted.rgb.mul(
              vec3(0.42, 0.43, 0.49)
                .add(vec3(0.78, 0.72, 0.61).mul(spill))
                .add(vec3(2.45, 2.24, 1.87).mul(beam).mul(room.w)),
            ),
          );
        });
        If(room.z.lessThan(-0.5).and(frontFacing.not()), () => {
          const across = x.sub(1.6).add(depth.mul(0.48));
          const bounce = float(1).div(across.mul(across).mul(0.55).add(depth.mul(depth).mul(0.36)).add(1));
          surface.addAssign(
            painted.rgb
              .mul(vec3(0.57, 0.45, 0.32))
              .mul(bounce)
              .mul(room.w.mul(0.6).add(0.4)),
          );
        });
      }
      return surface;
    })();
    mat.opacityNode = select(keep, 1, 0);
  }
  return mat;
}
function coord(p: Patch, u: number, v: number) {
  return [(p.x + 2.5 + (p.size - 5) * u) / atlasSide, (p.y + 2.5 + (p.size - 5) * v) / atlasSide];
}
function batch(kind: Batch, sites: CottageSite[], sheet: T.DataTexture, night: boolean) {
  const positions: number[] = [],
    colors: number[] = [],
    tex: number[] = [],
    stains: number[] = [],
    daylight: number[] = [],
    panes: number[] = [],
    indices: number[] = [];
  const ranges: Range[] = [];
  const large = sites.length <= 4;
  const doors = sites.map(({ house, turn = 0 }) => {
    const door = house.plan.openings.find((o) => o.door)!;
    return { middle: (door.left + door.right) / 2, sun: Math.max(0, Math.cos(turn) - 1.5 * Math.sin(turn)) };
  });
  function add(f: Panel, i: number) {
    const { house, x, y, z, turn = 0 } = sites[i],
      cs = Math.cos(turn),
      sn = Math.sin(turn);
    const first = positions.length / 3;
    const col = tint(house.recipe, f, night, turn);
    const patina = weather(house.recipe, f, turn).map((v) => v ** 2.2);
    const [a, b, c] = f.corners;
    const glass = kind === 'glass',
      map = patch(f.paint, i, f.tile, large),
      corners = uvCorners(f, house.recipe);
    const width = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const dx = glass ? (b[0] - a[0]) / width : 0,
      dz = glass ? (b[2] - a[2]) / width : 0;
    const floor = f.paint === 'floor' && f.corners.every((p) => p[1] === 0);
    const rear = f.paint === 'lime' && f.corners.every((p) => Math.abs(p[2] + house.recipe.depth / 2) < 0.0001);
    for (const [j, [u, v, w]] of f.corners.entries()) {
      positions.push(x + cs * u + sn * w, y + v, z + cs * w - sn * u);
      const [s, t] = corners[j];
      if (glass) {
        panes.push(cs * dx + sn * dz, cs * dz - sn * dx, width, c[1] - a[1]);
        colors.push(
          sample(house.recipe.seed, f.tile),
          sample(house.recipe.seed, f.tile + 100),
          0.2 + 0.8 * sample(house.recipe.seed, f.tile + 200),
        );
        tex.push(s, t);
      } else {
        if (kind === 'shell') {
          stains.push(...patina);
          // Normalised signed bytes carry two local distances in metres,
          // the receiver and the amount of sun facing the doorway.
          if (!night) {
            const { middle, sun } = doors[i];
            if (floor || rear)
              daylight.push(
                Math.round((u - middle) * 12.7),
                Math.round((floor ? house.recipe.depth / 2 - w : v) * 12.7),
                floor ? 127 : -127,
                Math.round(Math.min(1, sun) * 127),
              );
            else daylight.push(0, 0, 0, 0);
          }
        }
        colors.push(...col.map((k) => k ** 2.2));
        tex.push(...coord(map, s, t));
      }
      if (j >= 2) indices.push(first, first + j - 1, first + j);
    }
  }
  for (const [i, site] of sites.entries()) {
    for (const level of [0, 1, 2, 3] as const) {
      if ((kind === 'picture') !== (level === 3)) continue;
      const lo = positions.length / 3,
        first = indices.length;
      for (const panel of site.house.levels[level].panels)
        if (kind === 'elevation' ? panel.paint === 'facade' : (kind === 'glass') === (panel.paint === 'glass'))
          add(panel, i);
      if (indices.length > first)
        ranges.push({ house: i, level, lo, hi: positions.length / 3, first, end: indices.length, last: NaN });
    }
  }
  const g = new T.BufferGeometry(),
    mat = finish(kind, sheet, night);
  const pos = new T.Float32BufferAttribute(positions, 3),
    uv0 = new T.Float32BufferAttribute(tex, 2),
    color = new T.Float32BufferAttribute(colors, 3);
  const uv1 = new T.Float32BufferAttribute(kind === 'picture' ? tex : [], 2);
  const fades = new T.BufferAttribute(new Float32Array(pos.count).fill(1), 1);
  g.setAttribute('position', pos);
  if (kind === 'shell') g.setAttribute('weather', new T.Float32BufferAttribute(stains, 3));
  if (kind === 'shell' && !night) g.setAttribute('daylight', new T.Int8BufferAttribute(daylight, 4, true));
  g.setAttribute('tint', color);
  g.setAttribute('uv', uv0);
  g.setAttribute('fade', fades);
  if (kind === 'glass') g.setAttribute('pane', new T.Float32BufferAttribute(panes, 4));
  if (kind === 'picture') g.setAttribute('nextView', uv1);
  const full = new Uint32Array(indices);
  const selected = new T.BufferAttribute(full.slice(), 1);
  g.setIndex(selected);
  const mesh = new T.Mesh(g, mat);
  mesh.frustumCulled = false;
  const sizes = sites.map((s) => extent(s.house));
  // Where each view of each house lies on the sheet, looked up once.
  const views = kind === 'picture' ? new Float32Array(sites.length * turns * 4) : undefined;
  if (views)
    for (let i = 0; i < sites.length; i++)
      for (let k = 0; k < turns; k++) {
        const p = patch('portrait', i, k, large);
        views.set([...coord(p, 0, 0), ...coord(p, 1, 1)], (i * turns + k) * 4);
      }
  const eye = new T.Vector3(NaN);
  function update(camera: T.Camera, weights: number[][]) {
    let active = 0,
      dirty = false,
      changed = false;
    const moved = kind === 'picture' && !eye.equals(camera.position);
    if (moved) eye.copy(camera.position);
    for (const r of ranges) {
      const w = weights[r.house];
      let weight = w[r.level];
      if (kind === 'elevation') weight = w[2] < 0 ? 1 + w[2] : 0;
      else if (kind === 'picture' && weight < 0) weight = 1 + weight;
      else if (r.level === 1 && w[2] < 0) weight = 1;
      else if (r.level === 2) weight = w[2] > 0 ? 1 : 0;
      if ((weight !== 0) !== (r.last !== 0) || Number.isNaN(r.last)) changed = true;
      if (weight !== r.last) {
        r.last = weight;
        if (weight !== 0) {
          fades.array.fill(weight, r.lo, r.hi);
          dirty = true;
        }
      }
      if (!weight) continue;
      if (views && (moved || changed)) {
        const { x, y, z, turn = 0 } = sites[r.house],
          angle = Math.atan2(camera.position.x - x, camera.position.z - z);
        const a = ((angle - turn) * turns) / (2 * Math.PI),
          k = ((Math.floor(a) % turns) + turns) % turns;
        const width = sizes[r.house][0],
          height = sizes[r.house][1];
        const one = (r.house * turns + k) * 4,
          two = (r.house * turns + ((k + 1) % turns)) * 4;
        for (let j = 0; j < 4; j++) {
          const u = j === 1 || j === 2 ? 1 : 0,
            v = j > 1 ? 1 : 0;
          const offset = (u - 0.5) * width;
          pos.setXYZ(r.lo + j, x + offset * Math.cos(angle), y - 0.22 + v * height, z - offset * Math.sin(angle));
          color.setX(r.lo + j, a - Math.floor(a));
          uv0.setXY(r.lo + j, views[one + u * 2], views[one + 1 + v * 2]);
          uv1.setXY(r.lo + j, views[two + u * 2], views[two + 1 + v * 2]);
        }
      }
    }
    if (changed) {
      for (const r of ranges)
        if (r.last !== 0) {
          selected.array.set(full.subarray(r.first, r.end), active);
          active += r.end - r.first;
        }
      selected.needsUpdate = true;
      g.setDrawRange(0, active);
      mesh.visible = active > 0;
    }
    if (dirty) fades.needsUpdate = true;
    if (views && mesh.visible && (moved || changed))
      pos.needsUpdate = uv0.needsUpdate = uv1.needsUpdate = color.needsUpdate = true;
    return g.drawRange.count / 3;
  }
  return {
    mesh,
    update,
    dispose() {
      mesh.removeFromParent();
      g.dispose();
      mat.dispose();
    },
  };
}

export function houseWeights(distance: number, force?: Distance, w = [0, 0, 0, 0]) {
  w.fill(0);
  if (force !== undefined) {
    w[force] = 1;
    return w;
  }
  for (const [i, edge] of [21, 58, 138].entries()) {
    if (distance < edge * 0.88) {
      w[i] = 1;
      return w;
    }
    if (distance < edge * 1.12) {
      const f = (distance / edge - 0.88) / 0.24;
      w[i] = 1 - f;
      w[i + 1] = -w[i];
      return w;
    }
  }
  w[3] = 1;
  return w;
}
/** One sheet and up to four draws for a cluster of up to forty houses. */
export function* villageSteps(sites: CottageSite[], night = false): Steps<ReturnType<typeof village>> {
  if (!sites.length || sites.length > 40) throw Error('A cottage batch holds 1–40 houses');
  const data = materialPixels();
  yield 'paint';
  for (const [i, site] of sites.entries()) {
    bakeHouse(data, site.house, i, night, sites.length <= 4, site.turn);
    yield 'elevations and horizon pictures';
  }
  return village(sites, data, night);
}
function village(sites: CottageSite[], data: Uint8Array, night: boolean) {
  const sheet = new T.DataTexture(data, atlasSide, atlasSide);
  sheet.colorSpace = T.SRGBColorSpace;
  sheet.minFilter = T.LinearMipMapLinearFilter;
  sheet.generateMipmaps = true;
  sheet.anisotropy = 4;
  sheet.magFilter = T.LinearFilter;
  sheet.needsUpdate = true;
  const group = new T.Group();
  const batches = (['shell', 'glass', 'picture', 'elevation'] as const).map((kind) =>
    batch(kind, sites, sheet, night),
  );
  group.add(...batches.map((b) => b.mesh));
  const weights = sites.map(() => [0, 0, 0, 0]);
  const cost = { triangles: 0, draws: 0 };
  /** Choose the detail of every house for this eye. The result is the same object each time. */
  function update(camera: T.Camera) {
    const eye = camera.position;
    for (let i = 0; i < sites.length; i++) {
      const { x, y, z, force } = sites[i];
      houseWeights(Math.hypot(x - eye.x, y - eye.y, z - eye.z), force, weights[i]);
    }
    cost.triangles = cost.draws = 0;
    for (const b of batches) {
      cost.triangles += b.update(camera, weights);
      if (b.mesh.visible) cost.draws++;
    }
    return cost;
  }
  return {
    group,
    update,
    async warm(renderer: T.WebGPURenderer, scene: T.Scene, camera: T.Camera) {
      // Compile every batch, including the horizon when the tour starts at the gate.
      for (const b of batches) b.mesh.visible = true;
      await renderer.compileAsync(scene, camera);
      update(camera);
    },
    dispose() {
      group.removeFromParent();
      for (const b of batches) b.dispose();
      sheet.dispose();
    },
  };
}
