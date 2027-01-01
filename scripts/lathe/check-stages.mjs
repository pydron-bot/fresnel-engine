import assert from 'node:assert/strict';
import sharp from 'sharp';
import { openGlb } from './binary.mjs';

// Ignore UV splits, but a hole between two patches of the same surface
// introduces boundary edges. Reject even a single new open edge.
function boundary(p, read) {
  const pos = read(p.attributes.POSITION), ids = read(p.indices), edges = new Set();
  const points = Array.from({ length: pos.length / 3 }, (_, i) => pos.subarray(3*i, 3*i + 3).join(','));
  for (let i = 0; i < ids.length; i += 3) for (let j = 0; j < 3; j++) {
    const a = points[ids[i+j]], b = points[ids[i+(j+1)%3]];
    assert.ok(a && b);
    if (a === b) continue;
    const key = a < b ? a + ' ' + b : b + ' ' + a;
    if (!edges.delete(key)) edges.add(key);
  }
  return edges;
}

for (const path of process.argv.slice(2)) {
  const { doc, read, bytes } = openGlb(path);
  const { node } = doc.extras.latheCard;
  const card = doc.meshes[doc.nodes[node].mesh].primitives[0];
  assert.equal(read(card.indices).length, 6);
  const map = doc.materials[card.material].pbrMetallicRoughness.baseColorTexture.index;
  const image = bytes(doc.images[doc.textures[map].source].bufferView);
  const { width, height } = await sharp(image).metadata();
  assert.equal(width, 1024);
  assert.equal(height, 384);
  for (let i = 0; i < 24; i++) {
    const data = await sharp(image).extract({ left: i % 8 * 128, top: Math.floor(i / 8) * 128,
      width: 128, height: 128 }).extractChannel(3).raw().toBuffer();
    assert.ok(data.some(v => v > 127) && data.some(v => v === 0), 'Invalid cell ' + i);
  }
  let triangles = 0;
  const maps = new Set();
  for (const n of doc.nodes) {
    const lod = n.extensions?.MSFT_lod;
    if (!lod) continue;
    const other = doc.nodes[lod.ids[0]];
    assert.equal(n.skin, other.skin);
    const near = doc.meshes[n.mesh], mid = doc.meshes[other.mesh];
    for (const [i, p] of near.primitives.entries()) {
      const q = mid.primitives[i];
      assert.deepEqual(q.attributes, p.attributes);
      const base = boundary(p, read);
      for (const key of boundary(q, read)) assert.ok(base.has(key), 'New hole in ' + n.name);
      triangles += read(q.indices).length / 3;
      const material = doc.materials[q.material];
      const strip = m => JSON.stringify(m, (key, v) => key === 'index' ? 0 : v);
      assert.equal(strip(material), strip(doc.materials[p.material]));
      JSON.stringify(material, (key, v) => {
        if (key === 'index') maps.add(doc.textures[v].extensions.EXT_texture_webp.source);
        return v;
      });
    }
  }
  for (const id of maps) {
    const { width, height } = await sharp(bytes(doc.images[id].bufferView)).metadata();
    assert.ok(Math.max(width, height) <= 512);
  }
  assert.ok(triangles > 0 && triangles <= 6600);
  console.log(path, triangles, 'triangles,', maps.size, 'maps, no new open edges, 24 card cells');
}
