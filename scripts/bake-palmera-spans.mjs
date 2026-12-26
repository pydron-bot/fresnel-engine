/**
 * Deterministic baked-light builder for all 15 spans of Palmera (`palmera.json` `terrain.spans`).
 *
 * Reads real span geometry + real streetlamp/pier_lamp props from `examples/public/assets/curbside/maps/palmera.json`,
 * constructs an axis-aligned approximation of all 15 decks + piers + water/ground planes + 3 tight 3D probe grids
 * (`skyway`, `canals`, `pier`), bakes twice via `bakeSceneLight()` to verify identical SHA-256 bytes, writes
 * `examples/public/assets/baked/palmera_spans.fblt`, and reports EXACT measured file & GPU VRAM bytes.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const palmeraPath = path.join(root, 'examples/public/assets/curbside/maps/palmera.json');
const outFblt = path.join(root, 'examples/public/assets/baked/palmera_spans.fblt');
const outSpec = path.join(root, 'examples/features/baked-light/palmera-spans-spec.json');
const tmpBundle = '/dev/shm/pw-tmp/bakedLight.palmera.mjs';
const cpuModPath = '/dev/shm/pw-tmp/bakedLight.palmera.cpu.mjs';
fs.mkdirSync(path.dirname(tmpBundle), { recursive: true });
fs.mkdirSync(path.dirname(outFblt), { recursive: true });

await build({
  entryPoints: [path.join(root, 'src/webgpu/lighting/bakedLight.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: tmpBundle,
  external: ['three/webgpu', 'three/tsl'],
  logLevel: 'silent',
});

const modSrc = fs.readFileSync(tmpBundle, 'utf8')
  .replace(/import\s+\*\s+as\s+THREE\s+from\s+["']three\/webgpu["'];?/g, 'const THREE = { Color: class { constructor(){} }, DataTexture: class {}, RGBAFormat: 0, UnsignedByteType: 0, ClampToEdgeWrapping: 0, LinearFilter: 0, NearestFilter: 0 };')
  .replace(/import\s+\{[^}]+\}\s+from\s+["']three\/tsl["'];?/g, 'const clamp=0,float=0,floor=0,Fn=()=>()=>0,max=0,min=0,mix=0,normalWorldGeometry=0,positionWorld=0,step=0,texture=0,uniform=()=>0,uv=0,vec2=0,vec3=0,vec4=0;');
fs.writeFileSync(cpuModPath, modSrc);
const { bakeSceneLight, encodeFblt, bakedFileGpuBytes, probeGridTextureDims } = await import('file://' + cpuModPath);

const palm = JSON.parse(fs.readFileSync(palmeraPath, 'utf8'));
const spans = palm.terrain.spans;
const boxes = [];
const lamps = [];

// 5 x 3 atlas grid for 15 spans inside 512x256 with >= 4 px gap between rects (for 2 px dilated gutters)
const atlasW = 512;
const atlasH = 256;
const cols = 5;
const rows = 3;
const padU = 4 / atlasW;
const padV = 4 / atlasH;

// Water / ground sea floor covering all 3 span corridors so bounce rays reflect real sea/road color
boxes.push({ id: 'sea_skyway', min: [-680, -0.5, -600], max: [640, 0.0, -390], albedo: [0.16, 0.36, 0.44] });
boxes.push({ id: 'ground_canals', min: [70, -0.5, -310], max: [260, 0.0, 300], albedo: [0.34, 0.38, 0.39] });
boxes.push({ id: 'sea_pier', min: [-560, -0.5, 10], max: [-200, 0.0, 115], albedo: [0.12, 0.38, 0.46] });

const realLamps = (palm.props || []).filter((p) => p.kind === 'streetlamp' || p.kind === 'pier_lamp');

function addRectForSpan(idx) {
  const c = idx % cols;
  const r = Math.floor(idx / cols);
  return [
    +(c / cols + padU).toFixed(4),
    +(r / rows + padV).toFixed(4),
    +((c + 1) / cols - padU).toFixed(4),
    +((r + 1) / rows - padV).toFixed(4),
  ];
}

// Compute real deck heights matching Palmera (`skyway` y:[y0,y1], `bridge`/`bay` rise + base 1.9, `pier` y:[y0,y1])
spans.forEach((sp, idx) => {
  const [ax, az] = sp.from;
  const [bx, bz] = sp.to;
  const halfW = (sp.width || 20) * 0.5;
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  const y0 = sp.y ? sp.y[0] : 1.9 + (sp.rise || 2.0) * 0.85;
  const y1 = sp.y ? sp.y[1] : 1.9 + (sp.rise || 2.0) * 0.85;
  const yMid = Math.max(2.0, (y0 + y1) * 0.5);
  const thick = sp.id.startsWith('pier') ? 0.7 : sp.id.startsWith('skyway') ? 1.5 : 1.0;

  const minX = Math.min(ax, bx) - (Math.abs(dz) > Math.abs(dx) ? halfW : 0);
  const maxX = Math.max(ax, bx) + (Math.abs(dz) > Math.abs(dx) ? halfW : 0);
  const minZ = Math.min(az, bz) - (Math.abs(dx) >= Math.abs(dz) ? halfW : 0);
  const maxZ = Math.max(az, bz) + (Math.abs(dx) >= Math.abs(dz) ? halfW : 0);

  const deckAlbedo = sp.id.startsWith('pier')
    ? [0.58, 0.44, 0.31]
    : sp.id.startsWith('skyway')
      ? [0.64, 0.65, 0.63]
      : [0.68, 0.64, 0.58];

  boxes.push({
    id: `span_${sp.id}`,
    min: [minX, yMid - thick, minZ],
    max: [maxX, yMid, maxZ],
    albedo: deckAlbedo,
    faces: { ny: addRectForSpan(idx) },
  });

  // Add realistic concrete piers / abutments / timber piles underneath each span
  const pierCount = sp.id.startsWith('skyway') ? Math.max(3, Math.round(len / 42)) : sp.id.startsWith('pier') ? Math.max(4, Math.round(len / 28)) : 4;
  for (let i = 0; i < pierCount; i++) {
    const t = pierCount > 1 ? 0.08 + 0.84 * (i / (pierCount - 1)) : 0.5;
    const px = ax + dx * t;
    const pz = az + dz * t;
    const nx = -dz / (len || 1);
    const nz = dx / (len || 1);
    for (const side of [-0.58, 0.58]) {
      const cx = px + nx * halfW * side;
      const cz = pz + nz * halfW * side;
      const r = sp.id.startsWith('pier') ? 0.45 : sp.id.startsWith('skyway') ? 1.15 : 0.9;
      boxes.push({
        id: `pier_${sp.id}_${i}_${side < 0 ? 'l' : 'r'}`,
        min: [cx - r, 0.0, cz - r],
        max: [cx + r, yMid - thick, cz + r],
        albedo: deckAlbedo,
      });
    }
  }

  // Add under-deck soffit lamps (matches real Palmera bridge/skyway night lighting)
  const lampCount = Math.max(2, Math.round(len / 55));
  for (let i = 0; i < lampCount; i++) {
    const t = (i + 0.5) / lampCount;
    const lx = ax + dx * t;
    const lz = az + dz * t;
    lamps.push({
      id: `under_${sp.id}_${i}`,
      pos: [lx, Math.max(1.2, yMid - thick - 0.55), lz],
      color: sp.id.startsWith('skyway') ? [0.95, 0.82, 0.62] : [1.0, 0.8, 0.48],
      intensity: sp.id.startsWith('pier') ? 0.72 : 1.0,
      radius: sp.id.startsWith('skyway') ? 32 : 18,
    });
  }
});

// Include nearby REAL streetlamps & pier lamps from palmera.json.props
for (let i = 0; i < realLamps.length; i++) {
  const p = realLamps[i];
  const nearSpan = spans.some((sp) => {
    const mx = (sp.from[0] + sp.to[0]) * 0.5;
    const mz = (sp.from[1] + sp.to[1]) * 0.5;
    const halfLen = Math.hypot(sp.to[0] - sp.from[0], sp.to[1] - sp.from[1]) * 0.5;
    return Math.hypot(p.x - mx, p.z - mz) < halfLen + 45;
  });
  if (nearSpan) {
    lamps.push({
      id: `palm_${p.kind}_${i}`,
      pos: [p.x, p.kind === 'pier_lamp' ? 5.6 : 6.4, p.z],
      color: [1.0, 0.84, 0.56],
      intensity: 0.9,
      radius: 24,
    });
  }
}

const spec = {
  seed: 82015,
  atlasWidth: atlasW,
  atlasHeight: atlasH,
  rays: 32,
  sunNoon: [0.22, 0.94, 0.26],
  sunDusk: [-0.88, 0.22, 0.42],
  boxes,
  lamps,
  probeGrids: [
    { id: 'skyway', min: [-645, 0.6, -585], max: [605, 14.5, -398], nx: 36, ny: 6, nz: 10 },
    { id: 'canals', min: [78, 0.4, -290], max: [242, 6.5, 280], nx: 16, ny: 7, nz: 32 },
    { id: 'pier', min: [-530, 0.4, 22], max: [-222, 7.5, 98], nx: 18, ny: 6, nz: 7 },
  ],
};

fs.writeFileSync(outSpec, JSON.stringify({
  spanCount: spans.length,
  spans: spans.map((s) => s.id),
  lampCount: lamps.length,
  boxCount: boxes.length,
  probeGrids: spec.probeGrids,
}, null, 2));

const t0 = performance.now();
const bakedA = bakeSceneLight(spec);
const bytesA = encodeFblt(bakedA);
const dtA = performance.now() - t0;

const t1 = performance.now();
const bakedB = bakeSceneLight(spec);
const bytesB = encodeFblt(bakedB);
const dtB = performance.now() - t1;

const shaA = crypto.createHash('sha256').update(bytesA).digest('hex');
const shaB = crypto.createHash('sha256').update(bytesB).digest('hex');
if (shaA !== shaB) {
  console.error('DETERMINISM FAILURE:', shaA, '!=', shaB);
  process.exit(1);
}

fs.writeFileSync(outFblt, bytesA);
const gz = zlib.gzipSync(bytesA, { level: 9 });
const br = zlib.brotliCompressSync(bytesA, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } });
const gpuBytes = bakedFileGpuBytes(bakedA);
const gridReport = bakedA.probeGrids.map((g) => ({
  id: g.id,
  dims: `${g.nx}x${g.ny}x${g.nz}`,
  probes: g.nx * g.ny * g.nz,
  solidMasked: g.solid.reduce((s, v) => s + v, 0),
  texDims: probeGridTextureDims(g),
  texVramBytes: probeGridTextureDims(g).width * probeGridTextureDims(g).height * 4,
}));

console.log(JSON.stringify({
  determinism: { match: true, sha256: shaA, runAMs: +dtA.toFixed(1), runBMs: +dtB.toFixed(1) },
  spansBaked: spans.length,
  boxes: boxes.length,
  lamps: lamps.length,
  file: {
    path: path.relative(root, outFblt),
    rawBytes: bytesA.length,
    gzip9Bytes: gz.length,
    brotli11Bytes: br.length,
    rawMiB: +(bytesA.length / 1048576).toFixed(3),
    gzip9MiB: +(gz.length / 1048576).toFixed(3),
    brotli11MiB: +(br.length / 1048576).toFixed(3),
  },
  gpuVram: {
    atlasBytes: bakedA.atlas.length,
    probeTexTotalBytes: gpuBytes - bakedA.atlas.length,
    totalGpuBytes: gpuBytes,
    totalGpuMiB: +(gpuBytes / 1048576).toFixed(3),
    grids: gridReport,
  },
}, null, 2));

fs.rmSync(tmpBundle, { force: true });
fs.rmSync(cpuModPath, { force: true });
