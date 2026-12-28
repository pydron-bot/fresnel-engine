/**
 * Evening meadow flora layer (Job 120):
 * - **Seed heads:** visible slender curving stalk (3 segs) + slim 3D feathered panicle/ear built from
 *   12 tiny staggered 3D spikelet grains (<= 1 cm total thickness — NO giant flat tan blades!).
 *   Smoothly hidden within 1.5 m of the camera so one never covers the lens.
 * - **Wildflowers in Voronoi clumps:** 1–2 arched basal leaves at the foot of the stem, steeply cupped
 *   6-petal 3D blossom (reads as a cup from the side, NOT a flat star!), rounded 3D warm yellow center dome,
 *   and per-flower randomized head tilt so blooms face different directions naturally.
 * - **ZERO `alphaTest`**, **2 opaque instanced draws**, `mat.colorNode` only for Ultra MRT safety.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { meadowHeight, MeadowTrail, TRAIL_HALF } from './meadow';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const {
  attribute, cameraPosition, clamp, cos, dot, float, Fn, fract, length, max, min, mix, normalize, positionPrevious, pow, select, sin, smoothstep,
  texture, uniform, varyingProperty, vec2, vec3, vec4,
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

/** Opaque slender seed-head stalk: visible 3-seg stem + slim 3D ear of 12 tiny staggered grains (<= 0.9 cm thick). */
function createSeedHeadGeometry(): THREE.InstancedBufferGeometry {
  const pos: number[] = [];
  const uvT: number[] = []; // (t along stalk 0..1, part 0=stem 1=grain)
  const idx: number[] = [];
  const pushQuad = (a: number[], b: number[], c: number[], d: number[], t0: number, t1: number, part: number) => {
    const base = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    uvT.push(t0, part, t0, part, t1, part, t1, part);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };
  // Visible slender stalk (2 crossed thin ribbons so it never vanishes edge-on!) from y=0 to y=0.78.
  const segs = 3;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs, t1 = (i + 1) / segs;
    const y0 = t0 * 0.78, y1 = t1 * 0.78;
    const w0 = 0.0042 * (1 - t0 * 0.28), w1 = 0.0042 * (1 - t1 * 0.28);
    pushQuad([-w0, y0, 0], [w0, y0, 0], [-w1, y1, 0], [w1, y1, 0], t0 * 0.78, t1 * 0.78, 0);
    pushQuad([0, y0, -w0], [0, y0, w0], [0, y1, -w1], [0, y1, w1], t0 * 0.78, t1 * 0.78, 0);
  }
  // Central thin rachis through the ear (y=0.76..0.99).
  pushQuad([-0.0018, 0.76, 0], [0.0018, 0.76, 0], [-0.001, 0.99, 0], [0.001, 0.99, 0], 0.76, 0.99, 1);

  // 12 staggered 3D spikelet grains arranged spirally around the upper stalk (max radius 0.0085 m -> ~0.9 cm thick!).
  const grains = 12;
  for (let g = 0; g < grains; g++) {
    const f = g / (grains - 1);
    const yBase = 0.74 + f * 0.22;
    const yaw = g * 2.39996; // golden angle spiral
    const env = Math.sin(f * Math.PI) * 0.75 + 0.25;
    const rOut = 0.0042 * env; // total ear diameter <= 0.9 cm!
    const len = 0.036 * env + 0.014;
    const gw = 0.0036 * env + 0.0012;
    const dx = Math.cos(yaw), dz = Math.sin(yaw);
    const tx = -dz, tz = dx;
    const bx = dx * rOut * 0.3, bz = dz * rOut * 0.3;
    const tipX = dx * rOut * 2.0, tipZ = dz * rOut * 2.0;
    const base = pos.length / 3;
    // Tiny angled 3D diamond spikelet (2 tris per grain face, front + side facet)
    pos.push(
      bx, yBase, bz,
      bx + tx * gw + dx * rOut * 0.8, yBase + len * 0.45, bz + tz * gw + dz * rOut * 0.8,
      bx - tx * gw + dx * rOut * 0.8, yBase + len * 0.45, bz - tz * gw + dz * rOut * 0.8,
      tipX, yBase + len, tipZ,
    );
    uvT.push(yBase, 1, yBase + 0.02, 1, yBase + 0.02, 1, yBase + len, 1);
    idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
  }

  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('floraMeta', new THREE.Float32BufferAttribute(uvT, 2));
  geo.setIndex(idx);
  return geo;
}

/** Opaque 3D cupped wildflower: 2 arched basal leaves, slender stem, 6-petal cupped saucer + raised yellow dome center. */
function createWildflowerGeometry(): THREE.InstancedBufferGeometry {
  const pos: number[] = [];
  const meta: number[] = []; // (t along stem 0..1, part 0=stem/leaf 1=petal 2=center)
  const idx: number[] = [];

  // 2 curved basal leaves arcing out from the foot (y=0..0.38).
  for (let lf = 0; lf < 2; lf++) {
    const yaw = lf * 2.4 + 0.5;
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    const tx = -sa, tz = ca;
    const len = lf === 0 ? 0.24 : 0.19;
    const segs = 2;
    const pts: number[] = [];
    for (let s = 0; s <= segs; s++) {
      const f = s / segs;
      const r = f * len;
      const y = f * (lf === 0 ? 0.34 : 0.28) - f * f * 0.09;
      const w = 0.014 * (1 - f * 0.85);
      const b = pos.length / 3;
      if (s < segs) {
        pos.push(ca * r - tx * w, y, sa * r - tz * w, ca * r + tx * w, y, sa * r + tz * w);
        meta.push(f * 0.3, 0, f * 0.3, 0);
        pts.push(b, b + 1);
      } else {
        pos.push(ca * r, y, sa * r);
        meta.push(0.32, 0);
        pts.push(b);
      }
    }
    idx.push(pts[0], pts[1], pts[2], pts[1], pts[3], pts[2], pts[2], pts[3], pts[4]);
  }

  // Slender stem from y=0 to y=0.90 (crossed thin strips for side-on visibility).
  for (let i = 0; i < 2; i++) {
    const t0 = i * 0.5, t1 = (i + 1) * 0.5;
    const y0 = t0 * 0.90, y1 = t1 * 0.90;
    const w0 = 0.0046, w1 = 0.0036;
    const b = pos.length / 3;
    pos.push(-w0, y0, 0, w0, y0, 0, -w1, y1, 0, w1, y1, 0);
    meta.push(t0 * 0.9, 0, t0 * 0.9, 0, t1 * 0.9, 0, t1 * 0.9, 0);
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }

  // Deeply cupped 6-petal 3D flower head (looks like a rounded cup from the side, NOT a flat star!).
  const topY = 0.90;
  const rRim = 0.015;
  const rMid = 0.031;
  const rOut = 0.044;
  const petals = 6;
  for (let p = 0; p < petals; p++) {
    const a = (p / petals) * Math.PI * 2;
    const aL = a - 0.36, aR = a + 0.36;
    const b = pos.length / 3;
    // Petal curves sharply upward from base cup to rim so side views show clear depth and cup silhouette!
    pos.push(
      Math.cos(aL) * rRim, topY + 0.004, Math.sin(aL) * rRim,
      Math.cos(aR) * rRim, topY + 0.004, Math.sin(aR) * rRim,
      Math.cos(aL) * rMid, topY + 0.022, Math.sin(aL) * rMid,
      Math.cos(aR) * rMid, topY + 0.022, Math.sin(aR) * rMid,
      Math.cos(a) * rOut, topY + 0.034, Math.sin(a) * rOut,
    );
    meta.push(0.95, 1, 0.95, 1, 1.0, 1, 1.0, 1, 1.0, 1);
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2, b + 2, b + 3, b + 4);
  }

  // Raised 3D yellow center dome sitting inside the cup!
  const apexIdx = pos.length / 3;
  pos.push(0, topY + 0.036, 0);
  meta.push(1.0, 2);
  const rimStart = pos.length / 3;
  for (let p = 0; p < 6; p++) {
    const a = (p / 6) * Math.PI * 2;
    pos.push(Math.cos(a) * 0.017, topY + 0.018, Math.sin(a) * 0.017);
    meta.push(1.0, 2);
  }
  for (let p = 0; p < 6; p++) {
    idx.push(apexIdx, rimStart + p, rimStart + ((p + 1) % 6));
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
  const seedCount = phone ? 120 : ultra ? 1200 : 720;
  const flowerCount = phone ? 90 : ultra ? 780 : 480;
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
      // Never draw a seed head within 1.5 m of the camera covering blades!
      const nearHide = isFlower ? float(1.0) : smoothstep(float(1.45), float(2.15), dist);
      const farFade = float(1.0).sub(smoothstep(float(28.0), float(56.0), dist));
      const hUse = h.mul(mix(float(0.0), float(1.0), farFade)).mul(nearHide);

      const lp = (TSL.positionLocal as N).toVar();
      // Scale blossom head cleanly while keeping stalk slender.
      const scaleXZ = nearHide.mul(mix(float(0.88), float(1.20), cSeed));
      let sx: N = lp.x.mul(scaleXZ);
      let sy: N = lp.y.mul(hUse);
      let sz: N = lp.z.mul(scaleXZ);

      // Per-flower random head tilt so cups face different directions instead of straight up!
      if (isFlower) {
        const isHead = smoothstep(float(0.82), float(0.92), t);
        const tiltAng = mix(float(0.20), float(0.68), sin(phase.mul(1.7)).mul(0.5).add(0.5)).mul(isHead);
        const dy = sy.sub(hUse.mul(0.90));
        const ct = cos(tiltAng), st = sin(tiltAng);
        const rx = sx.mul(ct).sub(dy.mul(st));
        const ry = sx.mul(st).add(dy.mul(ct));
        sx = mix(sx, rx, isHead);
        sy = mix(sy, hUse.mul(0.90).add(ry), isHead);
      }

      const cy = cos(yaw), syaw = sin(yaw);
      const lx = sx.mul(cy).add(sz.mul(syaw));
      const lz = sz.mul(cy).sub(sx.mul(syaw));

      // Gentle wind matching meadowField + lean curvature along t^2
      const windDir = vec2(0.86, 0.51);
      const along = dot(root.xz, windDir);
      const bend = t.mul(t);
      const leanAmt = lean.mul(0.22).mul(bend).mul(nearHide);
      const windAt = (time: N): N => sin(along.mul(0.22).sub(time.mul(2.35)).add(phase)).mul(0.5).add(0.5).mul(0.18).add(0.025).mul(uWind).mul(bend).mul(nearHide);
      const windAmt = windAt(uTime).toVar();

      // Car tire press trail
      const tUv = root.xz.add(TRAIL_HALF).div(TRAIL_HALF * 2);
      const inside = clamp(min(min(tUv.x, tUv.y), min(tUv.x.oneMinus(), tUv.y.oneMinus())).mul(24), 0, 1);
      const tr = texture(trail.texture, clamp(tUv, 0.002, 0.998)).level(0);
      const press = tr.r.mul(inside).toVar();
      const pushDir = tr.gb.mul(2).sub(1);

      const dirXZ = vec2(syaw, cy);
      const wX = root.x.add(lx).add(dirXZ.x.mul(leanAmt).add(windDir.x.mul(windAmt)).mul(float(1).sub(press))).add(pushDir.x.mul(press.mul(0.32).mul(t)));
      const wZ = root.z.add(lz).add(dirXZ.y.mul(leanAmt).add(windDir.y.mul(windAmt)).mul(float(1).sub(press))).add(pushDir.y.mul(press.mul(0.32).mul(t)));
      const wY = root.y.add(sy.mul(mix(float(1.0), float(0.12), press)));

      // Calmer organic colors (linear RGB)
      const stemCol = vec3(0.028, 0.072, 0.016);
      const wheatCol = mix(vec3(0.21, 0.17, 0.068), vec3(0.34, 0.27, 0.105), cSeed);
      // 3 calm meadow wildflower species: cream daisy, soft buttercup yellow, muted lavender-blue; ALL have warm yellow dome center!
      const daisyCol = vec3(0.76, 0.74, 0.65);
      const butterCol = vec3(0.72, 0.56, 0.09);
      const lavCol = vec3(0.42, 0.39, 0.70);
      const petalCol = select(cSeed.lessThan(0.50), daisyCol, select(cSeed.lessThan(0.78), butterCol, lavCol));
      const centerCol = vec3(0.68, 0.44, 0.045);

      const baseCol = isFlower
        ? select(part.lessThan(0.5), stemCol, select(part.lessThan(1.5), petalCol, centerCol))
        : select(part.lessThan(0.5), mix(stemCol, vec3(0.09, 0.12, 0.036), t), wheatCol);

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
      const trans = back.mul(select(vPart.greaterThan(0.5), float(0.62), float(0.22))).mul(float(1).sub(vPress.mul(0.8)));
      const direct = uSunColor.mul(mix(0.45, 1.00, vT)).mul(0.86);
      const ambient = uSkyColor.mul(mix(0.42, 0.94, vT)).add(vec3(0.022, 0.036, 0.016));
      let lit: N = vCol.mul(direct.add(ambient)).add(uSunColor.mul(vCol).mul(trans.mul(0.58)));
      const fogT = smoothstep(42, 180, vDist).mul(0.24);
      lit = mix(lit, mix(vec3(0.09, 0.15, 0.08), uSkyColor.mul(0.36), 0.30), fogT);
      return lit;
    })();

    return mat;
  };

  // Scatter seed heads in natural drifting bands (plus 5 curated drifts visible ahead/beside car).
  const seedGeo = createSeedHeadGeometry();
  const sPose = new Float32Array(seedCount * 4);
  const sStyle = new Float32Array(seedCount * 4);
  const seedClusters: [number, number][] = [];
  if (anchor) {
    const placeRel = (fwd: number, side: number): [number, number] => [
      anchor.x + anchor.fwdX * fwd + anchor.rightX * side,
      anchor.z + anchor.fwdZ * fwd + anchor.rightZ * side,
    ];
    seedClusters.push(placeRel(5.2, -3.4), placeRel(7.5, 3.6), placeRel(12.5, -2.5), placeRel(16.0, 5.2), placeRel(-0.5, 4.4));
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
