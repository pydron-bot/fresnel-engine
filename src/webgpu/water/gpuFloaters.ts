/**
 * Fresnel Engine — GPU wave-riding floaters (`src/webgpu/water/gpuFloaters.ts`):
 *
 * Drives hundreds of floating props (buoy barrels, timber crates, orange life rings — `256` on `high`, `512` on
 * `ultra`, `32` fallback on `phone`/WebGL 2) in **3 draw calls** with **zero per-floater CPU work per frame**.
 *
 * Every vertex reads the **exact same Gerstner swell equations** as `StormSea` plus the live `FftWaveCascades`
 * displacement textures (when active on WebGPU), tilting each prop smoothly into the local wave normal. Give it
 * `coastAt` and `wake` and it knows shallow and sheltered water, the waves on a beach and the wake of the boat as well.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cos, float, Fn, mat3, mix, normalGeometry, normalize, positionGeometry, sin, transformNormalToView, uniform, varyingProperty, vec2, vec3,
} from 'three/tsl';
import { withLastFrame } from '../core/lastFrame';
import { DEFAULT_SEA_WAVES, seaDamping, type SeaWave, type StormSea } from './stormSea';
import type { FftWaveCascades } from './fftWaves';
import type { KelvinWakeField } from './kelvinWake';
import { shoreRollerNode } from './shoreRollers';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const G = 9.81;
const TAU = Math.PI * 2;

export interface GpuFloatersOptions {
  /** Total floating objects across all 3 archetypes (e.g. `256` high, `512` ultra, `32` phone). */
  count?: number;
  /** Mean water level, m (default `0`). */
  level?: number;
  /** Wind direction matching `StormSea`, degrees from +x to +z (default `30`). */
  windAngle?: number;
  /** Wave list matching `StormSea` (default `DEFAULT_SEA_WAVES`). */
  waves?: readonly SeaWave[];
  /** Crest steepness matching `StormSea` (default `0.72`). */
  steepness?: number;
  /** Wave height scale matching `StormSea` (default `1`). */
  waveScale?: number;
  /** Optional annular placement bounds around `center`. */
  minRadius?: number;
  maxRadius?: number;
  /** Placement center `(x, z)` (default `[0, 0]`). */
  center?: readonly [number, number];
  /** Deterministic PRNG seed (default `7319`). */
  seed?: number;
  /** Optional exclusion callback: return `false` to skip placing inside an island/quay/boat. */
  allowAt?: (x: number, z: number) => boolean;
  /** Optional live `FftWaveCascades` so floaters also bob over short WebGPU FFT chop. */
  fft?: FftWaveCascades | null;
  /** Metres of water and shelter at a place, as `StormSea.coastAt` gives them: asked once for each floater. Default: open sea. */
  coastAt?: (x: number, z: number) => { depth: number; shelter: number };
  /** They ride the waves that roll up a beach too (with `coastAt`; default false). */
  rollers?: boolean;
  /** The wake they bob in. */
  wake?: KelvinWakeField | null;
}

interface PreparedWave {
  k: number;
  omega: number;
  dx: number;
  dz: number;
  /** The same with the wind along +x. */
  lx: number;
  lz: number;
  calm: number;
  storm: number;
}

function prepareWaves(waves: readonly SeaWave[], windAngleDeg: number): PreparedWave[] {
  const rad = (windAngleDeg * Math.PI) / 180;
  return waves.map((w) => {
    const off = (w.angle * Math.PI) / 180, a = rad + off;
    const k = TAU / w.length;
    return { k, omega: Math.sqrt(G * k), dx: Math.cos(a), dz: Math.sin(a), lx: Math.cos(off), lz: Math.sin(off), calm: w.calm, storm: w.storm };
  });
}

/** Deterministic PRNG `[0, 1)`. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pure CPU reference evaluating the exact swell displacement & surface normal used by the floater vertex shader
 * (verifies agreement with `StormSea.sample()` in unit tests). `damp` is what the coast leaves of the swell.
 */
export function evalFloaterSwellCPU(
  x: number,
  z: number,
  time: number,
  state: number,
  waves: readonly SeaWave[] = DEFAULT_SEA_WAVES,
  windAngle = 30,
  steepness = 0.72,
  waveScale = 1,
  level = 0,
  damp = 1,
): { x: number; y: number; z: number; nx: number; ny: number; nz: number } {
  const pw = prepareWaves(waves, windAngle);
  const s = Math.max(0, Math.min(1, state));
  let dx = 0, dy = 0, dz = 0, nx = 0, nz = 0, ny = 1;
  for (let i = 0; i < pw.length; i++) {
    const w = pw[i];
    const a = (w.calm + (w.storm - w.calm) * s) * waveScale * damp;
    const th = w.k * (w.dx * x + w.dz * z) - w.omega * time;
    const sn = Math.sin(th), cs = Math.cos(th);
    const q = steepness * a;
    dx += q * w.dx * cs;
    dz += q * w.dz * cs;
    dy += a * sn;
    const ka = w.k * a;
    nx -= w.dx * ka * cs;
    nz -= w.dz * ka * cs;
    ny -= steepness * ka * sn;
  }
  const len = Math.hypot(nx, Math.max(0.05, ny), nz) || 1;
  return { x: x + dx, y: level + dy, z: z + dz, nx: nx / len, ny: Math.max(0.05, ny) / len, nz: nz / len };
}

/**
 * GPU-driven instanced floating debris/buoy field in 3 draw calls (barrels, timber crates, orange life rings).
 */
export class GpuFloaters {
  readonly group = new THREE.Group();
  readonly count: number;
  readonly meshes: THREE.InstancedMesh[] = [];
  private readonly uTime = uniform(0);
  /** Seconds since the last frame, for the pass that writes how far things moved. */
  private readonly uStep = uniform(0);
  private readonly uState = uniform(0.25);
  private readonly uLevel: N;
  private readonly uWaveScale: N;
  private readonly uWind = uniform(new THREE.Vector2(1, 0));
  private readonly uShift = uniform(new THREE.Vector2(0, 0));
  /** `StormSea.swell`. */
  private readonly uSwell = uniform(0);
  private readonly uSteepness: N;

  constructor(opts: GpuFloatersOptions = {}) {
    this.count = Math.max(3, Math.round(opts.count ?? 256));
    this.group.name = 'openWater: gpu floaters';
    this.uLevel = uniform(opts.level ?? 0);
    this.uWaveScale = uniform(opts.waveScale ?? 1);
    this.uSteepness = uniform(opts.steepness ?? 0.72);

    this.setWind(opts.windAngle ?? 30);
    const waves = prepareWaves(opts.waves ?? DEFAULT_SEA_WAVES, 0);
    const fftNodes = opts.fft
      ? opts.fft.buildShaderNodes()
      : null;

    const minR = opts.minRadius ?? 12;
    const maxR = opts.maxRadius ?? 145;
    const cx = opts.center?.[0] ?? 0;
    const cz = opts.center?.[1] ?? 0;
    const rand = mulberry32(opts.seed ?? 7319);

    // Build shared GPU wave-riding material factory (1 per prop archetype so vertex colors/roughness fit naturally).
    const makeMat = (colorHex: number, roughness: number, metalness: number, buoyancyOffset: number): THREE.MeshStandardNodeMaterial => {
      const mat = new THREE.MeshStandardNodeMaterial();
      mat.color = new THREE.Color(colorHex);
      mat.roughness = roughness;
      mat.metalness = metalness;
      const aFloat = attribute('aFloater', 'vec4'); // (x0, z0, phase, yaw0)
      const aScale = attribute('aScale', 'float');
      const aCoast = attribute('aCoast', 'vec2'); // (metres of water, what the coast leaves of the swell)
      // Turned and tilted with the thing itself, or the light would stay where it was.
      const vNormal = varyingProperty('vec3', 'vFloaterNormal');
      mat.normalNode = transformNormalToView(normalize(vNormal));
      const at = (time: N, now: boolean): N => {
        const x0 = aFloat.x.toVar();
        const z0 = aFloat.y.toVar();
        const phase = aFloat.z.toVar();
        const yaw0 = aFloat.w.toVar();

        // Subtle lazy drift around anchor so fields feel alive.
        const bx = x0.add(sin(time.mul(0.28).add(phase)).mul(0.45)).toVar();
        const bz = z0.add(cos(time.mul(0.23).add(phase.mul(1.3))).mul(0.45)).toVar();

        const ox = float(0).toVar();
        const oy = float(0).toVar();
        const oz = float(0).toVar();
        const nx = float(0).toVar();
        const ny = float(1).toVar();
        const nz = float(0).toVar();

        const wx = bx.add(this.uShift.x).toVar(), wz = bz.add(this.uShift.y).toVar();
        waves.forEach((w, i) => {
          const dx = this.uWind.x.mul(w.lx).sub(this.uWind.y.mul(w.lz)), dz = this.uWind.x.mul(w.lz).add(this.uWind.y.mul(w.lx));
          const own: N = mix(float(w.calm), float(w.storm), this.uState);
          const a = (i < 2 ? own.add(this.uSwell.mul(i === 0 ? 0.65 : 0.35)) : own).mul(this.uWaveScale).mul(aCoast.y);
          const th = wx.mul(dx).add(wz.mul(dz)).mul(w.k).sub(time.mul(w.omega));
          const sn = sin(th);
          const cs = cos(th);
          const q = a.mul(this.uSteepness).mul(cs);
          ox.addAssign(q.mul(dx));
          oz.addAssign(q.mul(dz));
          oy.addAssign(a.mul(sn));
          const ka = a.mul(w.k);
          nx.subAssign(ka.mul(dx).mul(cs));
          nz.subAssign(ka.mul(dz).mul(cs));
          ny.subAssign(ka.mul(this.uSteepness).mul(sn));
        });

        // The short waves too, where there are any.
        if (fftNodes) {
          const d = fftNodes.sampleDisp(vec2(bx, bz), float(0.35), aCoast.y).offset;
          ox.addAssign(d.x);
          oy.addAssign(d.y);
          oz.addAssign(d.z);
        }
        if (opts.rollers) oy.addAssign(shoreRollerNode(vec2(bx, bz), aCoast.x, time, this.uState).height);
        if (opts.wake) oy.addAssign(opts.wake.sampleNode(vec2(bx, bz)).height);

        const bob = sin(time.mul(2.1).add(phase.mul(2.7))).mul(0.035);
        const surfN = normalize(vec3(nx, ny.max(0.18), nz)).toVar();
        // Build tilted local basis aligned to wave normal + gentle yaw rotation.
        const yaw = yaw0.add(sin(time.mul(0.45).add(phase)).mul(0.22));
        const cy = cos(yaw);
        const sy = sin(yaw);
        const fwd = normalize(vec3(sy, float(0), cy)).toVar();
        const right = normalize(vec3(
          surfN.y.mul(fwd.z).sub(surfN.z.mul(fwd.y)),
          surfN.z.mul(fwd.x).sub(surfN.x.mul(fwd.z)),
          surfN.x.mul(fwd.y).sub(surfN.y.mul(fwd.x)),
        )).toVar();
        const fwdT = normalize(vec3(
          right.y.mul(surfN.z).sub(right.z.mul(surfN.y)),
          right.z.mul(surfN.x).sub(right.x.mul(surfN.z)),
          right.x.mul(surfN.y).sub(right.y.mul(surfN.x)),
        )).toVar();
        const basis = mat3(right, surfN, fwdT);
        if (now) vNormal.assign(basis.mul(normalGeometry));
        const local = basis.mul(positionGeometry.mul(aScale));
        return local.add(vec3(bx.add(ox), this.uLevel.add(oy).add(bob).add(buoyancyOffset), bz.add(oz)));
      };
      mat.positionNode = withLastFrame(() => at(this.uTime, true), () => at(this.uTime.sub(this.uStep), false));
      return mat;
    };

    // 3 crisp low-poly nautical archetypes (zero external assets).
    const barrelGeom = new THREE.CylinderGeometry(0.42, 0.42, 1.05, 10);
    barrelGeom.rotateZ(Math.PI * 0.5); // floats on its side
    const crateGeom = new THREE.BoxGeometry(0.95, 0.58, 0.72);
    const ringGeom = new THREE.TorusGeometry(0.46, 0.13, 8, 14);
    ringGeom.rotateX(Math.PI * 0.5);

    const specs = [
      { name: 'barrels', geom: barrelGeom, mat: makeMat(0xc84b31, 0.55, 0.18, 0.04), share: 0.36, sMin: 0.62, sMax: 0.94 },
      { name: 'crates', geom: crateGeom, mat: makeMat(0x8e6238, 0.86, 0.02, 0.02), share: 0.34, sMin: 0.62, sMax: 0.96 },
      { name: 'rings', geom: ringGeom, mat: makeMat(0xf26419, 0.46, 0.05, 0.03), share: 0.30, sMin: 0.68, sMax: 0.98 },
    ];

    const allow = opts.allowAt;
    let allocated = 0;
    specs.forEach((sp, idx) => {
      const n = idx === specs.length - 1 ? this.count - allocated : Math.max(1, Math.round(this.count * sp.share));
      allocated += n;
      const g = sp.geom;
      const floats = new Float32Array(n * 4);
      const scales = new Float32Array(n);
      const coast = new Float32Array(n * 2);
      let placed = 0;
      let tries = 0;
      while (placed < n && tries < n * 16) {
        tries++;
        const ang = rand() * TAU;
        const r = Math.sqrt(minR * minR + rand() * (maxR * maxR - minR * minR));
        const px = cx + Math.cos(ang) * r;
        const pz = cz + Math.sin(ang) * r;
        if (allow && !allow(px, pz)) continue;
        floats[placed * 4] = px;
        floats[placed * 4 + 1] = pz;
        floats[placed * 4 + 2] = rand() * TAU;
        floats[placed * 4 + 3] = rand() * TAU;
        scales[placed] = sp.sMin + rand() * (sp.sMax - sp.sMin);
        const c = opts.coastAt?.(px, pz);
        coast[placed * 2] = c ? c.depth : 24;
        coast[placed * 2 + 1] = c ? seaDamping(c) : 1;
        placed++;
      }
      g.setAttribute('aFloater', new THREE.InstancedBufferAttribute(floats, 4));
      g.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 1));
      g.setAttribute('aCoast', new THREE.InstancedBufferAttribute(coast, 2));
      const mesh = new THREE.InstancedMesh(g, sp.mat, n);
      // No room for the rest: fewer, and none where they may not be.
      mesh.count = placed;
      mesh.name = `openWater: floaters ${sp.name}`;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      const ident = new THREE.Matrix4();
      for (let i = 0; i < n; i++) mesh.setMatrixAt(i, ident);
      mesh.instanceMatrix.needsUpdate = true;
      this.meshes.push(mesh);
      this.group.add(mesh);
    });
  }

  private setWind(degrees: number): void {
    const a = (degrees * Math.PI) / 180;
    this.uWind.value.set(Math.cos(a), Math.sin(a));
  }

  /** The same moment and weather as the sea they float on. */
  update(time: number, state: number, windAngle?: number, waveScale?: number): void {
    if (windAngle !== undefined) this.setWind(windAngle);
    if (waveScale !== undefined) this.uWaveScale.value = waveScale;
    this.uStep.value = Math.min(0.1, Math.max(0, time - this.uTime.value));
    this.uTime.value = time;
    this.uState.value = Math.max(0, Math.min(1, state));
  }

  /** The same, with all else that `sea` knows: a swell of its own, its level, and where the waves went when the wind turned. */
  ride(sea: StormSea): void {
    this.update(sea.time, sea.state, sea.windAngle, sea.waveScale);
    this.uSwell.value = sea.swell;
    this.uLevel.value = sea.level + sea.levelOffset;
    this.uShift.value.copy(sea.windShift);
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.removeFromParent();
      m.dispose();
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.meshes.length = 0;
    this.group.removeFromParent();
  }
}
