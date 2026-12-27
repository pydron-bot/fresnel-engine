/** The hours of the day over a place that was caught at one of them, the sky behind it, and what floats in its air. */
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, dot, exp, cos, float, Fn, fract, length, min, mix, normalize, positionWorld, positionGeometry, pow, sin, smoothstep, sRGBTransferOETF, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import type { SplatLook } from '../../../src/experimental/splats/splats';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type RGB = [number, number, number];

/** Towards the sun in the garden, where it stood when the light was baked. */
export const SUN = new THREE.Vector3(-0.83, 0.37, 0.36).normalize();

interface Hour {
  at: number;
  exposure: number;
  shade: RGB;
  light: RGB;
  saturation: number;
  haze: RGB;
  thickness: number;
  /** Straight sunlight for the solid things. */
  sun: RGB;
  /** Lamps, stars and fireflies: 0 by day. */
  dark: number;
}
// At 19 hours everything is as it was caught.
const HOURS: Hour[] = [
  { at: 5.5, exposure: 0.62, shade: [0.5, 0.62, 0.95], light: [0.5, 0.56, 0.74], saturation: 0.62, haze: [0.34, 0.41, 0.55], thickness: 0.032, sun: [0.08, 0.1, 0.18], dark: 0.55 },
  { at: 7.5, exposure: 0.98, shade: [1.0, 1.06, 1.2], light: [1.0, 0.95, 0.94], saturation: 0.8, haze: [0.86, 0.8, 0.76], thickness: 0.021, sun: [2.1, 1.75, 1.4], dark: 0 },
  { at: 12, exposure: 1.2, shade: [1.12, 1.22, 1.38], light: [0.94, 1.03, 1.2], saturation: 0.92, haze: [0.72, 0.82, 0.95], thickness: 0.004, sun: [2.6, 2.6, 2.6], dark: 0 },
  { at: 16, exposure: 1.1, shade: [1.08, 1.12, 1.2], light: [0.98, 1.02, 1.1], saturation: 0.96, haze: [0.82, 0.82, 0.82], thickness: 0.003, sun: [2.7, 2.5, 2.2], dark: 0 },
  { at: 19, exposure: 1, shade: [1, 1, 1], light: [1, 1, 1], saturation: 1, haze: [0.93, 0.76, 0.54], thickness: 0.0025, sun: [2.85, 2.1, 1.3], dark: 0 },
  { at: 20.2, exposure: 0.8, shade: [0.86, 0.72, 0.86], light: [0.86, 0.56, 0.44], saturation: 0.95, haze: [0.62, 0.36, 0.3], thickness: 0.011, sun: [0.9, 0.36, 0.16], dark: 0.35 },
  { at: 21, exposure: 0.42, shade: [0.42, 0.54, 0.92], light: [0.4, 0.43, 0.66], saturation: 0.7, haze: [0.036, 0.05, 0.1], thickness: 0.013, sun: [0.05, 0.07, 0.13], dark: 0.9 },
  { at: 23, exposure: 0.3, shade: [0.24, 0.36, 0.72], light: [0.24, 0.31, 0.55], saturation: 0.5, haze: [0.012, 0.018, 0.042], thickness: 0.016, sun: [0.04, 0.06, 0.11], dark: 1 },
];

export class Day {
  readonly sun = new THREE.Color();
  /** The sun as the shaders see it. */
  readonly sunLight = uniform(new THREE.Color());
  readonly dark = uniform(0);
  readonly high = uniform(1);
  hour = 19;

  constructor(private readonly look: SplatLook) {}

  /** `gain` and `warmth` are the visitor's own: 1 and 0 leave it alone. `air` scales the haze. */
  set(hour: number, gain = 1, warmth = 0, air = 1): void {
    this.hour = hour;
    const h = Math.min(HOURS[HOURS.length - 1].at, Math.max(HOURS[0].at, hour));
    let i = 0;
    while (i < HOURS.length - 2 && HOURS[i + 1].at < h) i++;
    const a = HOURS[i], b = HOURS[i + 1], t = (h - a.at) / (b.at - a.at), f = t * t * (3 - 2 * t), l = this.look;
    const one = (x: number, y: number): number => x + (y - x) * f, three = (c: THREE.Color, x: RGB, y: RGB): THREE.Color => c.setRGB(one(x[0], y[0]), one(x[1], y[1]), one(x[2], y[2]));
    l.exposure.value = one(a.exposure, b.exposure) * gain;
    three(l.shade.value, a.shade, b.shade);
    three(l.light.value, a.light, b.light);
    three(l.haze.value, a.haze, b.haze).multiplyScalar(Math.min(1.2, gain));
    l.saturation.value = one(a.saturation, b.saturation);
    l.thickness.value = one(a.thickness, b.thickness) * air;
    l.tint.value.setRGB(1 + warmth * 0.22, 1, 1 - warmth * 0.3);
    three(this.sun, a.sun, b.sun).multiplyScalar(gain);
    this.sunLight.value.copy(this.sun);
    this.dark.value = one(a.dark, b.dark);
    this.high.value = Math.max(0, 1 - Math.abs(h - 13) / 6);
  }
}

/** Smooth noise that repeats, two kinds in one small picture. */
function noise(size = 128): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  let seed = 11;
  const random = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let c = 0; c < 4; c++) {
    const sum = new Float32Array(size * size);
    for (let o = 0, n = 4, w = 1; o < 5; o++, n *= 2, w *= 0.55) {
      const grid = Float32Array.from({ length: n * n }, random);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const u = (x / size) * n, v = (y / size) * n, i = u | 0, j = v | 0, s = (t: number): number => t * t * (3 - 2 * t), f = s(u - i), g = s(v - j), at = (a: number, b: number): number => grid[(b % n) * n + (a % n)];
        sum[y * size + x] += w * ((at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g);
      }
    }
    for (let i = 0; i < sum.length; i++) data[i * 4 + c] = Math.min(255, Math.max(0, ((sum[i] / 2.1 - 0.18) / 0.64) * 255));
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** The evening sky the garden was lit with, or a quiet backdrop for other places. Written in display colours, or as light. */
export class Sky {
  readonly mesh: THREE.Mesh;
  readonly asLight = uniform(0);
  /** 1 the garden's sky, 0 a plain backdrop. */
  readonly garden = uniform(1);
  readonly time = uniform(0);
  /** 0 a dark room for the dust to glow in, 1 the sky. */
  readonly open = uniform(1);
  private readonly map = noise();

  constructor(look: SplatLook, day: Day) {
    const m = new THREE.NodeMaterial();
    m.side = THREE.BackSide;
    m.depthWrite = m.depthTest = m.lights = m.fog = m.toneMapped = false;
    m.fragmentNode = Fn(() => {
      const d: N = normalize(positionWorld.sub(cameraPosition)).toVar(), up: N = clamp(d.y, 0, 1).toVar(), sun: N = vec3(SUN.x, SUN.y, SUN.z), flat = 1 / Math.hypot(SUN.x, SUN.z);
      const s: N = dot(d, sun).max(0).toVar(), side: N = dot(normalize(vec2(d.x, d.z).add(1e-5)), vec2(SUN.x * flat, SUN.z * flat)).mul(0.5).add(0.5);
      const low: N = mix(vec3(0.95, 0.76, 0.66), vec3(1.7, 1.08, 0.5), pow(side, 1.4)), high: N = vec3(0.24, 0.42, 0.74);
      const c: N = mix(low, high, float(1).sub(exp(up.mul(-3.1)))).toVar();
      c.addAssign(vec3(1.1, 0.62, 0.24).mul(pow(s, 8).mul(0.6)));
      c.addAssign(vec3(1, 0.8, 0.5).mul(pow(s, 64).mul(1.6)).add(vec3(1, 0.86, 0.62).mul(smoothstep(0.9994, 0.9998, s).mul(9))));
      // Thin high clouds, drawn out by the wind, lit from below by the low sun.
      const p: N = vec2(d.x, d.z).div(up.add(0.13)).toVar(), way: N = vec2((this.time as N).mul(0.0011), 0);
      const n1: N = (texture(this.map, p.mul(vec2(0.055, 0.14)).add(way)) as N).r, n2: N = (texture(this.map, p.mul(vec2(0.16, 0.42)).add(way.mul(1.7)).add(n1.mul(0.12))) as N).g, n3: N = (texture(this.map, p.mul(vec2(0.021, 0.034)).add(way.mul(0.6))) as N).b;
      const cloud: N = smoothstep(0.42, 0.95, n1.mul(0.55).add(n2.mul(0.45)).add(n3.sub(0.5).mul(0.7))).mul(smoothstep(0.02, 0.2, up)).mul(0.62).toVar();
      c.assign(mix(c, vec3(1.42, 0.92, 0.66).add(vec3(1.3, 0.75, 0.3).mul(pow(s, 6))), cloud));
      // The film curve that the bake used, then back to light.
      const x: N = c.mul(0.62), y: N = x.mul(x.mul(2.51).add(0.03)).div(x.mul(x.mul(2.43).add(0.59)).add(0.14)).toVar();
      const plain: N = mix(vec3(0.085, 0.09, 0.098), vec3(0.2, 0.215, 0.235), smoothstep(-0.5, 0.55, d.y));
      const day_: N = mix(plain, pow(y.clamp(0, 1.4), 2.2 / 2.2), this.garden);
      const lit: N = look.apply(day_.mul(day_).mul(day_.mul(0.3).add(0.7)).mul(1.02)).toVar();
      // Night has its own: a deep blue with stars and what is left of the day in the west.
      const dark: N = (day.dark as N).toVar(), cell: N = d.mul(150), id: N = cell.floor(), h: N = fract(sin(dot(id, vec3(12.99, 78.23, 37.72))).mul(43758.55)).toVar();
      const star: N = smoothstep(0.42, 0.05, length(cell.sub(id).sub(0.5))).mul(smoothstep(0.988, 1, h)).mul(sin((this.time as N).mul(h.mul(9).add(1)).add(h.mul(700))).mul(0.3).add(0.8)).mul(smoothstep(0.03, 0.35, up));
      const night: N = mix(vec3(0.028, 0.042, 0.088), vec3(0.006, 0.011, 0.034), smoothstep(0, 0.6, up)).add(vec3(0.16, 0.07, 0.035).mul(exp(up.mul(-9))).mul(pow(side, 3)).mul(smoothstep(1.02, 0.9, dark))).mul(float(1).sub(cloud.mul(0.45))).add(vec3(0.8, 0.88, 1).mul(star.mul(float(1).sub(cloud))));
      lit.assign(mix(lit, night, smoothstep(0.35, 0.95, dark).mul(this.garden)));
      const before: N = mix(vec3(0.02, 0.0135, 0.0095), vec3(0.0032, 0.0032, 0.0045), smoothstep(0, 0.75, abs(d.y.sub(0.02))));
      lit.assign(mix(before, lit, this.open));
      return vec4(mix(sRGBTransferOETF(lit.clamp(0, 4)) as N, lit, this.asLight as N) as N, 1);
    })();
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), m);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    this.mesh.onBeforeRender = (_r, _s, camera) => {
      this.mesh.position.setFromMatrixPosition(camera.matrixWorld);
      this.mesh.scale.setScalar(50);
      this.mesh.updateMatrixWorld();
    };
  }
}

/** Pollen that catches the low sun, and fireflies after dark: small lights round the camera, one draw, all moved by the graphics card. */
export function motes(count: number, day: Day, time: N, pixels: N, floor: N): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = (Math.sin(i * 127.1) * 43758.5453) % 1 * 0.5 + 0.5;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  g.instanceCount = count;
  const m = new THREE.NodeMaterial(), vAt: N = varying(vec2(), 'vMote'), vBright: N = varying(vec3(), 'vMoteColor');
  Object.assign(m, { transparent: true, depthWrite: false, lights: false, fog: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide });
  m.vertexNode = Fn(() => {
    const s: N = attribute('seed', 'vec4'), box = vec3(9, 2.4, 9), t: N = time;
    // A box of them that goes along with the camera; each comes back in on the other side.
    const own: N = s.xyz.mul(box).add(vec3(t.mul(0.09), 0, t.mul(0.05))), swing: N = vec3(sin(t.mul(0.5).add(s.w.mul(40))), sin(t.mul(0.37).add(s.x.mul(50))), cos(t.mul(0.43).add(s.y.mul(60)))).mul(0.22);
    const around: N = vec3(cameraPosition.x, floor, cameraPosition.z), q: N = own.sub(around).toVar();
    const p: N = vec3(fract(q.x.div(9)).sub(0.5).mul(9), 0, fract(q.z.div(9)).sub(0.5).mul(9)).add(around).add(vec3(0, s.y.mul(2.4).mul(mix(1, 0.62, day.dark)).add(0.12), 0)).add(swing);
    const view: N = cameraViewMatrix.mul(vec4(p, 1)).toVar(), far: N = view.z.negate().max(0.01).toVar(), clip: N = cameraProjectionMatrix.mul(view).toVar();
    const fly: N = smoothstep(0.55, 0.95, day.dark).mul(smoothstep(0.7, 0.74, s.w)).toVar();
    const blink: N = pow(sin(t.mul(s.w.mul(1.3).add(0.9)).add(s.z.mul(60))).mul(0.5).add(0.5), 3);
    const size: N = mix(float(0.0035).mul(s.w.add(0.6)), 0.034, fly).div(far).mul((cameraProjectionMatrix as N)[1].y).mul((pixels as N).y).mul(0.5).clamp(0.9, 40).toVar();
    const shine: N = pow(dot(normalize(p.sub(cameraPosition)), vec3(SUN.x, SUN.y, SUN.z)).mul(0.5).add(0.5), 4).mul(1.5).add(0.12);
    const pollen: N = (day.sunLight as N).mul(shine).mul(0.3).mul(float(1).sub(day.dark));
    vBright.assign(mix(pollen, vec3(0.95, 1, 0.3).mul(blink).mul(0.95), fly).mul(smoothstep(4.5, 3, abs(q.x.div(9).fract().sub(0.5).mul(9)))).mul(smoothstep(0.25, 0.8, far)));
    vAt.assign((positionGeometry as N).xy);
    return vec4(clip.xy.add((positionGeometry as N).xy.mul(size).div((pixels as N).mul(0.5)).mul(clip.w)), clip.zw);
  })();
  m.fragmentNode = Fn(() => {
    const r: N = length(vAt).min(1), a: N = float(1).sub(r);
    return vec4(vBright.mul(a.mul(a).mul(a)), 0);
  })();
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return mesh;
}

const card = (count: number): THREE.InstancedBufferGeometry => {
  const g = new THREE.InstancedBufferGeometry(), seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = (Math.sin(i * 91.7 + 3) * 43758.5453) % 1 * 0.5 + 0.5;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  g.instanceCount = count;
  return g;
};
/** Small paper-thin things, mixed over the place in display colours. `alive` 0 to 1 fades them. */
function thin(g: THREE.InstancedBufferGeometry, corner: (s: N, vColor: N) => N, cover: (at: N) => N, look: SplatLook, alive: N): THREE.Mesh {
  const m = new THREE.NodeMaterial(), vAt: N = varying(vec2(), 'vThin'), vColor: N = varying(vec4(), 'vThinColor');
  Object.assign(m, { transparent: true, forceSinglePass: true, depthWrite: false, lights: false, fog: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide });
  m.vertexNode = Fn(() => {
    const at: N = corner(attribute('seed', 'vec4'), vColor);
    vAt.assign((positionGeometry as N).xy);
    return cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(at, 1)));
  })();
  m.fragmentNode = Fn(() => {
    const a: N = cover(vAt).mul(vColor.a).mul(alive);
    return vec4((sRGBTransferOETF(look.apply(vColor.rgb).clamp(0, 1.4)) as N).mul(a), a);
  })();
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 12;
  return mesh;
}

/** Petals and small leaves that come down over the paving, turn over as they fall, lie there a while and go. */
export function petals(count: number, look: SplatLook, time: N, alive: N): THREE.Mesh {
  return thin(card(count), (s, vColor) => {
    const t: N = fract((time as N).mul(s.w.mul(0.02).add(0.05)).add(s.x.mul(7.3))).toVar(), down: N = clamp(t.div(0.72), 0, 1).toVar(), falls: N = float(1).sub(smoothstep(0.96, 1, down)).toVar();
    const swing: N = vec3(sin(t.mul(21).add(s.y.mul(40))), 0, cos(t.mul(17).add(s.z.mul(40)))).mul(0.16).mul(falls);
    // Those that begin over the door are roses, the others are leaves of the tree.
    const rose: N = smoothstep(0.42, 0.4, s.z), start: N = mix(vec3(s.x.mul(7).sub(4.6), 3.3, s.y.mul(5).add(5.6)), vec3(s.x.mul(2.8).sub(1), 2.3, s.y.mul(0.7).add(3.5)), rose), drift: N = vec3(0.9, 0, 0.75).mul(down).mul(s.w.mul(0.9).add(0.5));
    const y: N = mix(start.y, 0.022, down).add(sin(t.mul(29).add(s.w.mul(9))).mul(0.05).mul(falls));
    const spin: N = t.mul(s.y.mul(26).add(14)).add(s.x.mul(30)), roll: N = sin(t.mul(s.z.mul(20).add(18)).add(s.w.mul(20))).mul(1.4).mul(falls), q: N = (positionGeometry as N).xy.mul(vec2(0.0125, 0.0085)).mul(s.w.mul(0.5).add(0.75)).mul(mix(1.35, 1, rose));
    const right: N = vec3(cos(spin), sin(roll).mul(0.55), sin(spin)), up: N = vec3(sin(spin).mul(cos(roll)).negate(), sin(roll), cos(spin).mul(cos(roll)));
    const lit: N = clamp(dot(normalize(vec3(sin(roll).mul(sin(spin)), cos(roll), sin(roll).mul(cos(spin)).negate())), vec3(SUN.x, SUN.y, SUN.z)).abs().mul(0.9).add(0.35), 0, 1.2);
    vColor.assign(vec4(mix(mix(vec3(0.55, 0.36, 0.06), vec3(0.4, 0.42, 0.08), s.y), vec3(0.95, 0.5, 0.45), rose).mul(lit).mul(vec3(1.05, 0.95, 0.8)), smoothstep(0, 0.03, t).mul(smoothstep(1, 0.93, t))));
    return start.mul(vec3(1, 0, 1)).add(vec3(0, y, 0)).add(drift).add(swing).add(right.mul(q.x)).add(up.mul(q.y));
  }, (at) => smoothstep(1, 0.72, length(at.mul(vec2(1, float(1.05).add(at.x.mul(0.25)))))), look, alive);
}

/** A few butterflies over the beds: two wings on each card, folded about its middle. */
export function butterflies(count: number, look: SplatLook, time: N, alive: N): THREE.Mesh {
  const g = card(count);
  // Three columns of corners, so that the card can fold.
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 0, -1, 0, 1, -1, 0, -1, 1, 0, 0, 1, 0, 1, 1, 0]), 3));
  g.setIndex([0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4]);
  return thin(g, (s, vColor) => {
    const t: N = (time as N).mul(0.22).add(s.w.mul(90)).toVar(), home: N = vec3(mix(-3.6, 3.4, s.x), mix(0.75, 1.25, s.y), mix(3.95, 5.4, s.z));
    const path = (k: N): N => vec3(sin(k.mul(1.7)).mul(0.75).add(sin(k.mul(4.1)).mul(0.22)), sin(k.mul(2.9).add(1)).mul(0.22).add(sin(k.mul(9.7)).mul(0.05)), cos(k.mul(1.3)).mul(0.5).add(cos(k.mul(5.3)).mul(0.15)));
    const at: N = path(t).toVar(), ahead: N = path(t.add(0.03)).sub(at).toVar(), way: N = normalize(vec2(ahead.x, ahead.z).add(1e-4)), side: N = vec3(way.y, 0, way.x.negate());
    // Some quick beats, then a glide.
    const beat: N = sin((time as N).mul(s.x.mul(8).add(33)).add(s.y.mul(9))).mul(0.75).add(0.35).mul(smoothstep(-0.55, 0.1, sin((time as N).mul(1.3).add(s.z.mul(20))))).add(0.12).toVar(), c: N = (positionGeometry as N).xy;
    vColor.assign(vec4(mix(vec3(0.9, 0.86, 0.74), vec3(0.85, 0.33, 0.05), smoothstep(0.5, 0.52, s.w)).mul(mix(1.1, 0.6, beat.abs())), 1));
    return home.add(at).add(side.mul(c.x.mul(cos(beat)).mul(0.026))).add(vec3(0, c.x.abs().mul(sin(beat)).mul(0.026), 0)).add(vec3(way.x, 0.12, way.y).mul(c.y.mul(0.021)));
  }, (at) => {
    const x: N = at.x.abs(), fore: N = length(vec2(x.sub(0.5).div(0.5), at.y.sub(0.38).sub(x.mul(0.3)).div(0.42))), hind: N = length(vec2(x.sub(0.36).div(0.38), at.y.add(0.42).div(0.42))), body: N = length(vec2(x.div(0.06), at.y.div(0.6)));
    return smoothstep(1, 0.85, min(min(fore, hind), body));
  }, look, alive);
}
