import sharp from 'sharp';
import { MeshoptSimplifier as reducer } from 'three/addons/libs/meshopt_simplifier.module.js';

/** Bake one phone copy of each atlas, reusing it across all materials. */
async function textures({ doc, append, bytes }) {
  const maps = new Map();
  for (const [i, image] of doc.images.slice().entries()) {
    const src = sharp(bytes(image.bufferView));
    const { width, height } = await src.metadata();
    if (Math.max(width, height) <= 512) { maps.set(i, i); continue; }
    const data = await src.resize(512, 512, { fit: 'inside' }).webp({ quality: 92 }).toBuffer();
    maps.set(i, doc.images.push({ bufferView: append(data), mimeType: 'image/webp' }) - 1);
  }
  const low = doc.textures.slice().map(t => {
    const source = t.extensions?.EXT_texture_webp?.source ?? t.source;
    if (!maps.has(source)) throw Error('Expected embedded textures');
    return doc.textures.push({ ...(t.sampler !== undefined && { sampler: t.sampler }),
      extensions: { EXT_texture_webp: { source: maps.get(source) } } }) - 1;
  });
  function replace(obj) {
    for (const [key, v] of Object.entries(obj)) {
      if (!v || typeof v !== 'object') continue;
      if (/Texture$|_map$/.test(key) && v.index !== undefined) v.index = low[v.index];
      else replace(v);
    }
  }
  return doc.materials.slice().map(m => {
    const copy = structuredClone(m);
    replace(copy);
    return doc.materials.push(copy) - 1;
  });
}

const weight = name => /eye|teeth/i.test(name) ? .6 : /body-skin/i.test(name) ? 1.55 : /arms/i.test(name) ? 1.35 : 1;

export async function middle(file) {
  await reducer.ready;
  const { doc, read, accessor } = file;
  const materials = await textures(file);
  const meshes = doc.meshes.slice();
  const count = p => doc.accessors[p.indices].count / 3;
  const total = meshes.reduce((s, m) => s + m.primitives.reduce((n, p) => n + count(p) * weight(m.name), 0), 0);
  let fine = 0, medium = 0;
  function reduce(p, mesh, skin) {
    if ((p.mode ?? 4) !== 4 || !Number.isInteger(p.indices)) throw Error('Expected indexed triangles');
    const a = p.attributes, pos = read(a.POSITION), norm = read(a.NORMAL), uv = read(a.TEXCOORD_0);
    const joints = skin && read(a.JOINTS_0), weights = skin && read(a.WEIGHTS_0);
    const high = skin?.joints.map(j => /head|face|hand|pinky|thumb|index|middle|ring|ear|jaw/i.test(doc.nodes[j].name));
    const attrs = new Float32Array(pos.length / 3 * 5);
    const vertices = pos.length / 3;
    for (let i = 0; i < vertices; i++) {
      // Keep detail on muzzle, face and fingers. The gradual change in
      // curvature along silhouettes costs more than a flat patch on a coat.
      let detail = false;
      if (skin) for (let j = i * 4; j < i * 4 + 4; j++) {
        if (weights[j] > .2 && high[joints[j]]) detail = true;
      }
      const importance = detail ? 2.5 : 1;
      for (let d = 0; d < 3; d++) attrs[i * 5 + d] = norm[i * 3 + d] * importance;
      attrs[i * 5 + 3] = uv[i * 2];
      attrs[i * 5 + 4] = uv[i * 2 + 1];
    }
    // No position updates or permissive seam welding. meshopt groups the two
    // wedges of a UV seam, and locks the open borders of separate parts.
    const ids = read(p.indices);
    const target = Math.min(count(p), Math.max(4, Math.round(count(p) * weight(mesh.name) * 5750 / total)));
    const [small] = reducer.simplifyWithAttributes(ids, pos, 3, attrs, 5, [.08, .08, .08, .025, .025],
      null, target * 3, 1, ['LockBorder']);
    if (!small.length) throw Error('Empty part ' + mesh.name);
    fine += count(p);
    medium += small.length / 3;
    return { ...p, indices: accessor(small, 'SCALAR'), material: materials[p.material] };
  }
  const levels = new Map();
  for (const n of doc.nodes.slice()) {
    if (n.mesh === undefined) continue;
    const mesh = meshes[n.mesh];
    if (!levels.has(n.mesh)) {
      const primitives = mesh.primitives.map(p => reduce(p, mesh, doc.skins?.[n.skin]));
      levels.set(n.mesh, doc.meshes.push({ ...mesh, name: mesh.name + '-phone', primitives }) - 1);
    }
    const other = { name: n.name + '-phone', mesh: levels.get(n.mesh), skin: n.skin };
    for (const key of ['translation', 'rotation', 'scale', 'matrix']) if (n[key]) other[key] = n[key];
    (n.extensions ??= {}).MSFT_lod = { ids: [doc.nodes.push(other) - 1] };
  }
  (doc.extensionsUsed ??= []).push('MSFT_lod');
  return { fine, medium };
}
