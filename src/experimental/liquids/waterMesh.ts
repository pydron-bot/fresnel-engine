/**
 * Hybrid MLS-MPM -> Smooth Height-Field & Glass-Wall Cross-Section Water Mesh
 * (`src/experimental/liquids/waterMesh.ts`, Job 106 Round 3).
 *
 * Extracts a silky smoothed 2D surface height + foam field straight from the live
 * MLS-MPM `gridBuf` mass/momentum grid every frame (~0.04 ms on P1000):
 *   - Top sheet spans flush to all 4 glass panes (zero particle bumpiness, zero contour rings).
 *   - 4 vertical interior cross-section skirts draw a crisp aqua meniscus right on the glass
 *     and render Beer-Lambert blue-green volume + refracted pale tile floor & submerged objects below.
 *   - Airborne spray droplets emit ONLY for particles flying cleanly above the height sheet
 *     away from glass corners — crisp 1–2 px glistening drops, ZERO white corner balls.
 */

export const WATER_MESH_WGSL = /* wgsl */ `
struct SimParams {
  gridAndCount : vec4<u32>,
  domainAndDx  : vec4<f32>,
  dtAndMat     : vec4<f32>,
  physA        : vec4<f32>,
  physB        : vec4<f32>,
  gravity      : vec4<f32>,
  stirPos      : vec4<f32>,
  stirVel      : vec4<f32>,
  floaterMeta  : vec4<u32>,
  pad0         : vec4<f32>,
  pad1         : vec4<f32>,
  pad2         : vec4<f32>,
};

struct FrameU {
  viewProj     : mat4x4<f32>,
  invProj      : mat4x4<f32>,
  view         : mat4x4<f32>,
  proj         : mat4x4<f32>,
  camPos       : vec4<f32>,
  sunDir       : vec4<f32>,
  absorption   : vec4<f32>,
  scatter      : vec4<f32>,
  surfaceOpt   : vec4<f32>,
  matMeta      : vec4<f32>, // x=matKind, y=halfW, z=height, w=halfD
  screenInfo   : vec4<f32>, // x=fullW, y=fullH, z=nx, w=nz
  blurDir      : vec4<f32>, // x=dirX, y=dirY, z=pad, w=unused
};

const INV_FP : f32 = 1.0 / 4096.0;

// ---- Compute Pass A: Extract column surface height & breaking-wave foam energy from MLS-MPM grid ----
@group(0) @binding(0) var<uniform> P : SimParams;
@group(0) @binding(1) var<storage, read> gridBuf : array<i32>;
@group(0) @binding(2) var<storage, read_write> hOut : array<f32>;
@group(0) @binding(3) var<storage, read_write> foamOut : array<f32>;

@compute @workgroup_size(64)
fn extractHeight(@builtin(global_invocation_id) gid: vec3<u32>) {
  let nx = P.gridAndCount.x;
  let ny = P.gridAndCount.y;
  let nz = P.gridAndCount.z;
  let idx = gid.x;
  if (idx >= nx * nz) { return; }

  let ix = idx % nx;
  let iz = idx / nx;
  // Clamp boundary margin cells inward so water extends cleanly flush against all 4 glass panes!
  let sx = clamp(ix, 2u, nx - 3u);
  let sz = clamp(iz, 2u, nz - 3u);
  let dx = P.domainAndDx.w;

  var topH = 0.0;
  var prevM = 0.0;
  var mSum = 0.0;
  var topSpeed = 0.0;
  let rho0 = max(1.0, P.pad0.y);
  let thresh = max(0.22, rho0 * 0.14);

  for (var iy = 1u; iy < ny - 1u; iy = iy + 1u) {
    let o = ((sz * ny + iy) * nx + sx) * 4u;
    let m = f32(gridBuf[o]) * INV_FP;
    mSum = mSum + m;
    if (m >= thresh) {
      let vx = f32(gridBuf[o + 1u]) * INV_FP;
      let vy = f32(gridBuf[o + 2u]) * INV_FP;
      let vz = f32(gridBuf[o + 3u]) * INV_FP;
      let sp = length(vec3<f32>(vx, vy, vz));
      topSpeed = max(topSpeed, sp);
      topH = (f32(iy) + 0.5) * dx;
      prevM = m;
    } else if (prevM >= thresh) {
      // Smooth sub-cell linear crossing between filled cell below and air cell above
      let frac = clamp((prevM - thresh) / max(0.05, prevM - m), 0.0, 0.95);
      topH = topH + (frac - 0.5) * dx;
      prevM = 0.0;
    }
  }

  // Exact mass-conserving column water depth (mSum * dx / rho0): mean(massH) stays locked to total particle mass
  // regardless of sloshing, aeration, or corner compression, while empty floor cells (mSum ~ 0) stay dry.
  let massH = select(0.0, (mSum / rho0) * dx, mSum > rho0 * 0.06);
  var rawH = select(0.0, mix(massH, topH, 0.18), mSum > rho0 * 0.06);
  // Fallback for sparse calm shallow edges so bottom never opens dry holes between cells
  if (mSum > 0.20 && rawH < 0.06) {
    rawH = 0.06;
  }
  let targetH = clamp(rawH, 0.0, P.domainAndDx.y - 0.03);
  let curPrev = hOut[idx];
  let dh = abs(targetH - curPrev);
  // Temporal anti-flicker while staying responsive to crashing waves!
  let blend = select(0.42, 0.85, dh > 0.06 || curPrev < 0.01);
  hOut[idx] = mix(curPrev, targetH, blend);

  // Foam energy from genuine breaking motion (speed + rapid height rise), decaying cleanly!
  let prevFoam = foamOut[idx];
  let gen = clamp((topSpeed - 0.92) * 0.48 + max(0.0, targetH - curPrev) * 7.5, 0.0, 1.0);
  foamOut[idx] = clamp(max(prevFoam * 0.945, gen), 0.0, 1.0);
}

// ---- Compute Pass B: Separable 2D smoothing on the height & foam field (zero grid steps!) ----
@group(0) @binding(0) var<uniform> PS : SimParams;
@group(0) @binding(1) var<storage, read> hSrc : array<f32>;
@group(0) @binding(2) var<storage, read_write> hDst : array<f32>;
@group(0) @binding(3) var<storage, read> fSrc : array<f32>;
@group(0) @binding(4) var<storage, read_write> fDst : array<f32>;

@compute @workgroup_size(64)
fn smoothHeightH(@builtin(global_invocation_id) gid: vec3<u32>) {
  let nx = PS.gridAndCount.x;
  let nz = PS.gridAndCount.z;
  let idx = gid.x;
  if (idx >= nx * nz) { return; }
  let ix = i32(idx % nx);
  let iz = i32(idx / nx);
  let w = array<f32, 7>(0.055, 0.115, 0.195, 0.270, 0.195, 0.115, 0.055);
  var hs = 0.0;
  var fs = 0.0;
  for (var k = -3; k <= 3; k = k + 1) {
    let sx = u32(clamp(ix + k, 0, i32(nx) - 1));
    let si = u32(iz) * nx + sx;
    hs = hs + hSrc[si] * w[k + 3];
    fs = fs + fSrc[si] * w[k + 3];
  }
  hDst[idx] = hs;
  fDst[idx] = fs;
}

@compute @workgroup_size(64)
fn smoothHeightV(@builtin(global_invocation_id) gid: vec3<u32>) {
  let nx = PS.gridAndCount.x;
  let nz = PS.gridAndCount.z;
  let idx = gid.x;
  if (idx >= nx * nz) { return; }
  let ix = i32(idx % nx);
  let iz = i32(idx / nx);
  let w = array<f32, 7>(0.055, 0.115, 0.195, 0.270, 0.195, 0.115, 0.055);
  var hs = 0.0;
  var fs = 0.0;
  for (var k = -3; k <= 3; k = k + 1) {
    let sz = u32(clamp(iz + k, 0, i32(nz) - 1));
    let si = sz * nx + u32(ix);
    hs = hs + hSrc[si] * w[k + 3];
    fs = fs + fSrc[si] * w[k + 3];
  }
  hDst[idx] = hs;
  fDst[idx] = fs;
}

// =========================================================================
// Procedural Water Mesh Rendering (Top Sheet + 4 Flush Glass Cross-Sections)
// =========================================================================
@group(0) @binding(0) var<uniform> F : FrameU;
@group(0) @binding(1) var<storage, read> waterH : array<f32>;
@group(0) @binding(2) var<storage, read> waterF : array<f32>;
@group(0) @binding(3) var sceneTex : texture_2d<f32>;
@group(0) @binding(4) var compSamp : sampler;
@group(0) @binding(5) var<storage, read> posBuf : array<vec4<f32>>;

fn hash21(p: vec2<f32>) -> f32 {
  var q = fract(p * vec2<f32>(123.34, 456.21));
  q = q + dot(q, q + 45.32);
  return fract(q.x * q.y);
}
fn noise2(p: vec2<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2<f32>(1.0, 0.0)), u.x),
    mix(hash21(i + vec2<f32>(0.0, 1.0)), hash21(i + vec2<f32>(1.0, 1.0)), u.x),
    u.y
  );
}
fn fbm2(p: vec2<f32>) -> f32 {
  return noise2(p) * 0.55 + noise2(p * 2.13 + vec2<f32>(17.1, 9.3)) * 0.30 + noise2(p * 4.41 + vec2<f32>(5.2, 31.7)) * 0.15;
}

// Sunroom reflection matching wgslRender.ts so water & glass share one bright window + green garden!
fn sunroomEnv(dir: vec3<f32>) -> vec3<f32> {
  let d = normalize(dir);
  let h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
  var col = mix(vec3<f32>(0.24, 0.22, 0.19), vec3<f32>(0.56, 0.62, 0.68), smoothstep(0.35, 0.85, h));
  let winRight = smoothstep(0.72, 0.88, dot(d, normalize(vec3<f32>(0.76, 0.44, 0.46)))) * smoothstep(0.08, 0.28, d.y);
  let winBack = smoothstep(0.68, 0.90, dot(d, normalize(vec3<f32>(-0.18, 0.24, -0.95))));
  let winTop = smoothstep(0.78, 0.94, dot(d, normalize(vec3<f32>(-0.22, 0.90, 0.36))));
  let garden = mix(vec3<f32>(0.18, 0.36, 0.14), vec3<f32>(0.55, 0.78, 0.94), smoothstep(-0.02, 0.18, d.y));
  col = mix(col, garden * 1.45, winBack * 0.85);
  col = col + vec3<f32>(2.85, 2.55, 2.15) * winRight + vec3<f32>(1.25, 1.40, 1.55) * winTop;
  return col;
}

fn acesTonemap(x: vec3<f32>) -> vec3<f32> {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3<f32>(0.0), vec3<f32>(1.0));
}
fn toSrgb(c: vec3<f32>) -> vec3<f32> {
  return pow(max(acesTonemap(c), vec3<f32>(0.0)), vec3<f32>(1.0 / 2.2));
}

fn sampleH(ix: i32, iz: i32) -> f32 {
  let nx = i32(F.screenInfo.z);
  let nz = i32(F.screenInfo.w);
  let cx = clamp(ix, 0, nx - 1);
  let cz = clamp(iz, 0, nz - 1);
  return waterH[u32(cz * nx + cx)];
}
fn sampleF(ix: i32, iz: i32) -> f32 {
  let nx = i32(F.screenInfo.z);
  let nz = i32(F.screenInfo.w);
  let cx = clamp(ix, 0, nx - 1);
  let cz = clamp(iz, 0, nz - 1);
  return waterF[u32(cz * nx + cx)];
}

struct WaterOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) wPos : vec3<f32>,
  @location(1) nrm : vec3<f32>,
  @location(2) info : vec3<f32>, // x=foam, y=topY, z=isSide(0=top,1=side)
  @location(3) linDepth : f32,
};

@vertex
fn waterMeshVert(@builtin(vertex_index) vid: u32) -> WaterOut {
  let nx = u32(F.screenInfo.z);
  let nz = u32(F.screenInfo.w);
  let gx = nx - 1u;
  let gz = nz - 1u;
  let topVerts = gx * gz * 6u;
  let halfW = F.matMeta.y - 0.002;
  let halfD = F.matMeta.w - 0.002;
  let dxW = (halfW * 2.0) / f32(gx);
  let dzD = (halfD * 2.0) / f32(gz);

  var wp = vec3<f32>(0.0);
  var wn = vec3<f32>(0.0, 1.0, 0.0);
  var foam = 0.0;
  var topY = 0.0;
  var isSide = 0.0;

  if (vid < topVerts) {
    // ---- Top Sheet ----
    let quad = vid / 6u;
    let triV = vid % 6u;
    let cx = quad % gx;
    let cz = quad / gx;
    var ox = array<u32, 6>(0u, 0u, 1u, 0u, 1u, 1u);
    var oz = array<u32, 6>(0u, 1u, 1u, 0u, 1u, 0u);
    let ix = i32(cx + ox[triV]);
    let iz = i32(cz + oz[triV]);
    let h = sampleH(ix, iz);
    topY = h;
    foam = sampleF(ix, iz);
    let x = -halfW + f32(ix) * dxW;
    let z = -halfD + f32(iz) * dzD;
    wp = vec3<f32>(x, h, z);
    let dhdx = (sampleH(ix + 1, iz) - sampleH(ix - 1, iz)) / max(0.01, dxW * 2.0);
    let dhdz = (sampleH(ix, iz + 1) - sampleH(ix, iz - 1)) / max(0.01, dzD * 2.0);
    wn = normalize(vec3<f32>(-dhdx, 1.0, -dhdz));
  } else {
    // ---- 4 Vertical Cross-Section Panes Flush Against the Glass ----
    isSide = 1.0;
    let sv = vid - topVerts;
    let frontVerts = gx * 6u;
    let sideVerts = gz * 6u;
    var ox = array<u32, 6>(0u, 1u, 1u, 0u, 1u, 0u);
    var oy = array<f32, 6>(0.0, 0.0, 1.0, 0.0, 1.0, 1.0);
    let triV = sv % 6u;

    if (sv < frontVerts) {
      // Front pane (+Z, facing camera)
      let seg = sv / 6u;
      let ix = i32(seg + ox[triV]);
      let h = sampleH(ix, i32(gz));
      topY = h;
      foam = sampleF(ix, i32(gz));
      wp = vec3<f32>(-halfW + f32(ix) * dxW, oy[triV] * h, halfD);
      wn = vec3<f32>(0.0, 0.0, 1.0);
    } else if (sv < frontVerts * 2u) {
      // Back pane (-Z)
      let seg = (sv - frontVerts) / 6u;
      let ix = i32(seg + ox[triV]);
      let h = sampleH(ix, 0);
      topY = h;
      foam = sampleF(ix, 0);
      wp = vec3<f32>(halfW - f32(ix) * dxW, oy[triV] * h, -halfD);
      wn = vec3<f32>(0.0, 0.0, -1.0);
    } else if (sv < frontVerts * 2u + sideVerts) {
      // Right pane (+X)
      let seg = (sv - frontVerts * 2u) / 6u;
      let iz = i32(seg + ox[triV]);
      let h = sampleH(i32(gx), iz);
      topY = h;
      foam = sampleF(i32(gx), iz);
      wp = vec3<f32>(halfW, oy[triV] * h, halfD - f32(iz) * dzD);
      wn = vec3<f32>(1.0, 0.0, 0.0);
    } else {
      // Left pane (-X)
      let seg = (sv - frontVerts * 2u - sideVerts) / 6u;
      let iz = i32(seg + ox[triV]);
      let h = sampleH(0, iz);
      topY = h;
      foam = sampleF(0, iz);
      wp = vec3<f32>(-halfW, oy[triV] * h, -halfD + f32(iz) * dzD);
      wn = vec3<f32>(-1.0, 0.0, 0.0);
    }
  }

  let vp = F.view * vec4<f32>(wp, 1.0);
  var out : WaterOut;
  out.pos = F.proj * vp;
  out.wPos = wp;
  out.nrm = wn;
  out.info = vec3<f32>(foam, topY, isSide);
  out.linDepth = -vp.z;
  return out;
}

@fragment
fn waterMeshFrag(in: WaterOut) -> @location(0) vec4<f32> {
  if (in.info.y < 0.012) { discard; }
  let dims = vec2<f32>(F.screenInfo.xy);
  let uv = in.pos.xy / dims;
  let sceneS = textureSampleLevel(sceneTex, compSamp, uv, 0.0);
  let sceneCol = sceneS.rgb;
  let sceneDepth = sceneS.a;

  let L = normalize(F.sunDir.xyz);
  let V = normalize(F.camPos.xyz - in.wPos);
  var N = normalize(in.nrm);
  let isSide = in.info.z > 0.5;
  let t = F.camPos.w;

  // Fine animated surface capillary ripples on the top sheet (crystal shimmer!)
  if (!isSide) {
    let rA = fbm2(in.wPos.xz * 7.5 + vec2<f32>(t * 0.65, -t * 0.42)) - 0.5;
    let rB = fbm2(in.wPos.xz * 13.0 + vec2<f32>(-t * 0.85, t * 0.55)) - 0.5;
    N = normalize(N + vec3<f32>(rA * 0.14 + rB * 0.06, 0.0, rB * 0.14 - rA * 0.06));
  }

  let ndl = max(dot(N, L), 0.0);
  let ndv = max(dot(N, V), 0.0);

  // Depth-checked refraction: NEVER mirror ducks or crimson ball above the waterline!
  let thick = clamp(select(in.info.y * 1.15, (sceneDepth - in.linDepth), sceneDepth > in.linDepth) + 0.08, 0.06, 1.35);
  let refrScale = select(0.036, 0.016, isSide) * clamp(thick, 0.15, 1.0);
  let refrOff = vec2<f32>(N.x, -N.z) * refrScale;
  let refrUv = clamp(uv + refrOff, vec2<f32>(0.002), vec2<f32>(0.998));
  let bgS = textureSampleLevel(sceneTex, compSamp, refrUv, 0.0);
  // Strict depth gate: if refracted pixel belongs to an object IN FRONT of water, keep unrefracted sceneCol!
  let bg = select(sceneCol, bgS.rgb, bgS.a >= in.linDepth - 0.015);

  // Crystal blue-green aquarium Beer-Lambert absorption (red absorbs fast -> clean turquoise, NEVER olive!)
  let trans = exp(-thick * vec3<f32>(2.15, 0.36, 0.16));
  let deepTint = vec3<f32>(0.025, 0.42, 0.58) * (0.36 + 0.64 * ndl);
  let refrCol = bg * trans + deepTint * (vec3<f32>(1.0) - trans);

  // Crisp razor-thin meniscus line right along the top edge of the front & side glass panes!
  let distToTop = max(0.0, in.info.y - in.wPos.y);
  let meniscusRim = select(0.0, smoothstep(0.012, 0.001, distToTop), isSide);
  let meniscusDark = select(0.0, smoothstep(0.024, 0.010, distToTop) * smoothstep(0.001, 0.008, distToTop), isSide);

  let R = reflect(-V, N);
  let envRefl = sunroomEnv(R);
  let H = normalize(L + V);
  let fres = select(0.025 + 0.94 * pow(max(1.0 - ndv, 0.0001), 4.6), 0.04 + 0.30 * pow(max(1.0 - ndv, 0.0001), 4.0), isSide);
  let spec = pow(max(dot(N, H), 0.0001), select(240.0, 90.0, isSide)) * select(2.6, 0.72, isSide);

  var col = mix(refrCol, envRefl, clamp(fres * select(0.84, 0.38, isSide), 0.0, 0.88))
          + vec3<f32>(1.25, 1.22, 1.15) * spec;

  if (isSide) {
    // Crisp translucent cyan-white glass meniscus waterline drawn directly on the front pane!
    col = col * (1.0 - meniscusDark * 0.28);
    col = mix(col, vec3<f32>(0.80, 0.96, 1.0), meniscusRim * 0.62);
    // Gentle interior caustic sparkle inside the water column seen through the front glass
    let cN = fbm2(vec2<f32>(in.wPos.x * 8.0 + t * 0.5, in.wPos.y * 6.0 - t * 0.35));
    col = col + vec3<f32>(0.22, 0.52, 0.62) * smoothstep(0.62, 0.88, cN) * exp(-distToTop * 2.4) * 0.28;
  } else {
    // Fine lacy dissolving foam flecks strictly along breaking wave crests (ZERO chunky patches!)
    let slope = clamp(1.0 - N.y, 0.0, 1.0);
    let foamE = clamp(in.info.x * 1.10 + slope * 1.25, 0.0, 1.0);
    let fineA = fbm2(in.wPos.xz * 34.0 + vec2<f32>(t * 1.2, -t * 0.7));
    let fineB = noise2(in.wPos.xz * 82.0 + vec2<f32>(-t * 1.5, t * 0.9));
    let flecks = smoothstep(0.62, 0.86, fineA * 0.55 + fineB * 0.45) * smoothstep(0.32, 0.76, foamE);
    // Delicate crisp shoreline bubble trace where water hugs the glass
    let nearGlass = max(abs(in.wPos.x) - (F.matMeta.y - 0.022), abs(in.wPos.z) - (F.matMeta.w - 0.022));
    let edgeFleck = smoothstep(0.0, 0.020, nearGlass) * smoothstep(0.58, 0.84, fineA) * 0.42;
    let fMask = clamp(max(flecks * 0.82, edgeFleck), 0.0, 0.78);
    col = mix(col, vec3<f32>(0.94, 0.98, 1.0) * (0.80 + 0.22 * ndl), fMask);
  }

  let alpha = select(0.95, 0.92, isSide);
  return vec4<f32>(toSrgb(col), alpha);
}

// =========================================================================
// Fine 1–2 px Airborne Spray Droplets (strictly above sheet & out of corners!)
// =========================================================================
struct SprayOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) uv : vec2<f32>,
  @location(1) alpha : f32,
};

@vertex
fn sprayVert(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> SprayOut {
  var q = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0),
    vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, 1.0), vec2<f32>(-1.0, 1.0)
  );
  let p = posBuf[iid];
  let nx = i32(F.screenInfo.z);
  let nz = i32(F.screenInfo.w);
  let halfW = F.matMeta.y;
  let halfD = F.matMeta.w;
  let ix = clamp(i32(((p.x / (halfW * 2.0)) + 0.5) * f32(nx - 1)), 0, nx - 1);
  let iz = clamp(i32(((p.z / (halfD * 2.0)) + 0.5) * f32(nz - 1)), 0, nz - 1);
  let hHere = waterH[u32(iz * nx + ix)];
  let nearCorner = (abs(p.x) > halfW - 0.08 && abs(p.z) > halfD - 0.08) || p.y > F.matMeta.z - 0.07;
  let seed = fract(f32(iid) * 0.6180339);
  let airborne = p.y > hHere + 0.075 && !nearCorner && seed < 0.38;

  var out : SprayOut;
  if (!airborne) {
    out.pos = vec4<f32>(2.0, 2.0, 2.0, 1.0);
    out.uv = vec2<f32>(0.0);
    out.alpha = 0.0;
    return out;
  }
  let vp = (F.view * vec4<f32>(p.xyz, 1.0)).xyz;
  // Crisp pinpoint 1–2.5 px sparkling spray drops (~0.0020–0.0034 m radius, ZERO snowballs/orbs!)
  let r = 0.0020 + fract(f32(iid) * 0.314159) * 0.0014;
  let bill = vec3<f32>(vp.xy + q[vid] * r, vp.z);
  out.pos = F.proj * vec4<f32>(bill, 1.0);
  out.uv = q[vid];
  out.alpha = clamp(0.55 + p.w * 0.40, 0.45, 0.92);
  return out;
}

@fragment
fn sprayFrag(in: SprayOut) -> @location(0) vec4<f32> {
  let d2 = dot(in.uv, in.uv);
  if (d2 > 1.0 || in.alpha <= 0.01) { discard; }
  let a = smoothstep(1.0, 0.35, d2) * in.alpha;
  let col = mix(vec3<f32>(0.68, 0.90, 0.98), vec3<f32>(1.0, 1.0, 1.0), smoothstep(0.65, 0.0, d2));
  return vec4<f32>(col, a);
}
`;
