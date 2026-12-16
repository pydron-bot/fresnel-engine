/**
 * Contrails drawn on the sky (6.19). The simulation (`world/contrails.ts`) gives every trail as points in world
 * metres at cruise height; here each trail becomes a ribbon of directions on the sky dome, as wide as the trail is
 * at that distance (never thinner than ~1 pixel, fainter instead), centred on the camera like the stars, so it
 * works whatever the camera's far plane. Distant trails sink with the Earth's curvature toward the horizon.
 *
 * Cost: a trail's body is uploaded once per new point (every 4 s, a partial buffer update) and the vertex shader
 * does the rest each frame: wind drift since each point was laid, age → width and opacity, the direction from the
 * camera, the ribbon's sides. Only each aircraft's head (the last point, the young trail forming behind it and the
 * aircraft, five points) is built on the CPU every frame.
 *
 * Shading: ice crystals scatter strongly forward, so a trail near the sun blazes and one opposite it is a duller
 * white; it takes the sun's colour (pink and orange at sunset, still lit a few minutes after the ground's sunset at
 * 10 km), plus the sky's light, and hazes into the horizon with distance. Young trails show their engines' separate
 * lines; old ones are spread, ragged and faint. The aircraft is a sunlit glint by day and blinks at night (white
 * strobes, red beacon). Drawn on the NO_DEPTH layer after the stars and before the scene (premultiplied "over").
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraProjectionMatrix, clamp, cross, dot, exp, float, Fn, length, max, min, mix, modelViewMatrix,
  modelWorldMatrix, mx_noise_float, normalize, positionGeometry, pow, screenSize, sin, smoothstep, sqrt, uniform,
  varying, vec3, vec4,
} from 'three/tsl';
import { keepSceneVelocity } from '../post/velocity';
import {
  contrailLifetime, contrailOpacity, contrailWidth, curvatureDrop, MAX_CONTRAILS, MAX_POINTS, STRIDE, type Contrail,
  type ContrailSim,
} from '../../world/contrails';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const EARTH_R = 6371000;
/** The head: the newest stored point, the young trail behind the aircraft, the aircraft. */
const YOUNG_AGES = [2.2, 1.2, 0.5];
const HEAD = YOUNG_AGES.length + 2;

export interface ContrailDrawState {
  cameraPos: THREE.Vector3;
  sunDir: THREE.Vector3;
  /** Linear sunlight colour at altitude (GameSky's `sunColor`) and the sky's ambient colours. */
  sunColor: THREE.Color;
  skyZenith: THREE.Color;
  skyHorizon: THREE.Color;
  /** 0 day … 1 night. */
  night: number;
  /** Angle one pixel subtends, radians (camera fov / viewport height). */
  pixelAngle: number;
  /** Seconds (strobes). */
  time: number;
}

export interface ContrailRenderer {
  /** Trail bodies (GPU-aged), trail heads (CPU), and the aircraft lights / glints. */
  readonly mesh: THREE.Mesh;
  readonly heads: THREE.Mesh;
  readonly aircraft: THREE.Mesh;
  update(sim: ContrailSim, s: ContrailDrawState): void;
  /** Centre on the camera at the dome's radius. */
  place(cameraPos: THREE.Vector3, radius: number): void;
  dispose(): void;
}

function ribbonIndex(trails: number, points: number): number[] {
  const idx: number[] = [];
  for (let t = 0; t < trails; t++) {
    for (let i = 0; i < points - 1; i++) {
      const a = (t * points + i) * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }
  return idx;
}

function overMaterial(name: string): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ depthWrite: false, depthTest: false, fog: false });
  // Premultiplied "over", in the opaque pass right after the dome (NormalBlending is skipped for non-transparent
  // materials; the scene must still paint over the sky).
  mat.blending = THREE.CustomBlending;
  mat.blendSrc = THREE.OneFactor;
  mat.blendDst = THREE.OneMinusSrcAlphaFactor;
  mat.blendSrcAlpha = THREE.ZeroFactor;
  mat.blendDstAlpha = THREE.OneFactor;
  mat.transparent = false;
  mat.lights = false;
  mat.toneMapped = true;
  mat.side = THREE.DoubleSide;
  mat.name = name;
  keepSceneVelocity(mat);
  return mat;
}

function skyMesh(geo: THREE.BufferGeometry, mat: THREE.Material, name: string, layer: number, order: number): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.layers.set(layer);
  m.frustumCulled = false;
  m.renderOrder = order;
  m.matrixAutoUpdate = false;
  m.visible = false;
  return m;
}

export function buildContrailRenderer(noDepthLayer: number): ContrailRenderer {
  const NT = MAX_CONTRAILS;

  const uSunDir = uniform(new THREE.Vector3(0, 1, 0));
  const uSunCol: N = uniform(new THREE.Color(1, 1, 1));
  const uZenith: N = uniform(new THREE.Color(0.3, 0.5, 1));
  const uHorizon: N = uniform(new THREE.Color(0.7, 0.8, 1));
  const uNight = uniform(0);

  /** The shared look, from per-pixel trail parameters. */
  const shade = (dir: N, op: N, v: N, along: N, seed: N, ageN: N, distKm: N, youth: N): N => {
    // Across the trail: a firm tube when young, a soft spread band when old.
    const core = pow(max(float(1).sub(v.mul(v)), 0.0), mix(0.6, 2.2, ageN));
    // The engines' separate lines before the wake vortices roll them together.
    const lines = mix(float(1), sin(v.mul(Math.PI)).mul(sin(v.mul(Math.PI))).mul(1.5).add(0.15), youth);
    // Ragged and puffy with age (along km, across, and per aircraft).
    const n = mx_noise_float(vec3(along.mul(1.7), v.mul(1.3), seed.mul(37.0))).mul(0.5).add(0.5);
    const n2 = mx_noise_float(vec3(along.mul(6.0), v.mul(3.0), seed.mul(11.0))).mul(0.5).add(0.5);
    const ragged = mix(float(1), n.mul(0.9).add(n2.mul(0.5)).add(0.05), smoothstep(0.0, 0.5, sqrt(ageN)));
    const above = smoothstep(-0.005, 0.03, dir.y);
    const alpha = clamp(op.mul(core).mul(lines).mul(ragged).mul(above), 0.0, 1.0);
    // Light: forward-scattering ice (Henyey–Greenstein g ≈ 0.7, capped), sunlit while the sun is up at 10 km.
    // Scaled like the cirrus deck (its colour × ~1.5–3): ice in full sun is brighter than the sky behind it.
    const c = dot(dir, uSunDir);
    const hg = min(float(0.51).div(pow(float(1.49).sub(c.mul(1.4)), 1.5)), 6.0);
    const sunUp = smoothstep(-0.07, 0.0, uSunDir.y);
    const sky = mix(uHorizon, uZenith, 0.4);
    const lit = uSunCol.mul(sunUp).mul(float(1.25).add(hg.mul(0.35))).add(sky.mul(0.6)).mul(float(1).sub(uNight.mul(0.9)));
    // Aerial perspective: far trails melt into the horizon's colour.
    const haze = float(1).sub(exp(distKm.div(-110.0)));
    const col: N = mix(lit, uHorizon, haze.mul(0.85));
    return vec4(col.mul(alpha), alpha);
  };

  // ---------------------------------------------------------------------------------------------- bodies (GPU)
  const BV = NT * MAX_POINTS * 2;
  const bGeo = new THREE.BufferGeometry();
  const bPos = new THREE.BufferAttribute(new Float32Array(BV * 3), 3); // world position when laid
  const bPrev = new THREE.BufferAttribute(new Float32Array(BV * 3), 3);
  const bNext = new THREE.BufferAttribute(new Float32Array(BV * 3), 3);
  const bBirth = new THREE.BufferAttribute(new Float32Array(BV * 4), 4); // time laid, drift then (x, z), side ±1
  const bMeta = new THREE.BufferAttribute(new Float32Array(BV * 4), 4); // along km, seed, fade, -
  const bodyAttrs = [bPos, bPrev, bNext, bBirth, bMeta];
  for (const a of bodyAttrs) a.setUsage(THREE.DynamicDrawUsage);
  bGeo.setAttribute('position', bPos);
  bGeo.setAttribute('cPrev', bPrev);
  bGeo.setAttribute('cNext', bNext);
  bGeo.setAttribute('cBirth', bBirth);
  bGeo.setAttribute('cMeta', bMeta);
  bGeo.setIndex(ribbonIndex(NT, MAX_POINTS));
  bGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);

  const uCam = uniform(new THREE.Vector3());
  const uDrift = uniform(new THREE.Vector2());
  const uNow = uniform(0);
  const uSpread = uniform(10); // m / √s
  const uLife = uniform(600);
  const uPix = uniform(0.001);

  /** Vector from the camera (curved Earth) to a laid point, drifted with the wind since `birth`. */
  const toRel = (p: N, birth: N): N => {
    const off: N = (uDrift as N).sub(birth.yz);
    const r = p.add(vec3(off.x, 0, off.y)).sub(uCam).toVar();
    const h = length(r.xz);
    return vec3(r.x, r.y.sub(h.mul(h).div(2 * EARTH_R)), r.z);
  };
  const birth = attribute('cBirth', 'vec4');
  const meta = attribute('cMeta', 'vec4');
  const relP = toRel(positionGeometry, birth);
  const dist = length(relP);
  const dir: N = relP.div(dist);
  const tanV: N = normalize(toRel(attribute('cNext', 'vec3'), birth)).sub(normalize(toRel(attribute('cPrev', 'vec3'), birth)));
  const sideRaw = cross(dir, tanV);
  const side = sideRaw.div(max(length(sideRaw), 1e-9));
  const age = max(uNow.sub(birth.x), 0.0);
  const width = float(40).add(sqrt(age).mul(uSpread));
  // contrailOpacity(), on the GPU (keep the two in step).
  const form = clamp(age.sub(0.4).div(1.6), 0.0, 1.0);
  const opRaw = float(0.85).mul(form).mul(exp(age.div(uLife).negate()))
    .mul(float(0.6).add(sqrt(float(40).div(width)).mul(0.4))).mul(meta.z);
  const halfRaw = width.mul(0.5).div(dist);
  const minHalf = uPix.mul(0.8);
  const half = max(halfRaw, minHalf);
  const bodyMat = overMaterial('Contrails');
  const local = normalize(dir.add(side.mul(half).mul(birth.w)));
  bodyMat.positionNode = local;
  const vOp = varying(opRaw.mul(min(halfRaw.div(minHalf), 1.0)));
  const vAgeN = varying(age.div(uLife));
  const vDist = varying(dist.div(1000));
  const vYouth = varying(exp(age.div(-15)));
  const vSide = varying(birth.w);
  const vAlong = varying(meta.x);
  const vSeed = varying(meta.y);
  const vDir = varying(local);
  bodyMat.colorNode = Fn(() => shade(normalize(vDir), vOp, vSide, vAlong, vSeed, clamp(vAgeN, 0.0, 1.0), vDist, vYouth))();
  const mesh = skyMesh(bGeo, bodyMat, 'Contrails', noDepthLayer, -996);

  // ---------------------------------------------------------------------------------------------- heads (CPU)
  const HV = NT * HEAD * 2;
  const hGeo = new THREE.BufferGeometry();
  const hPos = new THREE.BufferAttribute(new Float32Array(HV * 3), 3);
  const hInfo = new THREE.BufferAttribute(new Float32Array(HV * 4), 4); // opacity, across ±1, along km, seed
  const hInfo2 = new THREE.BufferAttribute(new Float32Array(HV * 4), 4); // age / lifetime, distance km, youth, -
  for (const a of [hPos, hInfo, hInfo2]) a.setUsage(THREE.DynamicDrawUsage);
  hGeo.setAttribute('position', hPos);
  hGeo.setAttribute('cInfo', hInfo);
  hGeo.setAttribute('cInfo2', hInfo2);
  hGeo.setIndex(ribbonIndex(NT, HEAD));
  hGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
  const headMat = overMaterial('Contrail heads');
  headMat.colorNode = Fn(() => {
    const a = attribute('cInfo', 'vec4');
    const b = attribute('cInfo2', 'vec4');
    const d = normalize(modelWorldMatrix.mul(vec4(positionGeometry, 0.0)).xyz);
    return shade(d, a.x, a.y, a.z, a.w, clamp(b.x, 0.0, 1.0), b.y, b.z);
  })();
  const heads = skyMesh(hGeo, headMat, 'Contrail heads', noDepthLayer, -996);

  // ---------------------------------------------------------------------------------------------- aircraft
  const aGeo = new THREE.BufferGeometry();
  const aPos = new THREE.BufferAttribute(new Float32Array(NT * 12), 3);
  const aCol = new THREE.BufferAttribute(new Float32Array(NT * 12), 3);
  for (const x of [aPos, aCol]) x.setUsage(THREE.DynamicDrawUsage);
  const aCorner = new Float32Array(NT * 8), aIdx = new Uint32Array(NT * 6);
  const CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1];
  for (let i = 0; i < NT; i++) {
    for (let k = 0; k < 8; k++) aCorner[i * 8 + k] = CORNERS[k];
    aIdx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  aGeo.setAttribute('position', aPos);
  aGeo.setAttribute('aCol', aCol);
  aGeo.setAttribute('corner', new THREE.BufferAttribute(aCorner, 2));
  aGeo.setIndex(new THREE.BufferAttribute(aIdx, 1));
  aGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
  const aMat = new THREE.MeshBasicNodeMaterial({ depthWrite: false, depthTest: false, fog: false });
  aMat.blending = THREE.AdditiveBlending;
  aMat.transparent = false;
  aMat.lights = false;
  aMat.name = 'Contrail aircraft';
  keepSceneVelocity(aMat);
  aMat.vertexNode = Fn(() => {
    const c = attribute('corner', 'vec2');
    const clip = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionGeometry, 1.0))).toVar();
    return vec4(clip.xy.add(c.mul(2.6).mul(2.0).div(screenSize).mul(clip.w)), clip.z, clip.w);
  })();
  aMat.colorNode = Fn(() => {
    const c = attribute('corner', 'vec2').mul(2.6);
    const psf = exp(dot(c, c).div(-1.1));
    const d = normalize(modelWorldMatrix.mul(vec4(positionGeometry, 0.0)).xyz);
    return attribute('aCol', 'vec3').mul(psf).mul(smoothstep(-0.005, 0.02, d.y));
  })();
  const aircraft = skyMesh(aGeo, aMat, 'Contrail aircraft', noDepthLayer, -995);

  // ---------------------------------------------------------------------------------------------- CPU side
  /** Which body slot each trail has, and the trail version uploaded there (−1 never, −2 cleared). */
  const slotOf = new Map<Contrail, number>();
  const slotVersion = new Int32Array(NT).fill(-1);
  const slotTrail: (Contrail | null)[] = new Array(NT).fill(null);
  const slotAlongEnd = new Float64Array(NT);
  const along = new Float64Array(MAX_POINTS);

  /** Upload trail `t`'s stored points into body slot `slot` (a partial buffer update). */
  function uploadBody(t: Contrail, slot: number): void {
    const P = bPos.array as Float32Array, Pv = bPrev.array as Float32Array, Nx = bNext.array as Float32Array;
    const B = bBirth.array as Float32Array, M = bMeta.array as Float32Array;
    const pts = t.pts, n = t.count;
    along[0] = 0;
    for (let i = 1; i < n; i++) {
      const o = i * STRIDE, q = (i - 1) * STRIDE;
      along[i] = along[i - 1] + Math.hypot(pts[o] - pts[q], pts[o + 2] - pts[q + 2]) / 1000;
    }
    slotAlongEnd[slot] = n > 0 ? along[n - 1] : 0;
    const capped = n === MAX_POINTS;
    const last = Math.max(0, n - 1) * STRIDE;
    for (let i = 0; i < MAX_POINTS; i++) {
      const used = i < n;
      const o = used ? i * STRIDE : last;
      const po = used ? Math.max(0, i - 1) * STRIDE : last;
      const no = used ? Math.min(n - 1, i + 1) * STRIDE : last;
      for (let k = 0; k < 2; k++) {
        const v = (slot * MAX_POINTS + i) * 2 + k;
        P[v * 3] = pts[o]; P[v * 3 + 1] = pts[o + 1]; P[v * 3 + 2] = pts[o + 2];
        Pv[v * 3] = pts[po]; Pv[v * 3 + 1] = pts[po + 1]; Pv[v * 3 + 2] = pts[po + 2];
        if (no === o) {
          // The newest point (or a lone one): its tangent follows the aircraft's travel.
          Nx[v * 3] = pts[o] + t.vx; Nx[v * 3 + 1] = pts[o + 1]; Nx[v * 3 + 2] = pts[o + 2] + t.vz;
          if (po === o) { Pv[v * 3] = pts[o] - t.vx; Pv[v * 3 + 2] = pts[o + 2] - t.vz; }
        } else {
          Nx[v * 3] = pts[no]; Nx[v * 3 + 1] = pts[no + 1]; Nx[v * 3 + 2] = pts[no + 2];
        }
        B[v * 4] = pts[o + 5]; B[v * 4 + 1] = pts[o + 3]; B[v * 4 + 2] = pts[o + 4]; B[v * 4 + 3] = k === 0 ? 1 : -1;
        // Unused points are stacked on the newest one at zero opacity; the oldest end of a trail that has hit the
        // point cap fades out instead of being cut.
        M[v * 4] = used ? along[i] : slotAlongEnd[slot];
        M[v * 4 + 1] = t.seed;
        M[v * 4 + 2] = !used ? 0 : capped ? Math.min(1, i / 12) : 1;
        M[v * 4 + 3] = 0;
      }
    }
    markSlot(slot);
  }

  function markSlot(slot: number): void {
    const first = slot * MAX_POINTS * 2;
    for (const a of bodyAttrs) {
      a.addUpdateRange(first * a.itemSize, MAX_POINTS * 2 * a.itemSize);
      a.needsUpdate = true;
    }
  }

  const P: [number, number, number] = [0, 0, 0];
  const hd = new Float64Array(HEAD * 3), hDist = new Float64Array(HEAD), hAge = new Float64Array(HEAD);
  const tmp = new THREE.Vector3(), side3 = new THREE.Vector3(), tan = new THREE.Vector3(), d = new THREE.Vector3();
  function headDir(x: number, y: number, z: number, cam: THREE.Vector3, k: number): void {
    let rx = x - cam.x, rz = z - cam.z;
    const h = Math.hypot(rx, rz);
    let ry = y - cam.y - curvatureDrop(h);
    const l = Math.hypot(rx, ry, rz) || 1;
    rx /= l; ry /= l; rz /= l;
    hd[k * 3] = rx; hd[k * 3 + 1] = ry; hd[k * 3 + 2] = rz;
    hDist[k] = l;
  }

  return {
    mesh,
    heads,
    aircraft,
    update(sim, s) {
      uSunDir.value.copy(s.sunDir);
      uSunCol.value.copy(s.sunColor);
      uZenith.value.copy(s.skyZenith);
      uHorizon.value.copy(s.skyHorizon);
      uNight.value = s.night;
      uCam.value.copy(s.cameraPos);
      uDrift.value.set(sim.drift[0], sim.drift[1]);
      uNow.value = sim.time;
      const hm = Math.max(0, Math.min(1, sim.humidity));
      uSpread.value = 4 + 26 * hm * hm; // contrailWidth()'s, in step
      const life = contrailLifetime(sim.humidity);
      uLife.value = life;
      uPix.value = s.pixelAngle;

      // Slots: free the ones whose trail retired (hide them once), give new trails a slot, re-upload changed ones.
      for (let i = 0; i < NT; i++) {
        const t = slotTrail[i];
        if (t && !sim.trails.includes(t)) {
          slotOf.delete(t);
          slotTrail[i] = null;
          const M = bMeta.array as Float32Array;
          for (let v = i * MAX_POINTS * 2; v < (i + 1) * MAX_POINTS * 2; v++) M[v * 4 + 2] = 0;
          markSlot(i);
          slotVersion[i] = -2;
        }
      }
      let used = 0;
      for (const t of sim.trails) {
        let slot = slotOf.get(t);
        if (slot === undefined) {
          slot = slotTrail.indexOf(null);
          if (slot < 0) continue;
          slotOf.set(t, slot);
          slotTrail[slot] = t;
        }
        if (slotVersion[slot] !== t.version) { uploadBody(t, slot); slotVersion[slot] = t.version; }
      }
      for (let i = 0; i < NT; i++) if (slotTrail[i]) used = i + 1;
      bGeo.setDrawRange(0, used * (MAX_POINTS - 1) * 6);

      // Heads: newest stored point → young trail → aircraft, per slot.
      const Hp = hPos.array as Float32Array, I = hInfo.array as Float32Array, I2 = hInfo2.array as Float32Array;
      const Ap = aPos.array as Float32Array, Ac = aCol.array as Float32Array;
      Ac.fill(0);
      I.fill(0);
      const cam = s.cameraPos;
      let anyFlying = false;
      for (let slot = 0; slot < NT; slot++) {
        const t = slotTrail[slot];
        let n = 0;
        if (t && t.flying && t.count > 0) {
          anyFlying = true;
          hAge[n] = sim.pointAt(t, t.count - 1, P);
          headDir(P[0], P[1], P[2], cam, n++);
          for (const a of YOUNG_AGES) {
            if (a >= hAge[0]) continue;
            hAge[n] = a;
            headDir(t.x - t.vx * a, t.y, t.z - t.vz * a, cam, n++);
          }
          hAge[n] = 0;
          headDir(t.x, t.y, t.z, cam, n++);
          // The aircraft: a sunlit glint by day; by night a white strobe and a red beacon.
          const day = 1 - s.night;
          const ph = s.time + t.seed * 10;
          const strobe = (ph % 1.2) < 0.06 ? 1 : 0;
          const beacon = ((ph + 0.4) % 1.0) < 0.12 ? 1 : 0;
          const near = Math.min(1, 60000 / hDist[n - 1]);
          const r = (s.sunColor.r * 0.25 * day + (strobe * 2.5 + beacon * 1.2) * s.night) * near;
          const g = (s.sunColor.g * 0.25 * day + (strobe * 2.5 + beacon * 0.15) * s.night) * near;
          const b = (s.sunColor.b * 0.25 * day + (strobe * 2.5 + beacon * 0.1) * s.night) * near;
          for (let c = 0; c < 4; c++) {
            const v = slot * 4 + c;
            Ap[v * 3] = hd[(n - 1) * 3]; Ap[v * 3 + 1] = hd[(n - 1) * 3 + 1]; Ap[v * 3 + 2] = hd[(n - 1) * 3 + 2];
            Ac[v * 3] = r; Ac[v * 3 + 1] = g; Ac[v * 3 + 2] = b;
          }
        }
        let al = slotAlongEnd[slot];
        for (let i = 0; i < HEAD; i++) {
          const v0 = (slot * HEAD + i) * 2;
          if (i >= n) {
            // Unused: stacked on the last head point (or below the horizon), invisible.
            const j = Math.max(0, n - 1);
            for (let k = 0; k < 2; k++) {
              const v = v0 + k;
              Hp[v * 3] = n ? hd[j * 3] : 0; Hp[v * 3 + 1] = n ? hd[j * 3 + 1] : -1; Hp[v * 3 + 2] = n ? hd[j * 3 + 2] : 0;
            }
            continue;
          }
          if (i > 0) {
            al += Math.hypot(hd[i * 3] * hDist[i] - hd[(i - 1) * 3] * hDist[i - 1], hd[i * 3 + 2] * hDist[i] - hd[(i - 1) * 3 + 2] * hDist[i - 1]) / 1000;
          }
          d.set(hd[i * 3], hd[i * 3 + 1], hd[i * 3 + 2]);
          const ip = Math.max(0, i - 1), inx = Math.min(n - 1, i + 1);
          tan.set(hd[inx * 3] - hd[ip * 3], hd[inx * 3 + 1] - hd[ip * 3 + 1], hd[inx * 3 + 2] - hd[ip * 3 + 2]);
          side3.crossVectors(d, tan);
          if (side3.lengthSq() < 1e-20) side3.set(0, 1, 0).cross(d);
          side3.normalize();
          const age = hAge[i];
          let half = contrailWidth(age, sim.humidity) / 2 / hDist[i];
          let op = contrailOpacity(age, sim.humidity);
          const minHalf = s.pixelAngle * 0.8;
          if (half < minHalf) { op *= half / minHalf; half = minHalf; }
          for (let k = 0; k < 2; k++) {
            const v = v0 + k;
            tmp.copy(d).addScaledVector(side3, (k === 0 ? 1 : -1) * half).normalize();
            Hp[v * 3] = tmp.x; Hp[v * 3 + 1] = tmp.y; Hp[v * 3 + 2] = tmp.z;
            I[v * 4] = op; I[v * 4 + 1] = k === 0 ? 1 : -1; I[v * 4 + 2] = al; I[v * 4 + 3] = t ? t.seed : 0;
            I2[v * 4] = age / life; I2[v * 4 + 1] = hDist[i] / 1000; I2[v * 4 + 2] = Math.exp(-age / 15);
          }
        }
      }
      hPos.needsUpdate = true; hInfo.needsUpdate = true; hInfo2.needsUpdate = true;
      aPos.needsUpdate = true; aCol.needsUpdate = true;
      mesh.visible = used > 0;
      heads.visible = anyFlying;
      aircraft.visible = anyFlying;
    },
    place(cameraPos, r) {
      mesh.matrix.makeScale(r, r, r).setPosition(cameraPos);
      mesh.matrixWorldNeedsUpdate = true;
      heads.matrix.copy(mesh.matrix);
      heads.matrixWorldNeedsUpdate = true;
      aircraft.matrix.copy(mesh.matrix);
      aircraft.matrixWorldNeedsUpdate = true;
    },
    dispose() {
      bGeo.dispose();
      bodyMat.dispose();
      hGeo.dispose();
      headMat.dispose();
      aGeo.dispose();
      aMat.dispose();
    },
  };
}
