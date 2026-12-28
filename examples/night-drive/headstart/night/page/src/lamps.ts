/**
 * Every lamp one can see, from the car in front to a string of lights three miles off, in one draw (and its glare in a
 * second). A lamp is a quad of a few pixels that carries exactly the light the lamp sends to the eye: candela over
 * distance squared, over the solid angle it covers. So a far car is as bright as a star should be, does not flicker
 * when it is smaller than a pixel, and swells into a headlamp with no change of model.
 *
 * Glare is light scattered in the eye itself: the CIE's disability glare formula, L = E (10 / a^3 + 5 / a^2) with a in
 * degrees. It needs no bloom pass, so the phone has the same glare as the desktop, for as many lamps as it can afford.
 */
import * as THREE from 'three/webgpu';
import { atan, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, cross, dot, exp, float, Fn, length, max, min, mix, positionGeometry, screenSize, smoothstep, sqrt, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { beamCandela } from './beams';
import { fall } from './road';
import { AIR, HALF_MAX, uExposure } from './units';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export const LAMP = { head: 0, headHigh: 1, back: 2, around: 3 } as const;
const DEG = 180 / Math.PI;
/** Glare fainter than this is not drawn, cd/m2; and never wider than this, degrees. */
const FAINTEST = 0.002, WIDEST = 24;

export class Lamps {
  readonly cores: THREE.Mesh;
  readonly glare: THREE.Mesh;
  readonly streaks: THREE.Mesh;
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly way: THREE.InstancedBufferAttribute;
  private readonly light: THREE.InstancedBufferAttribute;
  /** How much glare: 1 is the average young eye. */
  readonly strength = uniform(1);
  n = 0;

  constructor(readonly most = 1200, wet: N = float(0)) {
    const buffer = () => new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.at = buffer(); this.way = buffer(); this.light = buffer();
    const make = (mat: THREE.NodeMaterial, name: string, layer: number) => {
      const plane = new THREE.PlaneGeometry(2, 2), geo = new THREE.InstancedBufferGeometry();
      geo.index = plane.index;
      geo.setAttribute('position', plane.getAttribute('position'));
      geo.setAttribute('aAt', this.at); geo.setAttribute('aWay', this.way); geo.setAttribute('aLight', this.light);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.name = name;
      mesh.renderOrder = layer ? 20 : 10;
      mesh.layers.set(layer);
      return mesh;
    };
    const add = () => Object.assign(new THREE.NodeMaterial(), { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, side: THREE.DoubleSide });

    const at = attribute('aAt', 'vec4') as N, way = attribute('aWay', 'vec4') as N, light = attribute('aLight', 'vec4') as N;
    /** Candela toward `to` (unit, from the lamp). */
    const candela = (to: N): N => {
      const flat = vec2(way.x, way.z), ahead = dot(to.xz, flat), right = to.x.mul(way.z.negate()).add(to.z.mul(way.x));
      const beam = beamCandela(atan(right.div(max(ahead, 0.02))).mul(DEG), atan(to.y.div(length(to.xz))).mul(DEG)).toVar();
      const head = mix(beam.x, beam.y, way.w.equal(1).select(1, 0)).mul(smoothstep(0, 0.1, ahead));
      const back = smoothstep(-0.1, 0.75, dot(to, way.xyz));
      return way.w.lessThan(1.5).select(head, way.w.lessThan(2.5).select(back, 1));
    };
    const eyeOf = (): { d: N; to: N; lx: N } => {
      const to = cameraPosition.sub(at.xyz).toVar(), d = length(to).toVar();
      const lx = candela(to.div(d)).div(d.mul(d)).mul(exp(d.mul(-AIR))).toVar();
      return { d, to, lx };
    };
    const pixel = () => float(2).div(cameraProjectionMatrix.element(1).y.mul(screenSize.y)); // radians a pixel, mid picture

    // ---- The lamps themselves.
    const core = add();
    const vCore = varying(vec4(0), 'vCore') as N, vTint = varying(vec3(0), 'vTint') as N;
    core.vertexNode = Fn(() => {
      const { d, lx } = eyeOf();
      const px = pixel().toVar();
      const own = at.w.mul(0.5).div(d).toVar(); // its own size, radians
      const sigma = sqrt(own.mul(own).add(px.mul(px).mul(0.36))).toVar();
      const view = cameraViewMatrix.mul(vec4(at.xyz, 1)).toVar();
      const size = sigma.mul(3).mul(d);
      vCore.assign(vec4(lx.mul(0.82).div(sigma.mul(sigma).mul(2 * Math.PI)).mul(uExposure), 0, 0, 0));
      vTint.assign(light.xyz);
      // Pulled a little toward the eye, so that its own body does not cut it.
      return cameraProjectionMatrix.mul(vec4(view.xy.add(positionGeometry.xy.mul(size)), view.z.add(min(d.mul(0.02), 0.3)), 1));
    })();
    const vAt = varying(positionGeometry.xy, 'vAt') as N;
    core.fragmentNode = Fn(() => {
      const r2 = dot(vAt, vAt);
      const c = vTint.mul(vCore.x).mul(exp(r2.mul(-4.5))).mul(fall(0.8, 1, r2));
      return vec4(clamp(c, 0, HALF_MAX), 0);
    })();
    this.cores = make(core, 'lamps', 0);

    // ---- Their glare in the eye. Over everything; `aLight.w` is how much of the lamp is in sight.
    const veil = add();
    veil.depthTest = false;
    const vVeil = varying(vec4(0), 'vVeil') as N, vVeilTint = varying(vec3(0), 'vVeilTint') as N;
    veil.vertexNode = Fn(() => {
      const { lx } = eyeOf();
      const e = lx.mul(light.w).mul(this.strength).toVar();
      const wide = clamp(sqrt(e.mul(dot(light.xyz, vec3(0.2126, 0.7152, 0.0722))).mul(5 / FAINTEST)), 0, WIDEST).toVar();
      const clip = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(at.xyz, 1)).toVar();
      const reach = wide.div(DEG).tan();
      const off = positionGeometry.xy.mul(reach).mul(vec2(cameraProjectionMatrix.element(0).x, cameraProjectionMatrix.element(1).y));
      vVeil.assign(vec4(e.mul(uExposure), wide, pixel().mul(DEG), 0));
      vVeilTint.assign(light.xyz);
      const out = vec4(clip.xy.add(off.mul(clip.w)), clip.w.mul(0.5), clip.w);
      return wide.lessThan(0.12).or(clip.w.lessThan(0.1)).select(vec4(2, 2, 2, 1), out);
    })();
    veil.fragmentNode = Fn(() => {
      const r = length(vAt).toVar(), a = max(r.mul(vVeil.y), max(vVeil.z, 0.14)).toVar();
      // A few soft needles, as eyelashes and lens fibres draw them.
      const turn = atan(vAt.y, vAt.x);
      const needles = float(1).add(turn.mul(7).add(0.6).cos().mul(turn.mul(11).cos()).mul(0.35).mul(smoothstep(0.15, 0.6, a)));
      const l = vVeil.x.mul(float(10).div(a.mul(a).mul(a)).mul(needles).add(float(5).div(a.mul(a)))).mul(float(1).sub(r.mul(r)).max(0).pow(2));
      return vec4(clamp(vVeilTint.mul(l), 0, HALF_MAX), 0);
    })();
    this.glare = make(veil, 'glare', 2);

    // ---- On a wet road: each lamp's long reflection, lying on it.
    const wash = add();
    wash.polygonOffset = true;
    const vWash = varying(vec3(0), 'vWash') as N;
    wash.vertexNode = Fn(() => {
      const { d, lx } = eyeOf();
      const eyeUp = cameraPosition.y, lampUp = max(at.y, 0.3);
      const flat = vec3(at.x.sub(cameraPosition.x), 0, at.z.sub(cameraPosition.z)).toVar(), reach = length(flat).toVar(), along = flat.div(reach).toVar();
      const mirror = reach.mul(eyeUp).div(eyeUp.add(lampUp)).toVar();
      const k = positionGeometry.y.mul(0.5).add(0.5);
      const s = mix(mirror.mul(0.3), min(mirror.mul(1.9), reach), k);
      const wide = max(s.mul(0.012), pixel().mul(s).mul(1.2)).add(0.05);
      const p = vec3(cameraPosition.x, 0.02, cameraPosition.z).add(along.mul(s)).add(cross(vec3(0, 1, 0), along).mul(positionGeometry.x.mul(wide)));
      // Water gives back a few percent, more the flatter one looks; spread over the streak's own solid angle.
      const graze = eyeUp.add(lampUp).div(d);
      const give = float(0.03).add(float(0.97).mul(float(1).sub(graze.min(1)).pow(5))).mul(0.35);
      const solid = wide.mul(2).div(mirror).mul(eyeUp.div(mirror)).mul(1.1);
      vWash.assign(light.xyz.mul(lx).mul(give).div(max(solid, 1e-6)).mul(wet).mul(uExposure));
      const out = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(p, 1));
      return wet.lessThan(0.02).or(d.greaterThan(420)).select(vec4(2, 2, 2, 1), out);
    })();
    wash.fragmentNode = Fn(() => {
      const x = vAt.x, y = vAt.y;
      return vec4(clamp(vWash.mul(exp(x.mul(x).mul(-4))).mul(exp(y.mul(y).mul(-3.2))).mul(fall(0.7, 1, y.abs())), 0, HALF_MAX), 0);
    })();
    this.streaks = make(wash, 'wet road', 0);
    this.streaks.renderOrder = 5;
  }

  begin(): void { this.n = 0; }
  /** `candela` counts for `back` and `around` (heads have the table); `size` its radius, m; `seen` 0 to 1 for the glare. */
  add(kind: number, x: number, y: number, z: number, wx: number, wy: number, wz: number, tint: THREE.Vector3, candela: number, size: number, seen = 1): void {
    if (this.n >= this.most) return;
    const o = this.n++ * 4, k = kind < 2 ? 1 : candela;
    (this.at.array as Float32Array).set([x, y, z, size], o);
    (this.way.array as Float32Array).set([wx, wy, wz, kind], o);
    (this.light.array as Float32Array).set([tint.x * k, tint.y * k, tint.z * k, seen], o);
  }
  end(): void {
    for (const m of [this.cores, this.glare, this.streaks]) (m.geometry as THREE.InstancedBufferGeometry).instanceCount = this.n;
    this.at.needsUpdate = this.way.needsUpdate = this.light.needsUpdate = true;
  }
}
