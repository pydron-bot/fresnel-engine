/**
 * The planet's air, right from inside and from outside: single scattering along the ray, and all the later bounces from a
 * small table (after Hillaire 2020 and Bruneton 2008). The tables hang on nothing but the planet, so they are made once
 * and hold for every hour and every height; kilometres throughout, and a height above the sea instead of a distance from
 * the middle wherever two large numbers would have to be taken from each other.
 */
import * as THREE from 'three/webgpu';
import {
  abs, atan, clamp, cross, dot, exp, float, Fn, If, length, Loop, max, mix, select, smoothstep, sqrt, uniform, vec2, vec3,
} from 'three/tsl';
import type { Steps } from '../../core/steps';
import { read } from './read';
import { PLANET_RADIUS } from './shape';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The sea level, km from the middle. */
export const GROUND_KM = PLANET_RADIUS / 1000;
/** How high the air reaches, km. */
export const AIR_KM = 90;
const RIM = Math.sqrt(AIR_KM * (2 * GROUND_KM + AIR_KM));

/** Scattering and absorption by km at the ground; Earth's. */
const RAYLEIGH = [0.005802, 0.013558, 0.0331], MIE = 0.0042, MIE_LOST = 0.00465, OZONE = [0.00065, 0.001881, 0.000085];
const THIN_RAYLEIGH = 8, THIN_MIE = 1.2;
const FORWARD = 0.8;

const TW = 256, TH = 64, MW = 32, MH = 32;

const rho = (alt: number): number => Math.sqrt(Math.max(0, alt * (2 * GROUND_KM + alt)));
/** How far a ray from a height goes to the top of the air (or, `down`, to the ground; Infinity where it misses). */
function wayUp(alt: number, mu: number): number {
  const b = (GROUND_KM + alt) * mu;
  return -b + Math.sqrt(Math.max(0, b * b + (AIR_KM - alt) * (2 * GROUND_KM + AIR_KM + alt)));
}
function wayDown(alt: number, mu: number): number {
  const b = (GROUND_KM + alt) * mu, d = b * b - alt * (2 * GROUND_KM + alt);
  return b < 0 && d >= 0 ? Math.max(0, -b - Math.sqrt(d)) : Infinity;
}
const higher = (alt: number, mu: number, t: number): number => {
  const c = alt * (2 * GROUND_KM + alt) + t * t + 2 * (GROUND_KM + alt) * mu * t;
  return Math.max(0, c / (Math.sqrt(Math.max(0, c + GROUND_KM * GROUND_KM)) + GROUND_KM));
};
const ozone = (alt: number): number => Math.max(0, 1 - Math.abs(alt - 25) / 15);

export interface AirTables {
  /** Sunlight left after the air above: across by the sun's height, up by one's own. */
  through: THREE.DataTexture;
  /** Lower half: light of all later bounces. Upper half: what the whole sky sheds on level ground, over pi. */
  glow: THREE.DataTexture;
  /** The first table's numbers, for the page's own exposure. */
  sun(alt: number, mu: number, out: Float64Array): void;
  /** Light of the sky on level ground at sea level, over pi. */
  sky(mu: number, out: Float64Array): void;
}

function table(data: Float32Array, w: number, h: number, name: string): THREE.DataTexture {
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data[i]);
  const t = new THREE.DataTexture(half, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  t.name = name;
  return t;
}

/** Works the tables out, a few milliseconds a piece. */
export function* airTables(): Steps<AirTables> {
  const T = new Float32Array(TW * TH * 4);
  for (let j = 0; j < TH; j++) {
    const far = (j / (TH - 1)) * RIM, alt = (far * far) / (Math.sqrt(far * far + GROUND_KM * GROUND_KM) + GROUND_KM), r = GROUND_KM + alt;
    const least = AIR_KM - alt, most = far + RIM;
    for (let i = 0; i < TW; i++) {
      const d = least + (i / (TW - 1)) * (most - least);
      const mu = d <= 1e-6 ? 1 : clamp1(((AIR_KM - alt) * (2 * GROUND_KM + AIR_KM + alt) - d * d) / (2 * r * d));
      let ray = 0, mie = 0, oz = 0;
      const steps = 40, ds = d / steps;
      for (let s = 0; s < steps; s++) {
        const a = higher(alt, mu, (s + 0.5) * ds);
        ray += Math.exp(-a / THIN_RAYLEIGH);
        mie += Math.exp(-a / THIN_MIE);
        oz += ozone(a);
      }
      const o = (j * TW + i) * 4;
      for (let c = 0; c < 3; c++) T[o + c] = Math.exp(-(RAYLEIGH[c] * ray + MIE_LOST * mie + OZONE[c] * oz) * ds);
      T[o + 3] = 1;
    }
    if (j % 8 === 7) yield 'air: sunlight';
  }
  const sun = (alt: number, mu: number, out: Float64Array): void => {
    const far = rho(alt), r = GROUND_KM + alt, level = -far / r, seen = smooth1(level - 0.0055, level + 0.0055, mu);
    const d = wayUp(alt, Math.max(mu, level)), least = AIR_KM - alt, most = far + RIM;
    const x = clamp01((d - least) / (most - least)) * (TW - 1), y = clamp01(far / RIM) * (TH - 1);
    const x0 = Math.min(TW - 2, Math.floor(x)), y0 = Math.min(TH - 2, Math.floor(y)), fx = x - x0, fy = y - y0, o = (y0 * TW + x0) * 4;
    for (let c = 0; c < 3; c++) out[c] = seen * ((T[o + c] * (1 - fx) + T[o + 4 + c] * fx) * (1 - fy) + (T[o + TW * 4 + c] * (1 - fx) + T[o + TW * 4 + 4 + c] * fx) * fy);
  };

  const glow = new Float32Array(MW * MH * 2 * 4), S = new Float64Array(3), DIRS = 8, STEPS = 20;
  const L = new Float64Array(3), F = new Float64Array(3), later = new Float64Array(3);
  const bounce = (alt: number, mu: number, out: Float64Array): void => {
    const x = clamp01(mu * 0.5 + 0.5) * (MW - 1), y = clamp01(alt / AIR_KM) ** 0.5 * (MH - 1);
    const x0 = Math.min(MW - 2, Math.floor(x)), y0 = Math.min(MH - 2, Math.floor(y)), fx = x - x0, fy = y - y0, o = (y0 * MW + x0) * 4;
    for (let c = 0; c < 3; c++) out[c] = (glow[o + c] * (1 - fx) + glow[o + 4 + c] * fx) * (1 - fy) + (glow[o + MW * 4 + c] * (1 - fx) + glow[o + MW * 4 + 4 + c] * fx) * fy;
  };
  /** Adds up one ray from a height: `first` for the table of later bounces, else the sky as it is seen. */
  const ray = (alt: number, muS: number, dx: number, dy: number, first: boolean, weight: number): void => {
    const sx = Math.sqrt(Math.max(0, 1 - muS * muS)), nu = dx * sx + dy * muS, down = wayDown(alt, dy), end = Math.min(down, wayUp(alt, dy)), r0 = GROUND_KM + alt;
    const pr = first ? 1 / (4 * Math.PI) : (3 / (16 * Math.PI)) * (1 + nu * nu);
    const pm = first ? 1 / (4 * Math.PI) : ((1 - FORWARD * FORWARD) / (4 * Math.PI)) / (1 + FORWARD * FORWARD - 2 * FORWARD * nu) ** 1.5;
    const tr = [1, 1, 1];
    let t0 = 0;
    for (let s = 0; s < STEPS; s++) {
      const t1 = end * ((s + 1) / STEPS) ** 1.6, dt = t1 - t0, t = t0 + dt * 0.5, a = higher(alt, dy, t), mu = clamp1((r0 * muS + t * nu) / (GROUND_KM + a));
      t0 = t1;
      sun(a, mu, S);
      if (!first) bounce(a, mu, later);
      const er = Math.exp(-a / THIN_RAYLEIGH), em = Math.exp(-a / THIN_MIE), eo = ozone(a);
      for (let c = 0; c < 3; c++) {
        const sr = RAYLEIGH[c] * er, sm = MIE * em, lost = sr + MIE_LOST * em + OZONE[c] * eo + 1e-9, step = Math.exp(-lost * dt);
        const src = S[c] * (sr * pr + sm * pm) + (first ? 0 : later[c] * (sr + sm));
        L[c] += weight * tr[c] * src * ((1 - step) / lost);
        if (first) F[c] += weight * tr[c] * (sr + sm) * ((1 - step) / lost);
        tr[c] *= step;
      }
    }
    if (first && down < Infinity) {
      const mu = clamp1((r0 * muS + down * nu) / GROUND_KM);
      sun(0, mu, S);
      for (let c = 0; c < 3; c++) L[c] += weight * tr[c] * S[c] * Math.max(0, mu) * (0.25 / Math.PI);
    }
  };
  for (let j = 0; j < MH; j++) {
    const alt = (j / (MH - 1)) ** 2 * AIR_KM;
    for (let i = 0; i < MW; i++) {
      const muS = (i / (MW - 1)) * 2 - 1, o = (j * MW + i) * 4;
      L.fill(0);
      F.fill(0);
      for (let a = 0; a < DIRS; a++) {
        const dy = ((a + 0.5) / DIRS) * 2 - 1, flat = Math.sqrt(1 - dy * dy);
        for (let b = 0; b < 4; b++) ray(alt, muS, flat * Math.cos(((b + 0.5) / 4) * Math.PI), dy, true, 1 / (DIRS * 4));
      }
      for (let c = 0; c < 3; c++) glow[o + c] = L[c] / (1 - F[c]);
      glow[o + 3] = 1;
    }
    yield 'air: later bounces';
  }
  for (let j = 0; j < MH; j++) {
    const alt = (j / (MH - 1)) ** 2 * AIR_KM;
    for (let i = 0; i < MW; i++) {
      const muS = (i / (MW - 1)) * 2 - 1, o = ((j + MH) * MW + i) * 4;
      L.fill(0);
      for (let a = 0; a < 6; a++) {
        // Even in the cosine's own measure: light on level ground.
        const dy = Math.sqrt((a + 0.5) / 6), flat = Math.sqrt(1 - dy * dy);
        for (let b = 0; b < 6; b++) ray(Math.max(alt, 0.002), muS, flat * Math.cos(((b + 0.5) / 6) * Math.PI), dy, false, 1 / 36);
      }
      for (let c = 0; c < 3; c++) glow[o + c] = L[c];
      glow[o + 3] = 1;
    }
    yield 'air: the sky’s light';
  }
  return {
    through: table(T, TW, TH, 'planet: sunlight through the air'),
    glow: table(glow, MW, MH * 2, 'planet: light of the air'),
    sun,
    sky(mu, out) {
      const x = clamp01(mu * 0.5 + 0.5) * (MW - 1), x0 = Math.min(MW - 2, Math.floor(x)), f = x - x0, o = (MH * MW + x0) * 4;
      for (let c = 0; c < 3; c++) out[c] = glow[o + c] * (1 - f) + glow[o + 4 + c] * f;
    },
  };
}
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const clamp1 = (x: number): number => (x < -1 ? -1 : x > 1 ? 1 : x);
const smooth1 = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// ---- The same in the shader.

const beta = (): N => vec3(...(RAYLEIGH as [number, number, number]));
const betaO = (): N => vec3(...(OZONE as [number, number, number]));

export class AirNodes {
  /** Light of the night sky, before exposure. */
  readonly night: N = uniform(0);
  constructor(private readonly tables: AirTables) {}

  /** Sunlight that reaches a height (km) with the sun at a cosine from straight up; dark once the ground is in the way. */
  sun(alt: N, mu: N): N {
    const a: N = max(alt, 0), far: N = sqrt(a.mul(a.add(2 * GROUND_KM))), r = a.add(GROUND_KM), level = far.div(r).negate();
    const m: N = max(mu, level), b = r.mul(m), d: N = sqrt(max(b.mul(b).add(float(AIR_KM).sub(a).mul(a.add(2 * GROUND_KM + AIR_KM))), 0)).sub(b), least = float(AIR_KM).sub(a);
    const x = clamp(d.sub(least).div(far.add(RIM).sub(least)), 0, 1), y = clamp(far.div(RIM), 0, 1);
    const uv = vec2(x.mul((TW - 1) / TW).add(0.5 / TW), y.mul((TH - 1) / TH).add(0.5 / TH));
    return read(this.tables.through, uv).rgb.mul(smoothstep(level.sub(0.0055), level.add(0.0055), mu));
  }
  private glow(alt: N, mu: N, half: 0 | 0.5): N {
    const y = sqrt(clamp(alt.div(AIR_KM), 0, 1)).mul((MH - 1) / MH / 2).add(0.25 / MH + half);
    return read(this.tables.glow, vec2(clamp(mu.mul(0.5).add(0.5), 0, 1).mul((MW - 1) / MW).add(0.5 / MW), y)).rgb;
  }
  /** Light of the second and all later bounces at a height. */
  later(alt: N, mu: N): N {
    return this.glow(alt, mu, 0);
  }
  /** What the whole sky sheds on level ground at a height, over pi. */
  sky(alt: N, mu: N): N {
    // At night a little is left, as from a moon: blue, and less than one lamp.
    return this.glow(alt, mu, 0.5).add(vec3(0.42, 0.62, 1).mul(this.night).mul(smoothstep(0.08, -0.16, mu)));
  }

  /**
   * Light added and light left along a ray, inside an `Fn`: from a height with the ray and the sun at cosines from
   * straight up, `nu` between the two, over the stretch `from` to `to` (km). `dense` is 0 to crowd the steps at its
   * start, 1 at its end.
   */
  along(alt: N, mu: N, muSun: N, nu: N, from: N, to: N, steps: number, dense: N): { light: N; left: N } {
    const light = vec3(0).toVar(), left = vec3(1).toVar(), r0 = alt.add(GROUND_KM).toVar(), c0 = alt.mul(alt.add(2 * GROUND_KM)).toVar();
    const pr = nu.mul(nu).add(1).mul(3 / (16 * Math.PI)).toVar(), g2 = FORWARD * FORWARD;
    const pm = float((1 - g2) / (4 * Math.PI)).div(max(float(1 + g2).sub(nu.mul(2 * FORWARD)), 1e-3).pow(1.5)).toVar();
    const span = max(to.sub(from), 0).toVar(), before = float(0).toVar();
    Loop(steps, ({ i }: { i: N }) => {
      const s = float(i).add(1).div(steps), back = float(1).sub(s);
      const at = mix(s.mul(s), float(1).sub(back.mul(back)), dense).toVar(), dt = at.sub(before).mul(span).toVar(), t = from.add(before.add(at).mul(0.5).mul(span)).toVar();
      before.assign(at);
      const c = c0.add(t.mul(t)).add(r0.mul(mu).mul(t).mul(2)), a = max(c.div(sqrt(max(c.add(GROUND_KM * GROUND_KM), 1)).add(GROUND_KM)), 0).toVar();
      const m = clamp(r0.mul(muSun).add(t.mul(nu)).div(a.add(GROUND_KM)), -1, 1).toVar();
      const er = beta().mul(exp(a.div(-THIN_RAYLEIGH))).toVar(), em = exp(a.div(-THIN_MIE)).toVar();
      const lost = er.add(em.mul(MIE_LOST)).add(betaO().mul(max(float(1).sub(abs(a.sub(25)).div(15)), 0))).add(1e-7).toVar(), step = exp(lost.mul(dt).negate()).toVar();
      const src = this.sun(a, m).mul(er.mul(pr).add(em.mul(MIE).mul(pm))).add(this.later(a, m).mul(er.add(em.mul(MIE))));
      light.addAssign(left.mul(src).mul(vec3(1).sub(step)).div(lost));
      left.mulAssign(step);
    });
    return { light, left };
  }
}

/** What the sky picture and its readers share: where the camera is in the air and where the sun stands from there. */
export interface SkyView {
  /** Camera height above the sea, km. */
  alt: N;
  /** Straight up at the camera, and the way to the sun. */
  up: N;
  sun: N;
  /** How far the level horizon lies under the straight one, radians. */
  dip: N;
  /** 1 above the air. */
  out: N;
}

/** Where in the sky picture a direction lies: across by the angle from the sun round the zenith, up from the horizon. */
export function skyUv(dir: N, s: SkyView): N {
  const m = dot(dir, s.up), flat = dir.sub(s.up.mul(m)), side = s.sun.sub(s.up.mul(dot(s.sun, s.up)));
  const len: N = max(length(flat).mul(length(side)), 1e-6), across = dot(flat, side).div(len), over = (length(cross(flat, side)) as N).div(len);
  const u: N = sqrt(clamp(atan(over, across).div(Math.PI), 0, 1));
  const within = sqrt(clamp(atan(m, length(flat)).add(s.dip).div(s.dip.add(Math.PI / 2)), 0, 1));
  // From above the air: how high over the ground a ray passes; one that leads away from it meets none.
  const edge = (select as N)(m.greaterThan(0), 1, sqrt(clamp(length(cross(dir, s.up)).mul(s.alt.add(GROUND_KM)).sub(GROUND_KM).div(AIR_KM), 0, 1)));
  return vec2(u.mul(1 - 1 / SKY_W).add(0.5 / SKY_W), (select(s.out.greaterThan(0.5), edge, within) as N).mul(1 - 1 / SKY_H).add(0.5 / SKY_H));
}
export const SKY_W = 192, SKY_H = 128;

/** The sky picture itself: all of the sky as seen from the camera, `uv` across it. `more` adds light by the cosine from straight up. */
export function skyPicture(uv: N, s: SkyView, air: AirNodes, steps: number, more: (mu: N) => N): N {
  return Fn(() => {
    const x = clamp(uv.x.sub(0.5 / SKY_W).div(1 - 1 / SKY_W), 0, 1), y = clamp(uv.y.sub(0.5 / SKY_H).div(1 - 1 / SKY_H), 0, 1).toVar();
    const turn = x.mul(x).mul(Math.PI).toVar(), muSun = dot(s.sun, s.up).toVar(), flatSun = sqrt(max(float(1).sub(muSun.mul(muSun)), 0));
    const r = s.alt.add(GROUND_KM).toVar(), mu = float(0).toVar(), flat = float(1).toVar(), from = float(0).toVar(), to = float(0).toVar();
    If(s.out.greaterThan(0.5), () => {
      const p = y.mul(y).mul(AIR_KM).toVar();
      flat.assign(p.add(GROUND_KM).div(r));
      mu.assign(sqrt(max(float(1).sub(flat.mul(flat)), 0)).negate());
      const half = sqrt(max(float(AIR_KM).sub(p).mul(p.add(2 * GROUND_KM + AIR_KM)), 0)), mid = r.mul(mu).negate();
      from.assign(max(mid.sub(half), 0));
      to.assign(mid.add(half));
    }).Else(() => {
      const e = y.mul(y).mul(s.dip.add(Math.PI / 2)).sub(s.dip);
      mu.assign(e.sin());
      flat.assign(e.cos());
      const b = r.mul(mu);
      to.assign(sqrt(max(b.mul(b).add(float(AIR_KM).sub(s.alt).mul(s.alt.add(2 * GROUND_KM + AIR_KM))), 0)).sub(b));
    });
    const nu = clamp(flat.mul(flatSun).mul(turn.cos()).add(mu.mul(muSun)), -1, 1);
    return air.along(s.alt, mu, muSun, nu, from, to, steps, s.out.mul(0.5)).light.add(more(mu));
  })();
}

/** Where a ray from the camera meets the air: `x` its start, `y` its end, km (equal where it misses). */
export function throughAir(s: SkyView, dir: N): N {
  const b = dot(dir, s.up).mul(s.alt.add(GROUND_KM)), d = b.mul(b).add(float(AIR_KM).sub(s.alt).mul(s.alt.add(2 * GROUND_KM + AIR_KM))), q = sqrt(max(d, 0));
  const start: N = max(b.negate().sub(q), 0), end: N = max(b.negate().add(q), 0);
  return vec2(start, end);
}
