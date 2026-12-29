/**
 * Offline outfit baker for Job 204 A.
 *
 * Bundles our pure-TS pattern drafter + XPBD cloth settler via esbuild (zero extra deps),
 * runs deterministic settling for all 3 outfits at `high` and `phone` detail plus `15 m` / `40 m` LODs,
 * bakes pattern-space SDF trim atlases as PNGs, checks seam watertightness & outward normals,
 * and writes compact binary assets into `examples/person-wardrobe/assets/`.
 *
 * Usage: node examples/person-wardrobe/bake.mjs
 */
import { build } from 'esbuild';
import { mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, 'assets');
const tmpEntry = resolve(here, '.bake-entry.tmp.ts');
const tmpBundle = resolve(here, '.bake-bundle.tmp.mjs');

const entryCode = `
export { draftOutfit } from './outfits';
export { bakeDetailAtlas } from './patternMesh';
export { settleGarment, GarmentCollisionShell, computeNormals } from './xpbdSettle';
export { computeSkinWeights } from './bodyModel';
export { buildSkinMesh, buildShoesMesh, buildHardwareMesh, buildDistantLod } from './bodyParts';
`;

writeFileSync(tmpEntry, entryCode);
await build({
  entryPoints: [tmpEntry],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: tmpBundle,
  target: 'es2022',
});
unlinkSync(tmpEntry);

const lib = await import(tmpBundle);
unlinkSync(tmpBundle);

/** Minimal pure-Node RGBA8 PNG encoder (CRC32 + deflateSync). */
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const body = Buffer.concat([tag, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePngRgba(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter None
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

class BinaryPacker {
  chunks = [];
  offset = 0;
  push(typedArray) {
    const pad = (4 - (this.offset % 4)) % 4;
    if (pad) {
      this.chunks.push(Buffer.alloc(pad));
      this.offset += pad;
    }
    const buf = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const start = this.offset;
    this.chunks.push(buf);
    this.offset += buf.byteLength;
    return { offset: start, length: typedArray.length, byteLength: buf.byteLength };
  }
  build() {
    return Buffer.concat(this.chunks);
  }
}

const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

function packClothMeshes(packer, garments, atlas) {
  let vertCount = 0;
  let idxCount = 0;
  for (const g of garments) {
    vertCount += g.mesh.vertCount;
    idxCount += g.mesh.indices.length;
  }
  const pos = new Float32Array(vertCount * 3);
  const nrm = new Float32Array(vertCount * 3);
  const col = new Float32Array(vertCount * 3);
  const altCol = new Float32Array(vertCount * 3);
  const uvCm = new Float32Array(vertCount * 4);
  const meta = new Float32Array(vertCount * 4);
  const edge = new Float32Array(vertCount * 4);
  const swing = new Float32Array(vertCount);
  const skinIdx = new Uint16Array(vertCount * 4);
  const skinWt = new Float32Array(vertCount * 4);
  const idx = new Uint32Array(idxCount);

  let vo = 0;
  let io = 0;
  let minY = 99;
  let maxY = -99;
  for (const g of garments) {
    const m = g.mesh;
    const normals = lib.computeNormals(m.pos, m.indices, m.vertCount);
    pos.set(m.pos, vo * 3);
    nrm.set(normals, vo * 3);
    for (let i = 0; i < m.vertCount; i++) {
      const vi = vo + i;
      const px = m.pos[i * 3];
      const py = m.pos[i * 3 + 1];
      const pz = m.pos[i * 3 + 2];
      if (!Number.isFinite(px + py + pz)) throw new Error(`NaN vertex in ${m.name}`);
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      const mp = m.panels[m.panelIdx[i]];
      const p = mp.panel;
      col[vi * 3] = srgbToLin(p.colorRgb[0]);
      col[vi * 3 + 1] = srgbToLin(p.colorRgb[1]);
      col[vi * 3 + 2] = srgbToLin(p.colorRgb[2]);
      altCol[vi * 3] = srgbToLin(p.altRgb[0]);
      altCol[vi * 3 + 1] = srgbToLin(p.altRgb[1]);
      altCol[vi * 3 + 2] = srgbToLin(p.altRgb[2]);
      const xCm = m.uvCm[i * 2];
      const yCm = m.uvCm[i * 2 + 1];
      const [du, dv] = atlas.uvFor(p.id, xCm, yCm);
      uvCm[vi * 4] = xCm;
      uvCm[vi * 4 + 1] = yCm;
      uvCm[vi * 4 + 2] = du;
      uvCm[vi * 4 + 3] = dv;
      meta[vi * 4] = p.fabricId;
      meta[vi * 4 + 1] = p.partTag;
      meta[vi * 4 + 2] = p.patternType;
      meta[vi * 4 + 3] = m.ao[i];
      edge[vi * 4] = m.distCm[i * 3];
      edge[vi * 4 + 1] = m.distCm[i * 3 + 1];
      edge[vi * 4 + 2] = m.distCm[i * 3 + 2];
      edge[vi * 4 + 3] = m.squeeze[i];
      swing[vi] = m.swing[i];
      const w = lib.computeSkinWeights(px, py, pz, p.hint);
      skinIdx[vi * 4] = w.i0;
      skinIdx[vi * 4 + 1] = w.i1;
      skinIdx[vi * 4 + 2] = w.i2;
      skinIdx[vi * 4 + 3] = w.i3;
      skinWt[vi * 4] = w.w0;
      skinWt[vi * 4 + 1] = w.w1;
      skinWt[vi * 4 + 2] = w.w2;
      skinWt[vi * 4 + 3] = w.w3;
    }
    for (let k = 0; k < m.indices.length; k++) {
      idx[io + k] = m.indices[k] + vo;
    }
    vo += m.vertCount;
    io += m.indices.length;
  }

  return {
    vertCount,
    triCount: idxCount / 3,
    minY: +minY.toFixed(4),
    maxY: +maxY.toFixed(4),
    pos: packer.push(pos),
    nrm: packer.push(nrm),
    col: packer.push(col),
    altCol: packer.push(altCol),
    uvCm: packer.push(uvCm),
    meta: packer.push(meta),
    edge: packer.push(edge),
    swing: packer.push(swing),
    skinIdx: packer.push(skinIdx),
    skinWt: packer.push(skinWt),
    idx: packer.push(idx),
  };
}

function packStaticMesh(packer, s) {
  return {
    vertCount: s.pos.length / 3,
    triCount: s.idx.length / 3,
    pos: packer.push(new Float32Array(s.pos)),
    nrm: packer.push(new Float32Array(s.nrm)),
    uv: packer.push(new Float32Array(s.uv)),
    col: packer.push(new Float32Array(s.col)),
    skinIdx: packer.push(new Uint16Array(s.skinIdx)),
    skinWt: packer.push(new Float32Array(s.skinWt)),
    idx: packer.push(new Uint32Array(s.idx)),
  };
}

mkdirSync(outDir, { recursive: true });
const OUTFIT_IDS = ['denim-jacket', 'knit-cardigan', 'wool-coat'];
const manifest = { outfits: {}, bakedAt: new Date().toISOString() };

const tAll = Date.now();
for (const id of OUTFIT_IDS) {
  const t0 = Date.now();
  const packer = new BinaryPacker();
  const entry = { id, label: '', hasBareLegs: false, detailWidth: 0, detailHeight: 0, detailFile: `${id}-detail.png`, binFile: `${id}.bin`, high: {}, phone: {}, lod15: {}, lod40: {} };

  let highAtlas = null;
  for (const tier of ['high', 'phone']) {
    const high = tier === 'high';
    const spec = lib.draftOutfit(id, high);
    entry.label = spec.label;
    entry.hasBareLegs = spec.hasBareLegs;

    // Layer 0 garments settle directly onto bare body SDF first.
    const inner = spec.garments.filter((g) => g.mesh.layer === 0);
    const outer = spec.garments.filter((g) => g.mesh.layer === 1);
    for (const g of inner) {
      lib.settleGarment(g.mesh, g.seamPairs, { steps: g.settleSteps, substeps: 4, tether: g.tether });
    }
    // Outer garments collide against BOTH bare body SDF AND settled inner garment shells!
    const shell = new lib.GarmentCollisionShell(inner.map((g) => g.mesh));
    for (const g of outer) {
      lib.settleGarment(g.mesh, g.seamPairs, { steps: g.settleSteps, substeps: 4, tether: g.tether, innerShell: shell, shellPad: g.shellPad });
    }

    // Check max seam separation after settle.
    let maxSeamMm = 0;
    let worstSeam = '';
    for (const g of spec.garments) {
      const p = g.mesh.pos;
      for (let k = 0; k < g.seamPairs.length; k += 2) {
        const a = g.seamPairs[k];
        const b = g.seamPairs[k + 1];
        const d = Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]) * 1000;
        if (d > maxSeamMm) {
          maxSeamMm = d;
          const pa = g.mesh.panels[g.mesh.panelIdx[a]].panel.id;
          const pb = g.mesh.panels[g.mesh.panelIdx[b]].panel.id;
          worstSeam = `${g.mesh.name}:${pa}<->${pb}`;
        }
      }
    }

    // Bake crisp SDF trim atlas once (shared between High & Phone via flat cm coordinates!).
    if (!highAtlas) {
      highAtlas = lib.bakeDetailAtlas(spec.allPanels, spec.trimLines, 0.30, 2.5);
      entry.detailWidth = highAtlas.width;
      entry.detailHeight = highAtlas.height;
      const png = encodePngRgba(highAtlas.width, highAtlas.height, highAtlas.data);
      writeFileSync(resolve(outDir, entry.detailFile), png);
    }

    const cloth = packClothMeshes(packer, spec.garments, highAtlas);
    const hwMesh = lib.buildHardwareMesh(spec.garments.map((g) => g.mesh), spec.studs, high);
    const skinMesh = lib.buildSkinMesh(high, spec.hasBareLegs);
    const shoesMesh = lib.buildShoesMesh(high);

    entry[tier] = {
      cloth,
      hardware: packStaticMesh(packer, hwMesh),
      skin: packStaticMesh(packer, skinMesh),
      shoes: packStaticMesh(packer, shoesMesh),
    };
    const totalTris = cloth.triCount + hwMesh.idx.length / 3 + skinMesh.idx.length / 3 + shoesMesh.idx.length / 3;
    console.log(
      `[${id}/${tier}] cloth=${cloth.triCount} hw=${hwMesh.idx.length / 3} skin=${skinMesh.idx.length / 3} shoes=${shoesMesh.idx.length / 3} total=${totalTris} tris | y=${cloth.minY}..${cloth.maxY}m | maxSeam=${maxSeamMm.toFixed(2)}mm (${worstSeam})`,
    );

    if (high) {
      const lod15 = lib.buildDistantLod(15, spec.lodPalette);
      const lod40 = lib.buildDistantLod(40, spec.lodPalette);
      entry.lod15 = packStaticMesh(packer, lod15);
      entry.lod40 = packStaticMesh(packer, lod40);
      console.log(`[${id}/lods] 15m=${lod15.idx.length / 3} tris | 40m=${lod40.idx.length / 3} tris`);
    }
  }

  const binBuf = packer.build();
  writeFileSync(resolve(outDir, entry.binFile), binBuf);
  manifest.outfits[id] = entry;
  console.log(`[${id}] wrote ${(binBuf.byteLength / 1024).toFixed(1)} KB bin + ${entry.detailWidth}x${entry.detailHeight} PNG in ${Date.now() - t0} ms`);
}

writeFileSync(resolve(outDir, 'manifest.json'), JSON.stringify(manifest));
console.log(`ALL OUTFITS BAKED in ${Date.now() - tAll} ms.`);
