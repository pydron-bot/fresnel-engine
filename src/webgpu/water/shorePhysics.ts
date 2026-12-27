/**
 * Fresnel Engine — Shore wave physics (`src/webgpu/water/shorePhysics.ts`):
 *
 * - **Snell wave refraction:** bends incoming crests & normals smoothly toward the shoreline gradient computed from
 *   the baked `coastTexture` depth map (`c = √(g·h)` shallow-water slowing).
 * - **Shoaling & multi-line rolling breakers:** Green's-law steepening spike across `0.5–5.5 m`, 2–3 staggered
 *   asymmetric surf lines with thick foaming lips and retreating torn backwash sheets.
 * - **Drying wet-sand helper (`wetSandNode`):** darkens albedo and drops roughness below the slowly-receding swash
 *   high-water mark so beaches glisten wet as waves pull back and dry smoothly between sets.
 */
import {
  abs, cameraPosition, clamp, cos, dot, float, Fn, fract, If, length, max, mix, normalWorld, positionWorld, sin, smoothstep, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const sm = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Pure CPU shoaling height gain (`Green's law` clamped before breaking, `depth` in m, `state` 0..1). */
export function shoalGain(depth: number, state: number): number {
  const s = Math.max(0, Math.min(1, state));
  if (depth <= 0) return 0;
  const band = sm(0.15, 1.35, depth) * (1 - sm(4.2, 11.0, depth));
  return 1 + band * (0.28 + 0.52 * s);
}

/** Pure CPU wave-breaking foam energy (`0..1`) from depth, phase `[0..1)`, and sea state `0..1`. */
export function breakerEnergy(depth: number, phase: number, state: number): number {
  const s = Math.max(0, Math.min(1, state));
  if (depth < -0.5 || depth > 7.5) return 0;
  const p = ((phase % 1) + 1) % 1;
  // Asymmetric curling roller: steep foaming front lip around p ∈ [0.62, 0.84], aerated trailing tail behind.
  const lip = sm(0.54, 0.78, p) * (1 - sm(0.80, 0.96, p));
  const tail = sm(0.12, 0.54, p) * (1 - sm(0.54, 0.76, p)) * 0.42;
  const zone = sm(-0.15, 0.45, depth) * (1 - sm(1.8 + 3.2 * s, 3.6 + 3.8 * s, depth));
  return Math.max(0, Math.min(1, (lip + tail) * zone * (0.65 + 0.65 * s)));
}

/** Pure CPU swash run-up height (m above mean waterline) and wet-sand wetness `0..1` that dries slowly. */
export function swashRunup(time: number, state: number, phaseOff = 0): { runup: number; wetEnvelope: number } {
  const s = Math.max(0, Math.min(1, state));
  const period = 6.2 - s * 1.4;
  const p = ((((time / period) + phaseOff) % 1) + 1) % 1;
  // Fast surge up, slower draining backwash.
  const active = p < 0.28 ? Math.sin((p / 0.28) * Math.PI * 0.5) : 1 - sm(0.28, 0.96, p);
  const peak = 0.28 + 0.54 * s;
  // High-water envelope decays slower than the receding sheet so sand stays visibly wet & dark while drying.
  const dry = Math.max(active, 1 - p * 0.72);
  return { runup: active * peak, wetEnvelope: Math.max(0, Math.min(1, dry)) };
}

/** Pure CPU wet-sand wetness factor `0..1` given terrain height above sea level `elev` (m). */
export function wetSandFactor(elev: number, time: number, state: number, phaseOff = 0): number {
  const { runup, wetEnvelope } = swashRunup(time, state, phaseOff);
  const wetTop = Math.max(runup, (0.28 + 0.54 * Math.max(0, Math.min(1, state))) * wetEnvelope);
  return 1 - sm(Math.max(0, wetTop - 0.08), wetTop + 0.28, elev);
}

/**
 * Compute shallow-water shoreline normal (`coastUv` gradient), wave-refraction bent slope, rolling multi-line breaker
 * foam energy, and thin swash run-up directly in TSL from `StormSea`'s baked `coastTexture`.
 */
export function applyShorePhysics(ctx: {
  coastTex: N;
  coastUv: N;
  coastInside: N;
  coastSize: number;
  world: N;
  depth: N;
  open: N;
  time: N;
  state: N;
  slope: N;
  pinch: N;
  breakerOut: N;
  shoreNormalOut: N;
  wetFadeOut: N;
}): void {
  const { coastTex, coastUv, coastInside, coastSize, world, depth, open, time, state } = ctx;
  // Skip all 4 coastTex gradient taps & multi-line breaker trig strictly outside the shallow surf zone (> 12 m depth or outside coast map).
  ctx.shoreNormalOut.assign(vec2(0, 1));
  If(coastInside.greaterThan(0.002).and(depth.lessThan(12.0)).and(depth.greaterThan(-1.2)), () => {
    const eps = 2.0 / coastSize; // ~2 m finite difference in UV
    const dX1 = coastTex.sample(coastUv.add(vec2(eps, 0))).level(float(0)).r;
    const dX0 = coastTex.sample(coastUv.sub(vec2(eps, 0))).level(float(0)).r;
    const dZ1 = coastTex.sample(coastUv.add(vec2(0, eps))).level(float(0)).r;
    const dZ0 = coastTex.sample(coastUv.sub(vec2(0, eps))).level(float(0)).r;
    // Points from land toward deeper water (seaward normal).
    const gx = dX1.sub(dX0).toVar();
    const gz = dZ1.sub(dZ0).toVar();
    const gLen = max(length(vec2(gx, gz)), float(0.002));
    const snx = gx.div(gLen).toVar();
    const snz = gz.div(gLen).toVar();
    ctx.shoreNormalOut.assign(vec2(snx, snz));

    // Only active inside the baked coast band within 10 m depth.
    const shoreMask = coastInside.mul(float(1).sub(smoothstep(3.5, 11.5, depth))).mul(smoothstep(-0.8, 0.05, depth)).mul(open.mul(0.65).add(0.35)).toVar();

    // Strong organic multi-frequency warp + azimuthal crest breakup so breakers form natural rolling arcs, never a geometric ring.
    const bend = shoreMask.mul(float(1).sub(smoothstep(0.6, 7.5, depth))).mul(mix(float(0.35), float(0.85), state)).toVar();
    const warp = sin(world.x.mul(0.09).add(world.z.mul(0.07))).mul(0.62)
      .add(sin(world.x.mul(-0.17).add(world.z.mul(0.13)).add(time.mul(0.22))).mul(0.42))
      .add(sin(world.x.mul(0.31).sub(world.z.mul(0.27)).sub(time.mul(0.16))).mul(0.22)).toVar();
    const arcBreak1 = smoothstep(-0.35, 0.45, sin(world.x.mul(0.11).sub(world.z.mul(0.08)).add(time.mul(0.14)))).mul(0.75).add(0.25);
    const arcBreak2 = smoothstep(-0.30, 0.50, sin(world.x.mul(-0.14).add(world.z.mul(0.12)).sub(time.mul(0.18)))).mul(0.75).add(0.25);
    const speed = mix(float(1.18), float(1.72), state);
    const dWarp = depth.add(warp.mul(0.85)).toVar();
    // Multi-line incoming rollers: 3 distinct broken breaker arcs separated by clear turquoise troughs.
    const ph1 = fract(dWarp.mul(0.19).add(time.mul(0.17).mul(speed))).toVar();
    const ph2 = fract(dWarp.mul(0.25).add(time.mul(0.19).mul(speed)).add(0.36)).toVar();
    const ph3 = fract(dWarp.mul(0.33).add(time.mul(0.22).mul(speed)).add(0.71)).toVar();
    const outerZone = smoothstep(3.5, 4.3, depth).mul(float(1).sub(smoothstep(5.7, 6.7, depth))).mul(arcBreak1).toVar();
    const midZone = smoothstep(1.85, 2.35, depth).mul(float(1).sub(smoothstep(3.4, 4.0, depth))).mul(arcBreak2).toVar();
    const innerZone = smoothstep(0.20, 0.55, depth).mul(float(1).sub(smoothstep(1.45, 1.95, depth))).mul(arcBreak1.mul(0.6).add(0.4)).toVar();
    const waveGrad = cos(ph1.mul(6.28318)).mul(outerZone)
      .add(cos(ph2.mul(6.28318)).mul(midZone).mul(0.95))
      .add(cos(ph3.mul(6.28318)).mul(innerZone).mul(1.1))
      .mul(mix(float(0.22), float(0.54), state)).mul(bend);
    ctx.slope.addAssign(vec2(snx, snz).mul(waveGrad));

    // Crisp narrow foaming breaker lips with thinner, broken receding tails (no solid ring with cut edges!).
    const breakNoise = sin(world.x.mul(0.39).add(world.z.mul(0.29)).add(time.mul(0.21)))
      .mul(0.5).add(sin(world.x.mul(-0.61).add(world.z.mul(0.53)).sub(time.mul(0.17))).mul(0.5)).toVar();
    const tear = smoothstep(-0.35, 0.55, breakNoise).mul(0.72).add(0.28).toVar();
    const lip1 = smoothstep(0.72, 0.84, ph1).mul(float(1).sub(smoothstep(0.85, 0.94, ph1))).mul(outerZone).mul(tear).toVar();
    const lip2 = smoothstep(0.72, 0.84, ph2).mul(float(1).sub(smoothstep(0.85, 0.94, ph2))).mul(midZone).mul(0.92).mul(tear).toVar();
    const lip3 = smoothstep(0.70, 0.82, ph3).mul(float(1).sub(smoothstep(0.83, 0.94, ph3))).mul(innerZone).mul(1.05).mul(tear).toVar();
    const trail = smoothstep(0.46, 0.72, ph1).mul(outerZone)
      .add(smoothstep(0.46, 0.72, ph2).mul(midZone).mul(0.72))
      .add(smoothstep(0.44, 0.70, ph3).mul(innerZone).mul(0.78))
      .mul(0.10).mul(tear);
    const roll = lip1.add(lip2).add(lip3).add(trail).mul(mix(float(0.78), float(1.18), state)).mul(open.mul(0.68).add(0.32)).mul(coastInside);

    // Moving swash sheet rushing up the wet sand and draining back into a thin lacy receding line.
    const pSw = fract(time.div(mix(float(6.2), float(4.8), state)).add(warp.mul(0.08))).toVar();
    const up = pSw.lessThan(0.28).select(sin(pSw.div(0.28).mul(1.5708)), float(1).sub(smoothstep(0.28, 0.96, pSw))).toVar();
    const wetEnv = max(up, float(1).sub(pSw.mul(0.72)));
    const swDist = abs(depth.add(up.mul(mix(float(0.24), float(0.56), state))).sub(0.02)).toVar();
    const swLine = float(1).sub(smoothstep(0.0, mix(float(0.14), float(0.30), state), swDist));
    ctx.wetFadeOut.assign(wetEnv.mul(coastInside));
    ctx.pinch.addAssign(lip1.add(lip2).add(lip3).mul(0.42).mul(coastInside));
    ctx.breakerOut.addAssign(clamp(roll.add(swLine.mul(0.88).mul(coastInside)), 0, 1.18));
  });
}

/**
 * Reusable TSL terrain shader helper for beaches & coastal boulders: darkens albedo & drops roughness inside the
 * slowly-drying swash high-water zone so wet sand gleams and dries naturally between wave sets.
 */
export function applyWetShoreAlbedo(
  baseCol: N,
  baseRough: N,
  worldY: N,
  worldXZ: N,
  time: N,
  state: N,
  waterLevel = 0,
): { color: N; roughness: N; wetness: N } {
  const elev = worldY.sub(waterLevel).toVar();
  const jitter = sin(worldXZ.x.mul(0.09).add(worldXZ.y.mul(0.07))).mul(0.10)
    .add(sin(worldXZ.x.mul(-0.18).add(worldXZ.y.mul(0.14))).mul(0.05));
  const pSw = fract(time.div(mix(float(6.2), float(4.8), state)).add(jitter.mul(0.4)));
  const up = pSw.lessThan(0.28).select(sin(pSw.div(0.28).mul(1.5708)), float(1).sub(smoothstep(0.28, 0.96, pSw)));
  const wetEnv = max(up, float(1).sub(pSw.mul(0.72)));
  const top = max(up.mul(0.55), wetEnv.mul(mix(float(0.18), float(0.46), state))).add(jitter.mul(0.45));
  const wet = float(1).sub(smoothstep(max(top.sub(0.08), float(0)), top.add(0.18), elev)).toVar();
  // Wet sand darkens naturally right beside the receding swash with gentle sheen (roughness → 0.34, no plastic glare).
  return {
    color: baseCol.mul(mix(float(1.0), float(0.58), wet)),
    roughness: mix(baseRough, float(0.34), wet),
    wetness: wet,
  };
}

export interface CurlingWaveArc {
  /** World center `(x, z)` where the wave breaks in the surf zone. */
  x: number;
  z: number;
  /** Outward seaward unit normal `(nx, nz)` — the lip curls shoreward (`-nx, -nz`). */
  nx: number;
  nz: number;
  /** Crest arc width (m) along shore. */
  width: number;
  /** Optional phase offset `[0, 1)`. */
  phase?: number;
}

/**
 * Single-draw instanced **3D curling plunging wave geometry** (`CurlingShoreBreakers`):
 * renders real concave curling wave faces with overhanging lips near the camera (`<= 58 m`), smoothly fading out
 * to foam-only surf beyond `~88 m`. Automatically dims to dark slate at night (no glowing surf!).
 */
export class CurlingShoreBreakers {
  readonly mesh: THREE.InstancedMesh;
  private readonly arcs: CurlingWaveArc[];
  private readonly uTime = uniform(0);
  private readonly uState = uniform(0.45);
  private readonly uSunDir = uniform(new THREE.Vector3(0.4, 0.6, 0.4).normalize());
  private readonly uSunColor = uniform(new THREE.Color(1, 0.96, 0.88));
  private readonly uDeep = uniform(new THREE.Color(0x0b4c5c));
  private readonly uScatter = uniform(new THREE.Color(0x1ca3a0));
  private readonly dummy = new THREE.Object3D();

  constructor(arcs: CurlingWaveArc[]) {
    this.arcs = arcs;
    const segU = 22;
    const segV = 16;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    // Local cross-section: X along crest [-0.5..0.5], Z seaward (+1.6 back) -> shoreward (-1.35 overhanging plunging lip!).
    // Forms a true concave hollow barrel face with a thick curled lip pitching forward and downward.
    for (let j = 0; j <= segV; j++) {
      const v = j / segV; // 0..0.38 back swell, 0.38..0.68 steep hollow wall, 0.68..1.0 plunging lip tip!
      let zProfile: number;
      let yProfile: number;
      let ny: number;
      let nz: number;
      if (v <= 0.38) {
        const t = v / 0.38;
        zProfile = 1.55 - t * 1.45;
        yProfile = Math.pow(Math.sin(t * Math.PI * 0.5), 1.25) * 1.0;
        ny = 0.85; nz = 0.52;
      } else if (v <= 0.72) {
        // Concave plunging tube curving sharply shoreward over an open hollow pocket
        const t = (v - 0.38) / 0.34;
        const a = t * Math.PI * 0.76;
        zProfile = 0.10 - Math.sin(a) * 1.15 - t * 0.25;
        yProfile = Math.cos(a * 0.52) * 0.42 + (1 - Math.pow(t, 1.8)) * 0.58;
        ny = -0.15 + (1 - t) * 0.5; nz = -0.92;
      } else {
        // Thick curled lip beak hooking downward into the trough ahead
        const t = (v - 0.72) / 0.28;
        const ang = t * Math.PI * 0.78;
        zProfile = -0.94 - Math.sin(ang) * 0.38 + t * 0.18;
        yProfile = 0.76 - t * 0.54;
        ny = -0.68; nz = -0.73;
      }
      for (let i = 0; i <= segU; i++) {
        const u = i / segU;
        const x = (u - 0.5);
        // Taper height smoothly at both lateral ends so wave arcs dissolve organically into the sea.
        const endTaper = Math.pow(Math.sin(u * Math.PI), 0.72);
        positions.push(x, yProfile * endTaper, zProfile * (0.55 + 0.45 * endTaper));
        normals.push(0, ny, nz);
        uvs.push(u, v);
      }
    }
    const stride = segU + 1;
    for (let j = 0; j < segV; j++) {
      for (let i = 0; i < segU; i++) {
        const a = j * stride + i;
        indices.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1);
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();

    const mat = new THREE.MeshBasicNodeMaterial();
    mat.name = 'openWater: curling breakers';
    mat.transparent = true;
    mat.depthWrite = false;
    mat.side = THREE.DoubleSide;
    mat.colorNode = Fn(() => {
      const uvP = vec2(positionWorld.x, positionWorld.z);
      const dCam = length(cameraPosition.sub(positionWorld));
      // Real curling geometry near the camera (`<= 58 m`), fading to foam-only farther off (`>= 88 m`).
      const distFade = float(1).sub(smoothstep(58.0, 88.0, dCam));
      const vLip = clamp(positionWorld.y.div(max(mix(float(0.65), float(1.75), this.uState), float(0.2))), 0, 1);
      const ndl = clamp(dot(normalWorld, this.uSunDir), 0, 1);
      const sunEnergy = clamp(this.uSunColor.r.mul(0.35).add(this.uSunColor.g.mul(0.45)).add(this.uSunColor.b.mul(0.20)), 0.0, 1.0).toVar();
      const dayMask = smoothstep(0.18, 0.55, sunEnergy).toVar();
      // Shaded hollow barrel pocket (dark teal) vs bright backlit emerald crest + crisp white plunging lip.
      const breakTex = sin(uvP.x.mul(2.4).add(this.uTime.mul(2.1))).mul(0.5).add(0.5)
        .mul(sin(uvP.y.mul(3.1).sub(this.uTime.mul(1.7))).mul(0.5).add(0.5));
      const lipFoam = smoothstep(0.68, 0.90, vLip.add(breakTex.mul(0.16))).toVar();
      const pocketShade = smoothstep(0.05, 0.55, vLip).mul(0.62).add(0.38);
      const sss = this.uScatter.mul(dayMask.mul(ndl.mul(0.65).add(0.45))).mul(pocketShade);
      const faceCol = mix(this.uDeep.mul(sunEnergy.mul(0.55).add(0.04)), sss, smoothstep(0.18, 0.72, vLip).mul(dayMask));
      const foamCol = vec3(0.92, 0.95, 0.98).mul(this.uSunColor.mul(ndl.mul(0.85).add(0.15))).mul(sunEnergy.mul(0.88).add(0.04));
      const col = mix(faceCol, foamCol, lipFoam);
      const alpha = smoothstep(0.02, 0.22, vLip).mul(mix(float(0.84), float(0.96), lipFoam)).mul(distFade);
      return vec4(col as N, alpha as N);
    })();

    this.mesh = new THREE.InstancedMesh(geom, mat, Math.max(1, arcs.length));
    this.mesh.name = 'openWater: curling shore breakers';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = arcs.length > 0;
  }

  update(time: number, state: number, sunDir: THREE.Vector3, sunColor: THREE.Color, deep?: THREE.Color, scatter?: THREE.Color): void {
    this.uTime.value = time;
    this.uState.value = state;
    this.uSunDir.value.copy(sunDir).normalize();
    this.uSunColor.value.copy(sunColor);
    if (deep) this.uDeep.value.copy(deep);
    if (scatter) this.uScatter.value.copy(scatter);

    for (let i = 0; i < this.arcs.length; i++) {
      const a = this.arcs[i];
      // Rigid shell arcs only appear in heavy breaking surf (`state >= 0.48`); calm/moderate beaches stay pure sea-mesh surf.
      if (state < 0.48) {
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.setScalar(0.001);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      const speed = 0.16 + state * 0.08;
      const ph = ((time * speed + (a.phase ?? i * 0.37)) % 1 + 1) % 1;
      // Slide shoreward (`-nx, -nz`), swell up -> pitch forward as a curling barrel (`0.42..0.80`) -> collapse (`0.80..1.0`).
      const travel = (0.5 - ph) * 8.2;
      const swellH = ph < 0.72 ? Math.pow(Math.sin((ph / 0.72) * Math.PI * 0.5), 0.9) : Math.max(0, 1 - (ph - 0.72) / 0.28);
      const height = (0.85 + state * 1.15) * swellH;
      const pitchFwd = ph < 0.30 ? -0.35 + (ph / 0.30) * 0.25 : ph < 0.78 ? -0.10 + ((ph - 0.30) / 0.48) * 0.55 : 0.45 + ((ph - 0.78) / 0.22) * 0.32;
      const yaw = Math.atan2(a.nx, a.nz);
      this.dummy.position.set(a.x + a.nx * travel, -0.18, a.z + a.nz * travel);
      this.dummy.rotation.set(pitchFwd, yaw, 0, 'YXZ');
      this.dummy.scale.set(a.width, Math.max(0.01, height), 1.05 + state * 0.95);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
