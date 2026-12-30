/**
 * Curved opaque tapered grass blade primitive for Curbside (ported from Job 117–120):
 * - ZERO alphaTest at any distance
 * - 7-seg near (15 verts / 13 tris), 3-seg mid (7 verts / 5 tris), 1-tri far tuft
 * - Arc-length preserving cubic Bezier spine with wind bend, tire/foot press & splay, and snow flattening
 * - ±38° outward curved normals from real curve tangent, flipped on back face, blended to ground normal far away
 * - View-space edge-on widening + 1-pixel width floor to eliminate subpixel shimmer
 */
import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, clamp, cos, cross, dot, float, frontFacing, length, max, mix, normalize, pow, select, sin, smoothstep, vec2, vec3,
} from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export function createBladeRibbonGeometry(segments: number): THREE.InstancedBufferGeometry {
  const segs = Math.max(1, Math.floor(segments));
  const verts = segs * 2 + 1;
  const tris = segs * 2 - 1;
  const pos = new Float32Array(verts * 3);
  const uvData = new Float32Array(verts * 2);
  const indices = new Uint16Array(tris * 3);

  let vo = 0;
  for (let s = 0; s < segs; s++) {
    const t = s / segs;
    for (const side of [-1, 1]) {
      pos[vo * 3] = side * 0.005;
      pos[vo * 3 + 1] = t * 0.32;
      pos[vo * 3 + 2] = 0;
      uvData[vo * 2] = t;
      uvData[vo * 2 + 1] = side;
      vo++;
    }
  }
  pos[vo * 3] = 0;
  pos[vo * 3 + 1] = 0.32;
  pos[vo * 3 + 2] = 0;
  uvData[vo * 2] = 1;
  uvData[vo * 2 + 1] = 0;

  let io = 0;
  for (let s = 0; s < segs - 1; s++) {
    const a = s * 2;
    indices[io++] = a;
    indices[io++] = a + 1;
    indices[io++] = a + 2;
    indices[io++] = a + 1;
    indices[io++] = a + 3;
    indices[io++] = a + 2;
  }
  const tipBase = (segs - 1) * 2;
  indices[io++] = tipBase;
  indices[io++] = tipBase + 1;
  indices[io++] = tipBase + 2;

  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('bladeUv', new THREE.BufferAttribute(uvData, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

/** Opaque multi-blade tuft of `bladeCount` single tapered triangles radiating around origin. Zero alphaTest. */
export function createOpaqueTuftGeometry(bladeCount: number, spread: number, seed: number): THREE.InstancedBufferGeometry {
  let s = seed >>> 0;
  const rng = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const verts = bladeCount * 3;
  const pos = new Float32Array(verts * 3);
  const uv = new Float32Array(verts * 2);
  const meta = new Float32Array(verts * 4);
  const idx = new Uint16Array(verts);
  let vo = 0;
  for (let b = 0; b < bladeCount; b++) {
    const yawOff = (b / bladeCount) * Math.PI * 2 + (rng() - 0.5) * 0.9;
    const rad = Math.sqrt(rng()) * spread;
    const ang = rng() * Math.PI * 2;
    const ox = Math.cos(ang) * rad;
    const oz = Math.sin(ang) * rad;
    const hMul = 0.72 + rng() * 0.52;
    const entries: [number, number][] = [[0, -1], [0, 1], [1, 0]];
    for (const [t, side] of entries) {
      pos[vo * 3] = ox + side * 0.01;
      pos[vo * 3 + 1] = t * 0.30;
      pos[vo * 3 + 2] = oz;
      uv[vo * 2] = t;
      uv[vo * 2 + 1] = side;
      meta[vo * 4] = ox;
      meta[vo * 4 + 1] = oz;
      meta[vo * 4 + 2] = yawOff;
      meta[vo * 4 + 3] = hMul;
      idx[vo] = vo;
      vo++;
    }
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('bladeUv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('tuftMeta', new THREE.BufferAttribute(meta, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return geo;
}

export interface BladeEvalInput {
  t: N;
  side: N;
  rootPos: N;
  height: N;
  baseWidth: N;
  yaw: N;
  lean: N;
  windXZ: N;
  press: N;
  pushDir: N;
  groundNormal: N;
  pixelAngle: N;
  widthScale: N;
  bendNormalBlendEnd?: number;
}

export interface BladeEvalOutput {
  worldPos: N;
  normal: N;
  dist: N;
}

export function evalRealBladeVertex(inp: BladeEvalInput): BladeEvalOutput {
  const { t, side, rootPos, height, baseWidth, yaw, lean, windXZ, press, pushDir, groundNormal, pixelAngle, widthScale } = inp;
  const distEnd = inp.bendNormalBlendEnd ?? 32.0;

  const sy = sin(yaw).toVar();
  const cy = cos(yaw).toVar();
  const fwd = vec3(sy, 0, cy).toVar();
  const right = vec3(cy, 0, sy.negate()).toVar();

  const bLean = lean.mul(height).toVar();
  const p1 = vec2(bLean.mul(0.08), height.mul(0.34)).toVar();
  const p2 = vec2(bLean.mul(0.45), height.mul(0.72)).toVar();
  const p3 = vec2(bLean.mul(0.95), height.mul(0.94)).toVar();

  const netLen = length(p1).add(length(p2.sub(p1))).add(length(p3.sub(p2)));
  const chordLen = length(p3);
  const arcEst = netLen.add(chordLen).mul(0.5);
  const lenScale = height.div(max(arcEst, 1e-4));
  const q1 = p1.mul(lenScale).toVar();
  const q2 = p2.mul(lenScale).toVar();
  const q3 = p3.mul(lenScale).toVar();

  const u = float(1).sub(t).toVar();
  const u2 = u.mul(u), t2 = t.mul(t);
  const b2d = q1.mul(u2.mul(t).mul(3)).add(q2.mul(u.mul(t2).mul(3))).add(q3.mul(t2.mul(t))).toVar();
  const dB2d = q1.mul(u2.mul(3)).add(q2.sub(q1).mul(u.mul(t).mul(6))).add(q3.sub(q2).mul(t2.mul(3))).toVar();

  const baseSpine = fwd.mul(b2d.x).add(vec3(0, b2d.y, 0)).toVar();
  const baseTan = normalize(fwd.mul(dB2d.x).add(vec3(0, dB2d.y, 0))).toVar();

  const windAmt = t2.toVar();
  const rawW = baseSpine.add(vec3(windXZ.x.mul(windAmt), 0, windXZ.y.mul(windAmt))).toVar();
  // Tire & foot press flattens blades cleanly onto the ground and splays them outward from track center.
  const pressedX = rawW.x.add(pushDir.x.mul(press.mul(t).mul(height).mul(0.88)));
  const pressedZ = rawW.z.add(pushDir.y.mul(press.mul(t).mul(height).mul(0.88)));
  const flatFactor = mix(float(1), float(0.11), press);
  const windHoriz2 = dot(windXZ.mul(windAmt), windXZ.mul(windAmt));
  const arcY = max(rawW.y.sub(windHoriz2.div(max(height.mul(2.0), 0.1))), 0.0).mul(flatFactor);
  const spine = vec3(pressedX, arcY, pressedZ).toVar();

  const windSlope = vec3(
    windXZ.x.mul(t.mul(2)).add(pushDir.x.mul(press.mul(height).mul(0.88))),
    0,
    windXZ.y.mul(t.mul(2)).add(pushDir.y.mul(press.mul(height).mul(0.88))),
  );
  const tangent = normalize(vec3(
    (baseTan as N).x.mul(height).add(windSlope.x),
    max((baseTan as N).y.mul(height).mul(flatFactor), 0.015),
    (baseTan as N).z.mul(height).add(windSlope.z),
  )).toVar();

  const centerWorld = rootPos.add(spine).toVar();
  const toCam = cameraPosition.sub(centerWorld).toVar();
  const dist = length(toCam).toVar();
  const viewDir = toCam.div(max(dist, 1e-4)).toVar();

  const vXZ = normalize(vec2(viewDir.x, viewDir.z).add(vec2(1e-5, 0)));
  const faceAlign = abs(dot(vXZ, vec2(sy, cy))).toVar();
  const edgeOn = float(1).sub(smoothstep(0.0, 0.45, faceAlign)).toVar();
  const viewRight = normalize(cross(vec3(0, 1, 0), viewDir).add(vec3(1e-5, 0, 0))).toVar();

  const taper = max(float(0), float(1).sub(t.mul(0.14)).sub(pow(t, 2.2).mul(0.86))).toVar();
  const minPxWidth = dist.mul(pixelAngle).mul(1.18).mul(float(1).sub(t.mul(0.75)));
  const rawWTotal = baseWidth.mul(widthScale).mul(taper);
  const edgeWiden = mix(float(1.0), float(1.85), edgeOn.mul(smoothstep(1.2, 5.0, dist).mul(0.7).add(0.3)));
  const halfW = max(rawWTotal.mul(edgeWiden), minPxWidth).mul(0.5).toVar();

  const widthAxis = normalize(mix(right, viewRight.mul(select(dot(right, viewRight).greaterThanEqual(0), float(1), float(-1))), edgeOn.mul(0.55))).toVar();
  const worldPos = centerWorld.add(widthAxis.mul(side.mul(halfW))).toVar();

  const flatN = normalize(cross(widthAxis, tangent)).toVar();
  const curvedN = normalize(flatN.mul(0.788).add(widthAxis.mul(side.mul(0.616)))).toVar();
  const farBlend = smoothstep(9.0, distEnd, dist);
  const finalN = normalize(mix(curvedN, groundNormal, farBlend)).toVar();

  return { worldPos, normal: finalN, dist };
}

export function flipBladeNormal(n: N): N {
  const vn = vec3(n);
  return normalize(select(frontFacing, vn, vn.negate()));
}
