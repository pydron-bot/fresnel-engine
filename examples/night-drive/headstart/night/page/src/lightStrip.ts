/**
 * The light of ALL other vehicles and street lamps on the road and beside it, for one texture read a pixel.
 *
 * A strip of road (420 m x 64 m) is a small picture, 256 x 64. Every lamp of every car is one quad drawn into it,
 * added up, in one draw: r the light travelling ahead (lx on something facing back), g the light travelling toward us,
 * b street lamps (lx on the ground), a tail and brake lamps (lx on the ground, red). A hundred and fifty vehicles cost
 * the picture what one does. It follows the road, so it is in (s, t), not in x and z.
 */
import * as THREE from 'three/webgpu';
import { attribute, atan, clamp, Fn, float, If, max, positionGeometry, smoothstep, texture, uniform, varying, vec2, vec4 } from 'three/tsl';
import { beamCandela } from './beams';
import { fall, roadSpace } from './road';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export const STRIP = { s0: -60, length: 420, t0: -36, width: 64, w: 256, h: 64 } as const;
const REACH = 150, SIDE = 15, LAMP_UP = 0.66;
const DEG = 180 / Math.PI;

export class LightStrip {
  readonly target = new THREE.RenderTarget(STRIP.w, STRIP.h, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private readonly mesh: THREE.InstancedMesh | THREE.Mesh;
  private readonly rect: THREE.InstancedBufferAttribute;
  private readonly lamp: THREE.InstancedBufferAttribute;
  private n = 0;
  /** Where the strip starts, s. */
  readonly start = uniform(STRIP.s0);

  constructor(readonly most = 320) {
    const plane = new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = plane.index;
    geo.setAttribute('position', plane.getAttribute('position'));
    this.rect = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.lamp = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aRect', this.rect); // s, t of the lamp; metres it covers along (signed: which way) and across
    geo.setAttribute('aLamp', this.lamp); // kind (0 head, 1 street, 2 tail), strength, how high, high beam
    const mat = new THREE.NodeMaterial();
    Object.assign(mat, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide });
    const rect = attribute('aRect', 'vec4') as N, lamp = varying(attribute('aLamp', 'vec4'), 'vLamp') as N;
    const way = varying(rect.z.sign(), 'vWay') as N;
    // Metres from the lamp: along its own way, and to the road's right.
    const along = lamp.x.greaterThan(0.5).select(positionGeometry.x.sub(0.5).mul(rect.z), positionGeometry.x.mul(rect.z));
    const side = positionGeometry.y.sub(0.5).mul(rect.w);
    const from = varying(vec2(along, side), 'vFrom') as N;
    const u = rect.x.add(along).sub(this.start).div(STRIP.length), v = rect.y.add(side).sub(STRIP.t0).div(STRIP.width);
    mat.positionNode = (vec4(u, v, 0, 1) as N).xyz;
    mat.fragmentNode = Fn(() => {
      const out = vec4(0).toVar();
      const h = lamp.z, k = lamp.y;
      const r2 = from.x.mul(from.x).add(from.y.mul(from.y)).add(h.mul(h)).toVar();
      If(lamp.x.lessThan(0.5), () => {
        const d = max(from.x.mul(way), 1.2).toVar();
        const cd = beamCandela(atan(from.y.mul(way).div(d)).mul(DEG), atan(h.div(d)).mul(-DEG)).toVar();
        const lx = lamp.w.greaterThan(0.5).select(cd.y, cd.x).mul(2).div(r2).mul(k).mul(fall(REACH * 0.7, REACH, d)).mul(smoothstep(0, 2.5, from.x.mul(way))).toVar();
        out.assign(way.greaterThan(0).select(vec4(lx, 0, 0, 0), vec4(0, lx, 0, 0)));
      }).Else(() => {
        const lx = k.mul(h).div(r2.mul(r2.sqrt())).mul(fall(0, rect.w.abs().mul(0.5), r2.sub(h.mul(h)).sqrt())).toVar();
        out.assign(lamp.x.greaterThan(1.5).select(vec4(0, 0, 0, lx.mul(smoothstep(-0.2, 0.6, from.x))), vec4(0, 0, lx, 0)));
      });
      return clamp(out, 0, 6e4);
    })();
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.target.texture.minFilter = this.target.texture.magFilter = THREE.LinearFilter;
    this.target.texture.name = 'light strip';
  }

  begin(): void { this.n = 0; }
  private put(s: number, t: number, along: number, across: number, kind: number, k: number, up: number, high: number): void {
    if (this.n >= this.most) return;
    (this.rect.array as Float32Array).set([s, t, along, across], this.n * 4);
    (this.lamp.array as Float32Array).set([kind, k, up, high], this.n * 4);
    this.n++;
  }
  /** A pair of headlamps at (s, t): `way` +1 with us, -1 toward us. */
  head(s: number, t: number, way: number, high = 0, up = LAMP_UP): void {
    const near = way > 0 ? s + REACH : s, far = way > 0 ? s : s - REACH;
    if (near < STRIP.s0 || far > STRIP.s0 + STRIP.length) return;
    this.put(s, t, REACH * way, SIDE * 2, 0, 1, up, high);
  }
  street(s: number, t: number, candela: number, up: number): void { this.put(s, t, 70, 70, 1, candela, up, 0); }
  /** Tail lamps, `candela` both together, shining back along -`way`. */
  tail(s: number, t: number, way: number, candela: number): void { this.put(s, t, -9 * way, 9, 2, candela, 0.8, 0); }

  render(renderer: THREE.Renderer): void {
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.n;
    this.rect.needsUpdate = this.lamp.needsUpdate = true;
    const was = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(was);
  }

  /** (lx ahead, lx toward us, street lamps, red) at a world position. */
  at(wp: N): N {
    const r = roadSpace(wp);
    const u = r.s.sub(this.start).div(STRIP.length), v = r.t.sub(STRIP.t0).div(STRIP.width);
    const inside = smoothstep(0, 0.02, u).mul(fall(0.96, 1, u)).mul(smoothstep(0, 0.04, v)).mul(fall(0.96, 1, v));
    return (texture(this.target.texture, vec2(u, float(v))).level(0) as N).mul(inside);
  }
}
