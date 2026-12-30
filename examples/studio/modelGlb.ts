import type { BufferGeometry } from 'three/webgpu';

/** A single two-sided, textured GLB with an editable recipe. Both designers
 * use metres, linear vertex colours and a ground-level origin. */
export function modelGlb(
  g: BufferGeometry,
  uv: Float32Array,
  texture: Uint8Array,
  generator: string,
  extras: object,
  name: string,
  planted = false,
  building?: { distant: BufferGeometry; light: Uint8Array },
) {
  if (g.attributes.position.count > 65535) throw Error('Too many vertices in this design.');
  const parts: Uint8Array[] = [],
    views: { buffer: number; byteOffset: number; byteLength: number }[] = [];
  let size = 0;
  function view(bytes: ArrayBufferView) {
    parts.push(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    views.push({ buffer: 0, byteOffset: size, byteLength: bytes.byteLength });
    size = (size + bytes.byteLength + 3) & ~3;
    return parts.length - 1;
  }
  const floats = (data: ArrayBufferView, n: number) => ({
    bufferView: view(data),
    componentType: 5126,
    type: 'VEC' + n,
    count: data.byteLength / (4 * n),
  });
  const json = {
    asset: { version: '2.0', generator, extras },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, COLOR_0: 3 },
            indices: 4,
            material: 0,
            // Surface puts the origin on the ground, and the foot of the trunk below it.
            extras: planted ? { planted } : undefined,
          },
        ],
      },
    ],
    accessors: [
      {
        ...floats(g.attributes.position.array, 3),
        min: g.boundingBox!.min.toArray(),
        max: g.boundingBox!.max.toArray(),
      },
      floats(g.attributes.normal.array, 3),
      floats(uv, 2),
      floats(g.attributes.color.array, 3),
      {
        bufferView: view(new Uint16Array(g.index!.array)),
        type: 'SCALAR',
        componentType: 5123,
        count: g.index!.count,
      },
    ],
    materials: [
      {
        doubleSided: true,
        alphaMode: 'MASK',
        alphaCutoff: planted ? 0.36 : 0.35,
        pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.94, baseColorTexture: { index: 0 } },
      },
    ],
    images: [
      {
        bufferView: view(texture),
        mimeType: texture[0] === 0xff && texture[1] === 0xd8 ? 'image/jpeg' : 'image/png',
      },
    ],
    textures: [{ source: 0 }],
    bufferViews: views,
    buffers: [{ byteLength: size }],
  };
  // glTF viewers use the ordinary daytime mesh. Studio can ask the loader for
  // a second mesh sharing exactly the same material and UV sheet.
  if (building) {
    const far = building.distant;
    far.computeBoundingBox();
    far.computeVertexNormals();
    const first = json.accessors.length;
    json.accessors.push(
      {
        ...floats(far.attributes.position.array, 3),
        min: far.boundingBox!.min.toArray(),
        max: far.boundingBox!.max.toArray(),
      },
      floats(far.attributes.normal.array, 3),
      floats(far.attributes.uv.array, 2),
      floats(far.attributes.color.array, 3),
      {
        bufferView: view(new Uint16Array(far.index!.array)),
        type: 'SCALAR',
        componentType: 5123,
        count: far.index!.count,
      },
    );
    json.meshes.push({
      primitives: [
        {
          attributes: { POSITION: first, NORMAL: first + 1, TEXCOORD_0: first + 2, COLOR_0: first + 3 },
          indices: first + 4,
          material: 0,
          extras: undefined,
        },
      ],
    });
    json.images.push({ bufferView: view(building.light), mimeType: 'image/png' });
    json.textures.push({ source: 1 });
    Object.assign(json.materials[0], { emissiveTexture: { index: 1 }, emissiveFactor: [0, 0, 0] });
    Object.assign(json.asset.extras, { fresnelBuildingLod: 1 });
    json.buffers[0].byteLength = size;
  }
  return packGlb(json, parts, views, size);
}

export function packGlb(json: object, parts: Uint8Array[], views: { byteOffset: number }[], size: number) {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const len = (text.length + 3) & ~3;
  const buf = new ArrayBuffer(28 + len + size);
  const header = new DataView(buf);
  [0x46546c67, 2, buf.byteLength, len, 0x4e4f534a].forEach((n, i) => header.setUint32(i * 4, n, true));
  new Uint8Array(buf, 20, len).fill(32).set(text);
  header.setUint32(20 + len, size, true);
  header.setUint32(24 + len, 0x004e4942, true);
  parts.forEach((bytes, i) => new Uint8Array(buf, 28 + len + views[i].byteOffset, bytes.length).set(bytes));
  return buf;
}
