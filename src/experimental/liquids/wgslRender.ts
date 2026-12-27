/**
 * Fresnel Engine — Liquids WebGPU Screen-Space Fluid Surface & Warm Studio Shaders
 * (`src/experimental/liquids/wgslRender.ts`).
 *
 * Full pipeline:
 *   1. Scene Opaque + Hardware Depth (`table` with wood grain + live refracted caustics & liquid shadow,
 *      walnut/brass basin plinth, sunroom backdrop gradient, dynamic `ball`/`duck`/`crate`).
 *   2. Top-Down Height/Thickness Map (`256×256` ortho) for real shadow & caustic light patterns below water/honey.
 *   3. Instanced Particle Depth (`r32float`, curved sphere depth tested against `sceneDepth`!).
 *   4. Instanced Additive Thickness + Foam (`rgba16float`, depth tested against `sceneDepth`).
 *   5. Edge-preserving separable bilateral depth filter (erases every ball silhouette cleanly!).
 *   6. Screen-space Surface Composite (Beer-Lambert colour, refraction, Fresnel sky/lamp, foam crests;
 *      subsurface honey glow; cloudy slime scatter; matte powdery snow & granular sand with ZERO mirror).
 *   7. Alpha-blended glass basin walls with clean thin-edge reflections.
 */

export const RENDER_WGSL = /* wgsl */ `
struct FrameU {
  viewProj     : mat4x4<f32>,
  invProj      : mat4x4<f32>,
  view         : mat4x4<f32>,
  proj         : mat4x4<f32>,
  camPos       : vec4<f32>, // xyz=pos, w=time
  sunDir       : vec4<f32>, // xyz=dir (toward sun), w=pRadius
  absorption   : vec4<f32>, // xyz=rgb, w=refract
  scatter      : vec4<f32>, // xyz=rgb, w=glow
  surfaceOpt   : vec4<f32>, // x=f0, y=roughness, z=grain, w=foam
  matMeta      : vec4<f32>, // x=matKind, y=halfW, z=height, w=halfD
  screenInfo   : vec4<f32>, // x=fullW, y=fullH, z=surfW, w=surfH
  blurDir      : vec4<f32>, // x=dx, y=dy, z=radius, w=depthSigma
};

@group(0) @binding(0) var<uniform> F : FrameU;
@group(0) @binding(1) var<storage, read> posBuf : array<vec4<f32>>;
@group(0) @binding(2) var topTex : texture_2d<f32>;
@group(0) @binding(3) var linearSamp : sampler;

// ---- Shared procedural helpers ----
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
fn studioSky(dir: vec3<f32>) -> vec3<f32> {
  let d = normalize(dir);
  let h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
  // Warm bright sunlit plaster room with a wide paned window looking onto blurred green garden & sky!
  let wallLow = vec3<f32>(0.20, 0.18, 0.15);
  let wallMid = vec3<f32>(0.36, 0.33, 0.29);
  let ceilCol = vec3<f32>(0.48, 0.46, 0.42);
  var col = mix(wallLow, wallMid, smoothstep(0.28, 0.56, h));
  col = mix(col, ceilCol, smoothstep(0.68, 0.92, h));

  // Soft baseboard shadow / dado wainscoting line behind table
  let dado = smoothstep(0.02, 0.05, abs(d.y + 0.08));
  col = mix(col * 0.72, col, dado);

  // Floating oak wall shelf on the right with ceramic vase silhouettes (positioned right behind tank!)
  let inShelfX = smoothstep(0.18, 0.20, d.x) * (1.0 - smoothstep(0.58, 0.61, d.x));
  let inShelfY = smoothstep(-0.12, -0.105, d.y) * (1.0 - smoothstep(-0.085, -0.068, d.y));
  let backFace = step(0.0, -d.z);
  col = mix(col, vec3<f32>(0.24, 0.15, 0.08), inShelfX * inShelfY * backFace);
  // Two soft ceramic vessels + tiny potted plant on the oak shelf
  let vaseA = (1.0 - smoothstep(0.026, 0.036, abs(d.x - 0.30))) * smoothstep(-0.072, -0.060, d.y) * (1.0 - smoothstep(0.045, 0.062, d.y));
  let vaseB = (1.0 - smoothstep(0.022, 0.030, abs(d.x - 0.40))) * smoothstep(-0.072, -0.060, d.y) * (1.0 - smoothstep(0.010, 0.026, d.y));
  let plantLeaf = (1.0 - smoothstep(0.038, 0.068, length(vec2<f32>(d.x - 0.50, d.y + 0.005))));
  col = mix(col, vec3<f32>(0.76, 0.72, 0.64), vaseA * backFace * 0.94);
  col = mix(col, vec3<f32>(0.22, 0.46, 0.50), vaseB * backFace * 0.94);
  col = mix(col, vec3<f32>(0.18, 0.38, 0.14), plantLeaf * backFace * 0.92);

  // Large sunlit sunroom window directly behind left-center of the glass tank looking onto blurred garden!
  let wx = (d.x + 0.24) / 0.38;
  let wy = (d.y + 0.02) / 0.26;
  let inWin = (1.0 - smoothstep(0.95, 1.03, abs(wx))) * (1.0 - smoothstep(0.92, 1.02, abs(wy))) * backFace;
  if (inWin > 0.001) {
    let sky = mix(vec3<f32>(0.76, 0.89, 1.0), vec3<f32>(0.34, 0.60, 0.94), smoothstep(-0.1, 0.9, wy));
    let treeA = sin(wx * 5.2 + 0.4) * 0.18 + sin(wx * 11.4 - 1.2) * 0.09;
    let treeB = sin(wx * 3.8 + 2.1) * 0.14;
    let garden = mix(
      vec3<f32>(0.10, 0.28, 0.08),
      vec3<f32>(0.28, 0.54, 0.16),
      smoothstep(-0.95, 0.12, wy) * (0.65 + 0.35 * noise2(vec2<f32>(wx * 6.0, wy * 5.0)))
    );
    let bushMask = 1.0 - smoothstep(-0.08 + treeA, 0.14 + treeA + treeB * 0.5, wy);
    var outView = mix(sky, garden, bushMask);
    // Warm golden sunlight blooming gently through window panes
    let sunBeam = smoothstep(0.65, 0.0, length(vec2<f32>(wx - 0.42, wy - 0.38)));
    outView = outView * 1.15 + vec3<f32>(0.72, 0.66, 0.50) * sunBeam;
    // Soft window mullions & frame
    let mullion = max(
      1.0 - smoothstep(0.025, 0.055, abs(wx)),
      1.0 - smoothstep(0.025, 0.06, abs(wy + 0.02))
    );
    let frame = max(smoothstep(0.88, 0.98, abs(wx)), smoothstep(0.86, 0.96, abs(wy)));
    outView = mix(outView, vec3<f32>(0.72, 0.68, 0.61), clamp(mullion + frame, 0.0, 1.0));
    col = mix(col, outView, inWin);
  }

  // Soft warm key-window reflection for glossy water & glass surfaces
  let winRight = smoothstep(0.80, 0.92, dot(d, normalize(vec3<f32>(0.76, 0.44, 0.46)))) * smoothstep(0.12, 0.30, d.y);
  let winTop = smoothstep(0.82, 0.94, dot(d, normalize(vec3<f32>(-0.22, 0.88, 0.42))));
  col = col + vec3<f32>(2.40, 2.22, 1.88) * winRight + vec3<f32>(0.95, 1.08, 1.24) * winTop;
  return col;
}

// =========================================================================
// 1. Top-Down Liquid Shadow & Caustics Map (256x256, additive height+thick)
// =========================================================================
struct TopOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) uv : vec2<f32>,
  @location(1) height : f32,
};

@vertex
fn topVert(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> TopOut {
  var q = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0),
    vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, 1.0), vec2<f32>(-1.0, 1.0)
  );
  let p = posBuf[iid * u32(max(1.0, F.blurDir.x))].xyz;
  // Widen splat radius so top-down height map forms a smooth sheet (no noisy particle dots -> no crumpled-foil net!)
  let r = F.sunDir.w * 4.4;
  let corner = q[vid] * r;
  // Project slightly along sun XZ so shadows & caustics fall cleanly opposite the sun!
  let sx = p.x - p.y * (F.sunDir.x / max(0.35, F.sunDir.y)) * 0.38 + corner.x;
  let sz = p.z - p.y * (F.sunDir.z / max(0.35, F.sunDir.y)) * 0.38 + corner.y;
  var out : TopOut;
  out.pos = vec4<f32>(sx / F.matMeta.y, -sz / F.matMeta.w, 0.5, 1.0);
  out.uv = q[vid];
  out.height = clamp(p.y / F.matMeta.z, 0.0, 1.0);
  return out;
}

@fragment
fn topFrag(in: TopOut) -> @location(0) vec4<f32> {
  let d2 = dot(in.uv, in.uv);
  if (d2 > 1.0) { discard; }
  let w = exp(-d2 * 2.2) * F.blurDir.x * F.blurDir.z * 0.25;
  // R = thickness density, G = height-weighted mass (for smooth slope-based caustics!)
  return vec4<f32>(w * 0.065, w * in.height * 0.095, w * 0.065 * (1.0 - d2), 1.0);
}

// =========================================================================
// 2. Opaque Studio Scene (Table + Caustics, Basin Frame, Dynamic Floaters)
// =========================================================================
struct OpaqueIn {
  @location(0) pos : vec3<f32>,
  @location(1) nrm : vec3<f32>,
  @location(2) col : vec3<f32>,
  @location(3) uvKind : vec3<f32>, // xy=uv, z=kind (0=table, 1=woodPlinth, 2=floater, 3=backdrop)
};
struct OpaqueOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) wPos : vec3<f32>,
  @location(1) nrm : vec3<f32>,
  @location(2) col : vec3<f32>,
  @location(3) uvKind : vec3<f32>,
  @location(4) linDepth : f32,
};

@vertex
fn opaqueVert(in: OpaqueIn) -> OpaqueOut {
  var out : OpaqueOut;
  let vp = F.view * vec4<f32>(in.pos, 1.0);
  out.pos = F.proj * vp;
  out.wPos = in.pos;
  out.nrm = normalize(in.nrm);
  out.col = in.col;
  out.uvKind = in.uvKind;
  out.linDepth = -vp.z;
  return out;
}

@fragment
fn opaqueFrag(in: OpaqueOut) -> @location(0) vec4<f32> {
  let kind = in.uvKind.z;
  if (kind > 2.5 && kind < 3.5) {
    // Warm sunlit sunroom backdrop with blurred garden window & shelf
    let d = normalize(in.wPos - F.camPos.xyz);
    return vec4<f32>(studioSky(d), 100.0);
  }

  var albedo = in.col;
  let L = normalize(F.sunDir.xyz);
  let V = normalize(F.camPos.xyz - in.wPos);
  let N = normalize(in.nrm);
  let ndl = max(dot(N, L), 0.0);

  if (kind > 3.5) {
    // Pale sunlit limestone aquarium tile slab (bright clean base keeps water crystal aqua, NEVER olive!)
    let gx = abs(fract((in.wPos.x + 1.0) * 2.5) - 0.5);
    let gz = abs(fract((in.wPos.z + 1.0) * 2.5) - 0.5);
    let grout = smoothstep(0.015, 0.04, min(0.5 - gx, 0.5 - gz));
    let stoneN = noise2(in.wPos.xz * 12.0) * 0.55 + noise2(in.wPos.xz * 31.0) * 0.45;
    albedo = mix(vec3<f32>(0.68, 0.67, 0.62), vec3<f32>(0.88, 0.87, 0.82), stoneN * 0.65 + 0.35) * (0.86 + 0.14 * grout);
  } else if (kind < 0.5) {
    // Rich warm oak tabletop surrounding the basin
    let wx = in.wPos.x;
    let wz = in.wPos.z;
    let plank = floor((wz + 2.0) * 4.5);
    let warp = noise2(vec2<f32>(wx * 1.6, wz * 3.2)) * 0.18;
    let ring = sin((wz * 34.0 + warp * 12.0 + plank * 2.3)) * 0.5 + 0.5;
    let grain = noise2(vec2<f32>(wx * 2.5 + plank * 3.1, wz * 28.0)) * 0.50 + ring * 0.35
              + noise2(vec2<f32>(wx * 11.0, wz * 78.0)) * 0.15;
    let seam = smoothstep(0.0, 0.028, abs(fract((wz + 2.0) * 4.5) - 0.5));
    let woodA = vec3<f32>(0.54, 0.36, 0.19);
    let woodB = vec3<f32>(0.34, 0.20, 0.10);
    // Warm sunlit pool fading softly toward table edges (moody dark studio vignette!)
    let pool = smoothstep(2.6, 0.55, length(vec2<f32>(wx - 0.35, wz * 1.15)));
    albedo = mix(woodB, woodA, grain) * (0.64 + 0.36 * seam) * (0.90 + 0.10 * sin(plank * 4.7)) * (0.18 + 0.92 * pool);
  } else if (kind < 1.5) {
    // Dark walnut/brass rim plinth
    let grain = noise2(vec2<f32>(in.wPos.x * 14.0, in.wPos.z * 14.0));
    albedo = albedo * (0.86 + 0.22 * grain);
  }

  // Calm, thin, soft slope-based caustics on the wood UNDER the water (gone in shade, faint when deep, ~0 under honey!)
  var causticAdd = vec3<f32>(0.0);
  var shadowMul = 1.0;
  let insideX = abs(in.wPos.x) < F.matMeta.y + 0.14;
  let insideZ = abs(in.wPos.z) < F.matMeta.w + 0.14;
  let isFloor = kind < 0.5 || kind > 3.5;
  if (isFloor && insideX && insideZ && in.wPos.y < 0.06) {
    let tuv = vec2<f32>(in.wPos.x / (F.matMeta.y * 2.0) + 0.5, in.wPos.z / (F.matMeta.w * 2.0) + 0.5);
    let eps = 0.026;
    let eps2 = 0.052;
    let tc = textureSampleLevel(topTex, linearSamp, clamp(tuv, vec2<f32>(0.02), vec2<f32>(0.98)), 0.0);
    let sXp = textureSampleLevel(topTex, linearSamp, clamp(tuv + vec2<f32>(eps, 0.0), vec2<f32>(0.02), vec2<f32>(0.98)), 0.0).g;
    let sXm = textureSampleLevel(topTex, linearSamp, clamp(tuv - vec2<f32>(eps, 0.0), vec2<f32>(0.02), vec2<f32>(0.98)), 0.0).g;
    let sZp = textureSampleLevel(topTex, linearSamp, clamp(tuv + vec2<f32>(0.0, eps), vec2<f32>(0.02), vec2<f32>(0.98)), 0.0).g;
    let sZm = textureSampleLevel(topTex, linearSamp, clamp(tuv - vec2<f32>(0.0, eps), vec2<f32>(0.02), vec2<f32>(0.98)), 0.0).g;
    // Wide smoothed curvature (eliminates every high-frequency particle blob spike!)
    let wXp = textureSampleLevel(topTex, linearSamp, clamp(tuv + vec2<f32>(eps2, 0.0), vec2<f32>(0.02), vec2<f32>(0.98)), 0.0).g;
    let wXm = textureSampleLevel(topTex, linearSamp, clamp(tuv - vec2<f32>(eps2, 0.0), vec2<f32>(0.02), vec2<f32>(0.98)), 0.0).g;
    let wZp = textureSampleLevel(topTex, linearSamp, clamp(tuv + vec2<f32>(0.0, eps2), vec2<f32>(0.02), vec2<f32>(0.98)), 0.0).g;
    let wZm = textureSampleLevel(topTex, linearSamp, clamp(tuv - vec2<f32>(0.0, eps2), vec2<f32>(0.02), vec2<f32>(0.98)), 0.0).g;
    let avgH = (sXp + sXm + sZp + sZm + wXp + wXm + wZp + wZm) * 0.125;
    let slopeMag = length(vec2<f32>(sXp - sXm, sZp - sZm));
    let softCurv = max(0.0, avgH - tc.g);
    let thick = tc.r;
    let edgeMask = smoothstep(0.04, 0.28, thick) * (1.0 - smoothstep(0.92, 1.0, max(abs(tuv.x * 2.0 - 1.0), abs(tuv.y * 2.0 - 1.0))));
    let depthFade = exp(-thick * 0.72);
    let matK = F.matMeta.x;
    if (matK < 0.5) {
      // Crystal water: thin, soft refracted sunlight filaments from genuine surface slope (almost calm when still!)
      let focus = smoothstep(0.015, 0.18, slopeMag * 1.45 + softCurv * 2.2);
      let lineBreak = smoothstep(0.35, 0.75, noise2(in.wPos.xz * 7.5 + vec2<f32>(sXp * 8.0, sZp * 8.0)));
      causticAdd = vec3<f32>(0.88, 0.96, 1.0) * focus * lineBreak * edgeMask * depthFade * ndl * 0.34;
      shadowMul = 1.0 - clamp(thick * 0.14, 0.0, 0.20);
    } else if (matK < 1.5) {
      // Honey: nearly zero caustic net — warm rich amber shadow pool with faintest golden edge glow!
      let focus = smoothstep(0.06, 0.28, slopeMag * 0.9);
      causticAdd = vec3<f32>(1.05, 0.56, 0.08) * focus * edgeMask * depthFade * ndl * 0.08;
      shadowMul = 1.0 - clamp(thick * 0.36, 0.0, 0.46);
    } else {
      shadowMul = 1.0 - clamp(thick * (select(0.76, 0.52, matK < 2.5)), 0.0, 0.76);
    }
    // Crisp contact shadow beneath walnut plinth & side-lit tank border
    let distEdge = max(abs(in.wPos.x) - F.matMeta.y, abs(in.wPos.z) - F.matMeta.w);
    if (distEdge > -0.02) {
      shadowMul = shadowMul * (0.68 + 0.32 * smoothstep(0.0, 0.16, distEdge));
    }
  }
  // Soft floor contact shadow cast by glass basin along -L onto oak table
  if (kind < 0.5) {
    let shX = in.wPos.x + (L.x / max(0.35, L.y)) * 0.09;
    let shZ = in.wPos.z + (L.z / max(0.35, L.y)) * 0.09;
    let bd = max(abs(shX) - F.matMeta.y - 0.02, abs(shZ) - F.matMeta.w - 0.02);
    if (bd > 0.0 && bd < 0.28) {
      shadowMul = shadowMul * mix(0.72, 1.0, smoothstep(0.0, 0.28, bd));
    }
  }

  let H = normalize(L + V);
  let specPow = select(42.0, 22.0, kind < 0.5);
  let spec = pow(max(dot(N, H), 0.0001), specPow) * select(0.28, 0.12, kind < 0.5);
  let hemi = mix(vec3<f32>(0.15, 0.12, 0.10), vec3<f32>(0.34, 0.38, 0.46), clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
  let lit = albedo * (hemi + vec3<f32>(1.32, 1.12, 0.86) * ndl * shadowMul) + vec3<f32>(1.05, 0.94, 0.80) * spec * shadowMul + causticAdd * shadowMul;
  return vec4<f32>(lit, in.linDepth);
}

// =========================================================================
// 3. Instanced Particle Depth (r32float view depth) & Thickness/Foam
// =========================================================================
struct PartOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) quadUv : vec2<f32>,
  @location(1) viewPos : vec3<f32>,
  @location(2) foam : f32,
  @location(3) seed : f32,
};

@vertex
fn partVert(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> PartOut {
  var q = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0),
    vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, 1.0), vec2<f32>(-1.0, 1.0)
  );
  let raw = posBuf[iid];
  let uv = q[vid];
  let r = F.sunDir.w * select(1.98, 1.65, F.matMeta.x > 2.5);
  let vp = (F.view * vec4<f32>(raw.xyz, 1.0)).xyz;
  let bill = vec3<f32>(vp.xy + uv * r, vp.z);
  var out : PartOut;
  out.pos = F.proj * vec4<f32>(bill, 1.0);
  out.quadUv = uv;
  out.viewPos = vp;
  out.foam = raw.w;
  out.seed = fract(f32(iid) * 0.6180339);
  return out;
}

@vertex
fn partThickVert(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> PartOut {
  var q = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0),
    vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, 1.0), vec2<f32>(-1.0, 1.0)
  );
  let stride = u32(max(1.0, F.blurDir.y));
  let pi = iid * stride;
  let raw = posBuf[pi];
  let uv = q[vid];
  let r = F.sunDir.w * select(2.05, 1.65, F.matMeta.x > 2.5);
  let vp = (F.view * vec4<f32>(raw.xyz, 1.0)).xyz;
  let bill = vec3<f32>(vp.xy + uv * r, vp.z);
  var out : PartOut;
  out.pos = F.proj * vec4<f32>(bill, 1.0);
  out.quadUv = uv;
  out.viewPos = vp;
  out.foam = raw.w;
  out.seed = fract(f32(pi) * 0.6180339);
  return out;
}

struct DepthFragOut {
  @builtin(frag_depth) hwDepth : f32,
  @location(0) linDepth : f32,
};

@fragment
fn partDepthFrag(in: PartOut) -> DepthFragOut {
  let d2 = dot(in.quadUv, in.quadUv);
  if (d2 > 1.0) { discard; }
  let r = F.sunDir.w * select(1.98, 1.65, F.matMeta.x > 2.5);
  let dz = sqrt(max(0.0, 1.0 - d2)) * r;
  // View space looks down -Z, so sphere front is closer (+dz).
  let surfViewZ = in.viewPos.z + dz;
  let clip = F.proj * vec4<f32>(in.viewPos.x, in.viewPos.y, surfViewZ, 1.0);
  var out : DepthFragOut;
  out.hwDepth = clamp(clip.z / clip.w, 0.0, 1.0);
  out.linDepth = -surfViewZ;
  return out;
}

@fragment
fn partThickFrag(in: PartOut) -> @location(0) vec4<f32> {
  let d2 = dot(in.quadUv, in.quadUv);
  if (d2 > 1.0) { discard; }
  let w = exp(-d2 * 2.2) * 0.042 * F.blurDir.y * F.blurDir.z;
  // Pack foam & grain seed into G/B for zero extra texture targets!
  return vec4<f32>(w, w * in.foam * 2.1, w * in.seed, w);
}

// =========================================================================
// 4. Fullscreen Quad Helpers + Separable Bilateral Depth Smoothing
// =========================================================================
@vertex
fn fsVert(@builtin(vertex_index) vid: u32) -> @builtin(position) vec4<f32> {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0)
  );
  return vec4<f32>(p[vid], 0.0, 1.0);
}

@group(0) @binding(0) var<uniform> FB : FrameU;
@group(0) @binding(1) var depthIn : texture_2d<f32>;

@fragment
fn bilateralFrag(@builtin(position) pos: vec4<f32>) -> @location(0) f32 {
  let coord = vec2<i32>(pos.xy);
  let dims = vec2<i32>(textureDimensions(depthIn));
  let center = textureLoad(depthIn, clamp(coord, vec2<i32>(0), dims - 1), 0).r;
  if (center <= 0.001 || center > 90.0) { return center; }

  let rad = i32(FB.blurDir.z);
  let stepD = vec2<i32>(i32(FB.blurDir.x), i32(FB.blurDir.y));
  let invR2 = 1.0 / max(1.0, f32(rad * rad) * 0.42);
  let invZ2 = 1.0 / max(0.0002, FB.blurDir.w * FB.blurDir.w);

  var sum = 0.0;
  var wSum = 0.0;
  for (var k = -rad; k <= rad; k = k + 1) {
    let sc = clamp(coord + stepD * k, vec2<i32>(0), dims - 1);
    let sd = textureLoad(depthIn, sc, 0).r;
    if (sd <= 0.001 || sd > 90.0) { continue; }
    let r2 = f32(k * k) * invR2;
    let dz = sd - center;
    let z2 = dz * dz * invZ2;
    let w = exp(-0.5 * (r2 + z2));
    sum = sum + sd * w;
    wSum = wSum + w;
  }
  return select(center, sum / wSum, wSum > 0.0001);
}

// =========================================================================
// ACES filmic tonemap + sRGB encoding (swapchain renders crisp HDR highlights!)
// =========================================================================
fn acesTonemap(x: vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}
fn linearToSrgb(c: vec3<f32>) -> vec3<f32> {
  return pow(max(acesTonemap(c), vec3<f32>(0.0)), vec3<f32>(1.0 / 2.2));
}

// =========================================================================
// 5. Screen-Space Liquid Surface Composite (All 5 Materials!)
// =========================================================================
@group(0) @binding(0) var<uniform> FC : FrameU;
@group(0) @binding(1) var smoothDepthTex : texture_2d<f32>;
@group(0) @binding(2) var thickTex : texture_2d<f32>;
@group(0) @binding(3) var sceneTex : texture_2d<f32>;
@group(0) @binding(4) var compSamp : sampler;

fn viewPosFromDepth(uv: vec2<f32>, linDepth: f32) -> vec3<f32> {
  let ndc = vec2<f32>(uv.x * 2.0 - 1.0, (1.0 - uv.y) * 2.0 - 1.0);
  let ray = (FC.invProj * vec4<f32>(ndc, 1.0, 1.0)).xyz;
  return ray * (linDepth / max(0.0001, -ray.z));
}

@fragment
fn compositeFrag(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
  let fullDims = vec2<f32>(FC.screenInfo.xy);
  let iDims = vec2<i32>(textureDimensions(sceneTex));
  let ic = clamp(vec2<i32>(pos.xy), vec2<i32>(0), iDims - 1);
  let uv = pos.xy / fullDims;
  let sceneSample = textureLoad(sceneTex, ic, 0);
  let sceneCol = sceneSample.rgb;
  let sceneDepth = sceneSample.a;

  let sDims = vec2<i32>(textureDimensions(smoothDepthTex));
  let sc = clamp(vec2<i32>(uv * vec2<f32>(sDims)), vec2<i32>(0), sDims - 1);
  let d = textureLoad(smoothDepthTex, sc, 0).r;
  // Early-out when sky/no liquid OR an opaque object (duck, ball, crate, post) is in front of the liquid!
  if (d <= 0.001 || d > 90.0 || d > sceneDepth + 0.015) {
    // Cheap 5-tap bokeh depth-of-field on soft dark studio background past the table
    var bgOut = sceneCol;
    if (sceneDepth > 50.0) {
      let blurPx = 4.5;
      let s0 = textureSampleLevel(sceneTex, compSamp, uv + vec2<f32>(blurPx, 0.0) / fullDims, 0.0).rgb;
      let s1 = textureSampleLevel(sceneTex, compSamp, uv - vec2<f32>(blurPx, 0.0) / fullDims, 0.0).rgb;
      let s2 = textureSampleLevel(sceneTex, compSamp, uv + vec2<f32>(0.0, blurPx) / fullDims, 0.0).rgb;
      let s3 = textureSampleLevel(sceneTex, compSamp, uv - vec2<f32>(0.0, blurPx) / fullDims, 0.0).rgb;
      bgOut = (sceneCol + s0 + s1 + s2 + s3) * 0.2;
    }
    return vec4<f32>(linearToSrgb(bgOut), 1.0);
  }

  // Min-diff view-space normal reconstruction (crisp silhouette edges, ZERO halo!)
  let dL = textureLoad(smoothDepthTex, clamp(sc + vec2<i32>(-1, 0), vec2<i32>(0), sDims - 1), 0).r;
  let dR = textureLoad(smoothDepthTex, clamp(sc + vec2<i32>(1, 0), vec2<i32>(0), sDims - 1), 0).r;
  let dU = textureLoad(smoothDepthTex, clamp(sc + vec2<i32>(0, -1), vec2<i32>(0), sDims - 1), 0).r;
  let dD = textureLoad(smoothDepthTex, clamp(sc + vec2<i32>(0, 1), vec2<i32>(0), sDims - 1), 0).r;

  let pC = viewPosFromDepth(uv, d);
  let epsUv = vec2<f32>(1.0) / vec2<f32>(sDims);
  var ddx = vec3<f32>(0.0);
  if (abs(dR - d) < abs(d - dL) && dR > 0.001 && dR < 90.0) {
    ddx = viewPosFromDepth(uv + vec2<f32>(epsUv.x, 0.0), dR) - pC;
  } else if (dL > 0.001 && dL < 90.0) {
    ddx = pC - viewPosFromDepth(uv - vec2<f32>(epsUv.x, 0.0), dL);
  }
  var ddy = vec3<f32>(0.0);
  if (abs(dD - d) < abs(d - dU) && dD > 0.001 && dD < 90.0) {
    ddy = pC - viewPosFromDepth(uv + vec2<f32>(0.0, epsUv.y), dD);
  } else if (dU > 0.001 && dU < 90.0) {
    ddy = viewPosFromDepth(uv - vec2<f32>(0.0, epsUv.y), dU) - pC;
  }
  var vn = cross(ddx, ddy);
  let vnl = length(vn);
  vn = normalize(select(vec3<f32>(0.0, 1.0, 0.0), vn / vnl, vnl > 1e-6));

  // Convert normal & view vector into world space (view is orthonormal rotation)
  let N = normalize(vec3<f32>(
    dot(vn, vec3<f32>(FC.view[0].x, FC.view[1].x, FC.view[2].x)),
    dot(vn, vec3<f32>(FC.view[0].y, FC.view[1].y, FC.view[2].y)),
    dot(vn, vec3<f32>(FC.view[0].z, FC.view[1].z, FC.view[2].z))
  ));
  let Vv = normalize(-pC);
  let V = normalize(vec3<f32>(
    dot(Vv, vec3<f32>(FC.view[0].x, FC.view[1].x, FC.view[2].x)),
    dot(Vv, vec3<f32>(FC.view[0].y, FC.view[1].y, FC.view[2].y)),
    dot(Vv, vec3<f32>(FC.view[0].z, FC.view[1].z, FC.view[2].z))
  ));
  let L = normalize(FC.sunDir.xyz);
  let H = normalize(L + V);
  let ndl = max(dot(N, L), 0.0);
  let ndv = max(dot(N, V), 0.0);

  // Sample thickness & packed foam/seed (capped against opaque scene depth so submerged ducks/table tint accurately!)
  let tf = textureSampleLevel(thickTex, compSamp, uv, 0.0);
  let rawThick = max(0.02, tf.r * 1.15);
  let thick = min(rawThick, max(0.03, sceneDepth - d + 0.08));
  let foamAmt = clamp(tf.g / max(0.002, tf.r), 0.0, 1.0);
  let seedAvg = fract(tf.b / max(0.002, tf.r) * 7.3);

  let matK = FC.matMeta.x;
  let f0 = FC.surfaceOpt.x;
  let rough = FC.surfaceOpt.y;
  let grainAmt = FC.surfaceOpt.z;
  let refractAmt = FC.absorption.w;
  let glowAmt = FC.scatter.w;
  let foamEnable = FC.surfaceOpt.w;

  var outCol : vec3<f32>;

  if (matK > 2.5) {
    // ---- Matte Granular Solids: SNOW (3) & SAND (4) — ZERO mirror reflection! ----
    let micro = noise2(uv * fullDims * 0.45 + vec2<f32>(seedAvg * 41.0, seedAvg * 17.0));
    let fine = hash21(floor(uv * fullDims * 0.72) + vec2<f32>(floor(seedAvg * 97.0)));
    let isSnow = matK < 3.5;
    let grainMod = select(0.76 + 0.42 * micro + 0.16 * (fine - 0.5), 0.90 + 0.18 * micro, isSnow);
    let shadowCol = select(vec3<f32>(0.34, 0.24, 0.13), vec3<f32>(0.48, 0.60, 0.78), isSnow);
    let keyCol = select(vec3<f32>(1.18, 1.04, 0.84), vec3<f32>(1.14, 1.10, 1.02), isSnow);
    let wrap = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);
    // Subtle sun-facing ice sparkle on snow / silica mica glint on sand (strictly non-mirror!)
    let sparkle = select(
      smoothstep(0.955, 0.995, fine) * ndl * 0.38,
      smoothstep(0.92, 0.99, fine) * pow(max(dot(N, H), 0.0001), 16.0) * 0.95,
      isSnow
    ) * grainAmt;
    let ao = mix(0.62, 1.0, smoothstep(0.05, 0.45, thick));
    let sss = select(0.0, pow(max(dot(V, -L), 0.0001), 2.8) * 0.24, isSnow);
    outCol = FC.scatter.rgb * grainMod * mix(shadowCol, keyCol, wrap) * ao
           + vec3<f32>(1.0, 0.96, 0.88) * (sparkle + sss);
  } else {
    // ---- Translucent Fluids: WATER (0), HONEY (1), SLIME (2) ----
    // Stronger refraction bends oak wood grain clearly through even 10 cm of still water!
    let refrOff = vn.xy * clamp(thick * 0.072, 0.006, 0.048) * refractAmt;
    let refrUv = clamp(uv + refrOff, vec2<f32>(0.002), vec2<f32>(0.998));
    let bgS = textureSampleLevel(sceneTex, compSamp, refrUv, 0.0);
    // Strict depth check prevents mirrored/ghosted ducks or balls above the surface!
    let bg = select(sceneCol, bgS.rgb, bgS.a >= d - 0.015);

    let trans = exp(-thick * FC.absorption.rgb);
    let bodyScatter = FC.scatter.rgb * (0.28 + 0.62 * ndl);
    let underGlow = FC.scatter.rgb * pow(max(dot(V, -L), 0.0001), 2.4) * glowAmt * exp(-thick * 0.65) * 1.15;

    // Water stays crystal clear at 10 cm, turning softly blue-green only when deep!
    let clearPart = bg * trans + bodyScatter * (vec3<f32>(1.0) - trans);
    let cloudyPart = mix(clearPart, FC.scatter.rgb * (0.48 + 0.55 * ndl + 0.14 * exp(-thick * 0.8)), clamp(1.0 - refractAmt, 0.0, 0.78));
    let bodyCol = cloudyPart + underGlow;

    // World-space meniscus contact darkening where fluid hugs the front/side glass panes!
    let wPos = FC.camPos.xyz + vec3<f32>(
      dot(pC, vec3<f32>(FC.view[0].x, FC.view[1].x, FC.view[2].x)),
      dot(pC, vec3<f32>(FC.view[0].y, FC.view[1].y, FC.view[2].y)),
      dot(pC, vec3<f32>(FC.view[0].z, FC.view[1].z, FC.view[2].z))
    );
    let nearPane = max(abs(wPos.x) - (FC.matMeta.y - 0.042), abs(wPos.z) - (FC.matMeta.w - 0.042));
    // Crisp dark refractive meniscus edge right along the front & side glass panes!
    let topEdge = smoothstep(0.0, 0.036, nearPane) * (1.0 - smoothstep(0.08, 0.24, abs(N.z)));
    let meniscus = max(topEdge * 0.48, smoothstep(0.015, 0.044, nearPane) * 0.38);

    // Schlick Fresnel + crisp warm side-window reflection & sharp crest specular highlights
    let fres = f0 + (1.0 - f0) * pow(max(1.0 - ndv, 0.0001), 5.0);
    let R = reflect(-V, N);
    let envRefl = studioSky(R);
    let specExp = mix(240.0, 26.0, rough);
    let spec = pow(max(dot(N, H), 0.0001), specExp) * mix(2.8, 0.52, rough);
    var fluidCol = mix(bodyCol, envRefl, clamp(fres * mix(1.0, 0.72, rough), 0.0, 0.92)) + vec3<f32>(1.28, 1.12, 0.92) * spec;
    fluidCol = fluidCol * (1.0 - meniscus * 0.52);

    // Aerated white foam crests ONLY where moving/breaking (zero puffy corner dots when calm!)
    if (foamEnable > 0.1) {
      let foamNoise = 0.65 + 0.35 * noise2(uv * fullDims * 0.14 + vec2<f32>(FC.camPos.w * 0.8, 0.0));
      let fMask = clamp(smoothstep(0.18, 0.75, foamAmt) * 0.92 * foamNoise * foamEnable, 0.0, 0.82);
      fluidCol = mix(fluidCol, vec3<f32>(0.93, 0.96, 0.99) * (0.72 + 0.32 * ndl), fMask);
    }
    outCol = fluidCol;
  }

  // Smooth thin-edge alpha feather so liquid borders never alias harshly
  let alpha = smoothstep(0.015, 0.085, tf.r);
  return vec4<f32>(linearToSrgb(mix(sceneCol, outCol, alpha)), 1.0);
}

// =========================================================================
// 6. Front & Side Glass Basin Walls (Crisp Fresnel Pane + Specular Edges)
// =========================================================================
struct GlassIn {
  @location(0) pos : vec3<f32>,
  @location(1) nrm : vec3<f32>,
};
struct GlassOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) wPos : vec3<f32>,
  @location(1) nrm : vec3<f32>,
};

@vertex
fn glassVert(in: GlassIn) -> GlassOut {
  var out : GlassOut;
  out.pos = F.viewProj * vec4<f32>(in.pos, 1.0);
  out.wPos = in.pos;
  out.nrm = normalize(in.nrm);
  return out;
}

@fragment
fn glassFrag(in: GlassOut) -> @location(0) vec4<f32> {
  let N = normalize(in.nrm);
  let V = normalize(F.camPos.xyz - in.wPos);
  let L = normalize(F.sunDir.xyz);
  let H = normalize(L + V);
  let ndv = abs(dot(N, V));
  let fres = 0.06 + 0.55 * pow(max(1.0 - ndv, 0.0001), 3.6);
  let spec = pow(max(abs(dot(N, H)), 0.0001), 96.0) * 0.65;
  // Crisp cyan glass bevel along top rim and vertical tank edges
  let topRim = smoothstep(F.matMeta.z - 0.028, F.matMeta.z - 0.004, in.wPos.y);
  let cornerX = smoothstep(F.matMeta.y - 0.028, F.matMeta.y - 0.004, abs(in.wPos.x));
  let cornerZ = smoothstep(F.matMeta.w - 0.028, F.matMeta.w - 0.004, abs(in.wPos.z));
  let edge = clamp(topRim + cornerX * cornerZ * 1.4, 0.0, 1.0);
  let glassTint = vec3<f32>(0.55, 0.76, 0.82);
  let col = mix(glassTint * 0.45, vec3<f32>(0.85, 0.95, 0.98), edge * 0.72) + vec3<f32>(1.0, 0.94, 0.86) * spec;
  let alpha = clamp(fres * 0.12 + edge * 0.36 + spec * 0.18, 0.01, 0.38);
  return vec4<f32>(linearToSrgb(col), alpha);
}

// Background blit with 5-tap bokeh DOF used before drawing the hybrid water mesh!
@fragment
fn bgBlitFrag(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
  let fullDims = vec2<f32>(FC.screenInfo.xy);
  let iDims = vec2<i32>(textureDimensions(sceneTex));
  let ic = clamp(vec2<i32>(pos.xy), vec2<i32>(0), iDims - 1);
  let uv = pos.xy / fullDims;
  let sceneSample = textureLoad(sceneTex, ic, 0);
  var bgOut = sceneSample.rgb;
  if (sceneSample.a > 50.0) {
    let blurPx = 5.0;
    let s0 = textureSampleLevel(sceneTex, compSamp, uv + vec2<f32>(blurPx, 0.0) / fullDims, 0.0).rgb;
    let s1 = textureSampleLevel(sceneTex, compSamp, uv - vec2<f32>(blurPx, 0.0) / fullDims, 0.0).rgb;
    let s2 = textureSampleLevel(sceneTex, compSamp, uv + vec2<f32>(0.0, blurPx) / fullDims, 0.0).rgb;
    let s3 = textureSampleLevel(sceneTex, compSamp, uv - vec2<f32>(0.0, blurPx) / fullDims, 0.0).rgb;
    bgOut = (bgOut + s0 + s1 + s2 + s3) * 0.2;
  }
  return vec4<f32>(linearToSrgb(bgOut), 1.0);
}
`;
