/**
 * Clouds for a phone (`CloudSheet`): one dome and three reads of one small tiling texture, where `GameSky`'s
 * volumetric clouds (`clouds: true`) would cost too much. A layer of broken cloud drifts over the camera, lit from the
 * sun's side with bright edges round it, and closes to a dark deck as `coverage` rises. Give it the sky's own colours
 * each frame ({@link CloudSheet.setLighting}) and it follows the hour. Works on both renderers.
 */
import * as THREE from 'three/webgpu';
import { clamp, dot, exp, float, Fn, max, mix, normalize, positionLocal, pow, smoothstep, sqrt, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { tileFbm, tileFbmGrid } from '../core/tex';
import type { SeaLighting } from '../water/stormSea';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type CloudSheetShading = 'default' | 'rich';

export interface CloudSheetOptions {
  /** Radius of the dome, m: inside the camera's far plane (default 3000). */
  radius?: number;
  /** Share of the sky covered, 0 … 1 (default 0.5). */
  coverage?: number;
  /**
   * Shading model:
   *  - `'default'` (default): the original 3-tap painted dome, kept unchanged for phones / WebGL 2 baselines.
   *  - `'rich'`: curved-shell projection, subtle domain warp, high cirrus wisps, 3-tap sunward self-shadowing,
   *    Beer-Powder edge brightening, dual-lobe Henyey-Greenstein phase, and golden-hour / moon / storm lighting.
   *    Still runs on WebGL 2 and phones with zero extra textures or ray-marching.
   */
  shading?: CloudSheetShading;
}

export interface CloudSheetWeather {
  /** 0 … 1 rain / storm darkening (default 0). */
  rain?: number;
  /** 0 … 1 night factor (shifts sun lighting cleanly toward moonlit silver rims; default inferred from light). */
  night?: number;
  /** Optional directional light toward the moon when `night` > 0 (defaults to `sunDir`). */
  moonDir?: THREE.Vector3;
  /** 0 … 1 high wispy cirrus veil share (default 0.45 in `'rich'` mode). */
  cirrus?: number;
}

const SIZE = 256;
let billows: THREE.DataTexture | null = null;
/** Tiling cloud noise: r broad banks, g the lumps on them. Shared by every sheet on the page. */
export function cloudSheetTexture(): THREE.DataTexture {
  if (billows) return billows;
  const data = new Uint8Array(SIZE * SIZE * 4);
  const w01 = (v: number): number => ((v % 1) + 1) % 1;
  const gWx = tileFbmGrid(SIZE, 3, 2, 7);
  const gWy = tileFbmGrid(SIZE, 3, 2, 23);
  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE, row = y * SIZE;
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE, idx = row + x, i = idx * 4;
      const wx = (gWx[idx] - 0.5) * 0.14;
      const wy = (gWy[idx] - 0.5) * 0.14;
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
  billows.userData.keepCpuData = true;
  billows.needsUpdate = true;
  return billows;
}

export class CloudSheet {
  readonly mesh: THREE.Mesh;
  readonly shading: CloudSheetShading;
  /** Share of the sky covered, 0 … 1: broken cloud round 0.5, a closed deck from 0.9. */
  coverage: number;
  private readonly uCoverage = uniform(0.5);
  private readonly uDrift = uniform(new THREE.Vector2());
  private readonly uSunDir = uniform(new THREE.Vector3(0, 1, 0));
  private readonly uSunColor = uniform(new THREE.Color(1, 1, 1));
  private readonly uHorizon = uniform(new THREE.Color(0.6, 0.7, 0.8));
  private readonly uZenith = uniform(new THREE.Color(0.2, 0.4, 0.7));
  private readonly uFlash = uniform(0);
  private readonly uRain = uniform(0);
  private readonly uNight = uniform(0);
  private readonly uCirrus = uniform(0.45);

  constructor(opts: CloudSheetOptions = {}) {
    this.coverage = opts.coverage ?? 0.5;
    this.shading = opts.shading ?? 'default';
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false });
    material.name = this.shading === 'rich' ? 'cloud-sheet-rich' : 'cloud-sheet';
    material.fog = false;
    material.lights = false;
    material.outputNode = this.shading === 'rich' ? this.shadeRich() : this.shade();
    // The upper half of a sphere, with finer rings near the horizon so low clouds stay smooth.
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(opts.radius ?? 3000, 40, 18, 0, Math.PI * 2, 0, Math.PI * 0.52), material);
    this.mesh.name = material.name;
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

  /** Enhanced painted shading (zero 3D textures, 6 reads of the shared 256² tiling cloud texture). */
  private shadeRich(): N {
    const tex = texture(cloudSheetTexture(), vec2(0));
    const hg = (cosT: N, g: number): N => {
      const g2 = g * g;
      return float(1 - g2).div(pow(max(float(1 + g2).sub(float(2 * g).mul(cosT)), float(1e-4)), 1.5).mul(12.56637));
    };
    return Fn(() => {
      const dir: N = normalize(positionLocal).toVar();
      const up: N = max(dir.y, float(0)).toVar();
      const detailFade: N = smoothstep(0.015, 0.24, dir.y).toVar();
      // Slightly curved shell projection so low horizon clouds flatten into layered bands without stretching.
      const proj: N = float(1).div(sqrt(up.mul(up).add(0.075)).add(0.115)).toVar();
      const at: N = dir.xz.mul(proj).mul(0.105).add(this.uDrift).toVar();
      const warpS: N = tex.sample(at.mul(0.55).add(vec2(0.17, 0.41))).rg;
      const warp: N = warpS.sub(0.5).mul(0.055).mul(detailFade);
      const p: N = at.add(warp).toVar();
      const bank: N = tex.sample(p).r.toVar();
      const lumps: N = tex.sample(p.mul(2.35).add(this.uDrift.mul(1.45))).g.toVar();
      const micro: N = tex.sample(p.mul(5.1).sub(this.uDrift.mul(1.9))).g;
      const body: N = mix(bank, bank.mul(0.68).add(lumps.mul(0.24)).add(micro.mul(0.08)), detailFade).toVar();

      const edge: N = mix(float(0.74), float(0.16), this.uCoverage).toVar();
      const cover: N = smoothstep(edge, edge.add(0.15), body).toVar();
      const thick: N = smoothstep(edge, edge.add(0.42), body).toVar();
      const deck: N = smoothstep(0.62, 1.0, this.uCoverage).toVar();
      const rain: N = this.uRain;
      const night: N = this.uNight;
      const sunEl: N = this.uSunDir.y;

      // 3-tap sunward optical depth along the shell for real self-shadowing across billows.
      const sunStep: N = normalize(vec2(this.uSunDir.x, this.uSunDir.z).add(vec2(1e-5, 0))).toVar();
      const s1: N = smoothstep(edge, edge.add(0.24), tex.sample(p.add(sunStep.mul(0.018))).r);
      const s2: N = smoothstep(edge, edge.add(0.28), tex.sample(p.add(sunStep.mul(0.048))).r);
      const s3: N = smoothstep(edge, edge.add(0.36), tex.sample(p.add(sunStep.mul(0.095))).r);
      const sunOD: N = s1.mul(1.05).add(s2.mul(1.45)).add(s3.mul(1.95)).mul(mix(float(1.0), float(1.85), deck.mul(0.65).add(rain.mul(0.35)))).toVar();

      // Dual-lobe Henyey-Greenstein phase + Beer-Powder edge term (silver lining + bright sunlit shoulders).
      const cosT: N = dot(dir, this.uSunDir).toVar();
      const pFwd: N = hg(cosT, 0.72).mul(12.56637);
      const pBack: N = hg(cosT, -0.28).mul(12.56637);
      const phase: N = mix(pBack, pFwd, float(0.76)).toVar();
      const powder: N = float(1).sub(exp(sunOD.negate().mul(2.1))).mul(0.55).add(0.45);
      const oct0: N = exp(sunOD.negate().mul(1.15));
      const oct1: N = exp(sunOD.negate().mul(0.36)).mul(0.52);
      const oct2: N = exp(sunOD.negate().mul(0.14)).mul(0.26);
      const ms: N = oct0.mul(phase.mul(powder)).add(oct1.mul(1.0)).add(oct2.mul(0.85)).toVar();

      // Day / golden-hour / night-moon / storm palette matched smoothly to atmosphere horizon & zenith.
      const golden: N = clamp(float(1).sub(sunEl.sub(0.06).abs().div(0.24)), 0, 1).mul(float(1).sub(night)).toVar();
      const dayLit: N = smoothstep(-0.04, 0.24, sunEl).mul(float(1).sub(night));
      const sunTint: N = mix(this.uSunColor.mul(1.2), vec3(1.6, 0.72, 0.28), golden.mul(0.72)).toVar();
      const baseCool: N = mix(this.uZenith.mul(0.68).add(vec3(0.04, 0.06, 0.12)), vec3(0.20, 0.15, 0.30), golden.mul(0.88)).toVar();
      const topFill: N = mix(mix(this.uHorizon, this.uZenith, 0.28).mul(1.08), vec3(1.15, 0.66, 0.42), golden.mul(0.62)).toVar();
      const stormDark: N = mix(float(1), float(0.36), clamp(deck.mul(0.5).add(rain.mul(0.65)), 0, 1)).toVar();

      // Height-like proxy from thickness: thick flat cores stay deep cool/slate-blue while rims catch sun & sky.
      const vertAo: N = mix(float(1.0), mix(float(0.28), float(0.86), smoothstep(0.0, 0.82, float(1).sub(thick))), deck.mul(0.55).add(0.45));
      const amb: N = mix(topFill, baseCool, thick.mul(0.82)).mul(vertAo).mul(stormDark).mul(mix(float(0.88), float(0.28), night));
      const directScale: N = mix(float(0.34), float(1.15), dayLit).mul(mix(float(1.0), float(0.20), deck.mul(0.55).add(rain.mul(0.5))));
      const silverRim: N = sunTint.mul(pow(max(cosT, float(1e-4)), 12.0)).mul(float(1).sub(thick.mul(0.72))).mul(mix(float(0.95), float(0.25), deck)).mul(mix(float(0.62), float(0.28), night)).mul(0.95);
      const direct: N = sunTint.mul(ms).mul(directScale).mul(float(1).sub(thick.mul(0.38))).add(silverRim);
      const flash: N = vec3(0.74, 0.84, 1.15).mul(this.uFlash).mul(mix(float(0.35), float(1.25), lumps)).mul(mix(float(0.4), float(1.0), cover));

      // High wispy cirrus layer (only where low cumulus leaves gaps).
      const cAt: N = dir.xz.mul(float(1).div(sqrt(up.mul(up).add(0.04)).add(0.09))).mul(vec2(0.055, 0.16)).add(this.uDrift.mul(0.45)).toVar();
      const cS: N = tex.sample(cAt).r;
      const cAlpha: N = smoothstep(0.42, 0.84, cS).mul(this.uCirrus).mul(0.46).mul(smoothstep(0.02, 0.18, dir.y)).mul(float(1).sub(deck.mul(0.8)));
      const cTint: N = mix(mix(vec3(0.95, 0.97, 1.05), vec3(1.38, 0.72, 0.56), golden.mul(0.85)), vec3(0.18, 0.22, 0.34), night);
      const cCol: N = cTint.mul(mix(float(0.85), float(0.42), night)).mul(float(1).add(pow(max(cosT, float(1e-4)), 6.0).mul(0.55).mul(float(1).sub(night))));

      const cloudRgb: N = amb.add(direct).add(flash);
      const haze: N = smoothstep(0.28, 0.01, dir.y);
      const hazeCol: N = this.uHorizon.mul(mix(float(1), float(0.78), deck.mul(0.7).add(rain.mul(0.3))));
      const lowRgb: N = mix(cloudRgb, hazeCol, haze.mul(0.72));
      const lowA: N = cover.mul(mix(float(0.96), float(1.0), deck)).mul(smoothstep(-0.02, 0.085, dir.y));
      // Blend high cirrus behind the low cumulus deck (`over` composited cleanly into normal alpha).
      const outA: N = lowA.add(cAlpha.mul(float(1).sub(lowA)));
      const outRgb: N = lowRgb.mul(lowA).add(cCol.mul(cAlpha).mul(float(1).sub(lowA))).div(max(outA, float(1e-4)));
      return vec4(outRgb, outA);
    })();
  }

  /** The sky's own light: the same four values a `StormSea` takes. */
  setLighting(l: SeaLighting): void {
    this.uSunDir.value.copy(l.sunDir).normalize();
    this.uSunColor.value.copy(l.sunColor);
    this.uHorizon.value.copy(l.horizon);
    this.uZenith.value.copy(l.zenith);
  }

  /** Optional extra weather/sky hints used by `shading: 'rich'` (ignored by `'default'`). */
  setWeather(w: CloudSheetWeather): void {
    if (w.rain !== undefined) this.uRain.value = THREE.MathUtils.clamp(w.rain, 0, 1);
    if (w.night !== undefined) this.uNight.value = THREE.MathUtils.clamp(w.night, 0, 1);
    if (w.cirrus !== undefined) this.uCirrus.value = THREE.MathUtils.clamp(w.cirrus, 0, 1);
    if (w.moonDir && (w.night ?? this.uNight.value) > 0.5) {
      this.uSunDir.value.copy(w.moonDir).normalize();
    }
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
