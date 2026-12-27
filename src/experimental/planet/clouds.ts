/**
 * The planet's clouds: a picture of the whole ball's weather, made once (fronts and storms wound up by the wind), and a
 * march through a few kilometres of it with finer and finer noise as the camera comes near. The same march serves from
 * the beach, from inside and from orbit, so there is no height at which one kind of cloud is swapped for another.
 */
import * as THREE from 'three/webgpu';
import {
  abs, asin, atan, clamp, cross, dot, exp, float, floor, Fn, fract, If, length, log2, Loop, max, min, mix, normalize, pow, screenCoordinate, select, smoothstep, sqrt, step, texture, texture3D, uniform, uniformArray, uv, vec2, vec3, vec4, Break,
} from 'three/tsl';
import type { Steps } from '../../core/steps';
import { GROUND_KM, throughAir, type AirNodes } from './air';
import { read, square } from './read';
import { PLANET_RADIUS, smooth } from './shape';
import { noiseAt } from './shapeNodes';
import type { PlanetView } from './view';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Bottom and top of the layer the march goes through, and the height of the ice clouds above, km. */
export const CLOUD_BASE = 1.2, CLOUD_TOP = 6.2, ICE_CLOUDS = 9.5;
/** The noise volume repeats after this many km: patches, clouds, wisps, and whole flocks, whose axes are swapped so that the repeats never meet. */
const PERIODS = [190, 31, 5.2, 870];

const hash = (x: number, y: number, z: number, s: number): number => {
  let h = Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(z, 0xcb1ab31f) ^ Math.imul(s, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
};
const VOLUME = 64;

/** Four kinds of noise that repeat, in one small volume: billows, two sizes of cells, and plain soft noise. */
export function* cloudVolume(): Steps<THREE.Data3DTexture> {
  const S = VOLUME, data = new Uint8Array(S * S * S * 4), grids = [4, 9, 18].map((n, k) => {
    const p = new Float32Array(n * n * n * 3);
    for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let c = 0; c < 3; c++) p[i++] = hash(x, y, z, k * 7 + c);
    return { n, p };
  });
  const cells = (g: number, x: number, y: number, z: number): number => {
    const { n, p } = grids[g], gx = x * n, gy = y * n, gz = z * n, ix = Math.floor(gx), iy = Math.floor(gy), iz = Math.floor(gz);
    let best = 1;
    for (let c = -1; c <= 1; c++) {
      for (let b = -1; b <= 1; b++) {
        for (let a = -1; a <= 1; a++) {
          const i = ((((iz + c + n) % n) * n + ((iy + b + n) % n)) * n + ((ix + a + n) % n)) * 3;
          const u = ix + a + p[i] - gx, v = iy + b + p[i + 1] - gy, w = iz + c + p[i + 2] - gz, d = u * u + v * v + w * w;
          if (d < best) best = d;
        }
      }
    }
    return 1 - Math.sqrt(best);
  };
  const soft = (x: number, y: number, z: number, n: number, s: number): number => {
    const gx = x * n, gy = y * n, gz = z * n, ix = Math.floor(gx), iy = Math.floor(gy), iz = Math.floor(gz), f = (t: number): number => t * t * (3 - 2 * t), fx = f(gx - ix), fy = f(gy - iy), fz = f(gz - iz);
    let v = 0;
    for (let i = 0; i < 8; i++) {
      const a = i & 1, b = (i >> 1) & 1, c = i >> 2;
      v += hash((ix + a) % n, (iy + b) % n, (iz + c) % n, s) * (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (c ? fz : 1 - fz);
    }
    return v;
  };
  for (let z = 0, o = 0; z < S; z++) {
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const a = (x + 0.5) / S, b = (y + 0.5) / S, c = (z + 0.5) / S;
        const w0 = cells(0, a, b, c), w1 = cells(1, a, b, c), w2 = cells(2, a, b, c), p = soft(a, b, c, 4, 1) * 0.5 + soft(a, b, c, 8, 2) * 0.3 + soft(a, b, c, 16, 3) * 0.2;
        const billow = w0 * 0.55 + w1 * 0.3 + w2 * 0.15;
        data[o++] = 255 * Math.min(1, Math.max(0, (p - 0.5) * 1.1 + billow * 0.95));
        data[o++] = 255 * (w1 * 0.65 + w2 * 0.35);
        data[o++] = 255 * w2;
        data[o++] = 255 * Math.min(1, Math.max(0, (p - 0.5) * 1.9 + 0.5));
      }
    }
    if (z % 2) yield 'clouds: noise';
  }
  const t = new THREE.Data3DTexture(data, S, S, S);
  t.format = THREE.RGBAFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  t.name = 'planet: cloud noise';
  return t;
}

const part = (x: number): number => x - Math.floor(x);

/** Storms: latitude, longitude, how wide (km), and how far they are wound (radians). */
const STORMS: readonly (readonly [number, number, number, number])[] = [
  [17, -128, 330, 7.5], [-15, 92, 280, -7], [13, 48, 240, 6.5], [48, 118, 900, 3.6], [53, -40, 1000, 3.8], [44, 10, 700, 3.1], [-49, -20, 1000, -3.7], [-46, 75, 850, -3.3], [-54, 150, 1050, -3.8], [-45, -110, 800, -3.2], [57, -150, 900, 3.4], [-18, -62, 250, -6.5],
];

export interface CloudSettings {
  /** Steps through the layer, and size of its picture against the screen's. */
  steps: number;
  scale: number;
  /** Width of the weather picture, twice its height. */
  weather: number;
  /** Looks towards the sun from each step. */
  looks: number;
}

/** Where a direction lies on the weather picture. */
const onMap = (unit: N): N => vec2(atan(unit.z.negate(), unit.x).div(2 * Math.PI).add(0.5), asin(clamp(unit.y, -1, 1)).div(Math.PI).add(0.5));

export class PlanetClouds {
  /** Whole ball: `x` cover, `y` height, `z` ice clouds. */
  readonly weather: THREE.RenderTarget;
  /** The clouds as the camera sees them: light, and what they let through. */
  readonly target = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
  /** How far the wind has carried all the weather east round the planet's axis, radians: its cosine and sine. */
  private readonly blown: N = uniform(new THREE.Vector2(1, 0));
  private turned = 0;
  /** And how far the finest wisps have gone on, by which the clouds change shape. */
  private wisps = 0;
  /** 0 a clear planet, 1 as it is made. */
  readonly amount: N = uniform(1);
  private readonly parts = PERIODS.map(() => new THREE.Vector3());
  private readonly partsNode: N = uniformArray(this.parts, 'vec3');
  private readonly size: N = uniform(new THREE.Vector2(1, 1));
  /** 1 far out, where the clouds are a thin skin without grain and may be drawn as sharp as they are. */
  private readonly crisp: N = uniform(0);
  private readonly quad: THREE.QuadMesh;
  private readonly weatherQuad: THREE.QuadMesh;
  private fresh = false;

  constructor(private readonly view: PlanetView, private readonly air: AirNodes, private readonly volume: THREE.Data3DTexture, readonly settings: CloudSettings, scene: THREE.Texture) {
    this.weather = new THREE.RenderTarget(settings.weather, settings.weather / 2, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const w = this.weather.texture;
    w.name = 'planet: weather';
    w.wrapS = THREE.RepeatWrapping;
    const wm = new THREE.NodeMaterial();
    wm.name = 'planet: weather';
    wm.depthTest = wm.depthWrite = false;
    wm.blending = THREE.NoBlending;
    wm.fragmentNode = weatherNode();
    this.weatherQuad = new THREE.QuadMesh(wm);
    const m = new THREE.NodeMaterial();
    m.name = 'planet: clouds';
    m.depthTest = m.depthWrite = false;
    m.blending = THREE.NoBlending;
    m.fragmentNode = this.march(scene);
    this.quad = new THREE.QuadMesh(m);
  }

  setSize(width: number, height: number): void {
    this.target.setSize(Math.max(1, Math.round(width * this.settings.scale)), Math.max(1, Math.round(height * this.settings.scale)));
    this.size.value.set(this.target.width, this.target.height);
  }

  /** Where the camera stands (unit), and the wind: 20 m/s down here, and the faster the further one looks from, or nothing would seem to move. */
  place(x: number, y: number, z: number, altitude: number, dt: number): void {
    this.turned = (this.turned + (dt * 20 * Math.max(1, altitude / 3000) ** 0.65) / PLANET_RADIUS) % (2 * Math.PI);
    this.wisps = (this.wisps + dt * 0.0016) % 1;
    this.crisp.value = smooth(5.2, 6.4, Math.log10(Math.max(1, altitude)));
    const R = PLANET_RADIUS / 1000, c = Math.cos(this.turned), s = Math.sin(this.turned), east = x * c - z * s, south = z * c + x * s;
    this.blown.value.set(c, s);
    for (let i = 0; i < PERIODS.length; i++) {
      const k = R / PERIODS[i], on = i === 2 ? this.wisps : 0;
      this.parts[i].set(part(east * k), part(y * k + on), part(south * k));
    }
  }
  /** The weather as it was made. */
  calm(): void {
    this.turned = this.wisps = 0;
  }
  /** A way or a direction turned back to where the wind has brought its clouds from. */
  private back(p: N): N {
    const q = p.toVar(), { x: c, y: s } = this.blown;
    return vec3(q.x.mul(c).sub(q.z.mul(s)), q.y, q.z.mul(c).add(q.x.mul(s)));
  }

  /** `times` finer than its period says: a whole number, or the pattern would swim. */
  private noise(rel: N, size: 0 | 1 | 2 | 3, times = 1): N {
    const q = this.partsNode.element(size).add(this.back(rel).div(PERIODS[size]));
    return (texture3D(this.volume, fract((size === 3 ? q.zxy : q).mul(times))) as N).level(0);
  }
  /** How the cover there breaks up into flocks and patches, about -0.4 to 0.4; `coarse` is a pixel, km. The
   * finest flocks are 5 km apart: where a pixel is as wide, they would come out as single dark dots. */
  private broken(rel: N, coarse: N): N {
    return mix(this.noise(rel, 0).x, 0.5, smoothstep(2.4, 6, coarse)).sub(0.5).mul(0.42).add(mix(this.noise(rel, 3).x, 0.5, smoothstep(10, 34, coarse)).sub(0.5).mul(0.5));
  }
  /** The weather there; `wide` is a pixel's width, km. */
  private sky(unit: N, wide: N): N {
    const texel = (2 * Math.PI * GROUND_KM) / this.settings.weather;
    return (texture(this.weather.texture, onMap(this.back(unit))) as N).level(log2(max(wide.div(texel), 1)));
  }

  /** How thick the cloud is at `rel` (km from the ground point under the camera), 0 to 1; `coarse` is a pixel there, km. */
  private thick(rel: N, alt: N, w: N, coarse: N, fine: boolean): N {
    // Modulate low-cloud tops with macro billows only where coarse is fine enough to show them (saves 3D fetches at 400 km / orbit).
    const dome = float(0.45).toVar();
    If(coarse.lessThan(4.5), () => {
      const macro = this.noise(rel, 0).toVar();
      dome.assign(mix(0.45, clamp(macro.y.mul(0.85).add(macro.x.mul(0.35)), 0, 1), smoothstep(4.5, 1.2, coarse)));
    });
    const top = mix(mix(2.5, 3.6, dome), CLOUD_TOP, w.y.mul(w.y)).toVar();
    const h = clamp(alt.sub(CLOUD_BASE).div(max(top.sub(CLOUD_BASE), 0.6)), 0, 1).toVar();
    const form = smoothstep(0, 0.11, h).mul(smoothstep(1, 0.22, h)).toVar();
    // Mix medium 5.2 km billowing detail (81 m texels) into the 31 km body when close enough (~2.6 km climb).
    const bodyBase = mix(this.noise(rel, 1).x, 0.5, smoothstep(0.7, 3, coarse)).toVar();
    const medVis = smoothstep(1.9, 0.3, coarse).toVar();
    If(medVis.greaterThan(0.01), () => {
      const detail = this.noise(rel, 2, 1).x;
      bodyBase.assign(mix(bodyBase, bodyBase.mul(0.62).add(detail.mul(0.38)), medVis));
    });
    const cover = w.x.mul(this.amount).add(this.broken(rel, coarse)).toVar();
    const d = clamp(cover.mul(1.3).add(bodyBase.sub(0.5).mul(1.42)).sub(0.47).mul(form.mul(1.45)).sub(form.oneMinus().mul(0.36)), 0, 1).toVar();
    if (fine) {
      If(d.greaterThan(0).and(coarse.lessThan(1.1)), () => {
        const wisp = this.noise(rel, 2), fringe = mix(wisp.y, wisp.y.oneMinus(), clamp(h.mul(2.8), 0, 1).oneMinus()).toVar();
        If(coarse.lessThan(0.35), () => {
          const micro = this.noise(rel, 2, 2).z;
          fringe.assign(mix(fringe, fringe.mul(0.6).add(micro.mul(0.4)), smoothstep(0.35, 0.08, coarse)));
        });
        d.assign(clamp(d.sub(fringe.mul(d.oneMinus()).mul(0.66).mul(smoothstep(1.1, 0.2, coarse))), 0, 1));
      });
    }
    return d;
  }

  /** Share of the sun that reaches the ground at a place under the clouds. */
  shade(relM: N, unit: N): N {
    return (Fn as N)(() => {
      const up = max(dot(unit, this.view.sun), 0.05), reach = min(float(2.1).div(up), 30), at = relM.mul(0.001).add(this.view.sun.mul(reach)).toVar();
      const u = normalize(this.view.up.mul(GROUND_KM).add(at)), far = length(vec2(length(relM).mul(0.001), this.view.alt)).mul(this.view.pixel).toVar(), w = this.sky(u, far.div(this.settings.scale * 0.8)).toVar();
      const body = float(0.5).toVar();
      If(far.lessThan(1.5), () => { body.assign(mix(this.noise(at, 1).x, 0.5, smoothstep(0.45, 1.5, far))); });
      const b0 = float(0).toVar();
      If(far.lessThan(6), () => { b0.addAssign(mix(this.noise(at, 0).x, 0.5, smoothstep(2.4, 6, far)).sub(0.5).mul(0.42)); });
      If(far.lessThan(34), () => { b0.addAssign(mix(this.noise(at, 3).x, 0.5, smoothstep(10, 34, far)).sub(0.5).mul(0.5)); });
      const d = clamp(w.x.mul(this.amount).add(b0).mul(1.25).add(body.sub(0.5).mul(1.15)).sub(0.45).mul(1.35), 0, 1);
      return exp(d.mul(-4.5)).mul(0.9).add(0.1).mul(w.z.mul(-0.3).add(1));
    })();
  }

  private march(scene: THREE.Texture): N {
    const { view, air } = this, { steps, looks } = this.settings;
    return Fn(() => {
      const st = uv(), dir = normalize(view.ray(st)).toVar(), here = read(scene, st).w.toVar();
      const alt = view.alt, mu = dot(dir, view.up).toVar(), r = alt.add(GROUND_KM).toVar(), b = r.mul(mu).toVar(), c0 = alt.mul(alt.add(2 * GROUND_KM)).toVar();
      const light = vec3(0).toVar(), left = float(1).toVar();
      // Both ends of the way through a shell of a height.
      const hits = (h: number): N => {
        const d = b.mul(b).sub(c0.sub(h * (h + 2 * GROUND_KM))), q = sqrt(max(d, 0));
        return vec3(b.negate().sub(q), b.negate().add(q), d);
      };
      const low = hits(CLOUD_BASE).toVar(), high = hits(CLOUD_TOP).toVar(), ice = hits(ICE_CLOUDS).toVar();
      // Half a float holds a far distance only to some kilometres: from there on the ball itself says where the ground is.
      const ball = hits(0).toVar();
      If(here.greaterThan(200), () => { here.assign(select(ball.z.greaterThan(0).and(ball.x.greaterThan(0)), ball.x, 1e6)); });
      const from = float(0).toVar(), to = float(-1).toVar();
      If(high.z.greaterThan(0).and(high.y.greaterThan(0)), () => {
        from.assign(max(high.x, 0));
        to.assign(high.y);
        // Under the layer: from its bottom on. Over or in it: down to the bottom, if the ray gets there.
        If(alt.lessThan(CLOUD_BASE), () => { from.assign(low.y); }).Else(() => {
          If(low.z.greaterThan(0).and(low.x.greaterThan(0)), () => { to.assign(low.x); });
        });
      });
      to.assign(min(to, here));
      const nu = dot(dir, view.sun).toVar();
      // Forward and backward, sharp and soft: the silver edge towards the sun, and a body that is bright all round.
      const hg = (k: number): N => float((1 - k * k) / (4 * Math.PI)).div(pow(max(float(1 + k * k).sub(nu.mul(2 * k)), 1e-3), 1.5));
      const phase = hg(0.78).mul(0.35).add(hg(0.25).mul(0.5)).add(hg(-0.25).mul(0.15)).toVar(), wide = hg(0.3).mul(0.5).add(1 / (8 * Math.PI)).toVar();
      const mean = float(0).toVar(), weight = float(0).toVar(), direct = float(0).toVar(), shaded = float(0).toVar();
      If(to.greaterThan(from.add(0.001)), () => {
        const span = to.sub(from).toVar(), bend = mix(1, 2.1, smoothstep(12, 90, span).mul(smoothstep(70, 15, from))).toVar();
        // Four neighbours start a quarter of a step apart; over() cancels this exact 2x2 grid into a smooth result.
        const px = floor(screenCoordinate.xy).mod(2).toVar(), grain = abs(px.x.sub(px.y)).mul(0.5).add(px.y.mul(0.25)).add(0.125).toVar();
        const before = from.toVar();
        Loop(steps, ({ i }: { i: N }) => {
          const next = from.add(pow(float(i).add(1).div(steps), bend).mul(span)), dt = next.sub(before).toVar(), t = before.add(dt.mul(grain)).toVar();
          before.assign(next);
          const rel = dir.mul(t).add(view.up.mul(alt)).toVar(), c = c0.add(t.mul(t)).add(b.mul(t).mul(2)), high0 = c.div(sqrt(c.add(GROUND_KM * GROUND_KM)).add(GROUND_KM)).toVar();
          const unit = normalize(view.up.mul(GROUND_KM).add(rel)).toVar(), coarse = max(t.mul(view.pixel).div(this.settings.scale), dt.mul(0.75)).toVar(), w = this.sky(unit, coarse).toVar();
          If(w.x.mul(this.amount).greaterThan(0.12), () => {
            const d = this.thick(rel, high0, w, coarse, true).toVar();
            If(d.greaterThan(0.004), () => {
              // Towards the sun: a few looks close by, and one far off for the relief of whole fronts.
              const above = float(0).toVar(), sunUp = dot(unit, view.sun).toVar();
              for (let k = 0; k < looks; k++) {
                const off = [0.22, 0.7, 1.7][k], len = [0.35, 0.75, 1.2][k];
                const at = rel.add(view.sun.mul(off));
                above.addAssign(this.thick(at, high0.add(sunUp.mul(off)), w, max(coarse, off * 0.6), false).mul(len));
              }
              const side = normalize(view.sun.sub(unit.mul(sunUp)).add(1e-5)), ahead = this.sky(normalize(unit.add((side as N).mul(0.006))), coarse).x;
              above.addAssign(max(ahead.sub(w.x).mul(this.amount), 0).mul(2.4).mul(smoothstep(1.5, 8, coarse)));
              const sigma = d.mul(mix(9, 2.2, smoothstep(3, 18, coarse))), step = exp(sigma.mul(dt).negate()).toVar(), od = above.mul(9);
              const reach = exp(od.negate()).mul(phase).add(exp(od.mul(-0.28)).mul(wide).mul(0.62)).add(exp(od.mul(-0.08)).mul(0.012)).mul(Math.PI);
              const took = left.mul(step.oneMinus()).toVar(), h = clamp(high0.sub(CLOUD_BASE).div(3), 0, 1);
              direct.addAssign(took.mul(reach).mul(exp(sigma.mul(-0.9)).oneMinus().mul(0.55).add(0.45)));
              shaded.addAssign(took.mul(h.mul(0.75).add(0.3)));
              mean.addAssign(took.mul(t));
              weight.addAssign(took);
              left.mulAssign(step);
              If(left.lessThan(0.02), () => { Break(); });
            });
          });
        });
      });
      const lit = (t: N, sunPart: N, skyPart: N, part: N): N => {
        const rel = dir.mul(t).add(view.up.mul(alt)), unit = normalize(view.up.mul(GROUND_KM).add(rel)), c = c0.add(t.mul(t)).add(b.mul(t).mul(2)), h = max(c.div(sqrt(c.add(GROUND_KM * GROUND_KM)).add(GROUND_KM)), 0).toVar(), up = dot(unit, view.sun).toVar();
        const colour = air.sun(h, up).mul(sunPart).add(air.sky(h, up).mul(skyPart).mul(1.15)).toVar();
        const way = throughAir(view, dir), over = air.along(alt, mu, dot(view.sun, view.up), nu, min(way.x, t), t, 6, smoothstep(1, 14, alt));
        return colour.mul(over.left).add(over.light.mul(part));
      };
      If(weight.greaterThan(0.001), () => {
        // Seen from far out a cloud sends back what has gone to and fro in all of it.
        light.assign(lit(mean.div(weight), direct.mul(this.crisp.mul(0.35).add(1)), shaded, left.oneMinus()));
      });
      // Ice clouds: one thin sheet, combed out by the wind.
      const above = alt.greaterThan(ICE_CLOUDS), t = select(above, ice.x, ice.y).toVar();
      If(ice.z.greaterThan(0).and(t.greaterThan(0)).and(t.lessThan(here)), () => {
        const rel = dir.mul(t).add(view.up.mul(alt)).toVar(), unit = normalize(view.up.mul(GROUND_KM).add(rel)).toVar(), coarse = t.mul(view.pixel).div(this.settings.scale).toVar(), w = this.sky(unit, coarse).toVar();
        const east: N = normalize((cross(vec3(0, 1, 0), unit as N) as N).add(1e-5)), across: N = cross(unit as N, east);
        // Drawn out by the wind: the mean of a few looks along it, a little bent.
        const comb = (size: 0 | 1 | 2, times: number, step: number, bent: number): N => {
          const way = normalize(east.add(across.mul(bent))).mul(step);
          return this.noise(rel.sub(way), size, times).w.add(this.noise(rel, size, times).w).add(this.noise(rel.add(way), size, times).w).div(3).sub(0.5);
        };
        const threads = comb(0, 1, 26, 0.25).mul(0.62).mul(smoothstep(22, 7, coarse)).add(comb(1, 1, 5.5, 0.4).mul(0.52).mul(smoothstep(5, 1, coarse))).add(comb(1, 4, 1.5, 0.3).mul(0.34).mul(smoothstep(1.4, 0.3, coarse))).add(comb(2, 2, 0.5, 0.35).mul(0.2).mul(smoothstep(0.4, 0.08, coarse))).add(0.5);
        // Just over it, it would lie as a veil on all there is: thinner until one is well away.
        const veil = mix(0.35, 1, max(smoothstep(20, 60, alt), step(alt, ICE_CLOUDS)));
        const graze = min(float(1).div(max(abs(dot(dir, unit)), 0.12)), 4);
        const a = exp(pow(clamp(w.z.mul(this.amount).mul(0.8).add(threads.sub(0.56).mul(2.6)).sub(0.1), 0, 1), 1.5).mul(clamp(threads.mul(2.4).sub(0.75), 0.25, 1.3)).mul(-0.2).mul(veil).mul(graze)).oneMinus().mul(smoothstep(0, 2.5, abs(alt.sub(ICE_CLOUDS)))).toVar();
        const sheet = lit(t, a.mul(phase.mul(0.9).add(0.08)).mul(Math.PI), a.mul(0.9), a).toVar();
        If(above, () => {
          light.assign(light.mul(a.oneMinus()).add(sheet));
        }).Else(() => {
          light.addAssign(sheet.mul(left));
        });
        left.mulAssign(a.oneMinus());
      });
      return vec4(light, left);
    })();
  }

  /** The clouds over a picture of the scene, at full size: smoothed over the nine nearest that lie as far away, with
   * weights by which the odd and the even rows count alike: that takes the grain of the march out. */
  over(scene: N, sceneTexture: THREE.Texture, st: N): N {
    const { size } = this;
    // A box two texels wide, or far out straight lines from texel to texel.
    const side = (f: N, i: number): N => {
      const x = f.sub(0.5), soft: N = i === 0 ? f.oneMinus().mul(0.5) : i === 1 ? float(0.5) : f.mul(0.5);
      return mix(soft, i === 1 ? abs(x).oneMinus() : max(i ? x : x.negate(), 0), this.crisp);
    };
    const at = st.mul(size).sub(1), base = floor(at), f = at.sub(base).toVar(), sum = vec4(0).toVar(), total = float(0).toVar(), here = scene.w;
    for (let i = 0; i < 9; i++) {
      const x = i % 3, y = (i / 3) | 0, p = base.add(vec2(x, y)).add(0.5).div(size), there = read(sceneTexture, p).w;
      const k = side(f.x, x).mul(side(f.y, y)).mul(select(abs(there.sub(here)).lessThan(min(there, here).mul(0.15).add(0.01)).or(min(there, here).greaterThan(150)), 1, 0.002)).add(1e-5).toVar();
      sum.addAssign((texture(this.target.texture, p) as N).level(0).mul(k));
      total.addAssign(k);
    }
    const c = max(sum.div(total), 0).toVar();
    return scene.rgb.mul(c.w).add(c.rgb);
  }

  /** The weather picture: once, and again after a lost device. */
  drawWeather(renderer: THREE.WebGPURenderer): void {
    if (this.fresh) return;
    this.fresh = true;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.weather);
    this.weatherQuad.render(renderer);
    renderer.setRenderTarget(before);
  }
  forget(): void {
    this.fresh = false;
  }

  draw(renderer: THREE.WebGPURenderer): void {
    this.drawWeather(renderer);
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    renderer.setRenderTarget(before);
  }

  dispose(): void {
    this.weather.dispose();
    this.target.dispose();
    this.volume.dispose();
    (this.quad.material as THREE.Material).dispose();
    (this.weatherQuad.material as THREE.Material).dispose();
  }
}

/** The weather of the whole ball, `uv` across it: noise carried along by winds that never pile it up. */
function weatherNode(): N {
  const storms = STORMS.map(([lat, lon, wide, wound]) => {
    const a = (lat * Math.PI) / 180, o = (lon * Math.PI) / 180;
    return { at: vec3(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o)), wide: wide / GROUND_KM, wound };
  });
  const noise = (p: N): N => {
    const cell = floor(p).toVar();
    return noiseAt(cell.add(4096), p.sub(cell));
  };
  return Fn(() => {
    const st = uv(), lon = st.x.sub(0.5).mul(2 * Math.PI), lat = st.y.sub(0.5).mul(Math.PI).toVar();
    const unit = vec3(lat.cos().mul(lon.cos()), lat.sin(), lat.cos().mul(lon.sin()).negate()).toVar(), p = unit.toVar();
    const storm = float(0).toVar(), eye = float(0).toVar(), arms = float(0).toVar();
    // Storms wind up what lies round them.
    for (const s of storms) {
      const d = length(p.sub(s.at)).div(s.wide).toVar();
      If(d.lessThan(3.2), () => {
        const turn = exp(d.mul(-1.15)).mul(s.wound).toVar(), c = turn.cos(), si = turn.sin();
        p.assign(p.mul(c).add(cross(s.at, p).mul(si)).add(s.at.mul(dot(s.at, p).mul(c.oneMinus()))));
        const small = s.wide < 0.12;
        if (small) {
          storm.addAssign(smoothstep(1.7, 0.25, d));
          eye.addAssign(smoothstep(0.12, 0.05, d));
        } else {
          // A front: an arm that curls out of the middle.
          const q = p.sub(s.at), side = normalize(cross(s.at, vec3(0.3, 1, 0.2))), ang = atan(dot(q, side), dot(q, cross(s.at, side)));
          arms.addAssign(smoothstep(0.75, 0, abs(ang.sub(0.4))).mul(smoothstep(2.6, 0.5, d)).mul(0.62));
          storm.addAssign(smoothstep(1.0, 0.1, d).mul(0.35));
        }
      });
    }
    // Carried back along the wind: across a slope is a wind that neither gathers nor thins.
    const early = vec3(0).toVar();
    Loop(9, ({ i }: { i: N }) => {
      const a = noise(p.mul(3.1)).toVar(), b = noise(p.mul(8.3).add(17)).toVar();
      const zonal = cross(vec3(0, 1, 0), p).mul(p.y.mul(9).cos().mul(-0.011));
      p.assign(normalize(p.add(cross(p, a.xyz).mul(0.0115)).add(cross(p, b.xyz).mul(0.0032)).add(zonal)));
      If(i.equal(1), () => { early.assign(p); });
    });
    const cover = float(0).toVar(), ice = float(0).toVar(), a = float(0.5).toVar(), q = p.mul(4.2).toVar(), q2 = p.mul(vec3(5, 9, 5)).add(31).toVar();
    Loop(6, ({ i }: { i: N }) => {
      const n = noise(q).w;
      cover.addAssign(n.mul(a));
      If(i.lessThan(5), () => { ice.addAssign(noise(q2).w.mul(a)); });
      q.mulAssign(2.07);
      q2.mulAssign(2.1);
      a.mulAssign(0.62);
    });
    // What the long winds have not had time to draw out: heaps in the tropics, closed cells and flocks elsewhere.
    const heaps = float(0).toVar(), b = float(0.5).toVar(), q3 = early.mul(38).add(7).toVar();
    Loop(4, () => {
      heaps.addAssign(abs(noise(q3).w).mul(-2.6).add(0.62).mul(b));
      q3.mulAssign(2.17);
      b.mulAssign(0.66);
    });
    const deg = lat.mul(180 / Math.PI).toVar(), far = abs(deg);
    // Wet belts: under the sun and along the fronts of both halves; clear skies between them.
    const belt = exp(square(deg.sub(5).div(7)).negate()).mul(0.2).add(exp(square(far.sub(52).div(13)).negate()).mul(0.24)).sub(exp(square(far.sub(25).div(9)).negate()).mul(0.17)).sub(smoothstep(66, 82, far).mul(0.1));
    const mass = cover.mul(1.25).add(belt).add(0.2).add(arms.mul(cover.mul(0.7).add(0.75))).add(storm.mul(cover.mul(0.9).add(0.95))).toVar();
    // The heaps eat into the edges of what there is and stand about it in flocks; the middle of a storm stays closed.
    const x = clamp(mass.add(heaps.mul(smoothstep(-0.05, 0.3, mass).mul(smoothstep(1.15, 0.5, mass)).mul(0.62))), 0, 1).mul(eye.oneMinus());
    const tall = clamp(smoothstep(0.45, 0.95, x).mul(0.5).add(storm.mul(0.7)).add(exp(square(deg.sub(5).div(6)).negate()).mul(0.35)), 0, 1);
    return vec4(x, tall, clamp(ice.mul(1.25).add(belt.mul(0.6)).add(storm.mul(0.4)).add(0.12), 0, 1), 1);
  })();
}
