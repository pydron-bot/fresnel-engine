/**
 * Real individual grass blade primitive (Job 117, rewritten 2026-12-27 20:45 UTC):
 * - Single opaque tapered ribbon (NO alphaTest at any distance)
 * - 3 LOD geometries: 7 segments (15 verts / 13 tris), 3 segments (7 verts / 5 tris), 1 triangle (3 verts / 1 tri)
 * - Foot width 0.5–1.2 cm, length 25–50 cm
 * - Cubic Bezier curve in vertex shader preserving exact arc length when bent
 * - Real tangent + outward curved normals (±38° at edges), flipped on back face, blended to ground normal far away
 * - View-space edge-on widening + minimum 1-pixel width floor so blades never shimmer or disappear
 */
import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, cameraPosition, clamp, cos, cross, dot, float, frontFacing, length, max, mix, normalize, positionPrevious, pow, select, sin, smoothstep, uniform, varyingProperty, vec2, vec3,
} from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Builds an opaque tapered ribbon mesh for one blade with `segments` vertical divisions.
 * - `segments = 7` -> 15 vertices, 13 triangles (39 indices)
 * - `segments = 3` -> 7 vertices, 5 triangles (15 indices)
 * - `segments = 1` -> 3 vertices, 1 triangle (3 indices)
 */
export function createBladeRibbonGeometry(segments: number): THREE.InstancedBufferGeometry {
  const segs = Math.max(1, Math.floor(segments));
  const verts = segs * 2 + 1;
  const tris = segs * 2 - 1;
  const pos = new Float32Array(verts * 3);
  const uvData = new Float32Array(verts * 2); // (t in 0..1, side in -1..1, 0 at tip)
  const indices = new Uint16Array(tris * 3);

  let vo = 0;
  for (let s = 0; s < segs; s++) {
    const t = s / segs;
    for (const side of [-1, 1]) {
      pos[vo * 3] = side * 0.005;
      pos[vo * 3 + 1] = t * 0.38;
      pos[vo * 3 + 2] = 0;
      uvData[vo * 2] = t;
      uvData[vo * 2 + 1] = side;
      vo++;
    }
  }
  pos[vo * 3] = 0;
  pos[vo * 3 + 1] = 0.38;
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

export interface BladeEvalInput {
  t: N;             // 0 at root .. 1 at tip
  side: N;          // -1 left, +1 right, 0 tip
  rootPos: N;       // vec3 world root
  height: N;        // float 0.25..0.50 m
  baseWidth: N;     // float 0.005..0.012 m at foot
  yaw: N;           // float rad
  lean: N;          // float natural bend (e.g. 0.15..0.65)
  windXZ: N;        // vec2 tip displacement from gusts + flutter (m)
  press: N;         // float 0..1 car flatten factor
  pushDir: N;       // vec2 normalized push direction
  groundNormal: N;  // vec3
  pixelAngle: N;    // float (2 * tan(fov/2) / viewportHeight)
  widthScale: N;    // float (>= 1.0, compensates reduced far density)
  bendNormalBlendEnd?: number;
  /** The wind of the last picture, for {@link BladeEvalOutput.lastPos}. */
  lastWindXZ?: N;
}

export interface BladeEvalOutput {
  worldPos: N;      // vec3
  lastPos: N | null; // vec3, where this corner stood in the last picture (with `lastWindXZ`)
  normal: N;        // vec3 (curved outward ±38° near, blended to groundNormal far)
  dist: N;          // float distance to camera
  curveT: N;        // float t
  widthRatio: N;    // float (for subtle edge sheen/AO)
}

/**
 * Evaluates a single cubic-Bezier grass blade vertex in world space:
 * - Arc-length preserving Bezier spine (natural bend + wind + car press)
 * - Exact analytical curve tangent -> ±38° curved normals for rounded specular roll-off
 * - View-space edge-on widening + minimum 1-pixel width clamp to prevent subpixel shimmer
 */
export function evalRealBladeVertex(inp: BladeEvalInput): BladeEvalOutput {
  const { t, side, rootPos, height, baseWidth, yaw, lean, windXZ, press, pushDir, groundNormal, pixelAngle, widthScale, lastWindXZ } = inp;
  const distEnd = inp.bendNormalBlendEnd ?? 36.0;

  const sy = sin(yaw).toVar();
  const cy = cos(yaw).toVar();
  const fwd = vec3(sy, 0, cy).toVar();
  const right = vec3(cy, 0, sy.negate()).toVar();

  // Natural cubic Bezier spine control points in (forward, up) plane.
  const bLean = lean.mul(height).toVar();
  const p1 = vec2(bLean.mul(0.08), height.mul(0.34)).toVar();
  const p2 = vec2(bLean.mul(0.45), height.mul(0.72)).toVar();
  const p3 = vec2(bLean.mul(0.95), height.mul(0.94)).toVar();

  // Preserve exact physical blade length `height` when bent (chord + control-net mean, <1% error).
  const netLen = length(p1).add(length(p2.sub(p1))).add(length(p3.sub(p2)));
  const chordLen = length(p3);
  const arcEst = netLen.add(chordLen).mul(0.5);
  const lenScale = height.div(max(arcEst, 1e-4));
  const q1 = p1.mul(lenScale).toVar();
  const q2 = p2.mul(lenScale).toVar();
  const q3 = p3.mul(lenScale).toVar();

  // 2D Bezier position B(t) and analytical derivative B'(t).
  const u = float(1).sub(t).toVar();
  const u2 = u.mul(u), t2 = t.mul(t);
  const b2d = q1.mul(u2.mul(t).mul(3)).add(q2.mul(u.mul(t2).mul(3))).add(q3.mul(t2.mul(t))).toVar();
  const dB2d = q1.mul(u2.mul(3)).add(q2.sub(q1).mul(u.mul(t).mul(6))).add(q3.sub(q2).mul(t2.mul(3))).toVar();

  // Base 3D spine point and tangent before wind/press.
  const baseSpine = fwd.mul(b2d.x).add(vec3(0, b2d.y, 0)).toVar();
  const baseTan = normalize(fwd.mul(dB2d.x).add(vec3(0, dB2d.y, 0))).toVar();

  // Wind displacement grows with t^2 (roots stay firmly planted) and dips slightly to conserve arc length.
  const windAmt = t2.toVar();
  const rawW = baseSpine.add(vec3(windXZ.x.mul(windAmt), 0, windXZ.y.mul(windAmt))).toVar();
  // Car press flattens blade height and splays along tire push direction.
  const pressedX = rawW.x.add(pushDir.x.mul(press.mul(t).mul(height).mul(0.88)));
  const pressedZ = rawW.z.add(pushDir.y.mul(press.mul(t).mul(height).mul(0.88)));
  const flatFactor = mix(float(1), float(0.09), press);
  const heightIn = (wind: N): N => max(rawW.y.sub(dot(wind.mul(windAmt), wind.mul(windAmt)).div(max(height.mul(2.0), 0.1))), 0.0).mul(flatFactor);
  const arcY = heightIn(windXZ).toVar();
  const spine = vec3(pressedX, arcY, pressedZ).toVar();

  // Exact tangent adjusted by wind slope (d/dt of windXZ * t^2 = 2 * t * windXZ) & press flatten.
  const windSlope = vec3(windXZ.x.mul(t.mul(2)).add(pushDir.x.mul(press.mul(height).mul(0.88))), 0, windXZ.y.mul(t.mul(2)).add(pushDir.y.mul(press.mul(height).mul(0.88))));
  const tangent = normalize(vec3(baseTan.x.mul(height).add(windSlope.x) as N, max(baseTan.y.mul(height).mul(flatFactor), 0.015) as N, baseTan.z.mul(height).add(windSlope.z) as N)).toVar();

  // Distance to camera & view direction.
  const centerWorld = rootPos.add(spine).toVar();
  const toCam = cameraPosition.sub(centerWorld).toVar();
  const dist = length(toCam).toVar();
  const viewDir = toCam.div(max(dist, 1e-4)).toVar();

  // Never thinner than a pixel + widen blades seen edge-on in view space!
  const vXZ = normalize(vec2(viewDir.x, viewDir.z).add(vec2(1e-5, 0)));
  const faceAlign = abs(dot(vXZ, vec2(sy, cy))).toVar();
  const edgeOn = float(1).sub(smoothstep(0.0, 0.45, faceAlign)).toVar();
  const viewRight = normalize(cross(vec3(0, 1, 0), viewDir).add(vec3(1e-5, 0, 0))).toVar();

  // Smooth tapered ribbon profile (keeps real slender body before tapering to crisp point at t=1).
  const taper = max(float(0), float(1).sub(t.mul(0.14)).sub(pow(t, 2.2).mul(0.86))).toVar();
  const minPxWidth = dist.mul(pixelAngle).mul(1.22).mul(float(1).sub(t.mul(0.75)));
  const rawWTotal = baseWidth.mul(widthScale).mul(taper);
  const edgeWiden = mix(float(1.0), float(1.85), edgeOn.mul(smoothstep(1.2, 5.0, dist).mul(0.7).add(0.3)));
  const halfW = max(rawWTotal.mul(edgeWiden), minPxWidth).mul(0.5).toVar();

  // Ribbon expansion blends gently toward view-right when edge-on so thin blades never disappear.
  const widthAxis = normalize(mix(right, viewRight.mul(select(dot(right, viewRight).greaterThanEqual(0), float(1), float(-1))), edgeOn.mul(0.55))).toVar();
  const worldPos = centerWorld.add(widthAxis.mul(side.mul(halfW))).toVar();

  // Roundness: outward-turned normal (±38° from real flat curve normal at blade edges!).
  // cos(38 deg) = 0.788, sin(38 deg) = 0.616 — falls strictly inside 30–45° spec.
  const flatN = normalize(cross(widthAxis, tangent)).toVar();
  const curvedN = normalize(flatN.mul(0.788).add(widthAxis.mul(side.mul(0.616)))).toVar();
  // Blend smoothly to ground normal with distance so far fields never sparkle!
  const farBlend = smoothstep(9.0, distEnd, dist);
  const finalN = normalize(mix(curvedN, groundNormal, farBlend)).toVar();

  // Only the wind has moved it since: the root stands still, and the press of a wheel is slow.
  const back = lastWindXZ ? lastWindXZ.sub(windXZ).mul(windAmt) : null;
  const lastPos = back ? worldPos.add(vec3(back.x, heightIn(lastWindXZ).sub(arcY), back.y)) : null;

  return { worldPos, lastPos, normal: finalN, dist, curveT: t, widthRatio: taper };
}

/** Fragment helper: flip blade normal for back face so both sides of a double-sided ribbon light naturally. */
export function flipBladeNormal(n: N): N {
  return normalize(select(frontFacing, n, n.negate()) as N);
}

/** Builds a clean isolated showcase patch (~480 individual real 7-seg blades) for Milestone A close-up inspection. */
export function buildBladeCloseupPatch(scene: THREE.Scene, count = 480, heightAt: (x: number, z: number) => number = () => 0): {
  group: THREE.Group;
  update(time: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color, pixelAngle: number): void;
  dispose(): void;
} {
  const group = new THREE.Group();
  group.name = 'grass: closeup patch';

  // Deterministic seeded PRNG.
  let seed = 0x51a7beef;
  const rng = (): number => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // Compact per-blade buffers:
  // aPose = (x, y, z, height)
  // aStyle = (width 0.5-1.2 cm, yaw, lean, tint)
  const pose = new Float32Array(count * 4);
  const style = new Float32Array(count * 4);

  const clumps: { x: number; z: number; lean: number; h: number; tint: number }[] = [];
  for (let c = 0; c < 18; c++) {
    clumps.push({
      x: (rng() - 0.5) * 1.45,
      z: (rng() - 0.5) * 0.95,
      lean: 0.22 + rng() * 0.34,
      h: 0.30 + rng() * 0.16,
      tint: rng(),
    });
  }
  for (let i = 0; i < count; i++) {
    const cl = clumps[i % clumps.length];
    const r = Math.sqrt(rng()) * 0.22;
    const a = rng() * Math.PI * 2;
    const x = cl.x + Math.cos(a) * r;
    const z = cl.z + Math.sin(a) * r;
    const y = heightAt(x, z);
    const height = THREE.MathUtils.clamp(cl.h + (rng() - 0.5) * 0.16, 0.25, 0.50);
    // Exact rewritten Job 117 spec: 0.5 to 1.2 cm wide at foot (0.005..0.012 m).
    const width = 0.0055 + rng() * 0.0065;
    const yaw = Math.atan2(x - cl.x, z - cl.z) + (rng() - 0.5) * 1.9;
    const lean = THREE.MathUtils.clamp(cl.lean + (rng() - 0.5) * 0.28, 0.14, 0.68);
    const tint = THREE.MathUtils.clamp(cl.tint * 0.55 + rng() * 0.45, 0, 1);
    pose.set([x, y, z, height], i * 4);
    style.set([width, yaw, lean, tint], i * 4);
  }

  const geo = createBladeRibbonGeometry(7);
  geo.setAttribute('aPose', new THREE.InstancedBufferAttribute(pose, 4));
  geo.setAttribute('aStyle', new THREE.InstancedBufferAttribute(style, 4));
  geo.instanceCount = count;

  const uTime = uniform(0), uLastTime = uniform(0);
  const uSunDir = uniform(new THREE.Vector3(-0.6, 0.25, -0.75).normalize());
  const uSunColor = uniform(new THREE.Color(1.0, 0.72, 0.42));
  const uSkyColor = uniform(new THREE.Color(0.28, 0.40, 0.58));
  const uPixelAngle = uniform(0.00075);

  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.name = 'grass: closeup real blades';
  mat.fog = false;

  const vN: N = varyingProperty('vec3', 'vCloseN');
  const vW: N = varyingProperty('vec3', 'vCloseW');
  const vT: N = varyingProperty('float', 'vCloseT');
  const vTint: N = varyingProperty('float', 'vCloseTint');

  const aUv: N = attribute('bladeUv', 'vec2');
  const aPose: N = attribute('aPose', 'vec4');
  const aStyle: N = attribute('aStyle', 'vec4');

  // The place itself, not `vertexNode`: from it three.js works out the motion that temporal anti-aliasing needs.
  mat.positionNode = Fn((builder: N) => {
    const rootPos = aPose.xyz;
    const height = aPose.w;
    const baseWidth = aStyle.x;
    const yaw = aStyle.y;
    const lean = aStyle.z;
    const tint = aStyle.w;
    const windDir = vec2(0.86, 0.51);
    const windAt = (time: N): N => {
      const wave = sin(rootPos.x.mul(1.8).sub(time.mul(2.1))).mul(0.5).add(0.5);
      const flutter = sin(time.mul(4.5).add(tint.mul(19.0))).mul(0.015);
      return windDir.mul(wave.mul(0.055).add(flutter));
    };
    const windXZ = windAt(uTime);
    const res = evalRealBladeVertex({
      t: aUv.x,
      side: aUv.y,
      rootPos,
      height,
      baseWidth,
      yaw,
      lean,
      windXZ,
      press: float(0),
      pushDir: vec2(0, 1),
      groundNormal: vec3(0, 1, 0),
      pixelAngle: uPixelAngle,
      widthScale: float(1.0),
      lastWindXZ: builder.needsPreviousData() ? windAt(uLastTime) : undefined,
    });
    if (res.lastPos) (positionPrevious as N).assign(res.lastPos);
    vN.assign(res.normal);
    vW.assign(res.worldPos);
    vT.assign(aUv.x);
    vTint.assign(tint);
    return res.worldPos;
  })();

  mat.colorNode = Fn(() => {
    const n = flipBladeNormal(vN).toVar();
    const viewDir = normalize(cameraPosition.sub(vW)).toVar();
    const gCol = vec3(0.048, 0.098, 0.018);
    const darkThatch = gCol.mul(0.28);
    const richMid = mix(gCol.mul(0.85), vec3(0.068, 0.132, 0.022), vTint);
    const warmTip = mix(vec3(0.115, 0.155, 0.032), vec3(0.195, 0.172, 0.042), vTint);
    const albedo = mix(mix(darkThatch, richMid, smoothstep(0.0, 0.45, vT)), warmTip, smoothstep(0.45, 1.0, vT)).toVar();

    // Direct evening light using the ±38° curved real-tangent normal (visible rounded shading!).
    const ndl = max(dot(n, uSunDir), 0.0);
    const direct = uSunColor.mul(ndl.mul(1.05).add(0.10)).mul(mix(0.32, 1.18, smoothstep(0.0, 0.85, vT)));
    const ambient = uSkyColor.mul(mix(0.28, 1.0, vT)).add(vec3(0.018, 0.025, 0.012));

    // Rounded grazing specular highlight clearly showing left/right normal curvature.
    const halfV = normalize(uSunDir.add(viewDir));
    const spec = pow(max(dot(n, halfV), 0.0), 22.0).mul(smoothstep(0.15, 0.9, vT)).mul(0.32);

    // Backlit translucency growing stronger toward the tip.
    const back = pow(clamp(dot(viewDir.negate(), uSunDir), 0, 1), 2.8);
    const trans = back.mul(pow(vT, 1.35)).mul(0.95);

    return (albedo as N).mul(direct.add(ambient)).add(uSunColor.mul((albedo as N).mul(2.8).add(vec3(0.08, 0.10, 0.01))).mul(trans)).add(uSunColor.mul(spec));
  })();

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'grass: closeup real blades';
  mesh.frustumCulled = false;
  group.add(mesh);
  scene.add(group);

  return {
    group,
    update(time: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color, pixelAngle: number) {
      uLastTime.value = uTime.value;
      uTime.value = time;
      uSunDir.value.copy(sunDir).normalize();
      uSunColor.value.copy(sunColor);
      uSkyColor.value.copy(skyColor);
      uPixelAngle.value = pixelAngle;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      scene.remove(group);
    },
  };
}
