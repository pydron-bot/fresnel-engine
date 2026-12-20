import * as THREE from 'three/webgpu';
import {
  abs,
  exp,
  float,
  If,
  Loop,
  max,
  min,
  mix,
  smoothstep,
  step,
  texture3DLevel,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import type { CloudFormation } from './formation';
import type { StormFront } from './stormFront';
import type { CloudUniforms } from './clouds';
type N = any;
const edge = 20;
/** A single 94 KiB texture stores three coarse copies of the lit volumes.
 * Mirror and irradiance captures share it and never run the full detail march. */
export class StormCapture {
  private readonly bytes = new Uint8Array(3 * edge ** 3 * 4);
  private readonly field = new THREE.Data3DTexture(this.bytes, edge, edge, edge * 3);
  private readonly sources: (CloudFormation | undefined)[] = [];
  private readonly versions: number[] = [];
  private readonly cells = Array.from({ length: 3 }, () => ({
    center: uniform(new THREE.Vector4(0, 0, 0, 0)),
    extent: uniform(new THREE.Vector3(1, 1, 1)),
  }));
  readonly camera = uniform(new THREE.Vector3());
  readonly active = uniform(0);
  constructor() {
    this.field.minFilter = this.field.magFilter = THREE.LinearFilter;
    this.field.name = 'clouds: reflection and ambient volumes';
    this.field.needsUpdate = true;
  }
  update(f: CloudFormation | StormFront | undefined, eye: THREE.Vector3, sun: THREE.Vector3) {
    this.camera.value.copy(eye);
    const changed = this.sources[0] !== f;
    this.active.value = f ? 1 : 0;
    if (!f && !changed) return false;
    f?.illuminate(sun);
    const front = f && 'companions' in f ? f : null;
    const size = f?.controls.size.value ?? 1;
    for (let i = 0; i < 3; i++) {
      const src = i === 0 ? f : front?.companions[i - 1],
        v = front?.volumes[i];
      const { center, extent } = this.cells[i];
      if (!src || !f) {
        center.value.w = 0;
        this.sources[i] = undefined;
        continue;
      }
      const local = v?.center.value;
      const mass = (v?.activity.value.x ?? 1) * f.controls.density.value;
      center.value.set(
        f.center.x + size * (local?.x ?? 0),
        f.center.y + size * (local?.y ?? 0),
        f.center.z + size * (local?.z ?? 0),
        mass,
      );
      if (v) extent.value.copy(v.extent.value).multiplyScalar(size);
      else extent.value.setScalar(size);
      if (this.sources[i] === src && this.versions[i] === src.field.version) continue;
      this.sources[i] = src;
      this.versions[i] = src.field.version;
      const { width: n, data } = src.field.image;
      if (!data) throw new Error('Formation capture requires a packed density field');
      const pixels = new Uint32Array(data.buffer, data.byteOffset, n ** 3);
      const packed = new Uint32Array(this.bytes.buffer);
      let dst = i * edge ** 3;
      const scale = n / edge;
      for (let z = 0; z < edge; z++)
        for (let y = 0; y < edge; y++) {
          const offset = (Math.floor((z + 0.5) * scale) * n + Math.floor((y + 0.5) * scale)) * n;
          for (let x = 0; x < edge; x++) packed[dst++] = pixels[offset + Math.floor((x + 0.5) * scale)];
        }
      this.field.needsUpdate = true;
    }
    return changed;
  }
  /** A handful of coarse samples per intersected cell. Accumulate optical depth
   * and radiance together so swapping neighbouring cells never changes the result. */
  ray(ro: N, rd: N, u: CloudUniforms, steps: number) {
    const result = vec4(0).toVar();
    If(this.active.greaterThan(0), () => {
      const inv = step(vec3(0), rd)
        .mul(2)
        .sub(1)
        .div(max(abs(rd), vec3(0.00001)))
        .toVar();
      const tau = float(0).toVar(),
        light = vec3(0).toVar();
      const sun = u.sunCol.mul(smoothstep(-0.05, 0.14, u.sunDir.y)).toVar();
      for (let i = 0; i < 3; i++) {
        const { center, extent } = this.cells[i];
        const rel = center.xyz.sub(ro).toVar();
        const a = rel.sub(extent.mul(0.5)).mul(inv),
          b = rel.add(extent.mul(0.5)).mul(inv);
        const lo = min(a, b).toVar(),
          hi = max(a, b).toVar();
        const start = max(0, max(lo.x, max(lo.y, lo.z))).toVar();
        const end = min(hi.x, min(hi.y, hi.z)).toVar();
        If(center.w.greaterThan(0.001).and(end.greaterThan(start)), () => {
          const stride = end.sub(start).div(steps).toVar();
          const coeff = stride.div(extent.x).mul(center.w).mul(19).toVar();
          Loop(steps, ({ i: j }: { i: N }) => {
            const pos = rd
              .mul(start.add(float(j).add(0.5).mul(stride)))
              .sub(rel)
              .div(extent)
              .add(0.5);
            const uv = pos
              .mul((edge - 1) / edge)
              .add(0.5 / edge)
              .toVar();
            const s = texture3DLevel(this.field, vec3(uv.xy, uv.z.add(i).div(3)), float(0)).toVar();
            const t = max(0, s.r.sub(0.16)).mul(coeff).toVar();
            tau.addAssign(t);
            const ambient = mix(u.skyShadow, u.skyTop, s.b).mul(0.38);
            light.addAssign(ambient.add(sun.mul(s.g.mul(s.g).mul(0.65).add(s.a.mul(0.32)))).mul(t));
          });
        });
      }
      const opacity = float(1).sub(exp(tau.negate())).toVar();
      result.assign(vec4(light.mul(opacity).div(max(0.0001, tau)), opacity));
    });
    return result;
  }
  dispose() {
    this.sources.length = 0;
    this.field.dispose();
  }
}
