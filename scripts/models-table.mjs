/**
 * What the games' models weigh, and what meshopt compression would save (`docs/roadmap/model-sizes.md`).
 *
 *   node scripts/models-table.mjs [--files] [--json=FILE] [DIR or FILE.glb ...]
 *
 * Every size is after gzip, as the site sends the files. Three ways are tried on every model:
 *
 *   rounded   positions, normals and texture coordinates rounded to the limits below; still a plain GLB
 *   packed    the same, and all but the pictures in `EXT_meshopt_compression`
 *   smallest  packed, with whole numbers for floats (`KHR_mesh_quantization`): 16 bits a place, 8 a normal, 16 a texture coordinate
 *
 * Skins, colours and animation stay exact in all three. Nothing is written but the table.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { MeshoptEncoder } from 'meshoptimizer/encoder';

const args = process.argv.slice(2), flag = (n) => args.find((a) => a === `--${n}` || a.startsWith(`--${n}=`))?.split(/=(.*)/s)[1];
const named = args.filter((a) => !a.startsWith('--'));
const models = named.length ? named : ['examples/public', 'external'];
const COMPONENT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
/** How many bits of each float are kept, counted from the largest number in the accessor: a place to 1/32,768 of the model's size. */
const BITS = { positions: 16, normals: 10, uv: 14 };
const size = (bytes) => gzipSync(bytes, { level: 9 }).length;

function* glbs(path) {
  if (statSync(path).isFile()) { if (path.endsWith('.glb')) yield path; return; }
  for (const f of readdirSync(path).sort()) if (f !== 'node_modules' && !f.startsWith('dist')) yield* glbs(join(path, f));
}

function read(path) {
  const file = readFileSync(path), length = file.readUInt32LE(12);
  const json = JSON.parse(file.toString('utf8', 20, 20 + length)), at = 20 + length;
  return { file, json, bin: at < file.length ? file.subarray(at + 8, at + 8 + file.readUInt32LE(at)) : Buffer.alloc(0) };
}

function write(json, bin) {
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc(-text.length & 3, 32)]);
  bin = Buffer.concat([bin, Buffer.alloc(-bin.length & 3)]);
  const head = Buffer.alloc(20), mid = Buffer.alloc(8);
  head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + bin.length, 8); head.writeUInt32LE(text.length, 12); head.write('JSON', 16);
  mid.writeUInt32LE(bin.length, 0); mid.write('BIN\0', 4);
  return Buffer.concat([head, text, mid, bin]);
}

/** What each accessor is for. */
function roles(json) {
  const role = new Map(), put = (i, r) => i !== undefined && !role.has(i) && role.set(i, r);
  for (const mesh of json.meshes ?? []) for (const p of mesh.primitives) {
    put(p.indices, 'indices');
    for (const set of [p.attributes, ...(p.targets ?? [])]) for (const [name, i] of Object.entries(set)) {
      put(i, name === 'POSITION' ? 'positions' : name === 'NORMAL' || name === 'TANGENT' ? 'normals' : name.startsWith('TEXCOORD') ? 'uv' : name.startsWith('COLOR') ? 'colours' : 'skin');
    }
  }
  for (const s of json.skins ?? []) put(s.inverseBindMatrices, 'skin');
  for (const a of json.animations ?? []) for (const s of a.samplers) (put(s.input, 'animation'), put(s.output, 'animation'));
  return role;
}

/** The bytes of one buffer view. */
const part = ({ json, bin }, i) => { const v = json.bufferViews[i], from = v.byteOffset ?? 0; return bin.subarray(from, from + v.byteLength); };

/** An accessor's numbers, close together. */
function numbers({ json, bin }, a) {
  const view = json.bufferViews[a.bufferView], Type = COMPONENT[a.componentType], n = WIDTH[a.type], item = n * Type.BYTES_PER_ELEMENT;
  const stride = view.byteStride ?? item, from = (view.byteOffset ?? 0) + (a.byteOffset ?? 0), out = new Uint8Array(a.count * item);
  for (let i = 0; i < a.count; i++) out.set(bin.subarray(from + i * stride, from + i * stride + item), i * item);
  return new Type(out.buffer);
}

/** Floats with only the first `bits` bits, counted from the largest: they stay floats, but most of their bytes are alike. */
function rounded(values, bits) {
  let most = 0;
  for (const v of values) most = Math.max(most, Math.abs(v));
  if (!most) return values;
  const unit = 2 ** (Math.ceil(Math.log2(most)) - bits + 1);
  return values.map((v) => Math.round(v / unit) * unit);
}

/** The model again in one of the three ways. */
function make(model, way, { exactPositions = false } = {}) {
  if (exactPositions && way !== 'rounded') throw new Error('Exact positions require standard GLB output');
  const json = structuredClone(model.json), role = roles(json), groups = new Map();
  for (const [i, a] of json.accessors?.entries() ?? []) {
    if (a.sparse) continue; // Morph targets: few numbers, carried over as they are below.
    const r = role.get(i) ?? 'other', n = WIDTH[a.type];
    let v = numbers(model, a), bytes, item, filter;
    const float = v instanceof Float32Array;
    if (float && way === 'smallest' && r === 'positions') {
      const [least, most] = [0, 1, 2].map((k) => { let lo = Infinity, hi = -Infinity; for (let j = k; j < v.length; j += 3) (lo = Math.min(lo, v[j])), (hi = Math.max(hi, v[j])); return [lo, hi]; }).reduce(([l, h], [lo, hi]) => [[...l, lo], [...h, hi]], [[], []]);
      const span = Math.max(...most.map((m, k) => m - least[k])) || 1, q = new Uint16Array(a.count * 4);
      for (let j = 0; j < a.count; j++) for (let k = 0; k < 3; k++) q[j * 4 + k] = Math.round(((v[j * 3 + k] - least[k]) / span) * 65535);
      (bytes = q), (item = 8), (a.componentType = 5123), (a.normalized = true);
      delete a.min; delete a.max;
    } else if (float && way === 'smallest' && r === 'normals' && n === 3) {
      const four = new Float32Array(a.count * 4);
      for (let j = 0; j < a.count; j++) (four.set(v.subarray(j * 3, j * 3 + 3), j * 4), (four[j * 4 + 3] = 1));
      (bytes = MeshoptEncoder.encodeFilterOct(four, a.count, 4, 8)), (item = 4), (filter = 'OCTAHEDRAL'), (a.componentType = 5120), (a.normalized = true);
    } else if (float && way === 'smallest' && r === 'uv' && v.every((x) => x >= 0 && x <= 1)) {
      (bytes = Uint16Array.from(v, (x) => Math.round(x * 65535))), (item = 4), (a.componentType = 5123), (a.normalized = true);
    } else {
      const preserve = exactPositions && r === 'positions';
      if (float && BITS[r] && !preserve) v = rounded(v, BITS[r]);
      if (float && r === 'positions' && !preserve) for (const [key, pick] of [['min', Math.min], ['max', Math.max]]) if (a[key]) a[key] = a[key].map((_, k) => { let m = v[k]; for (let j = k; j < v.length; j += n) m = pick(m, v[j]); return m; });
      item = n * v.BYTES_PER_ELEMENT;
      bytes = v;
      if (float && BITS[r] && way !== 'rounded') (bytes = MeshoptEncoder.encodeFilterExp(v, a.count, item, BITS[r], 'SharedComponent')), (filter = 'EXPONENTIAL');
      else if (item % 4 && r !== 'indices') {
        const wide = (item + 3) & ~3, src = new Uint8Array(v.buffer), out = new Uint8Array(a.count * wide);
        for (let j = 0; j < a.count; j++) out.set(src.subarray(j * item, (j + 1) * item), j * wide);
        (bytes = out), (item = wide);
      }
    }
    const triangles = r === 'indices' && a.count % 3 === 0 && item > 1, key = [r, item, filter, triangles].join();
    if (!groups.has(key)) groups.set(key, { r, item, filter, triangles, parts: [], bytes: 0, count: 0, accessors: [] });
    const g = groups.get(key), raw = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    a.byteOffset = g.bytes;
    g.accessors.push(a); g.parts.push(raw); g.bytes += raw.length; g.count += a.count;
  }
  const views = [], parts = [];
  let at = 0, whole = 0;
  const add = (b) => { const from = at; parts.push(b, Buffer.alloc(-b.length & 3)); at += (b.length + 3) & ~3; return from; };
  for (const g of groups.values()) {
    const raw = Buffer.concat(g.parts), attribute = !['indices', 'animation', 'other'].includes(g.r);
    let view;
    if (way === 'rounded' || (g.r === 'indices' && g.item === 1)) view = { buffer: 0, byteOffset: add(raw), byteLength: raw.length, ...(attribute && { byteStride: g.item }) };
    else {
      const mode = g.r === 'indices' ? (g.triangles ? 'TRIANGLES' : 'INDICES') : 'ATTRIBUTES';
      const packed = Buffer.from(MeshoptEncoder.encodeGltfBuffer(raw, g.count, g.item, mode, 0));
      const back = new Uint8Array(raw.length);
      MeshoptDecoder.decodeGltfBuffer(back, g.count, g.item, packed, mode, 'NONE');
      if (mode !== 'TRIANGLES' && !raw.equals(back)) throw new Error(`${g.r} came back different`);
      view = { buffer: 1, byteOffset: whole, byteLength: raw.length, ...(attribute && { byteStride: g.item }), extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: add(packed), byteLength: packed.length, byteStride: g.item, count: g.count, mode, ...(g.filter && { filter: g.filter }) } } };
      whole += (raw.length + 3) & ~3;
    }
    for (const a of g.accessors) a.bufferView = views.length;
    views.push(view);
  }
  const sparse = (json.accessors ?? []).filter((a) => a.sparse);
  for (const owner of [...(json.images ?? []), ...sparse, ...sparse.flatMap((a) => [a.sparse.indices, a.sparse.values])]) if (owner.bufferView !== undefined) {
    const v = model.json.bufferViews[owner.bufferView];
    owner.bufferView = views.push({ ...v, buffer: 0, byteOffset: add(part(model, owner.bufferView)) }) - 1;
  }
  json.bufferViews = views;
  json.buffers = [{ byteLength: at }, ...(whole ? [{ byteLength: whole, extensions: { EXT_meshopt_compression: { fallback: true } } }] : [])];
  if (whole) for (const k of ['extensionsUsed', 'extensionsRequired']) json[k] = [...(json[k] ?? []), 'EXT_meshopt_compression', ...(way === 'smallest' ? ['KHR_mesh_quantization'] : [])];
  return write(json, Buffer.concat(parts));
}

/** What a model is made of, each part gzipped by itself. */
function contents(model) {
  const role = roles(model.json), by = {};
  for (const [i, a] of model.json.accessors?.entries() ?? []) (by[role.get(i) ?? 'other'] ??= []).push(...(a.sparse ? [part(model, a.sparse.indices.bufferView), part(model, a.sparse.values.bufferView)] : [Buffer.from(numbers(model, a).buffer)]));
  for (const image of model.json.images ?? []) if (image.bufferView !== undefined) (by.pictures ??= []).push(part(model, image.bufferView));
  return { text: size(JSON.stringify(model.json)), ...Object.fromEntries(Object.entries(by).map(([k, b]) => [k, size(Buffer.concat(b))])) };
}

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
export { read, make, glbs, part };
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
const rows = [];
for (const root of models) for (const path of glbs(root)) {
  const model = read(path), row = { path: relative('.', path), file: model.file.length, gzip: size(model.file) };
  row.contents = contents(model);
  for (const way of ['rounded', 'packed', 'smallest']) row[way] = size(make(model, way));
  rows.push(row);
}
const kb = (n) => Math.round(n / 1024).toLocaleString('en'), less = (n, of) => `${kb(n)} (${n <= of ? '−' : '+'}${Math.abs(Math.round((1 - n / of) * 100))} %)`;
const PARTS = ['positions', 'normals', 'uv', 'colours', 'indices', 'skin', 'animation', 'pictures', 'text'];
const line = (name, group) => {
  const sum = (f) => group.reduce((s, r) => s + (f(r) ?? 0), 0), gz = sum((r) => r.gzip);
  return `| ${name} | ${kb(sum((r) => r.file))} | ${kb(gz)} | ${PARTS.map((p) => kb(sum((r) => r.contents?.[p]))).join(' | ')} | ${['rounded', 'packed', 'smallest'].map((w) => less(sum((r) => r[w]), gz)).join(' | ')} |`;
};
console.log(`| KB | File | Gzip | ${PARTS.join(' | ')} | Rounded | Packed | Smallest |\n|---|${'---:|'.repeat(PARTS.length + 5)}`);
const games = Map.groupBy(rows, (r) => r.path.split('/').slice(0, -1).join('/'));
for (const [game, group] of games) {
  console.log(line(`**${game}** (${group.length})`, group));
  if (args.includes('--files')) for (const r of group.sort((a, b) => b.gzip - a.gzip)) console.log(line(r.path.split('/').at(-1), [r]));
}
if (flag('json')) writeFileSync(flag('json'), JSON.stringify(rows, null, 1));
}
