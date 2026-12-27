/**
 * Deterministic CLI baked-light runner (Job 79 trial).
 *
 * Uses esbuild (bundled with Vite) to load `src/webgpu/lighting/bakedLight.ts` directly with zero extra deps.
 * Runs the bake TWICE with the same scene + seed and verifies identical SHA-256 digests ("same scene, same bytes").
 * Prints exact raw / gzip-9 / brotli sizes AND a real-data estimate for all of Palmera (`palmera.json`).
 *
 * Usage:
 *   node scripts/bake-light.mjs [sceneJson] [outFblt]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scenePath = path.resolve(root, process.argv[2] ?? 'examples/features/baked-light/trial-scene.json');
const outPath = path.resolve(root, process.argv[3] ?? 'examples/public/assets/baked/j79_trial.fblt');
const tmpBundle = '/dev/shm/pw-tmp/bakedLight.cli.mjs';
fs.mkdirSync(path.dirname(tmpBundle), { recursive: true });
fs.mkdirSync(path.dirname(outPath), { recursive: true });

await build({
  entryPoints: [path.join(root, 'src/webgpu/lighting/bakedLight.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: tmpBundle,
  external: ['three/webgpu', 'three/tsl'],
  logLevel: 'silent',
});

// Shim `three/webgpu` & `three/tsl` only for pure-CPU baker functions
const shim = `
import { bakeSceneLight, encodeFblt, decodeFblt } from ${JSON.stringify('file://' + tmpBundle)};
export { bakeSceneLight, encodeFblt, decodeFblt };
`;
// Inject stub modules via data URLs if needed? Check directly via node import with loader hook:
const modSrc = fs.readFileSync(tmpBundle, 'utf8')
  .replace(/from\s+"three\/webgpu";?/g, 'from "data:text/javascript,export default {};";')
  .replace(/from\s+\*?\s*"three\/webgpu";?/g, 'from "data:text/javascript,export default {};";')
  .replace(/import\s+\*\s+as\s+THREE\s+from\s+["']three\/webgpu["'];?/g, 'const THREE = { Color: class { constructor(){} }, DataTexture: class {}, RGBAFormat: 0, UnsignedByteType: 0, ClampToEdgeWrapping: 0, LinearFilter: 0 };')
  .replace(/import\s+\{[^}]+\}\s+from\s+["']three\/tsl["'];?/g, 'const clamp=0,float=0,floor=0,Fn=()=>()=>0,max=0,min=0,mix=0,normalWorldGeometry=0,positionWorld=0,step=0,texture=0,uniform=()=>0,uv=0,vec2=0,vec3=0,vec4=0;');
const cpuModPath = '/dev/shm/pw-tmp/bakedLight.cpu.mjs';
fs.writeFileSync(cpuModPath, modSrc);
const { bakeSceneLight, encodeFblt } = await import('file://' + cpuModPath);

const spec = JSON.parse(fs.readFileSync(scenePath, 'utf8'));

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

fs.writeFileSync(outPath, bytesA);
const gz = zlib.gzipSync(bytesA, { level: 9 });
const br = zlib.brotliCompressSync(bytesA, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } });

// Compute exact atlas-only compression vs probe-only bytes
const atlasGz = zlib.gzipSync(bakedA.atlas, { level: 9 });
const atlasBr = zlib.brotliCompressSync(bakedA.atlas, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } });
const tintGz = zlib.gzipSync(bakedA.tint, { level: 9 });
const probeTotalBytes = bakedA.probeGrids.reduce((s, g) => s + g.data.length + g.solid.length + g.tint.length, 0);
const solidCount = bakedA.probeGrids.reduce((s, g) => s + g.solid.reduce((a, b) => a + b, 0), 0);
const probeCount = bakedA.probeGrids.reduce((s, g) => s + g.nx * g.ny * g.nz, 0);

// Real Palmera stats from palmera.json
const palmeraPath = path.join(root, 'examples/public/assets/curbside/maps/palmera.json');
const palm = JSON.parse(fs.readFileSync(palmeraPath, 'utf8'));
let bldgArea = 0;
for (const l of palm.lots) {
  const w = l.w || 10, d = l.d || 10, h = l.h || 8;
  bldgArea += w * d + 2 * (w + d) * h;
}
let pierArea = 0;
for (const p of palm.piers) pierArea += (p.length || 20) * (p.width || 6) * 2;
let spanArea = 0;
for (const sp of (palm.terrain?.spans ?? [])) {
  const len = Math.hypot(sp.to[0] - sp.from[0], sp.to[1] - sp.from[1]);
  spanArea += len * (sp.width || 16) * 2; // deck + underside
}
const totalTownArea = bldgArea + pierArea + spanArea;
const ratio = atlasGz.length / bakedA.atlas.length;
const ratioBr = atlasBr.length / bakedA.atlas.length;

// Palmera Format A (1x RGBA8: Sky, NoonBounce, DuskBounce, Lamp) at 1024x1024 (~0.57 m/texel built surfaces)
// & 2048x1024 (~0.40 m/texel) + 64x8x48 probe grid (24,576 probes)
const townAtlas1024Raw = 1024 * 1024 * 4;
const townAtlas2048Raw = 2048 * 1024 * 4;
const townProbesCount = 64 * 8 * 48; // ~16 m spacing across 1024x768 m built core
const townProbesRaw = townProbesCount * (4 + 1 + 3);
const townProbesGzEst = Math.round(townProbesRaw * 0.42);
const townTint512Raw = 512 * 512 * 3;
const townTint512GzEst = Math.round(townTint512Raw * (tintGz.length / bakedA.tint.length));

// Format B comparison: 4 separate RGB(A8) layers at 1024x1024
const townFmtBRaw = townAtlas1024Raw * 4 + townProbesRaw;

console.log(JSON.stringify({
  determinism: { match: shaA === shaB, sha256: shaA, runAMs: +dtA.toFixed(1), runBMs: +dtB.toFixed(1) },
  trialFile: {
    path: path.relative(root, outPath),
    rawBytes: bytesA.length,
    gzipBytes: gz.length,
    brotliBytes: br.length,
    atlasRawBytes: bakedA.atlas.length,
    atlasGzipBytes: atlasGz.length,
    atlasBrotliBytes: atlasBr.length,
    atlasGzipRatio: +ratio.toFixed(3),
    atlasBrotliRatio: +ratioBr.toFixed(3),
    tintRawBytes: bakedA.tint.length,
    tintGzipBytes: tintGz.length,
    probeRawBytes: probeTotalBytes,
    probeCount,
    solidProbesMasked: solidCount,
  },
  palmeraRealData: {
    lots: palm.lots.length,
    bldgSurfaceM2: Math.round(bldgArea),
    pierSurfaceM2: Math.round(pierArea),
    spanDeckUndersideM2: Math.round(spanArea),
    totalBuiltM2: Math.round(totalTownArea),
    streetlamps: palm.props.filter((p) => /lamp/i.test(p.kind || '')).length,
  },
  palmeraEstimate: {
    formatA_1024x1024_RGBA8: {
      texelM: +Math.sqrt(totalTownArea / (1024 * 1024)).toFixed(2),
      vramMB: +((townAtlas1024Raw + townProbesRaw) / 1048576).toFixed(2),
      vramWithTintMB: +((townAtlas1024Raw + townProbesRaw + townTint512Raw) / 1048576).toFixed(2),
      dlGzipMB: +((townAtlas1024Raw * ratio + townProbesGzEst) / 1048576).toFixed(2),
      dlBrotliMB: +((townAtlas1024Raw * ratioBr + townProbesGzEst * 0.85) / 1048576).toFixed(2),
      dlWithTintGzipMB: +((townAtlas1024Raw * ratio + townProbesGzEst + townTint512GzEst) / 1048576).toFixed(2),
      extraTextureReads: 1,
      extraDraws: 0,
    },
    formatA_2048x1024_RGBA8: {
      texelM: +Math.sqrt(totalTownArea / (2048 * 1024)).toFixed(2),
      vramMB: +((townAtlas2048Raw + townProbesRaw) / 1048576).toFixed(2),
      dlGzipMB: +((townAtlas2048Raw * ratio + townProbesGzEst) / 1048576).toFixed(2),
      dlBrotliMB: +((townAtlas2048Raw * ratioBr + townProbesGzEst * 0.85) / 1048576).toFixed(2),
    },
    formatB_4xRGB_1024x1024: {
      vramMB: +(townFmtBRaw / 1048576).toFixed(2),
      dlGzipMB: +((townAtlas1024Raw * 4 * ratio + townProbesGzEst) / 1048576).toFixed(2),
      extraTextureReads: 4,
      note: 'Exceeds 8 MB VRAM limit (16.2 MB raw)',
    },
  },
}, null, 2));

fs.rmSync(tmpBundle, { force: true });
fs.rmSync(cpuModPath, { force: true });
void shim;
