import * as T from 'three/webgpu';
import { attenuation, WIND, gust, scatter } from './squall';

// Each drop and spray mote has one slot. Both switches reuse the buffer.
export class Weather {
  readonly geometry = new T.BufferGeometry();
  readonly material = new T.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.52,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
  });
  readonly mesh = new T.Mesh(this.geometry, this.material);
  readonly position: T.BufferAttribute;
  readonly color: T.BufferAttribute;
  readonly seeds: Float32Array;
  readonly count: number;
  lit = 0;
  constructor(
    readonly rain: number,
    spray: number,
  ) {
    this.count = rain + spray;
    this.seeds = new Float32Array(this.count * 4);
    let state = 193;
    for (let i = 0; i < this.seeds.length; i++)
      this.seeds[i] = (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
    const idx = new Uint16Array(6 * this.count);
    for (let i = 0; i < this.count; i++) {
      const p = i * 4;
      idx.set([p, p + 1, p + 2, p, p + 2, p + 3], i * 6);
    }
    this.position = new T.BufferAttribute(new Float32Array(this.count * 12), 3).setUsage(T.DynamicDrawUsage);
    this.color = new T.BufferAttribute(new Float32Array(this.count * 12), 3).setUsage(T.DynamicDrawUsage);
    this.geometry.setIndex(new T.BufferAttribute(idx, 1));
    this.geometry.setAttribute('position', this.position);
    this.geometry.setAttribute('color', this.color);
    this.material.forceSinglePass = true;
    this.mesh.frustumCulled = false;
  }
  update(t: number, eye: T.Vector3, aim: T.Vector3, range: number, front: boolean, beam: boolean) {
    this.lit = 0;
    for (let i = 0; i < this.count; i++) {
      const o = i * 4,
        s = this.seeds,
        spray = i >= this.rain;
      const phase = (s[o + 2] + t * (spray ? 1.1 : 1.65)) % 1;
      const px = eye.x + (s[o] - 0.5) * (spray ? 9 : 21),
        pz = eye.z + 1.3 + s[o + 1] * (spray ? 7 : 30);
      const g = front ? gust(t, px, pz) : 0.19 + 0.13 * Math.sin(4 * t + s[o] * 7);
      const drift = (phase - 0.5) * (1.6 + 2.5 * g);
      const x = px + drift * WIND.x,
        z = pz + drift * WIND.z;
      const y = spray ? 0.15 + 4 * phase * (1 - phase) * (0.28 + (1.1 + 1.9 * g) * s[o + 3]) : 10 * (1 - phase);
      const dx = x - eye.x,
        dy = y - eye.y,
        dz = z - eye.z;
      const along = dx * aim.x + dy * aim.y + dz * aim.z;
      const lit = beam
        ? scatter(along, dx * dx + dy * dy + dz * dz - along * along, range) * attenuation(along, range)
        : 0;
      if (lit > 0.01) this.lit++;
      const w = spray ? 0.015 : 0.009,
        h = spray ? 0.035 : 0.2 + s[o + 3] * 0.21,
        lean = h * (0.15 + 0.34 * g);
      const l = (spray ? 0.16 + 0.26 * g : 0.16) + lit * (spray ? 0.65 : 0.55);
      this.position.setXYZ(o, x - w, y, z);
      this.position.setXYZ(o + 1, x + w, y, z);
      this.position.setXYZ(o + 2, x + w - lean * WIND.x, y + h, z - lean * WIND.z);
      this.position.setXYZ(o + 3, x - w - lean * WIND.x, y + h, z - lean * WIND.z);
      for (let j = 0; j < 4; j++) this.color.setXYZ(o + j, l * (0.58 + 0.5 * lit), l * (0.76 + 0.24 * lit), l);
    }
    this.position.needsUpdate = this.color.needsUpdate = true;
  }
  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
