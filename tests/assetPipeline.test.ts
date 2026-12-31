import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import {
  ASSET_BUDGETS,
  checkAssetBudget,
  formatAssetReportMarkdown,
  inspectGlbStats,
  runAssetPipeline,
} from '../src/experimental/imports/assetPipeline';

/** Build a valid minimal GLB containing an indexed subdivided grid (enough triangles for LOD simplification). */
function makeGridGlb(seg = 12): ArrayBuffer {
  const n = seg + 1;
  const pos = new Float32Array(n * n * 3);
  const norm = new Float32Array(n * n * 3);
  const uv = new Float32Array(n * n * 2);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = (i / seg - 0.5) * 2;
      const z = (j / seg - 0.5) * 2;
      pos[k * 3] = x;
      pos[k * 3 + 1] = Math.sin(x * 2) * Math.cos(z * 2) * 0.25;
      pos[k * 3 + 2] = z;
      norm[k * 3 + 1] = 1;
      uv[k * 2] = i / seg;
      uv[k * 2 + 1] = j / seg;
    }
  }
  const idx = new Uint16Array(seg * seg * 6);
  let w = 0;
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * n + i;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      idx[w++] = a; idx[w++] = c; idx[w++] = b;
      idx[w++] = b; idx[w++] = c; idx[w++] = d;
    }
  }
  const chunks = [new Uint8Array(pos.buffer), new Uint8Array(norm.buffer), new Uint8Array(uv.buffer), new Uint8Array(idx.buffer)];
  const views: Array<{ buffer: number; byteOffset: number; byteLength: number; target: number }> = [];
  let offset = 0;
  const targets = [34962, 34962, 34962, 34963];
  const padded: Uint8Array[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    views.push({ buffer: 0, byteOffset: offset, byteLength: c.byteLength, target: targets[i] });
    padded.push(c);
    const padLen = (4 - (c.byteLength % 4)) % 4;
    if (padLen) padded.push(new Uint8Array(padLen));
    offset += c.byteLength + padLen;
  }
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'grid', mesh: 0 }],
    materials: [{ name: 'mat', pbrMetallicRoughness: { baseColorFactor: [0.6, 0.7, 0.8, 1] } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: n * n, type: 'VEC3', min: [-1, -0.3, -1], max: [1, 0.3, 1] },
      { bufferView: 1, componentType: 5126, count: n * n, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: n * n, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: idx.length, type: 'SCALAR' },
    ],
    bufferViews: views,
    buffers: [{ byteLength: offset }],
  });
  const jsonBytes = new TextEncoder().encode(json);
  const jsonPad = (4 - (jsonBytes.byteLength % 4)) % 4;
  const jsonLen = jsonBytes.byteLength + jsonPad;
  const out = new Uint8Array(20 + jsonLen + 8 + offset);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, out.byteLength, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20, 20 + jsonLen);
  out.set(jsonBytes, 20);
  dv.setUint32(20 + jsonLen, offset, true);
  dv.setUint32(24 + jsonLen, 0x004e4942, true);
  let at = 28 + jsonLen;
  for (const c of padded) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out.buffer;
}

describe('assetPipeline', () => {
  it('inspects GLB stats and flags budget violations cleanly', () => {
    const ab = makeGridGlb(12);
    const stats = inspectGlbStats(ab, (b) => gzipSync(Buffer.from(b), { level: 9 }).byteLength);
    expect(stats.triangles).toBe(288);
    expect(stats.vertices).toBe(169);
    expect(stats.materials).toBe(1);
    expect(stats.compressed).toBe(false);
    expect(checkAssetBudget(stats, 'phone').passed).toBe(true);
    const tight = checkAssetBudget(stats, { ...ASSET_BUDGETS.phone, maxTriangles: 100 });
    expect(tight.passed).toBe(false);
    expect(tight.violations[0]?.metric).toBe('maxTriangles');
  });

  it('packs with meshopt, generates LODs, checks budget, and formats markdown', async () => {
    await MeshoptEncoder.ready;
    const ab = makeGridGlb(16);
    const res = await runAssetPipeline(ab, {
      fileName: 'grid.glb',
      tier: 'phone',
      meshopt: MeshoptEncoder,
      quantize: true,
      lods: [{ share: 0.5, error: 0.02 }, { share: 0.25, error: 0.05 }],
      gzipSize: (b) => gzipSync(Buffer.from(b), { level: 9 }).byteLength,
    });
    expect(res.report.after.compressed).toBe(true);
    expect(res.report.after.extensionsUsed).toContain('EXT_meshopt_compression');
    expect(res.report.lodTriangles.length).toBeGreaterThanOrEqual(2);
    expect(res.report.budget.passed).toBe(true);
    const md = formatAssetReportMarkdown([res.report]);
    expect(md).toContain('grid.glb');
    expect(md).toContain('PASS');
  });
});
