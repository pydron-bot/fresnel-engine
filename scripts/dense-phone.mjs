// Build compact glTF siblings for the three local CC0 scans. Keep every material and UV seam.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

await MeshoptSimplifier.ready;
const check = process.argv.includes('--check');
const save = (path, data) => {
  if (check) assert.ok(readFileSync(path).equals(Buffer.from(data)), 'Rebuild ' + path);
  else writeFileSync(path, data);
};

for (const [id, target] of Object.entries({
  namaqualand_cliff_01: 7500,
  namaqualand_boulders_01: 3400,
  rock_face_01: 1600,
})) {
  const dir = 'examples/public/assets/dense-scenery/' + id + '/';
  const doc = JSON.parse(readFileSync(dir + id + '_1k.gltf', 'utf8'));
  const original = readFileSync(dir + id + '.bin');
  const out = Buffer.alloc(original.length);
  let cursor = 0,
    tris = 0;
  const pieces = doc.meshes.flatMap((m) => m.primitives);
  const total = pieces.reduce((n, p) => n + doc.accessors[p.indices].count, 0);
  function array(i, stride) {
    const a = doc.accessors[i],
      v = doc.bufferViews[a.bufferView];
    const Type = stride === 1 ? Uint16Array : Float32Array;
    assert.equal(a.componentType, stride === 1 ? 5123 : 5126);
    assert.equal(v.byteLength, a.count * stride * Type.BYTES_PER_ELEMENT);
    return new Type(original.buffer, original.byteOffset + (v.byteOffset ?? 0), a.count * stride);
  }
  function put(i, data, stride) {
    const a = doc.accessors[i],
      v = doc.bufferViews[a.bufferView];
    v.byteOffset = cursor;
    v.byteLength = data.byteLength;
    a.count = data.length / stride;
    if (a.min || a.max) {
      a.min = Array(stride).fill(Infinity);
      a.max = Array(stride).fill(-Infinity);
      for (let j = 0; j < data.length; j++) {
        a.min[j % stride] = Math.min(a.min[j % stride], data[j]);
        a.max[j % stride] = Math.max(a.max[j % stride], data[j]);
      }
    }
    out.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), cursor);
    cursor += Math.ceil(data.byteLength / 4) * 4;
  }
  for (const { indices, attributes: a } of pieces) {
    const idx = array(indices, 1),
      positions = array(a.POSITION, 3),
      normals = array(a.NORMAL, 3),
      uv = array(a.TEXCOORD_0, 2);
    const attrs = new Float32Array((positions.length / 3) * 5);
    for (let i = 0; i < positions.length / 3; i++) {
      attrs.set(normals.subarray(i * 3, i * 3 + 3), i * 5);
      attrs.set(uv.subarray(i * 2, i * 2 + 2), i * 5 + 3);
    }
    const [simplified] = MeshoptSimplifier.simplifyWithAttributes(
      Uint32Array.from(idx),
      positions,
      3,
      attrs,
      5,
      [0.5, 0.5, 0.5, 1.5, 1.5],
      null,
      3 * Math.round((target * idx.length) / total),
      0.25,
      ['LockBorder'],
    );
    const [remap, n] = MeshoptSimplifier.compactMesh(simplified);
    assert.ok(n <= 65535 && simplified.length > 0 && simplified.length < idx.length);
    for (const [index, data, width] of [
      [a.POSITION, positions, 3],
      [a.NORMAL, normals, 3],
      [a.TEXCOORD_0, uv, 2],
    ]) {
      const kept = new Float32Array(n * width);
      for (let i = 0; i < remap.length; i++) {
        const dest = remap[i];
        if (dest < n) kept.set(data.subarray(i * width, (i + 1) * width), dest * width);
      }
      put(index, kept, width);
    }
    put(indices, Uint16Array.from(simplified), 1);
    tris += simplified.length / 3;
  }
  const uri = id + '_phone.bin';
  doc.buffers = [{ byteLength: cursor, uri }];
  doc.asset.generator = 'Fresnel dense-phone.mjs';
  save(dir + uri, out.subarray(0, cursor));
  save(dir + id + '_phone.gltf', JSON.stringify(doc, null, 2) + '\n');
  console.log(id, total / 3, '->', tris, 'triangles,', cursor, 'bytes');
}
