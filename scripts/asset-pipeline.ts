/**
 * Command-line GLB asset pipeline (`npm run asset:pack`):
 *
 *   npm run asset:pack -- <file.glb|dir>... [--out=DIR] [--tier=phone|low|medium|high|ultra]
 *     [--lods=0.5,0.25] [--no-meshopt] [--no-quantize] [--ktx2] [--json=FILE] [--md=FILE]
 *
 * Turns source GLBs into game-ready files with meshopt compression, optional KTX2 textures (when `ktx2-encoder`
 * is installed), simplified LODs, budget checks, and a Markdown/JSON savings report.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { QualityTier } from '../src/core/quality';
import {
  formatAssetReportMarkdown,
  runAssetPipeline,
  type AssetPipelineReport,
  type MeshPacker,
  type TexturePacker,
} from '../src/experimental/imports/assetPipeline';

const rawArgs = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const hit = rawArgs.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  return hit.includes('=') ? hit.slice(hit.indexOf('=') + 1) : 'true';
};
const inputs = rawArgs.filter((a) => !a.startsWith('--'));
if (!inputs.length) {
  console.error('Usage: npm run asset:pack -- <file.glb|dir>... [--out=DIR] [--tier=phone] [--lods=0.5,0.25] [--no-meshopt] [--no-quantize] [--ktx2] [--json=FILE] [--md=FILE]');
  process.exit(1);
}

const tier = (flag('tier') ?? 'phone') as QualityTier;
const outDir = flag('out') ? resolve(flag('out')!) : null;
const useMeshopt = flag('no-meshopt') !== 'true';
const useQuantize = flag('no-quantize') !== 'true';
const wantKtx2 = flag('ktx2') === 'true';
const lodShares = (flag('lods') ?? '0.5,0.25')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => Number.isFinite(n) && n > 0 && n < 1);
const lods = lodShares.map((share, i) => ({ share, error: i === 0 ? 0.01 : 0.03 * i }));

const loadMeshopt = async (): Promise<MeshPacker | undefined> => {
  if (!useMeshopt) return undefined;
  try {
    const mod = await import('meshoptimizer/encoder');
    const enc = (mod as unknown as { MeshoptEncoder: MeshPacker }).MeshoptEncoder;
    await enc.ready;
    return enc;
  } catch {
    console.warn('[asset-pipeline] meshoptimizer not available: writing uncompressed GLB');
    return undefined;
  }
};

const loadKtx2 = async (): Promise<TexturePacker | undefined> => {
  if (!wantKtx2) return undefined;
  try {
    const modName = 'ktx2-encoder';
    const mod = await import(/* @vite-ignore */ modName);
    const encodeToKTX2 = (mod as { encodeToKTX2?: (data: Uint8Array, o: unknown) => Promise<Uint8Array> }).encodeToKTX2;
    if (typeof encodeToKTX2 !== 'function') return undefined;
    return {
      id: 'ktx2-encoder-auto-v1',
      async pack(picture, opts) {
        return await encodeToKTX2(picture, { isSRGB: opts.color, isNormalMap: opts.normal, generateMipmaps: true });
      },
    };
  } catch {
    console.warn('[asset-pipeline] ktx2-encoder not installed: textures stay embedded as-is (install ktx2-encoder to enable KTX2 encoding)');
    return undefined;
  }
};

const files: string[] = [];
const walk = (p: string) => {
  if (!existsSync(p)) throw new Error(`Input not found: ${p}`);
  if (statSync(p).isFile()) {
    if (p.toLowerCase().endsWith('.glb')) files.push(resolve(p));
    return;
  }
  for (const name of readdirSync(p).sort()) walk(join(p, name));
};
for (const inp of inputs) walk(resolve(inp));

const meshopt = await loadMeshopt();
const textures = await loadKtx2();
const gzipSize = (b: ArrayBuffer) => gzipSync(Buffer.from(b), { level: 9 }).byteLength;

if (outDir) mkdirSync(outDir, { recursive: true });
const reports: AssetPipelineReport[] = [];
for (const file of files) {
  const buf = readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const res = await runAssetPipeline(ab, {
    fileName: basename(file),
    tier,
    meshopt,
    textures,
    ...(wantKtx2 ? { textureTarget: { format: 'ktx2' as const } } : {}),
    quantize: useQuantize,
    lods,
    gzipSize,
  });
  reports.push(res.report);
  if (outDir) writeFileSync(join(outDir, basename(file)), Buffer.from(res.glb));
}

const md = formatAssetReportMarkdown(reports);
console.log(md);
if (flag('json')) writeFileSync(resolve(flag('json')!), JSON.stringify({ tier, generatedAt: new Date().toISOString(), reports }, null, 2));
if (flag('md')) writeFileSync(resolve(flag('md')!), `${md}\n`);
