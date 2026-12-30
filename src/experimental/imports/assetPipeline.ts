/**
 * Unified GLB asset pipeline (`runAssetPipeline`): wraps {@link buildModel} with meshopt compression,
 * optional KTX2/WebP texture packing, LOD generation, tier budget checks, and a savings report.
 */
import type { QualityTier } from '../../core/quality';
import { buildModel, type MeshPacker, type TexturePacker } from './buildModel';
import { MemoryBuildCache, type BuildCache } from './buildSteps';
import type { ModelBuild } from './modelSetup';
import { projectRef } from '../projectManifest';
import { firstImport } from './reimport';

export interface AssetBudget {
  readonly maxTriangles: number;
  readonly maxVertices: number;
  readonly maxMaterials: number;
  readonly maxTextures: number;
  readonly maxRawBytes: number;
  readonly maxGzipBytes: number;
}

/** Per-asset budgets by quality tier (designed for games like Curbside & Mơ). */
export const ASSET_BUDGETS: Readonly<Record<QualityTier, AssetBudget>> = {
  phone: { maxTriangles: 45_000, maxVertices: 65_000, maxMaterials: 16, maxTextures: 8, maxRawBytes: 1_800_000, maxGzipBytes: 900_000 },
  low: { maxTriangles: 75_000, maxVertices: 100_000, maxMaterials: 24, maxTextures: 12, maxRawBytes: 2_500_000, maxGzipBytes: 1_200_000 },
  medium: { maxTriangles: 140_000, maxVertices: 180_000, maxMaterials: 32, maxTextures: 16, maxRawBytes: 4_000_000, maxGzipBytes: 2_000_000 },
  high: { maxTriangles: 260_000, maxVertices: 320_000, maxMaterials: 48, maxTextures: 24, maxRawBytes: 8_000_000, maxGzipBytes: 4_000_000 },
  ultra: { maxTriangles: 500_000, maxVertices: 600_000, maxMaterials: 64, maxTextures: 32, maxRawBytes: 16_000_000, maxGzipBytes: 8_000_000 },
};

export interface GlbStats {
  triangles: number;
  vertices: number;
  meshes: number;
  materials: number;
  textures: number;
  imageBytes: number;
  rawBytes: number;
  gzipBytes: number | null;
  extensionsUsed: string[];
  compressed: boolean;
}

export interface BudgetViolation {
  metric: keyof AssetBudget;
  actual: number;
  limit: number;
}

export interface BudgetCheckResult {
  tier: QualityTier | 'custom';
  passed: boolean;
  violations: BudgetViolation[];
}

export interface AssetPipelineOptions {
  /** Friendly asset filename (used in the report and setup). */
  fileName: string;
  /** Quality tier budget preset (default `'phone'`). */
  tier?: QualityTier;
  /** Custom budget override. */
  budget?: AssetBudget;
  /** Enable `EXT_meshopt_compression` when `meshopt` packer is supplied (default `true`). */
  meshopt?: MeshPacker;
  /** Optional KTX2/WebP texture encoder (default `undefined`). */
  textures?: TexturePacker;
  /** Requested texture output format/size when a `textures` encoder is available. */
  textureTarget?: { format: 'ktx2' | 'webp'; size?: number };
  /** Enable `KHR_mesh_quantization` / smaller vertex numbers (default `true`). */
  quantize?: boolean;
  /** LOD levels to build (default `[{ share: 0.5, error: 0.01 }, { share: 0.25, error: 0.03 }]`). */
  lods?: { share: number; error: number }[];
  /** Optional gzip byte calculator (e.g. Node's `zlib.gzipSync`). */
  gzipSize?: (bytes: ArrayBuffer) => number;
  /** Optional build cache (default fresh `MemoryBuildCache`). */
  cache?: BuildCache;
}

export interface AssetPipelineReport {
  fileName: string;
  tier: QualityTier | 'custom';
  elapsedMs: number;
  before: GlbStats;
  after: GlbStats;
  lodTriangles: number[];
  rawSavedBytes: number;
  rawSavedPct: number;
  gzipSavedBytes: number | null;
  gzipSavedPct: number | null;
  budget: BudgetCheckResult;
  issues: string[];
}

export interface AssetPipelineResult {
  glb: ArrayBuffer;
  report: AssetPipelineReport;
  made: Record<string, number>;
  kept: Record<string, number>;
}

const DEFAULT_LODS = [
  { share: 0.5, error: 0.01 },
  { share: 0.25, error: 0.03 },
];

/** Inspect triangles, vertices, textures, embedded image bytes, and extensions of any GLB buffer (including meshopt fallback buffers). */
export function inspectGlbStats(bytes: ArrayBuffer, gzipSize?: (b: ArrayBuffer) => number): GlbStats {
  if (bytes.byteLength < 20) throw new Error('GLB file is truncated');
  const dv = new DataView(bytes);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Not a GLB file');
  const jsonLen = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== 0x4e4f534a || 20 + jsonLen > bytes.byteLength) throw new Error('Invalid GLB JSON chunk');
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, jsonLen))) as {
    accessors?: Array<{ count?: number }>;
    meshes?: Array<{ primitives?: Array<{ mode?: number; indices?: number; attributes?: Record<string, number> }> }>;
    bufferViews?: Array<{ byteLength?: number }>;
    images?: Array<{ bufferView?: number }>;
    materials?: unknown[];
    textures?: unknown[];
    extensionsUsed?: string[];
  };
  const accessors = doc.accessors ?? [];
  const meshes = doc.meshes ?? [];
  let triangles = 0;
  let vertices = 0;
  for (const mesh of meshes) {
    for (const prim of mesh.primitives ?? []) {
      const mode = prim.mode ?? 4;
      const posCount = prim.attributes?.POSITION !== undefined ? (accessors[prim.attributes.POSITION]?.count ?? 0) : 0;
      vertices += posCount;
      if (mode === 4) {
        const idxCount = prim.indices !== undefined ? (accessors[prim.indices]?.count ?? 0) : posCount;
        triangles += Math.floor(idxCount / 3);
      }
    }
  }
  const views: Array<{ byteLength?: number }> = doc.bufferViews ?? [];
  let imageBytes = 0;
  for (const img of (doc.images ?? []) as Array<{ bufferView?: number }>) {
    if (img.bufferView !== undefined) imageBytes += views[img.bufferView]?.byteLength ?? 0;
  }
  const extensionsUsed: string[] = Array.isArray(doc.extensionsUsed) ? [...doc.extensionsUsed] : [];
  const compressed = extensionsUsed.some((e) => e.includes('meshopt') || e.includes('draco') || e === 'KHR_texture_basisu');
  return {
    triangles,
    vertices,
    meshes: meshes.length,
    materials: (doc.materials ?? []).length,
    textures: (doc.textures ?? []).length,
    imageBytes,
    rawBytes: bytes.byteLength,
    gzipBytes: gzipSize ? gzipSize(bytes) : null,
    extensionsUsed,
    compressed,
  };
}

/** Validate a GLB's stats against a quality tier preset or explicit budget. */
export function checkAssetBudget(stats: GlbStats, tierOrBudget: QualityTier | AssetBudget = 'phone'): BudgetCheckResult {
  const tier: QualityTier | 'custom' = typeof tierOrBudget === 'string' ? tierOrBudget : 'custom';
  const b = typeof tierOrBudget === 'string' ? ASSET_BUDGETS[tierOrBudget] : tierOrBudget;
  const violations: BudgetViolation[] = [];
  const check = (metric: keyof AssetBudget, actual: number | null) => {
    if (actual === null) return;
    if (actual > b[metric]) violations.push({ metric, actual, limit: b[metric] });
  };
  check('maxTriangles', stats.triangles);
  check('maxVertices', stats.vertices);
  check('maxMaterials', stats.materials);
  check('maxTextures', stats.textures);
  check('maxRawBytes', stats.rawBytes);
  check('maxGzipBytes', stats.gzipBytes);
  return { tier, passed: violations.length === 0, violations };
}

const pct = (before: number, after: number): number => (before > 0 ? +(((before - after) / before) * 100).toFixed(1) : 0);

/**
 * Run the full GLB asset pipeline (meshopt, optional KTX2/WebP textures, LODs, budget check, savings report).
 * Safe in both Node and browser environments.
 */
export async function runAssetPipeline(bytes: ArrayBuffer, options: AssetPipelineOptions): Promise<AssetPipelineResult> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const tier = options.tier ?? 'phone';
  const before = inspectGlbStats(bytes, options.gzipSize);
  const setup = firstImport(bytes, projectRef('model', 'a-assetpipeline000'), options.fileName);
  const build: ModelBuild = {
    quantize: options.quantize !== false,
    meshopt: Boolean(options.meshopt),
    lods: options.lods ?? DEFAULT_LODS,
    ...(options.textureTarget ? { textures: options.textureTarget } : {}),
  };
  setup.build = build;

  const built = await buildModel(bytes, setup, {
    cache: options.cache ?? new MemoryBuildCache(),
    meshopt: options.meshopt,
    textures: options.textures,
  });
  const after = inspectGlbStats(built.glb, options.gzipSize);
  const budget = checkAssetBudget(after, options.budget ?? tier);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const gzipSavedBytes = before.gzipBytes !== null && after.gzipBytes !== null ? before.gzipBytes - after.gzipBytes : null;
  const gzipSavedPct = before.gzipBytes !== null && after.gzipBytes !== null ? pct(before.gzipBytes, after.gzipBytes) : null;

  return {
    glb: built.glb,
    made: built.made,
    kept: built.kept,
    report: {
      fileName: options.fileName,
      tier: options.budget ? 'custom' : tier,
      elapsedMs: Math.round(t1 - t0),
      before,
      after,
      lodTriangles: built.triangles,
      rawSavedBytes: before.rawBytes - after.rawBytes,
      rawSavedPct: pct(before.rawBytes, after.rawBytes),
      gzipSavedBytes,
      gzipSavedPct,
      budget,
      issues: built.issues,
    },
  };
}

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;

/** Format one or more {@link AssetPipelineReport} entries as a concise Markdown savings table. */
export function formatAssetReportMarkdown(reports: readonly AssetPipelineReport[]): string {
  const lines = [
    '| Asset | Raw Before | Raw After | Raw Saved | Gzip Before | Gzip After | Gzip Saved | LOD Triangles | Budget | Notes |',
    '|---|---:|---:|---:|---:|---:|---:|---|---|---|',
  ];
  let sumRaw0 = 0, sumRaw1 = 0, sumGz0 = 0, sumGz1 = 0;
  let hasGz = false;
  for (const r of reports) {
    sumRaw0 += r.before.rawBytes;
    sumRaw1 += r.after.rawBytes;
    if (r.before.gzipBytes !== null && r.after.gzipBytes !== null) {
      hasGz = true;
      sumGz0 += r.before.gzipBytes;
      sumGz1 += r.after.gzipBytes;
    }
    const gzB = r.before.gzipBytes !== null ? kb(r.before.gzipBytes) : '—';
    const gzA = r.after.gzipBytes !== null ? kb(r.after.gzipBytes) : '—';
    const gzS = r.gzipSavedPct !== null ? `${r.gzipSavedPct}%` : '—';
    const lods = r.lodTriangles.length ? r.lodTriangles.join(' / ') : String(r.before.triangles);
    const bud = r.budget.passed ? 'PASS' : `FAIL (${r.budget.violations.map((v) => `${v.metric}: ${v.actual}>${v.limit}`).join(', ')})`;
    const notes = r.issues.join('; ') || (r.after.extensionsUsed.join(', ') || 'plain GLB');
    lines.push(`| \`${r.fileName}\` | ${kb(r.before.rawBytes)} | ${kb(r.after.rawBytes)} | **${r.rawSavedPct}%** | ${gzB} | ${gzA} | **${gzS}** | ${lods} | ${bud} | ${notes} |`);
  }
  lines.push(`| **TOTAL (${reports.length})** | **${kb(sumRaw0)}** | **${kb(sumRaw1)}** | **${pct(sumRaw0, sumRaw1)}%** | ${hasGz ? `**${kb(sumGz0)}**` : '—'} | ${hasGz ? `**${kb(sumGz1)}**` : '—'} | ${hasGz ? `**${pct(sumGz0, sumGz1)}%**` : '—'} | — | — | — |`);
  return lines.join('\n');
}
