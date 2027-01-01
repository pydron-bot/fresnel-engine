import { readFileSync } from 'node:fs';
const align = n => Math.ceil(n / 4) * 4;
const kinds = new Map([[5121, Uint8Array], [5123, Uint16Array], [5125, Uint32Array], [5126, Float32Array]]);
const sizes = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** Append-only writer for the embedded, uncompressed GLBs emitted by the lathe. */
export function openGlb(path) {
  const src = readFileSync(path);
  if (src.toString('ascii', 0, 4) !== 'glTF' || src.readUInt32LE(4) !== 2 ||
      src.readUInt32LE(8) !== src.length) throw Error('Expected a complete GLB 2 file');
  const end = 20 + src.readUInt32LE(12);
  const doc = JSON.parse(src.subarray(20, end).toString());
  if (doc.buffers.length !== 1 || doc.buffers[0].uri || src.readUInt32LE(end + 4) !== 0x004e4942 ||
      doc.buffers[0].byteLength > src.length - end - 8) throw Error('Expected one embedded buffer');
  const data = src.subarray(end + 8);
  const chunks = [data];
  let length = data.length;
  function bytes(id) {
    const v = doc.bufferViews[id], start = v.byteOffset ?? 0;
    if (v.buffer !== 0 || start < 0 || start + v.byteLength > data.length) throw Error('Invalid buffer view');
    return data.subarray(start, start + v.byteLength);
  }
  function read(index) {
    const a = doc.accessors[index], v = doc.bufferViews[a.bufferView], Type = kinds.get(a.componentType);
    const n = sizes[a.type];
    if (!Type || !n || a.sparse || (v.byteStride && v.byteStride !== n * Type.BYTES_PER_ELEMENT))
      throw Error('Expected a packed lathe accessor');
    const b = bytes(a.bufferView), offset = a.byteOffset ?? 0;
    if (offset < 0 || offset + a.count * n * Type.BYTES_PER_ELEMENT > b.length) throw Error('Invalid accessor');
    return new Type(b.buffer, b.byteOffset + offset, n * a.count);
  }
  function append(b) {
    const id = doc.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: b.byteLength }) - 1;
    chunks.push(Buffer.from(b.buffer, b.byteOffset, b.byteLength), Buffer.alloc(align(b.byteLength) - b.byteLength));
    length += align(b.byteLength);
    return id;
  }
  function accessor(a, type, extra = {}) {
    const componentType = [...kinds].find(([, Type]) => a instanceof Type)?.[0];
    if (!componentType || !sizes[type] || a.length % sizes[type]) throw Error('Invalid new accessor');
    return doc.accessors.push({ bufferView: append(a), componentType, count: a.length / sizes[type], type, ...extra }) - 1;
  }
  function finish() {
    doc.buffers[0].byteLength = length;
    const json = Buffer.from(JSON.stringify(doc));
    const out = Buffer.alloc(28 + align(json.length) + length, 32);
    out.write('glTF');
    out.writeUInt32LE(2, 4);
    out.writeUInt32LE(out.length, 8);
    out.writeUInt32LE(align(json.length), 12);
    out.write('JSON', 16);
    json.copy(out, 20);
    const next = 20 + align(json.length);
    out.writeUInt32LE(length, next);
    out.writeUInt32LE(0x004e4942, next + 4);
    let offset = next + 8;
    for (const b of chunks) offset += b.copy(out, offset);
    return out;
  }
  return { doc, bytes, read, append, accessor, finish };
}
