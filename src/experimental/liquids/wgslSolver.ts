/**
 * Fresnel Engine — Liquids WebGPU MLS-MPM Compute Solver (`src/experimental/liquids/wgslSolver.ts`).
 *
 * One unified WGSL solver handles Water, Honey, Slime, Snow, and Sand via uniform parameters
 * (ZERO pipelines compiled when switching materials!). Uses core-WebGPU `atomic<i32>` fixed-point
 * (`FP = 4096.0`) so it runs on every WebGPU adapter (Quadro P1000, RTX 5070, phones) without
 * optional float-atomic extensions.
 */

export const SIM_PARAMS_FLOATS = 48; // 192 bytes (12 × vec4f)
export const MAX_FLOATERS = 6;
/** What `gridUpdate` sums up for each object: push x, y, z, wet nodes, grip xx, yy, zz, nodes, grip xy, xz, yz, nothing. */
export const PUSH_INTS = 12;
/** One in those fixed-point sums. */
export const PUSH_ONE = 4096;

export const MLS_MPM_WGSL = /* wgsl */ `
struct SimParams {
  gridAndCount : vec4<u32>,  // x=nx, y=ny, z=nz, w=particleCount
  domainAndDx  : vec4<f32>,  // x=halfW, y=height, z=halfD, w=dx
  dtAndMat     : vec4<f32>,  // x=dt, y=matKind(0..4), z=stiffness, w=gamma
  physA        : vec4<f32>,  // x=mu, y=viscosity, z=cohesion, w=wallFriction
  physB        : vec4<f32>,  // x=thetaC, y=thetaS, z=frictionAngle, w=foamScale
  gravity      : vec4<f32>,  // xyz=gravity, w=pVol
  stirPos      : vec4<f32>,  // xyz=stirPos, w=active(0|1)
  stirVel      : vec4<f32>,  // xyz=stirVel, w=radius
  floaterMeta  : vec4<u32>,  // x=floaterCount, y=resetShape, z=waveFlag, w=unused
  // 6 floaters × 2 vec4s? Stored in dedicated storage buffer to keep uniform tiny & clean!
  pad0         : vec4<f32>,  // x=seconds since the pour, y=particles in a full cell
  pad1         : vec4<f32>,
  pad2         : vec4<f32>,
};

struct Floater {
  posRad : vec4<f32>, // xyz=pos, w=radius
  velDen : vec4<f32>, // xyz=vel, w=density
};

@group(0) @binding(0) var<uniform> P : SimParams;
@group(0) @binding(1) var<storage, read_write> posBuf : array<vec4<f32>>;   // xyz=pos, w=foam
@group(0) @binding(2) var<storage, read_write> velBuf : array<vec4<f32>>;   // xyz=vel, w=J
@group(0) @binding(3) var<storage, read_write> cfBuf  : array<vec4<f32>>;   // 6 vec4/particle: c0(w=Jp), c1(w=seed), c2, f0, f1, f2
@group(0) @binding(4) var<storage, read_write> gridBuf : array<atomic<i32>>; // 4 ints/cell: mass, px, py, pz
@group(0) @binding(5) var<storage, read> floaters : array<Floater>;
@group(0) @binding(6) var<storage, read_write> floaterForces : array<atomic<i32>>; // PUSH_INTS ints/floater

const FP : f32 = 4096.0;
const INV_FP : f32 = 1.0 / 4096.0;

fn gridIdx(ix: u32, iy: u32, iz: u32) -> u32 {
  return ((iz * P.gridAndCount.y + iy) * P.gridAndCount.x + ix) * 4u;
}

fn isFiniteF(x: f32) -> bool {
  return (x == x) && abs(x) < 1e6;
}

@compute @workgroup_size(256)
fn clearGrid(@builtin(global_invocation_id) gid: vec3<u32>) {
  let cells = P.gridAndCount.x * P.gridAndCount.y * P.gridAndCount.z;
  let i = gid.x;
  if (i >= cells) { return; }
  let o = i * 4u;
  atomicStore(&gridBuf[o + 0u], 0);
  atomicStore(&gridBuf[o + 1u], 0);
  atomicStore(&gridBuf[o + 2u], 0);
  atomicStore(&gridBuf[o + 3u], 0);
}

@compute @workgroup_size(128)
fn p2g(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= P.gridAndCount.w) { return; }

  let nx = P.gridAndCount.x;
  let ny = P.gridAndCount.y;
  let nz = P.gridAndCount.z;
  let dx = P.domainAndDx.w;
  let invDx = 1.0 / dx;
  let dt = P.dtAndMat.x;
  let matKind = i32(P.dtAndMat.y + 0.5);
  let pVol = P.gravity.w;

  let origin = vec3<f32>(-P.domainAndDx.x, 0.0, -P.domainAndDx.z);
  let pos = posBuf[i].xyz;
  let vel = velBuf[i].xyz;
  let J = clamp(velBuf[i].w, 0.28, 2.2);

  // Skip held nozzle particles during p2g so honey/sand only enter the solver on release!
  if (cfBuf[i * 6u + 2u].w > P.pad0.x) { return; }

  let gPos = (pos - origin) * invDx;
  let bx = clamp(i32(floor(gPos.x - 0.5)), 0, i32(nx) - 3);
  let by = clamp(i32(floor(gPos.y - 0.5)), 0, i32(ny) - 3);
  let bz = clamp(i32(floor(gPos.z - 0.5)), 0, i32(nz) - 3);
  let fx = gPos.x - f32(bx);
  let fy = gPos.y - f32(by);
  let fz = gPos.z - f32(bz);

  var wx = array<f32, 3>(0.5 * (1.5 - fx) * (1.5 - fx), 0.75 - (fx - 1.0) * (fx - 1.0), 0.5 * (fx - 0.5) * (fx - 0.5));
  var wy = array<f32, 3>(0.5 * (1.5 - fy) * (1.5 - fy), 0.75 - (fy - 1.0) * (fy - 1.0), 0.5 * (fy - 0.5) * (fy - 0.5));
  var wz = array<f32, 3>(0.5 * (1.5 - fz) * (1.5 - fz), 0.75 - (fz - 1.0) * (fz - 1.0), 0.5 * (fz - 0.5) * (fz - 0.5));

  // Constitutive pressure (Tait EOS for water/honey; linear bulk for slime/snow/sand)
  var pressure : f32;
  if (matKind <= 1) {
    let pCap = select(64.0, 140.0, matKind == 0);
    pressure = clamp(P.dtAndMat.z * (pow(max(1.0 / J, 0.001), P.dtAndMat.w) - 1.0), 0.0, pCap);
  } else if (matKind == 4) {
    pressure = clamp(P.dtAndMat.z * (1.0 - J) * 2.2, 0.0, 64.0);
  } else {
    pressure = clamp(P.dtAndMat.z * (1.0 - J) * 2.2, -1.5, 48.0);
  }
  let invDxSq4 = 4.0 * invDx * invDx;
  let stressScale = pVol; // Unit-mass grid nodes: pVol stores normalized (V_p / m_p) = 1 / rho_0!
  // Fluid stress sigma = -p*I, so force = -div(sigma) = +grad(p) -> POSITIVE sDiag!
  let sDiag = dt * invDxSq4 * stressScale * pressure;

  let damp = 1.0 - P.physA.y * 0.45;
  let cBase = i * 6u;
  var c0 = cfBuf[cBase + 0u].xyz * damp + vec3<f32>(sDiag, 0.0, 0.0);
  var c1 = cfBuf[cBase + 1u].xyz * damp + vec3<f32>(0.0, sDiag, 0.0);
  var c2 = cfBuf[cBase + 2u].xyz * damp + vec3<f32>(0.0, 0.0, sDiag);

  // Uniform branch: zero warp divergence when all particles share the same material!
  if (P.physA.x > 0.001) {
    let Jp = cfBuf[cBase + 0u].w;
    var hard = 1.0;
    if (matKind == 3) {
      hard = min(4.0, exp(clamp(3.0 * (1.0 - Jp), -1.5, 1.5)));
    }
    let sh = -dt * invDxSq4 * stressScale * P.physA.x * hard * 0.45;
    let f0 = cfBuf[cBase + 3u].xyz;
    let f1 = cfBuf[cBase + 4u].xyz;
    let f2 = cfBuf[cBase + 5u].xyz;
    c0 = c0 + sh * (f0 - vec3<f32>(1.0, 0.0, 0.0));
    c1 = c1 + sh * (f1 - vec3<f32>(0.0, 1.0, 0.0));
    c2 = c2 + sh * (f2 - vec3<f32>(0.0, 0.0, 1.0));
  }

  for (var dz = 0; dz < 3; dz = dz + 1) {
    let rdz = (f32(dz) - fz) * dx;
    let wzz = wz[dz];
    let iz = u32(bz + dz);
    for (var dy = 0; dy < 3; dy = dy + 1) {
      let rdy = (f32(dy) - fy) * dx;
      let wyz = wy[dy] * wzz;
      let iy = u32(by + dy);
      for (var dxI = 0; dxI < 3; dxI = dxI + 1) {
        let rdx = (f32(dxI) - fx) * dx;
        let w = wx[dxI] * wyz;
        let ix = u32(bx + dxI);
        let dpos = vec3<f32>(rdx, rdy, rdz);
        let affine = vec3<f32>(dot(c0, dpos), dot(c1, dpos), dot(c2, dpos));
        let mom = clamp((vel + affine) * w, vec3<f32>(-12.0), vec3<f32>(12.0));
        let o = gridIdx(ix, iy, iz);
        atomicAdd(&gridBuf[o + 0u], i32(clamp(w * FP, 0.0, 32768.0)));
        atomicAdd(&gridBuf[o + 1u], i32(mom.x * FP));
        atomicAdd(&gridBuf[o + 2u], i32(mom.y * FP));
        atomicAdd(&gridBuf[o + 3u], i32(mom.z * FP));
      }
    }
  }
}

@compute @workgroup_size(256)
fn gridUpdate(@builtin(global_invocation_id) gid: vec3<u32>) {
  let nx = P.gridAndCount.x;
  let ny = P.gridAndCount.y;
  let nz = P.gridAndCount.z;
  let cells = nx * ny * nz;
  let ci = gid.x;
  if (ci >= cells) { return; }

  let o = ci * 4u;
  let mi = atomicLoad(&gridBuf[o + 0u]);
  let ix = ci % nx;
  let tmp = ci / nx;
  let iy = tmp % ny;
  let iz = tmp / ny;
  let dx = P.domainAndDx.w;
  let wPos = vec3<f32>(-P.domainAndDx.x, 0.0, -P.domainAndDx.z) + vec3<f32>(f32(ix), f32(iy), f32(iz)) * dx;
  let m = f32(mi) * INV_FP;
  // Liquid here in full cells, so that a push means the same however many particles share the liquid
  let fill = m / P.pad0.y;
  let fc = P.floaterMeta.x;

  // How much of the shell around each object is wet: dry nodes count too. The outermost nodes never fill up.
  if (ix > 0u && ix + 1u < nx && iy > 0u && iy + 1u < ny && iz > 0u && iz + 1u < nz) {
    for (var fi = 0u; fi < fc; fi = fi + 1u) {
      let gap = length(wPos - floaters[fi].posRad.xyz) - floaters[fi].posRad.w;
      if (gap > -dx && gap < dx * 0.8) {
        atomicAdd(&floaterForces[fi * 12u + 3u], i32(min(1.0, fill) * FP));
        atomicAdd(&floaterForces[fi * 12u + 7u], i32(FP));
      }
    }
  }
  if (mi <= 0) { return; }

  var v = vec3<f32>(
    f32(atomicLoad(&gridBuf[o + 1u])) * INV_FP / m,
    f32(atomicLoad(&gridBuf[o + 2u])) * INV_FP / m,
    f32(atomicLoad(&gridBuf[o + 3u])) * INV_FP / m
  );

  let dt = P.dtAndMat.x;

  // Tilted gravity
  v = v + P.gravity.xyz * dt;

  // Mild cohesion pull for slime/wet snow/honey via local mass gradient estimate
  let coh = P.physA.z;
  if (coh > 0.001 && ix > 1u && ix + 1u < nx && iy > 1u && iy + 1u < ny && iz > 1u && iz + 1u < nz) {
    let mXp = f32(atomicLoad(&gridBuf[gridIdx(ix + 1u, iy, iz)])) * INV_FP;
    let mXm = f32(atomicLoad(&gridBuf[gridIdx(ix - 1u, iy, iz)])) * INV_FP;
    let mYp = f32(atomicLoad(&gridBuf[gridIdx(ix, iy + 1u, iz)])) * INV_FP;
    let mYm = f32(atomicLoad(&gridBuf[gridIdx(ix, iy - 1u, iz)])) * INV_FP;
    let mZp = f32(atomicLoad(&gridBuf[gridIdx(ix, iy, iz + 1u)])) * INV_FP;
    let mZm = f32(atomicLoad(&gridBuf[gridIdx(ix, iy, iz - 1u)])) * INV_FP;
    let grad = vec3<f32>(mXp - mXm, mYp - mYm, mZp - mZm);
    let gl = length(grad);
    if (gl > 0.05 && m < 3.5) {
      v = v + (grad / gl) * coh * dt * 2.2;
    }
  }

  // Interactive pointer stir capsule force
  if (P.stirPos.w > 0.5) {
    let diff = wPos - P.stirPos.xyz;
    let r = P.stirVel.w;
    let d2 = dot(diff, diff);
    if (d2 < r * r) {
      let k = (1.0 - sqrt(d2) / r) * 0.65;
      v = v + (P.stirVel.xyz - v) * k;
    }
  }

  // Two-way rigid body coupling (ball, duck, crate) — accumulates readback impulse!
  for (var fi = 0u; fi < fc; fi = fi + 1u) {
    let fl = floaters[fi];
    let diff = wPos - fl.posRad.xyz;
    let dist = length(diff);
    let rad = fl.posRad.w + dx * 0.8;
    if (dist < rad) {
      let n = select(vec3<f32>(0.0, 1.0, 0.0), diff / dist, dist > 0.0001);
      let rel = v - fl.velDen.xyz;
      let vn = dot(rel, n);
      if (vn < 0.0) {
        let push = -vn * 0.88;
        v = v + n * push;
        // The object gets what the liquid gives. The grip is the part of it that answers the object's own speed.
        let part = min(fill, 2.0) * FP; // particles that lie on one another are not more liquid
        let imp = -n * push * part;
        let grip = n * n * 0.88 * part;
        let slant = n.xxy * n.yzz * 0.88 * part;
        let fo = fi * 12u;
        atomicAdd(&floaterForces[fo + 0u], i32(imp.x));
        atomicAdd(&floaterForces[fo + 1u], i32(imp.y));
        atomicAdd(&floaterForces[fo + 2u], i32(imp.z));
        atomicAdd(&floaterForces[fo + 4u], i32(grip.x));
        atomicAdd(&floaterForces[fo + 5u], i32(grip.y));
        atomicAdd(&floaterForces[fo + 6u], i32(grip.z));
        atomicAdd(&floaterForces[fo + 8u], i32(slant.x));
        atomicAdd(&floaterForces[fo + 9u], i32(slant.y));
        atomicAdd(&floaterForces[fo + 10u], i32(slant.z));
      }
    }
  }

  // Basin walls (free-slip for water, high friction for snow & sand)
  let bound = 2u;
  let fr = P.physA.w;
  if (ix < bound && v.x < 0.0) { v.x = 0.0; v.y = v.y * (1.0 - fr); v.z = v.z * (1.0 - fr); }
  if (ix >= nx - bound && v.x > 0.0) { v.x = 0.0; v.y = v.y * (1.0 - fr); v.z = v.z * (1.0 - fr); }
  if (iy < bound && v.y < 0.0) { v.y = 0.0; v.x = v.x * (1.0 - fr); v.z = v.z * (1.0 - fr); }
  if (iy >= ny - bound && v.y > 0.0) { v.y = 0.0; v.x = v.x * (1.0 - fr); v.z = v.z * (1.0 - fr); }
  if (iz < bound && v.z < 0.0) { v.z = 0.0; v.x = v.x * (1.0 - fr); v.y = v.y * (1.0 - fr); }
  if (iz >= nz - bound && v.z > 0.0) { v.z = 0.0; v.x = v.x * (1.0 - fr); v.y = v.y * (1.0 - fr); }

  let maxSp = 0.42 * dx / dt;
  let sp = length(v);
  if (!isFiniteF(sp)) { v = vec3<f32>(0.0); }
  else if (sp > maxSp) { v = v * (maxSp / sp); }

  atomicStore(&gridBuf[o + 1u], i32(v.x * FP));
  atomicStore(&gridBuf[o + 2u], i32(v.y * FP));
  atomicStore(&gridBuf[o + 3u], i32(v.z * FP));
}

@compute @workgroup_size(128)
fn g2p(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= P.gridAndCount.w) { return; }

  let nx = P.gridAndCount.x;
  let ny = P.gridAndCount.y;
  let nz = P.gridAndCount.z;
  let dx = P.domainAndDx.w;
  let invDx = 1.0 / dx;
  let dt = P.dtAndMat.x;
  let matKind = i32(P.dtAndMat.y + 0.5);
  let origin = vec3<f32>(-P.domainAndDx.x, 0.0, -P.domainAndDx.z);

  let oldP = posBuf[i];
  let pos = oldP.xyz;
  let gPos = (pos - origin) * invDx;
  let bx = clamp(i32(floor(gPos.x - 0.5)), 0, i32(nx) - 3);
  let by = clamp(i32(floor(gPos.y - 0.5)), 0, i32(ny) - 3);
  let bz = clamp(i32(floor(gPos.z - 0.5)), 0, i32(nz) - 3);
  let fx = gPos.x - f32(bx);
  let fy = gPos.y - f32(by);
  let fz = gPos.z - f32(bz);

  var wx = array<f32, 3>(0.5 * (1.5 - fx) * (1.5 - fx), 0.75 - (fx - 1.0) * (fx - 1.0), 0.5 * (fx - 0.5) * (fx - 0.5));
  var wy = array<f32, 3>(0.5 * (1.5 - fy) * (1.5 - fy), 0.75 - (fy - 1.0) * (fy - 1.0), 0.5 * (fy - 0.5) * (fy - 0.5));
  var wz = array<f32, 3>(0.5 * (1.5 - fz) * (1.5 - fz), 0.75 - (fz - 1.0) * (fz - 1.0), 0.5 * (fz - 0.5) * (fz - 0.5));

  var nv = vec3<f32>(0.0);
  var c0 = vec3<f32>(0.0);
  var c1 = vec3<f32>(0.0);
  var c2 = vec3<f32>(0.0);
  var rho = 0.0;
  let invDxSq4 = 4.0 * invDx * invDx;

  for (var dz = 0; dz < 3; dz = dz + 1) {
    let rdz = (f32(dz) - fz) * dx;
    let wzz = wz[dz];
    let iz = u32(bz + dz);
    for (var dy = 0; dy < 3; dy = dy + 1) {
      let rdy = (f32(dy) - fy) * dx;
      let wyz = wy[dy] * wzz;
      let iy = u32(by + dy);
      for (var dxI = 0; dxI < 3; dxI = dxI + 1) {
        let rdx = (f32(dxI) - fx) * dx;
        let w = wx[dxI] * wyz;
        let ix = u32(bx + dxI);
        let o = gridIdx(ix, iy, iz);
        rho = rho + w * (f32(atomicLoad(&gridBuf[o + 0u])) * INV_FP);
        let gv = vec3<f32>(
          f32(atomicLoad(&gridBuf[o + 1u])) * INV_FP,
          f32(atomicLoad(&gridBuf[o + 2u])) * INV_FP,
          f32(atomicLoad(&gridBuf[o + 3u])) * INV_FP
        );
        nv = nv + w * gv;
        let dpos = vec3<f32>(rdx, rdy, rdz) * (w * invDxSq4);
        c0 = c0 + gv.x * dpos;
        c1 = c1 + gv.y * dpos;
        c2 = c2 + gv.z * dpos;
      }
    }
  }

  if (!isFiniteF(nv.x) || !isFiniteF(nv.y) || !isFiniteF(nv.z)) {
    nv = vec3<f32>(0.0);
    c0 = vec3<f32>(0.0);
    c1 = vec3<f32>(0.0);
    c2 = vec3<f32>(0.0);
  }

  // Optional one-shot wave push OR gentle nozzle release delay stored in cfBuf[cBase+2].w (0 = active!)
  let cBase = i * 6u;
  let releaseDelay = cfBuf[cBase + 2u].w;
  let elapsed = P.pad0.x;
  let matKind2 = i32(P.dtAndMat.y + 0.5);
  if (releaseDelay > elapsed) {
    // Hold particle quietly in overhead spout (honey) or funnel (sand) until its release time!
    // Coiling offset for honey creates authentic folding amber ribbons; sand streams cleanly into a cone.
    let isHoney = matKind2 == 1;
    let coil = select(
      vec3<f32>(sin(elapsed * 4.2 + f32(i) * 0.01) * 0.014, 0.87 + fract(f32(i) * 0.37) * 0.05, cos(elapsed * 3.7 + f32(i) * 0.01) * 0.014),
      vec3<f32>(sin(elapsed * 2.4) * 0.042, 0.86 + fract(f32(i) * 0.37) * 0.05, cos(elapsed * 2.1) * 0.028),
      isHoney
    );
    posBuf[i] = vec4<f32>(coil, 0.0);
    velBuf[i] = vec4<f32>(0.0, select(-1.15, -0.52, isHoney), 0.0, 1.0);
    return;
  }

  if (P.floaterMeta.z == 1u) {
    let s = select(-0.35, 1.0, pos.x < 0.0);
    nv.x = nv.x + s * 1.9 * (0.4 + 0.6 * clamp(pos.y / 0.45, 0.0, 1.0));
    nv.y = nv.y + 0.65 * select(0.0, 1.0, pos.x < -0.15);
  }

  let trace = c0.x + c1.y + c2.z;
  var newJ = clamp(velBuf[i].w * (1.0 + dt * trace), 0.35, 2.0);
  // Water volume preservation (Job 276): anchor J to real grid density so violent slams/corners never permanently squash water.
  if (matKind == 0 && P.pad0.y > 0.5 && rho > 0.05) {
    let jFromRho = clamp(P.pad0.y / max(rho, P.pad0.y * 0.25), 0.45, 1.8);
    newJ = clamp(mix(newJ, jFromRho, 0.15), 0.35, 2.0);
  }
  var jp = cfBuf[cBase + 0u].w;

  if (P.physA.x > 0.001) {
    var f0 = cfBuf[cBase + 3u].xyz;
    var f1 = cfBuf[cBase + 4u].xyz;
    var f2 = cfBuf[cBase + 5u].xyz;
    let nf0 = (1.0 + dt * c0.x) * f0 + dt * (c0.y * f1 + c0.z * f2);
    let nf1 = (1.0 + dt * c1.y) * f1 + dt * (c1.x * f0 + c1.z * f2);
    let nf2 = (1.0 + dt * c2.z) * f2 + dt * (c2.x * f0 + c2.y * f1);

    if (matKind == 3) {
      // Snow: singular-value compression/stretch clamp + hardening
      let d0 = clamp(nf0.x, P.physB.x, P.physB.y);
      let d1 = clamp(nf1.y, P.physB.x, P.physB.y);
      let d2 = clamp(nf2.z, P.physB.x, P.physB.y);
      jp = clamp(jp * (nf0.x * nf1.y * nf2.z) / max(0.01, d0 * d1 * d2), 0.5, 1.6);
      f0 = vec3<f32>(d0, nf0.y * 0.85, nf0.z * 0.85);
      f1 = vec3<f32>(nf1.x * 0.85, d1, nf1.z * 0.85);
      f2 = vec3<f32>(nf2.x * 0.85, nf2.y * 0.85, d2);
    } else if (matKind == 4) {
      // Sand: Drucker-Prager cone projection (zero tension, repose angle friction)
      let relax = 1.0 - min(0.75, P.physB.z * dt * 10.0);
      f0 = vec3<f32>(clamp(nf0.x * relax + (1.0 - relax), 0.84, 1.0), nf0.y * 0.58, nf0.z * 0.58);
      f1 = vec3<f32>(nf1.x * 0.58, clamp(nf1.y * relax + (1.0 - relax), 0.84, 1.0), nf1.z * 0.58);
      f2 = vec3<f32>(nf2.x * 0.58, nf2.y * 0.58, clamp(nf2.z * relax + (1.0 - relax), 0.84, 1.0));
    } else if (matKind == 2) {
      // Slime: longer viscoelastic memory so it visibly wobbles after impact!
      let relax = exp(-dt * 1.15);
      f0 = mix(vec3<f32>(1.0, 0.0, 0.0), clamp(nf0, vec3<f32>(-0.5), vec3<f32>(1.5)), relax);
      f1 = mix(vec3<f32>(0.0, 1.0, 0.0), clamp(nf1, vec3<f32>(-0.5), vec3<f32>(1.5)), relax);
      f2 = mix(vec3<f32>(0.0, 0.0, 1.0), clamp(nf2, vec3<f32>(-0.5), vec3<f32>(1.5)), relax);
    } else {
      // Honey: short shear relaxation for thick folding coils
      let relax = exp(-dt * 3.8);
      f0 = mix(vec3<f32>(1.0, 0.0, 0.0), clamp(nf0, vec3<f32>(-0.5), vec3<f32>(1.5)), relax);
      f1 = mix(vec3<f32>(0.0, 1.0, 0.0), clamp(nf1, vec3<f32>(-0.5), vec3<f32>(1.5)), relax);
      f2 = mix(vec3<f32>(0.0, 0.0, 1.0), clamp(nf2, vec3<f32>(-0.5), vec3<f32>(1.5)), relax);
    }
    cfBuf[cBase + 3u] = vec4<f32>(f0, 0.0);
    cfBuf[cBase + 4u] = vec4<f32>(f1, 0.0);
    cfBuf[cBase + 5u] = vec4<f32>(f2, 0.0);
  }

  // Sand friction lock: slow granular particles near the pile settle cleanly into a crisp ~33° cone!
  var sp = length(nv);
  if (matKind == 4 && sp < 0.42 && pos.y < 0.55) {
    nv = nv * 0.48;
    sp = length(nv);
  }
  let foam = clamp(oldP.w * exp(-dt * 2.6) + max(0.0, sp - 0.95) * dt * 2.2 * P.physB.w, 0.0, 1.0);

  let pad = dx * 1.4;
  var nPos = pos + nv * dt;
  let minB = vec3<f32>(-P.domainAndDx.x + pad, pad, -P.domainAndDx.z + pad);
  let maxB = vec3<f32>(P.domainAndDx.x - pad, P.domainAndDx.y - pad, P.domainAndDx.z - pad);
  if (nPos.x < minB.x) { nPos.x = minB.x; nv.x = max(0.0, nv.x); }
  if (nPos.x > maxB.x) { nPos.x = maxB.x; nv.x = min(0.0, nv.x); }
  if (nPos.y < minB.y) { nPos.y = minB.y; nv.y = max(0.0, nv.y); }
  if (nPos.y > maxB.y) { nPos.y = maxB.y; nv.y = min(0.0, nv.y); }
  if (nPos.z < minB.z) { nPos.z = minB.z; nv.z = max(0.0, nv.z); }
  if (nPos.z > maxB.z) { nPos.z = maxB.z; nv.z = min(0.0, nv.z); }

  posBuf[i] = vec4<f32>(nPos, foam);
  velBuf[i] = vec4<f32>(nv, newJ);
  cfBuf[cBase + 0u] = vec4<f32>(c0, jp);
  cfBuf[cBase + 1u] = vec4<f32>(c1, cfBuf[cBase + 1u].w);
  cfBuf[cBase + 2u] = vec4<f32>(c2, 0.0);
}
`;
