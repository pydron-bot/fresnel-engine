/**
 * Clouds for a phone (`CloudSheet`): one dome and three reads of one small tiling texture, where `GameSky`'s
 * volumetric clouds (`clouds: true`) would cost too much. A layer of broken cloud drifts over the camera, lit from the
 * sun's side with bright edges round it, and closes to a dark deck as `coverage` rises. Give it the sky's own colours
 * each frame ({@link CloudSheet.setLighting}) and it follows the hour. Works on both renderers.
 */
import * as THREE from 'three/webgpu';
import { clamp, dot, float, Fn, max, mix, normalize, positionLocal, pow, smoothstep, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { tileFbm } from '../core/tex';
import type { SeaLighting } from '../water/stormSea';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface CloudSheetOptions {
  /** Radius of the dome, m: inside the camera's far plane (default 3000). */
  radius?: number;
  /** Share of the sky covered, 0 … 1 (default 0.5). */
  coverage?: number;
}

const SIZE = 256;
let billows: THREE.DataTexture | null = null;
/** Tiling cloud noise: r broad banks, g the lumps on them. Shared by every sheet on the page. */
export function cloudSheetTexture(): THREE.DataTexture {
  if (billows) return billows;
  const data = new Uint8Array(SIZE * SIZE * 4);
  const w01 = (v: number): number => ((v % 1) + 1) % 1;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE, v = y / SIZE, i = (y * SIZE + x) * 4;
      const wx = (tileFbm(u, v, 3, 2, 7) - 0.5) * 0.14;
      const wy = (tileFbm(u, v, 3, 2, 23) - 0.5) * 0.14;
      const bank = tileFbm(w01(u + wx), w01(v + wy), 4, 4, 19);
      const lumps = tileFbm(w01(u - wy * 0.7), w01(v + wx * 0.7), 8, 3, 41);
      data[i] = 255 * Math.min(1, Math.max(0, (bank - 0.5) * 1.45 + 0.5));
      data[i + 1] = 255 * Math.min(1, Math.max(0, (lumps - 0.5) * 1.35 + 0.5));
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
  }
  billows = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  billows.name = 'sky: cloud sheet';
  billows.wrapS = billows.wrapT = THREE.RepeatWrapping;
  billows.minFilter = THREE.LinearMipmapLinearFilter;
  billows.magFilter = THREE.LinearFilter;
  billows.generateMipmaps = true;
  billows.anisotropy = 4;
  billows.needsUpdate = true;
  return billows;
}

export class CloudSheet {
  readonly mesh: THREE.Mesh;
  /** Share of the sky covered, 0 … 1: broken cloud round 0.5, a closed deck from 0.9. */
  coverage: number;
  private readonly uCoverage = uniform(0.5);
  private readonly uDrift = uniform(new THREE.Vector2());
  private readonly uSunDir = uniform(new THREE.Vector3(0, 1, 0));
  private readonly uSunColor = uniform(new THREE.Color(1, 1, 1));
  private readonly uHorizon = uniform(new THREE.Color(0.6, 0.7, 0.8));
  private readonly uZenith = uniform(new THREE.Color(0.2, 0.4, 0.7));
  private readonly uFlash = uniform(0);

  constructor(opts: CloudSheetOptions = {}) {
    this.coverage = opts.coverage ?? 0.5;
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false });
    material.name = 'cloud-sheet';
    material.fog = false;
    material.lights = false;
    material.outputNode = this.shade();
    // The upper half of a sphere, with finer rings near the horizon so low clouds stay smooth.
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(opts.radius ?? 3000, 40, 18, 0, Math.PI * 2, 0, Math.PI * 0.52), material);
    this.mesh.name = 'cloud-sheet';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -900; // Behind everything but the sky itself.
  }

  /** How much cloud there is toward `dir` (a TSL unit vector), 0 … 1: what the sheet hides of the sun. */
  cover(dir: N): N {
    const tex = texture(cloudSheetTexture(), vec2(0));
    return Fn(() => this.look(tex, normalize(dir).toVar()).cover)();
  }

  /** The cloud toward `dir`: where on its picture, and how thick. */
  private look(tex: N, dir: N): { at: N; bank: N; lumps: N; body: N; edge: N; cover: N } {
    // A flat layer seen from below: soften projection and high-frequency detail near the horizon so nothing blocks or stretches.
    const detailFade: N = smoothstep(0.02, 0.28, dir.y);
    const at: N = dir.xz.div(max(dir.y, 0).add(0.28)).mul(0.088).add(this.uDrift).toVar();
    const bank: N = tex.sample(at).r;
    const lumps: N = tex.sample(at.mul(2.15).add(this.uDrift.mul(1.4))).g;
    const body: N = mix(bank, bank.mul(0.74).add(lumps.mul(0.26)), detailFade).toVar();
    const edge: N = mix(float(0.78), float(0.12), this.uCoverage);
    const deck: N = smoothstep(0.6, 1, this.uCoverage);
    const cover: N = smoothstep(edge, edge.add(0.24), body).mul(mix(float(0.94), float(1), deck)).mul(smoothstep(-0.03, 0.1, dir.y)).toVar();
    return { at, bank, lumps, body, edge, cover };
  }

  private shade(): N {
    const tex = texture(cloudSheetTexture(), vec2(0));
    return Fn(() => {
      const dir: N = normalize(positionLocal).toVar();
      const { at, bank, lumps, body, edge, cover } = this.look(tex, dir);
      // One look toward the sun: less cloud that way means this side is lit.
      const toward: N = this.uSunDir.xz.mul(0.035);
      const lit: N = clamp(bank.sub(tex.sample(at.add(toward)).r).mul(2.4).add(0.5), 0, 1);
      const facing: N = clamp(dot(dir, this.uSunDir), 0, 1).toVar();
      const deck: N = smoothstep(0.6, 1, this.uCoverage);
      const ambient: N = mix(this.uHorizon, this.uZenith, 0.42);
      const thick: N = smoothstep(edge, edge.add(0.5), body);
      const shade: N = ambient.mul(mix(float(0.66), float(0.4), thick.mul(deck.mul(0.7).add(0.3))));
      const sun: N = this.uSunColor.mul(mix(float(0.24), float(0.02), deck)).mul(lit.mul(float(1).sub(thick.mul(0.6))));
      const rim: N = this.uSunColor.mul(pow(facing, 9)).mul(float(1).sub(thick)).mul(float(1).sub(deck.mul(0.8))).mul(0.32);
      const flash: N = vec3(0.7, 0.8, 1).mul(this.uFlash).mul(lumps.mul(0.9).add(0.25));
      // Far cloud sinks into the horizon's haze.
      const haze: N = smoothstep(0.3, 0.02, dir.y);
      const color: N = mix(shade.add(sun).add(rim), this.uHorizon.mul(mix(float(1), float(0.8), deck)), haze.mul(0.75)).add(flash);
      return vec4(color, cover);
    })();
  }

  /** The sky's own light: the same four values a `StormSea` takes. */
  setLighting(l: SeaLighting): void {
    this.uSunDir.value.copy(l.sunDir).normalize();
    this.uSunColor.value.copy(l.sunColor);
    this.uHorizon.value.copy(l.horizon);
    this.uZenith.value.copy(l.zenith);
  }

  /** Drift with the wind (m/s) and stay over the camera; `flash` 0 … 1 is lightning. Call once a frame. */
  update(dt: number, camera: THREE.Vector3, windX = 4, windZ = 2, flash = 0): void {
    const d = this.uDrift.value, k = Math.max(0, dt) * 0.00011;
    d.set((d.x - windX * k) % 1, (d.y - windZ * k) % 1);
    this.uCoverage.value = THREE.MathUtils.clamp(this.coverage, 0, 1);
    this.uFlash.value = flash;
    this.mesh.position.copy(camera);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
