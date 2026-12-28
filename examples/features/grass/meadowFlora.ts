/**
 * Evening meadow flora layer (Job 118, Push 2, step 6):
 * - **Golden seed heads** (slender 3-seg curving stalks 44–64 cm tall with tapered feathered wheat/oat ears,
 *   muted warm golden-tan, swaying with the exact same meadow wind wave, flattened inside tire tracks).
 * - **Wildflowers in Voronoi clumps** (cream daisies, muted buttercup yellow, soft lavender-blue blossoms —
 *   grouped naturally in organic patches, NOT uniform confetti! Slim green stem + 5-petal tiny saucer bloom).
 * - **ZERO `alphaTest`**, **2 opaque instanced draws** total, uses `mat.colorNode` (NOT `fragmentNode`) so
 *   Ultra's MRT velocity target compiles with 0 WebGPU errors.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { meadowHeight, MeadowTrail, TRAIL_HALF } from './meadow';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const {
  attribute, cameraPosition, clamp, cos, dot, float, Fn, fract, length, max, min, mix, normalize, positionPrevious, pow, select, sin, smoothstep,
  texture, uniform, varyingProperty, vec2, vec3,
} = TSL as N;

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Opaque slender seed-head stalk: curved 3-seg stem + tapered feathered grain ear (`part = 0` stem, `1` head). */
function createSeedHeadGeometry(): THREE.InstancedBufferGeometry {
  const pos: number[] = [];
  const uvT: number[] = []; // (t along stalk 0..1, part 0=stem 1=seed-head)
  const idx: number[] = [];
  const pushQuad = (a: number[], b: number[], c: number[], d: number[], t0: number, t1: number, part: number) => {
    const base = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    uvT.push(t0, part, t0, part, t1, part, t1, part);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };
  // Stem from y=0 to y=0.72 (normalized height; vertex shader scales by inst height 0.44..0.64 m).
  const segs = 3;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs, t1 = (i + 1) / segs;
    const y0 = t0 * 0.72, y1 = t1 * 0.72;
    const w0 = 0.0038 * (1 - t0 * 0.35), w1 = 0.0038 * (1 - t1 * 0.35);
    pushQuad([-w0, y0, 0], [w0, y0, 0], [-w1, y1, 0], [w1, y1, 0], t0 * 0.72, t1 * 0.72, 0);
  }
  // Feathered oat/wheat ear head (2 crossed slim tapered diamond ribbons from y=0.68..1.0).
  for (const ang of [0, Math.PI * 0.5]) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const pt = (x: number, y: number) => [x * ca, y, x * sa];
    const wMid = 0.015;
    pushQuad(pt(-0.003, 0.67), pt(0.003, 0.67), pt(-wMid, 0.84), pt(wMid, 0.84), 0.67, 0.84, 1);
    pushQuad(pt(-wMid, 0.84), pt(wMid, 0.84), pt(-0.001, 1.0), pt(0.001, 1.0), 0.84, 1.0, 1);
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('floraMeta', new THREE.Float32BufferAttribute(uvT, 2));
  geo.setIndex(idx);
  return geo;
}

/** Opaque wildflower sprig: slim curved green stem + tiny 5-petal cupped blossom (`part = 0` stem, `1` petal, `2` center). */
function createWildflowerGeometry(): THREE.InstancedBufferGeometry {
  const pos: number[] = [];
  const meta: number[] = []; // (t along stem, part)
  const idx: number[] = [];
  // Stem from y=0 to y=0.96
  for (let i = 0; i < 2; i++) {
    const t0 = i * 0.5, t1 = (i + 1) * 0.5;
    const y0 = t0 * 0.96, y1 = t1 * 0.96;
    const w0 = 0.0042, w1 = 0.0032;
    const b = pos.length / 3;
    pos.push(-w0, y0, 0, w0, y0, 0, -w1, y1, 0, w1, y1, 0);
    meta.push(t0, 0, t0, 0, t1, 0, t1, 0);
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  // 5-petal tiny saucer bloom tilted gently outward (diameter ~5–7 cm at inst scale).
  const topY = 0.96;
  const centerIdx = pos.length / 3;
  pos.push(0, topY, 0);
  meta.push(1.0, 2);
  const petals = 5;
  for (let p = 0; p < petals; p++) {
    const a = (p / petals) * Math.PI * 2;
    const aL = a - 0.42, aR = a + 0.42;
    const rOut = 0.040;
    const rMid = 0.025;
    const b = pos.length / 3;
    // Slight cup upward so natural ~7–9 cm wildflower blooms peek clearly from chase & eye level
    pos.push(
      Math.cos(aL) * rMid, topY + 0.012, Math.sin(aL) * rMid,
      Math.cos(aR) * rMid, topY + 0.012, Math.sin(aR) * rMid,
      Math.cos(a) * rOut, topY + 0.020, Math.sin(a) * rOut,
    );
    meta.push(1.0, 1, 1.0, 1, 1.0, 1);
    idx.push(centerIdx, b, b + 1, b, b + 2, b + 1);
  }
  // Tiny warm center disc triangle fan
  const cMid = pos.length / 3;
  pos.push(0, topY + 0.020, 0);
  meta.push(1.0, 2);
  const rimStart = pos.length / 3;
  for (let p = 0; p < 5; p++) {
    const a = (p / 5) * Math.PI * 2;
    pos.push(Math.cos(a) * 0.013, topY + 0.016, Math.sin(a) * 0.013);
    meta.push(1.0, 2);
  }
  for (let p = 0; p < 5; p++) {
    idx.push(cMid, rimStart + p, rimStart + ((p + 1) % 5));
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('floraMeta', new THREE.Float32BufferAttribute(meta, 2));
  geo.setIndex(idx);
  return geo;
}

export interface MeadowFloraSystem {
  readonly group: THREE.Group;
  update(time: number, wind: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color, camX: number, camZ: number): void;
  setVisible(on: boolean): void;
  dispose(): void;
}

export function buildMeadowFlora(
  scene: THREE.Scene,
  trail: MeadowTrail,
  tier: 'phone' | 'low' | 'medium' | 'high' | 'ultra',
  anchor?: { x: number; z: number; fwdX: number; fwdZ: number; rightX: number; rightZ: number },
): MeadowFloraSystem {
  const group = new THREE.Group();
  group.name = 'meadow: flora';
  scene.add(group);

  const phone = tier === 'phone' || tier === 'low';
  const ultra = tier === 'ultra';
  const seedCount = phone ? 180 : ultra ? 1200 : 720;
  const flowerCount = phone ? 120 : ultra ? 780 : 480;
  const rng = mulberry(0x2026f10);

  const uTime = uniform(0), uLastTime = uniform(0);
  const uWind = uniform(1.0);
  const uSunDir = uniform(new THREE.Vector3(-0.55, 0.24, -0.80).normalize());
  const uSunColor = uniform(new THREE.Color(1.0, 0.78, 0.50));
  const uSkyColor = uniform(new THREE.Color(0.28, 0.40, 0.58));

  const makeFloraMat = (name: string, isFlower: boolean): THREE.MeshBasicNodeMaterial => {
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    mat.name = name;
    mat.fog = false;

    const aPose: N = attribute('aPose', 'vec4');   // (wx, wy, wz, height)
    const aStyle: N = attribute('aStyle', 'vec4'); // (yaw, lean, phase, colSeed)
    const aMeta: N = attribute('floraMeta', 'vec2'); // (t, part)

    const vCol: N = varyingProperty('vec3', 'vFCol');
    const vT: N = varyingProperty('float', 'vFT');
    const vDist: N = varyingProperty('float', 'vFDist');
    const vW: N = varyingProperty('vec3', 'vFW');
    const vPart: N = varyingProperty('float', 'vFPart');
    const vPress: N = varyingProperty('float', 'vFPress');

    // The place itself, not `vertexNode`: from it three.js works out the motion that temporal anti-aliasing needs.
    mat.positionNode = Fn((builder: N) => {
      const root = aPose.xyz.toVar();
      const h = aPose.w;
      const yaw = aStyle.x, lean = aStyle.y, phase = aStyle.z, cSeed = aStyle.w;
      const t = aMeta.x, part = aMeta.y;

      const dist = length(root.xz.sub(cameraPosition.xz)).toVar();
      const farFade = float(1.0).sub(smoothstep(float(28.0), float(56.0), dist));
      const hUse = h.mul(mix(float(0.05), float(1.0), farFade));

      const lp = (TSL.positionLocal as N).toVar();
      const cy = cos(yaw), sy = sin(yaw);
      const sx = lp.x.mul(isFlower ? float(1.15) : float(1.0)).mul(mix(float(0.85), float(1.25), cSeed));
      const sz = lp.z.mul(isFlower ? float(1.15) : float(1.0)).mul(mix(float(0.85), float(1.25), cSeed));
      const lx = sx.mul(cy).add(sz.mul(sy));
      const lz = sz.mul(cy).sub(sx.mul(sy));
      const ly = lp.y.mul(hUse);

      // Gentle wind matching meadowField + lean curvature along t^2
      const windDir = vec2(0.86, 0.51);
      const along = dot(root.xz, windDir);
      const bend = t.mul(t);
      const leanAmt = lean.mul(0.22).mul(bend);
      const windAt = (time: N): N => sin(along.mul(0.22).sub(time.mul(2.35)).add(phase)).mul(0.5).add(0.5).mul(0.18).add(0.025).mul(uWind).mul(bend);
      const windAmt = windAt(uTime).toVar();

      // Car tire press trail
      const tUv = root.xz.add(TRAIL_HALF).div(TRAIL_HALF * 2);
      const inside = clamp(min(min(tUv.x, tUv.y), min(tUv.x.oneMinus(), tUv.y.oneMinus())).mul(24), 0, 1);
      const tr = texture(trail.texture, clamp(tUv, 0.002, 0.998)).level(0);
      const press = tr.r.mul(inside).toVar();
      const pushDir = tr.gb.mul(2).sub(1);

      const dirXZ = vec2(sy, cy);
      const wX = root.x.add(lx).add(dirXZ.x.mul(leanAmt).add(windDir.x.mul(windAmt)).mul(float(1).sub(press))).add(pushDir.x.mul(press.mul(0.32).mul(t)));
      const wZ = root.z.add(lz).add(dirXZ.y.mul(leanAmt).add(windDir.y.mul(windAmt)).mul(float(1).sub(press))).add(pushDir.y.mul(press.mul(0.32).mul(t)));
      const wY = root.y.add(ly.mul(mix(float(1.0), float(0.12), press)));

      // Calmer organic colors (linear RGB)
      const stemCol = vec3(0.032, 0.088, 0.018);
      const wheatCol = mix(vec3(0.24, 0.20, 0.075), vec3(0.38, 0.30, 0.115), cSeed);
      // 3 calm meadow wildflower species: cream daisy (0..0.46), muted buttercup (0.46..0.76), soft lavender-blue (0.76..1.0)
      const daisyCol = vec3(0.76, 0.74, 0.64);
      const butterCol = vec3(0.74, 0.54, 0.08);
      const lavCol = vec3(0.42, 0.38, 0.72);
      const petalCol = select(cSeed.lessThan(0.46), daisyCol, select(cSeed.lessThan(0.76), butterCol, lavCol));
      const centerCol = vec3(0.42, 0.28, 0.045);

      const baseCol = isFlower
        ? select(part.lessThan(0.5), stemCol, select(part.lessThan(1.5), petalCol, centerCol))
        : select(part.lessThan(0.5), mix(stemCol, vec3(0.10, 0.13, 0.038), t), wheatCol);

      vCol.assign(baseCol);
      vT.assign(t);
      vDist.assign(dist);
      vW.assign(vec3(wX, wY, wZ));
      vPart.assign(part);
      vPress.assign(press);

      if (builder.needsPreviousData()) {
        const back = windAt(uLastTime).sub(windAmt).mul(float(1).sub(press));
        positionPrevious.assign(vec3(wX.add(windDir.x.mul(back)), wY, wZ.add(windDir.y.mul(back))));
      }
      return vec3(wX, wY, wZ);
    })();

    mat.colorNode = Fn(() => {
      const viewDir = normalize(cameraPosition.sub(vW));
      const back = pow(clamp(dot(viewDir.negate(), uSunDir), 0, 1), 2.5);
      const trans = back.mul(select(vPart.greaterThan(0.5), float(0.75), float(0.25))).mul(float(1).sub(vPress.mul(0.8)));
      const direct = uSunColor.mul(mix(0.45, 1.02, vT)).mul(0.82);
      const ambient = uSkyColor.mul(mix(0.42, 0.95, vT)).add(vec3(0.025, 0.038, 0.018));
      let lit: N = vCol.mul(direct.add(ambient)).add(uSunColor.mul(vCol).mul(trans.mul(0.65)));
      const fogT = smoothstep(42, 180, vDist).mul(0.24);
      lit = mix(lit, mix(vec3(0.09, 0.16, 0.08), uSkyColor.mul(0.36), 0.30), fogT);
      return lit;
    })();

    return mat;
  };

  // Scatter seed heads in natural drifting bands (plus 4 curated drifts visible ahead/beside car).
  const seedGeo = createSeedHeadGeometry();
  const sPose = new Float32Array(seedCount * 4);
  const sStyle = new Float32Array(seedCount * 4);
  const seedClusters: [number, number][] = [];
  if (anchor) {
    const placeRel = (fwd: number, side: number): [number, number] => [
      anchor.x + anchor.fwdX * fwd + anchor.rightX * side,
      anchor.z + anchor.fwdZ * fwd + anchor.rightZ * side,
    ];
    seedClusters.push(placeRel(4.5, -3.2), placeRel(6.8, 3.8), placeRel(12.5, -2.5), placeRel(16.0, 5.2), placeRel(-1.5, 4.4));
  }
  for (let i = 0; i < 36; i++) {
    const a = rng() * Math.PI * 2;
    const r = 4 + Math.sqrt(rng()) * 42;
    seedClusters.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  for (let i = 0; i < seedCount; i++) {
    const cl = seedClusters[i % seedClusters.length];
    const ang = rng() * Math.PI * 2;
    const rad = Math.pow(rng(), 0.72) * 3.8;
    const wx = cl[0] + Math.cos(ang) * rad;
    const wz = cl[1] + Math.sin(ang) * rad;
    sPose[i * 4] = wx;
    sPose[i * 4 + 1] = meadowHeight(wx, wz);
    sPose[i * 4 + 2] = wz;
    sPose[i * 4 + 3] = 0.44 + rng() * 0.22;
    sStyle[i * 4] = rng() * Math.PI * 2;
    sStyle[i * 4 + 1] = 0.25 + rng() * 0.65;
    sStyle[i * 4 + 2] = rng() * Math.PI * 2;
    sStyle[i * 4 + 3] = rng();
  }
  seedGeo.setAttribute('aPose', new THREE.InstancedBufferAttribute(sPose, 4));
  seedGeo.setAttribute('aStyle', new THREE.InstancedBufferAttribute(sStyle, 4));
  seedGeo.instanceCount = seedCount;
  const seedMat = makeFloraMat('meadow: seed heads', false);
  const seedMesh = new THREE.Mesh(seedGeo, seedMat);
  seedMesh.name = 'meadow: seed heads';
  seedMesh.frustumCulled = false;
  group.add(seedMesh);

  // Scatter wildflowers in TIGHT clumps (like Round 5 — NOT uniform confetti across the field!).
  const flowerGeo = createWildflowerGeometry();
  const fPose = new Float32Array(flowerCount * 4);
  const fStyle = new Float32Array(flowerCount * 4);
  const flowerClumps: { x: number; z: number; col: number; rad: number }[] = [];
  if (anchor) {
    const rel = (fwd: number, side: number, col: number, rad: number) => ({
      x: anchor.x + anchor.fwdX * fwd + anchor.rightX * side,
      z: anchor.z + anchor.fwdZ * fwd + anchor.rightZ * side,
      col, rad,
    });
    // Framing colonies beside the car (clear of wheel tracks): cream daisy, buttercup yellow, soft lavender.
    flowerClumps.push(
      rel(3.2, -3.1, 0.20, 1.6),
      rel(5.8, 3.3, 0.62, 1.7),
      rel(9.5, -4.6, 0.88, 2.0),
      rel(13.0, 2.6, 0.25, 1.9),
      rel(-0.8, 3.4, 0.18, 1.5),
      rel(-2.4, -2.8, 0.86, 1.4),
    );
  }
  for (let i = 0; i < 20; i++) {
    const a = rng() * Math.PI * 2;
    const r = 4.0 + Math.sqrt(rng()) * 36;
    const col = rng();
    flowerClumps.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, col, rad: 1.4 + rng() * 2.0 });
  }
  for (let i = 0; i < flowerCount; i++) {
    const cl = flowerClumps[i % flowerClumps.length];
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * cl.rad;
    const wx = cl.x + Math.cos(ang) * rad;
    const wz = cl.z + Math.sin(ang) * rad;
    fPose[i * 4] = wx;
    fPose[i * 4 + 1] = meadowHeight(wx, wz);
    fPose[i * 4 + 2] = wz;
    fPose[i * 4 + 3] = 0.36 + rng() * 0.18;
    fStyle[i * 4] = rng() * Math.PI * 2;
    fStyle[i * 4 + 1] = 0.12 + rng() * 0.35;
    fStyle[i * 4 + 2] = rng() * Math.PI * 2;
    // Small chance of mixed species inside a colony, mostly same species
    fStyle[i * 4 + 3] = rng() < 0.85 ? cl.col : rng();
  }
  flowerGeo.setAttribute('aPose', new THREE.InstancedBufferAttribute(fPose, 4));
  flowerGeo.setAttribute('aStyle', new THREE.InstancedBufferAttribute(fStyle, 4));
  flowerGeo.instanceCount = flowerCount;
  const flowerMat = makeFloraMat('meadow: wildflowers', true);
  const flowerMesh = new THREE.Mesh(flowerGeo, flowerMat);
  flowerMesh.name = 'meadow: wildflowers';
  flowerMesh.frustumCulled = false;
  group.add(flowerMesh);

  return {
    group,
    update(time, wind, sunDir, sunColor, skyColor, _camX, _camZ) {
      uLastTime.value = uTime.value;
      uTime.value = time;
      uWind.value = wind;
      uSunDir.value.copy(sunDir).normalize();
      uSunColor.value.copy(sunColor);
      uSkyColor.value.copy(skyColor);
    },
    setVisible(on) { group.visible = on; },
    dispose() {
      seedGeo.dispose(); seedMat.dispose();
      flowerGeo.dispose(); flowerMat.dispose();
    },
  };
}
