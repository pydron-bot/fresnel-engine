/**
 * Fresnel Engine — Underwater optics, Snell's window, light shafts, marine snow, split waterline meniscus,
 * and surfacing lens runoff drops (`src/webgpu/water/underwaterLens.ts`).
 *
 * Works cleanly on WebGPU and WebGL 2 via TSL `MeshBasicNodeMaterial`.
 * Zero extra full-screen scene copy required for the shafts, specks, meniscus band, and gravity-streaked lens drops.
 */
import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, clamp, dot, exp, float, floor, Fn, fract, If, length, max, mix, normalWorld, normalize, positionWorld, pow, screenUV, sin, smoothstep, sqrt, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Cosine of water→air critical angle (`asin(1 / 1.333) ≈ 48.6°`). */
export const SNELL_CRITICAL_COS = Math.cos(Math.asin(1 / 1.333));

/** Pure CPU Snell's-window transmission factor (`0` total internal reflection … `1` bright window overhead). */
export function snellWindowTransmission(cosTheta: number): number {
  const sm = (a: number, b: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return sm(SNELL_CRITICAL_COS - 0.08, SNELL_CRITICAL_COS + 0.06, cosTheta);
}

/** Tracks submergence transitions, initial draining water sheet (0–0.75 s), and lens runoff drops (~3.8 s). */
export class LensDropsController {
  private wasUnder = false;
  wetness = 0;
  /** `0..1` draining water film curtain immediately after surfacing, receding before lingering droplets. */
  sheet = 0;
  age = 0;

  step(dt: number, eyeY: number, waterY: number): number {
    const safeDt = Math.min(0.1, Math.max(0, dt));
    const isUnder = eyeY < waterY;
    if (isUnder) {
      this.wasUnder = true;
      this.wetness = 1;
      this.sheet = 0;
      this.age = 0;
      return 0; // no lens drops while completely submerged
    }
    if (this.wasUnder) {
      this.wasUnder = false;
      this.wetness = 1;
      this.sheet = 1;
      this.age = 0;
    }
    if (this.wetness > 0) {
      this.age += safeDt;
      this.sheet = Math.max(0, 1 - this.age / 0.72);
      this.wetness = Math.max(0, 1 - this.age / 3.8);
    }
    return this.wetness;
  }

  trigger(): void {
    this.wasUnder = false;
    this.wetness = 1;
    this.sheet = 1;
    this.age = 0;
  }
}

export interface UnderwaterLensOptions {
  /** Number of drifting marine-snow specks (default `260`). */
  speckCount?: number;
  /** Number of volumetric sun light shafts (default `14`). */
  shaftCount?: number;
  /** Base underwater tint color (default tropical teal-blue `0x0a5a68`). */
  tintColor?: THREE.ColorRepresentation;
  /** Water level mean elevation, m (default `0`). */
  waterLevel?: number;
  /** Optional live scene color texture captured only while lens drops are active (enables true bent refraction!). */
  lensBgTex?: THREE.Texture | null;
}

/**
 * Combined underwater & waterline camera rig:
 *  - Volumetric sun god-ray shafts (`1` draw)
 *  - Drifting marine-snow specks (`1` draw)
 *  - Screen-space waterline meniscus + underwater tint + gravity-streaking lens drops (`1` overlay quad)
 */
export class UnderwaterLensRig {
  readonly group = new THREE.Group();
  readonly overlayMesh: THREE.Mesh;
  readonly shaftsMesh: THREE.InstancedMesh;
  readonly specksPoints: THREE.Points;
  readonly drops = new LensDropsController();

  private readonly uTime = uniform(0);
  private readonly uSplitV = uniform(-0.5); // screen UV y of water surface (0 bottom .. 1 top; < 0 dry, > 1 fully under)
  private readonly uWaveAmp = uniform(0.02);
  private readonly uWaveTilt = uniform(0.0);
  private readonly uUnderAmount = uniform(0.0);
  private readonly uDrops = uniform(0.0);
  private readonly uSheet = uniform(0.0);
  private readonly uDropAge = uniform(0.0);
  private readonly uSunTint = uniform(new THREE.Color(0.82, 0.96, 1.0));
  private readonly uWaterTint = uniform(new THREE.Color(0x0b5868));
  private readonly waterLevel: number;
  private readonly shaftBase: { x: number; z: number; scale: number; phase: number }[] = [];
  private readonly dummy = new THREE.Object3D();

  constructor(opts: UnderwaterLensOptions = {}) {
    this.waterLevel = opts.waterLevel ?? 0;
    this.uWaterTint.value.set(opts.tintColor ?? 0x0b5868);
    this.group.name = 'openWater: underwater rig';

    // 1. Volumetric god-ray sun shafts: 6 narrow, bright crossed Gaussian beams near the surface (low 1080p fill cost).
    const shaftCount = opts.shaftCount ?? 6;
    const beamPos: number[] = [];
    const beamNorm: number[] = [];
    const beamUv: number[] = [];
    const beamIdx: number[] = [];
    const pushPlane = (ang: number, wTop: number, wBot: number, h: number, baseIdx: number) => {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const pts = [
        [-wTop * 0.5 * ca, 0, -wTop * 0.5 * sa, 0, 1],
        [wTop * 0.5 * ca, 0, wTop * 0.5 * sa, 1, 1],
        [-wBot * 0.5 * ca, -h, -wBot * 0.5 * sa, 0, 0],
        [wBot * 0.5 * ca, -h, wBot * 0.5 * sa, 1, 0],
      ];
      for (const p of pts) {
        beamPos.push(p[0], p[1], p[2]);
        beamNorm.push(-sa, 0, ca);
        beamUv.push(p[3], p[4]);
      }
      beamIdx.push(baseIdx, baseIdx + 2, baseIdx + 1, baseIdx + 1, baseIdx + 2, baseIdx + 3);
    };
    pushPlane(0, 0.75, 2.5, 15.5, 0);
    pushPlane(Math.PI * 0.5, 0.75, 2.5, 15.5, 4);
    const beamGeom = new THREE.BufferGeometry();
    beamGeom.setAttribute('position', new THREE.Float32BufferAttribute(beamPos, 3));
    beamGeom.setAttribute('normal', new THREE.Float32BufferAttribute(beamNorm, 3));
    beamGeom.setAttribute('uv', new THREE.Float32BufferAttribute(beamUv, 2));
    beamGeom.setIndex(beamIdx);
    const shaftMat = new THREE.MeshBasicNodeMaterial();
    shaftMat.transparent = true;
    shaftMat.depthWrite = false;
    shaftMat.blending = THREE.AdditiveBlending;
    shaftMat.side = THREE.DoubleSide;
    const suv = uv();
    // Tighter Gaussian falloff reaches 0 well inside quad edges (zero hard silhouette line anywhere).
    const dxBeam = suv.x.sub(0.5).mul(5.2);
    const radial = exp(dxBeam.mul(dxBeam).negate()).toVar();
    // Bright near the sunlit surface ceiling, fading softly both at top and downward into teal depth.
    const fadeY = smoothstep(0.0, 0.36, suv.y).mul(float(1).sub(smoothstep(0.76, 0.99, suv.y))).toVar();
    const viewDirB = normalize(cameraPosition.sub(positionWorld));
    const faceSoft = pow(abs(dot(normalWorld, viewDirB)), float(1.15));
    const streaks = sin(suv.x.mul(16.0).add(this.uTime.mul(0.75))).mul(0.26).add(0.74)
      .mul(sin(suv.x.mul(29.0).sub(this.uTime.mul(0.52))).mul(0.16).add(0.84));
    shaftMat.colorNode = vec4(this.uSunTint.mul(radial).mul(fadeY).mul(faceSoft).mul(streaks).mul(0.30).mul(this.uUnderAmount), 1);
    shaftMat.opacityNode = float(1);
    this.shaftsMesh = new THREE.InstancedMesh(beamGeom, shaftMat, shaftCount);
    this.shaftsMesh.name = 'openWater: light shafts';
    this.shaftsMesh.frustumCulled = false;
    for (let i = 0; i < shaftCount; i++) {
      const ang = (i / shaftCount) * Math.PI * 2 + (i % 2) * 0.48 - 0.35;
      const dist = 4.2 + (i % 3) * 3.6;
      this.shaftBase.push({ x: Math.cos(ang) * dist, z: Math.sin(ang) * dist - 4.0, scale: 0.72 + (i % 3) * 0.24, phase: i * 1.9 });
    }
    this.group.add(this.shaftsMesh);

    // 2. Drifting marine-snow plankton/bubble specks around the camera underwater.
    const speckCount = opts.speckCount ?? 260;
    const pos = new Float32Array(speckCount * 3);
    let seed = 9187;
    const rand = () => {
      seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 3266489917) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < speckCount; i++) {
      pos[i * 3] = (rand() - 0.5) * 28;
      pos[i * 3 + 1] = -rand() * 14 - 0.25;
      pos[i * 3 + 2] = (rand() - 0.5) * 28;
    }
    const pGeom = new THREE.BufferGeometry();
    pGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pMat = new THREE.PointsNodeMaterial();
    pMat.transparent = true;
    pMat.depthWrite = false;
    pMat.sizeNode = float(3.8);
    pMat.colorNode = vec4(vec3(0.82, 0.96, 1.0), this.uUnderAmount.mul(0.72));
    this.specksPoints = new THREE.Points(pGeom, pMat);
    this.specksPoints.name = 'openWater: marine snow';
    this.specksPoints.frustumCulled = false;
    this.group.add(this.specksPoints);

    // 3. Camera-attached waterline split meniscus & gravity-running lens drop overlay (1 quad, zero scene copy).
    const qGeom = new THREE.PlaneGeometry(2, 2);
    const oMat = new THREE.MeshBasicNodeMaterial();
    oMat.transparent = true;
    oMat.depthTest = false;
    oMat.depthWrite = false;
    const bgTex = opts.lensBgTex ?? null;
    oMat.colorNode = Fn(() => {
      const p = uv();
      const t = this.uTime;
      // Live undulating waterline curve across the lens (`splitV` mapped from camera height vs wave height).
      const waveLine = this.uSplitV
        .add(p.x.sub(0.5).mul(this.uWaveTilt))
        .add(sin(p.x.mul(9.5).add(t.mul(2.1))).mul(this.uWaveAmp))
        .add(sin(p.x.mul(19.0).sub(t.mul(1.7))).mul(this.uWaveAmp.mul(0.45))).toVar();
      const below = smoothstep(waveLine.add(0.012), waveLine.sub(0.012), p.y).toVar();
      const meniscusDist = abs(p.y.sub(waveLine));
      const meniscus = float(1).sub(smoothstep(0.0, 0.0055, meniscusDist)).mul(stepRange(this.uSplitV, -0.02, 1.02));

      // Varied natural lens droplets: ~75% small/medium STILL beads on rotated non-grid planes + ~25% sparse RUNNING drops.
      const dropLayer = (
        sx: number,
        sy: number,
        rotRad: number,
        runSpeed: number,
        seedAdd: number,
        thresh: number,
        minR: number,
        maxR: number,
        bendScale: number,
      ) => {
        const ca = Math.cos(rotRad), sa = Math.sin(rotRad);
        const pc = p.sub(0.5);
        const pr = vec2(pc.x.mul(ca).sub(pc.y.mul(sa)), pc.x.mul(sa).add(pc.y.mul(ca))).add(0.5);
        const grid = vec2(pr.x.mul(sx).add(seedAdd), pr.y.mul(sy).sub(seedAdd * 0.63));
        const cid = floor(grid);
        const cf = fract(grid).sub(0.5);
        const h0 = fract(sin(cid.x.mul(73.1 + seedAdd).add(cid.y.mul(191.9))).mul(43758.5453)).toVar();
        const h1 = fract(sin(cid.x.mul(127.1 + seedAdd).add(cid.y.mul(311.7))).mul(43758.5453)).toVar();
        const h2 = fract(sin(cid.x.mul(269.5).add(cid.y.mul(183.3 + seedAdd))).mul(43758.5453)).toVar();
        const h3 = fract(sin(cid.x.mul(419.2 + seedAdd).add(cid.y.mul(97.7))).mul(43758.5453)).toVar();
        const h4 = fract(sin(cid.x.mul(61.7 + seedAdd).add(cid.y.mul(241.3))).mul(43758.5453)).toVar();
        const jx = h0.sub(0.5).mul(0.74).toVar();
        const baseY = h2.sub(0.5).mul(0.64);
        const jy = runSpeed > 0
          ? float(0.34).sub(fract(this.uDropAge.mul(runSpeed).mul(h3.mul(0.55).add(0.65)).add(h2.mul(1.7))).mul(0.76)).toVar()
          : baseY.toVar();
        const wobble = runSpeed > 0 ? sin(cf.y.mul(15.0).add(h1.mul(6.28))).mul(0.018) : float(0);
        const rx = cf.x.sub(jx.add(wobble)).toVar();
        const ry = cf.y.sub(jy).toVar();
        const aspectX = mix(float(0.84), float(1.18), h4);
        const taper = runSpeed > 0 ? mix(float(1.16), float(0.90), smoothstep(-0.14, 0.14, ry)) : float(1.0);
        const d = length(vec2(rx.mul(aspectX).mul(taper), ry)).toVar();
        const rad = mix(float(minR), float(maxR), h3.mul(h3)).toVar();
        const has = smoothstep(thresh, thresh + 0.08, h1).toVar();
        const mask = float(1).sub(smoothstep(rad.mul(0.82), rad, d)).mul(has).mul(this.uDrops).toVar();
        const dome = sqrt(max(float(0), float(1).sub(d.mul(d).div(max(rad.mul(rad), float(0.0004)))))).mul(mask).toVar();
        const rim = smoothstep(rad.mul(0.64), rad.mul(0.95), d).mul(mask).toVar();
        const glint = pow(clamp(float(1).sub(length(vec2(rx.add(rad.mul(0.28)), ry.sub(rad.mul(0.32)))).div(max(rad.mul(0.42), float(0.01)))), 0, 1), float(4.2)).mul(mask);
        const tr = runSpeed > 0
          ? smoothstep(rad.mul(0.38), 0.0, abs(rx))
              .mul(smoothstep(jy, jy.add(0.06), cf.y))
              .mul(float(1).sub(smoothstep(jy.add(0.08), jy.add(0.46), cf.y)))
              .mul(float(1).sub(smoothstep(0.30, 0.48, cf.y)))
              .mul(has).mul(this.uDrops).toVar()
          : float(0);
        const lox = rx.negate().div(max(rad, float(0.02))).mul(dome.mul(bendScale));
        const loy = ry.negate().div(max(rad, float(0.02))).mul(dome.mul(bendScale));
        const off = vec2(lox.mul(ca).add(loy.mul(sa)), lox.mul(-sa).add(loy.mul(ca))).add(vec2(rx.negate().mul(0.014), float(0)).mul(tr));
        return { mask, rim, glint, tr, off };
      };

      const dRim = float(0).toVar();
      const dGlint = float(0).toVar();
      const dMask = float(0).toVar();
      const dTrail = float(0).toVar();
      const refractOff = vec2(0).toVar();
      If(this.uDrops.greaterThan(0.01), () => {
        const dTiny = dropLayer(17.5, 9.8, 0.47, 0.0, 1.3, 0.84, 0.055, 0.145, 0.032);
        const dSmall = dropLayer(11.8, 6.6, -0.71, 0.0, 5.9, 0.78, 0.068, 0.180, 0.040);
        const dMed = dropLayer(7.6, 4.3, 0.23, 0.0, 11.4, 0.78, 0.090, 0.210, 0.046);
        const dRun = dropLayer(6.4, 3.6, -0.06, 0.28, 3.7, 0.62, 0.120, 0.235, 0.058);
        dRim.assign(max(max(dTiny.rim, dSmall.rim), max(dMed.rim, dRun.rim)));
        dGlint.assign(max(max(dTiny.glint, dSmall.glint), max(dMed.glint, dRun.glint)));
        dMask.assign(max(max(dTiny.mask, dSmall.mask), max(dMed.mask, dRun.mask)));
        dTrail.assign(dRun.tr);
        refractOff.assign(dTiny.off.add(dSmall.off).add(dMed.off).add(dRun.off));
      });

      const underTint = this.uWaterTint.mul(below.mul(0.24).add(pow(clamp(float(1).sub(p.y), 0, 1), float(1.8)).mul(0.10)));
      const meniCol = vec3(0.76, 0.90, 0.94).mul(meniscus.mul(0.42));

      // Draining wavy water sheet running down off the lens immediately after surfacing (0–0.72 s), before drops clear!
      const sheetEdge = this.uSheet.mul(1.22).sub(0.10)
        .add(sin(p.x.mul(11.0).add(t.mul(3.4))).mul(0.035))
        .add(sin(p.x.mul(23.0).sub(t.mul(2.1))).mul(0.016)).toVar();
      const inSheet = smoothstep(sheetEdge.add(0.03), sheetEdge.sub(0.06), p.y).mul(smoothstep(0.01, 0.14, this.uSheet)).toVar();
      const sheetLip = float(1).sub(smoothstep(0.0, 0.045, abs(p.y.sub(sheetEdge)))).mul(smoothstep(0.01, 0.14, this.uSheet)).toVar();
      const sheetCol = this.uWaterTint.mul(0.55).add(vec3(0.68, 0.88, 0.96).mul(sheetLip.mul(0.85).add(0.12)));

      if (bgTex) {
        const bgNode = texture(bgTex, vec2(0));
        const dropRefract = vec3(0).toVar();
        const dropCover = clamp(max(dMask, dTrail.mul(0.55)), 0, 1).toVar();
        If(this.uDrops.greaterThan(0.01), () => {
          const uvR = clamp(screenUV.add(refractOff.mul(1.09)), vec2(0.002, 0.002), vec2(0.998, 0.998));
          const uvG = clamp(screenUV.add(refractOff), vec2(0.002, 0.002), vec2(0.998, 0.998));
          const uvB = clamp(screenUV.add(refractOff.mul(0.91)), vec2(0.002, 0.002), vec2(0.998, 0.998));
          const refrRgb = vec3(bgNode.sample(uvR).level(float(0)).r, bgNode.sample(uvG).level(float(0)).g, bgNode.sample(uvB).level(float(0)).b);
          dropRefract.assign(refrRgb.mul(mix(float(1.0), float(0.58), dRim)).add(vec3(1.0, 1.0, 1.0).mul(dGlint.mul(1.75))));
        });
        const sheetWaveOff = vec2(sin(p.y.mul(24.0).add(t.mul(4.0))).mul(0.014), float(-0.028)).mul(inSheet).toVar();
        const sheetRefr = vec3(0).toVar();
        If(this.uSheet.greaterThan(0.01), () => {
          const sUv = clamp(screenUV.add(sheetWaveOff), vec2(0.002, 0.002), vec2(0.998, 0.998));
          sheetRefr.assign(bgNode.sample(sUv).level(float(0)).rgb.mul(vec3(0.55, 0.84, 0.92)).add(vec3(0.75, 0.94, 1.0).mul(sheetLip.mul(0.65))));
        });
        const baseOverlay = underTint.add(meniCol);
        const baseAlpha = max(below.mul(0.20).mul(clamp(this.uSplitV.mul(3.0), 0, 1)), meniscus.mul(0.38));
        const withDrops = mix(baseOverlay, dropRefract, dropCover);
        const alphaDrops = clamp(max(baseAlpha, dropCover), 0, 0.98);
        const sheetCover = clamp(inSheet.mul(0.84).add(sheetLip.mul(0.45)), 0, 0.94);
        return vec4(mix(withDrops, sheetRefr, sheetCover) as N, max(alphaDrops, sheetCover) as N);
      }
      const dropCol = vec3(0.06, 0.14, 0.18).mul(dMask.mul(0.18)).add(vec3(0.72, 0.88, 0.95).mul(dRim.mul(0.28).add(dTrail.mul(0.45)))).add(vec3(1.0, 1.0, 1.0).mul(dGlint.mul(1.25)));
      const alpha = clamp(max(max(below.mul(0.20).mul(clamp(this.uSplitV.mul(3.0), 0, 1)), meniscus.mul(0.38)), max(dMask.mul(0.20).add(dRim.mul(0.20)).add(dGlint.mul(0.70)), dTrail.mul(0.20))), 0, 0.82);
      const sheetCover = clamp(inSheet.mul(0.55).add(sheetLip.mul(0.48)), 0, 0.82);
      return vec4(mix(underTint.add(meniCol).add(dropCol), sheetCol, sheetCover) as N, max(alpha, sheetCover) as N);
    })();

    this.overlayMesh = new THREE.Mesh(qGeom, oMat);
    this.overlayMesh.name = 'openWater: waterline overlay';
    this.overlayMesh.frustumCulled = false;
    this.overlayMesh.renderOrder = 999;
  }

  /** Attach overlay quad directly to the camera's near plane (`z = -0.35`). */
  attachToCamera(camera: THREE.PerspectiveCamera): void {
    this.overlayMesh.position.set(0, 0, -0.35);
    const h = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * 0.35;
    this.overlayMesh.scale.set(h * camera.aspect * 1.04, h * 1.04, 1);
    camera.add(this.overlayMesh);
  }

  update(
    dt: number,
    time: number,
    camera: THREE.PerspectiveCamera,
    sampleWaveY: (x: number, z: number) => number,
    sunDir: THREE.Vector3,
    state: number,
  ): void {
    this.uTime.value = time;
    const eye = camera.position;
    const localY = sampleWaveY(eye.x, eye.z);
    const dropWet = this.drops.step(dt, eye.y, localY);
    this.uDrops.value = dropWet;
    this.uSheet.value = this.drops.sheet;
    this.uDropAge.value = this.drops.age;

    // Project waterline height at camera forward 0.5 m into NDC vertical coordinate `[0..1]`.
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    const halfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    const aheadX = eye.x + fwd.x * 1.5;
    const aheadZ = eye.z + fwd.z * 1.5;
    const waveAhead = sampleWaveY(aheadX, aheadZ);
    const dy = waveAhead - eye.y;
    const pitchBias = fwd.y;
    const ndcY = (dy / 1.5 - pitchBias) / Math.max(0.1, halfFov);
    const splitV = 0.5 + ndcY * 0.5;
    this.uSplitV.value = Math.max(-0.5, Math.min(1.6, splitV));
    this.uWaveAmp.value = 0.015 + state * 0.042;
    this.uWaveTilt.value = Math.max(-0.18, Math.min(0.18, (sampleWaveY(eye.x + 1.0, eye.z) - sampleWaveY(eye.x - 1.0, eye.z)) * 0.14));

    const under = THREE.MathUtils.clamp((localY + 0.35 - eye.y) / 0.7, 0, 1);
    this.uUnderAmount.value = under;
    // Skip the full-screen overlay quad completely when fully dry above water OR fully submerged (underFog tints deep).
    const nearSurface = this.uSplitV.value > -0.05 && this.uSplitV.value < 1.08;
    this.overlayMesh.visible = nearSurface || dropWet > 0.01;
    this.shaftsMesh.visible = under > 0.02 && sunDir.y > 0.04;
    this.specksPoints.visible = under > 0.02;

    if (this.shaftsMesh.visible) {
      const sunQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), sunDir.clone().normalize());
      for (let i = 0; i < this.shaftBase.length; i++) {
        const b = this.shaftBase[i];
        this.dummy.position.set(eye.x + b.x + Math.sin(time * 0.35 + b.phase) * 1.2, this.waterLevel + 1.2, eye.z + b.z + Math.cos(time * 0.28 + b.phase) * 1.2);
        this.dummy.quaternion.copy(sunQ);
        this.dummy.scale.set(b.scale, 1.0, b.scale);
        this.dummy.updateMatrix();
        this.shaftsMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.shaftsMesh.instanceMatrix.needsUpdate = true;
    }
    if (this.specksPoints.visible) {
      this.specksPoints.position.set(
        eye.x + Math.sin(time * 0.15) * 0.6,
        this.waterLevel,
        eye.z + Math.cos(time * 0.12) * 0.6,
      );
    }
    void exp;
  }

  dispose(): void {
    this.overlayMesh.removeFromParent();
    this.overlayMesh.geometry.dispose();
    (this.overlayMesh.material as THREE.Material).dispose();
    this.shaftsMesh.geometry.dispose();
    (this.shaftsMesh.material as THREE.Material).dispose();
    this.specksPoints.geometry.dispose();
    (this.specksPoints.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }
}

function stepRange(v: N, lo: number, hi: number): N {
  return smoothstep(lo, lo + 0.02, v).mul(float(1).sub(smoothstep(hi - 0.02, hi, v)));
}
