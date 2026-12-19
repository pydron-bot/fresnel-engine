/** Inspect GLB 2 metadata before handing bytes to the engine loader. */
export function inspectGlb(bytes: ArrayBuffer) {
  const v = new DataView(bytes);
  if (
    bytes.byteLength < 20 ||
    v.getUint32(0, true) !== 0x46546c67 ||
    v.getUint32(4, true) !== 2 ||
    v.getUint32(8, true) !== bytes.byteLength ||
    v.getUint32(16, true) !== 0x4e4f534a
  )
    throw Error('Invalid GLB header');
  const length = v.getUint32(12, true);
  if (length % 4 || length + 20 > bytes.byteLength) throw Error('Invalid JSON chunk');
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes, 20, length)));
  if (doc?.asset?.version !== '2.0') throw Error('Unsupported glTF');
  for (const key of ['buffers', 'images', 'meshes', 'animations', 'materials'])
    if (doc[key] !== undefined && !Array.isArray(doc[key])) throw Error('Invalid ' + key);
  for (const entry of [...(doc.buffers ?? []), ...(doc.images ?? [])])
    if (entry.uri !== undefined) throw Error('Embedded binary assets only');
  return {
    bytes: bytes.byteLength,
    meshes: doc.meshes?.length ?? 0,
    materials: doc.materials?.length ?? 0,
    clips: doc.animations?.length ?? 0,
  } as Record<'bytes' | 'meshes' | 'materials' | 'clips', number>;
}

/** Non-cryptographic change marker for local source revisions. */
export function sourceManifest(data: ArrayBuffer) {
  const info = inspectGlb(data);
  let hash = 2166136261;
  for (const byte of new Uint8Array(data)) hash = Math.imul(hash ^ byte, 16777619);
  return { ...info, revision: (hash >>> 0).toString(16).padStart(8, '0') };
}
