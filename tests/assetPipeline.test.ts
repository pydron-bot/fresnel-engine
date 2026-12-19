import { describe, expect, test } from 'vitest';
import { parseGlb, inspectGlb, sourceManifest } from '../src/experimental/glb';
import { createAssetCatalogEntry, extractGlbMetadata } from '../src/experimental/assetMetadata';
import { exportProject, importProject } from '../src/experimental/project';
import { box, type SceneDocument } from '../src/experimental/scene';
import { ModelCatalog } from '../tools/editor/models';

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

function pad4(bytes: Uint8Array, fillByte: number): Uint8Array {
  const paddedLength = Math.ceil(bytes.byteLength / 4) * 4;
  const out = new Uint8Array(paddedLength);
  out.fill(fillByte);
  out.set(bytes);
  return out;
}

function buildGlb(json: unknown, bin?: ArrayBuffer, extraChunks: Array<{ type: number; data: Uint8Array }> = []): ArrayBuffer {
  const jsonBytes = pad4(new TextEncoder().encode(JSON.stringify(json)), 0x20);
  const chunks: Array<{ type: number; data: Uint8Array }> = [{ type: CHUNK_JSON, data: jsonBytes }];
  if (bin) {
    chunks.push({ type: CHUNK_BIN, data: pad4(new Uint8Array(bin), 0x00) });
  }
  chunks.push(...extraChunks);
  const totalLength = 12 + chunks.reduce((sum, c) => sum + 8 + c.data.byteLength, 0);
  const out = new ArrayBuffer(totalLength);
  const view = new DataView(out);
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLength, true);
  let offset = 12;
  for (const chunk of chunks) {
    view.setUint32(offset, chunk.data.byteLength, true);
    view.setUint32(offset + 4, chunk.type, true);
    new Uint8Array(out, offset + 8, chunk.data.byteLength).set(chunk.data);
    offset += 8 + chunk.data.byteLength;
  }
  return out;
}

function triangleGlb(options?: {
  withMinMax?: boolean;
  includeAnimation?: boolean;
  withMaterialAndTexture?: boolean;
  extensionsRequired?: string[];
  parentTransform?: { translation?: [number, number, number]; rotation?: [number, number, number, number]; scale?: [number, number, number] };
}): ArrayBuffer {
  const positions = new Float32Array([
    0, 0, 0,
    2, 0, 0,
    0, 1, 0,
  ]);
  const indices = new Uint16Array([0, 1, 2]);
  const animTimes = new Float32Array([0, 0.5, 1.25]);
  const imageBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

  const parts: Uint8Array[] = [
    new Uint8Array(positions.buffer),
    new Uint8Array(indices.buffer),
  ];
  const bufferViews: Array<Record<string, unknown>> = [
    { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
    { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength },
  ];
  let byteOffset = positions.byteLength + indices.byteLength;
  // align to 4
  const padAfterIdx = (4 - (byteOffset % 4)) % 4;
  if (padAfterIdx > 0) {
    parts.push(new Uint8Array(padAfterIdx));
    byteOffset += padAfterIdx;
  }

  let animTimeBvIndex = -1;
  if (options?.includeAnimation) {
    animTimeBvIndex = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: animTimes.byteLength });
    parts.push(new Uint8Array(animTimes.buffer));
    byteOffset += animTimes.byteLength;
  }

  let imageBvIndex = -1;
  if (options?.withMaterialAndTexture) {
    imageBvIndex = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: imageBytes.byteLength });
    parts.push(imageBytes);
    byteOffset += imageBytes.byteLength;
  }

  const bin = new Uint8Array(byteOffset);
  let cursor = 0;
  for (const p of parts) {
    bin.set(p, cursor);
    cursor += p.byteLength;
  }

  const posAccessor: Record<string, unknown> = {
    bufferView: 0,
    componentType: 5126,
    count: 3,
    type: 'VEC3',
  };
  if (options?.withMinMax !== false) {
    posAccessor.min = [0, 0, 0];
    posAccessor.max = [2, 1, 0];
  }
  const accessors: Array<Record<string, unknown>> = [
    posAccessor,
    { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
  ];

  const doc: Record<string, unknown> = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews,
    accessors,
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0 },
            indices: 1,
            ...(options?.withMaterialAndTexture ? { material: 0 } : {}),
          },
        ],
      },
    ],
    nodes: options?.parentTransform
      ? [
          { name: 'Parent', children: [1], ...options.parentTransform },
          { name: 'TriMesh', mesh: 0 },
        ]
      : [{ name: 'TriMesh', mesh: 0 }],
    scene: 0,
    scenes: [{ name: 'MainScene', nodes: [0] }],
  };

  if (options?.withMaterialAndTexture) {
    doc.images = [{ bufferView: imageBvIndex, mimeType: 'image/png' }];
    doc.samplers = [{ magFilter: 9729 }];
    doc.textures = [{ source: 0, sampler: 0 }];
    doc.materials = [
      {
        name: 'PaintedMetal',
        alphaMode: 'MASK',
        doubleSided: true,
        pbrMetallicRoughness: {
          baseColorFactor: [0.2, 0.4, 0.8, 1],
          metallicFactor: 0.75,
          roughnessFactor: 0.3,
          baseColorTexture: { index: 0 },
        },
        emissiveFactor: [0.1, 0, 0],
        extensions: { KHR_materials_unlit: {} },
      },
    ];
    doc.extensionsUsed = ['KHR_materials_unlit'];
  }

  if (options?.extensionsRequired) {
    doc.extensionsRequired = options.extensionsRequired;
    doc.extensionsUsed = [...((doc.extensionsUsed as string[] | undefined) ?? []), ...options.extensionsRequired];
  }

  if (options?.includeAnimation) {
    const timeAccessorIndex = accessors.length;
    accessors.push({
      bufferView: animTimeBvIndex,
      componentType: 5126,
      count: 3,
      type: 'SCALAR',
    });
    doc.animations = [
      {
        name: 'Wave',
        samplers: [{ input: timeAccessorIndex, output: 0, interpolation: 'STEP' }],
        channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }],
      },
    ];
  }

  return buildGlb(doc, bin.buffer);
}

describe('GLB container and reference validation', () => {
  test('rejects duplicate BIN chunks, misplaced BIN chunks, duplicate JSON chunks, and truncated headers', () => {
    const binData = new Uint8Array([1, 2, 3, 4]);
    const dupBin = buildGlb({ asset: { version: '2.0' } }, binData.buffer, [{ type: CHUNK_BIN, data: binData }]);
    expect(() => parseGlb(dupBin)).toThrow('Duplicate BIN chunk');

    const misplacedBin = buildGlb({ asset: { version: '2.0' } }, undefined, [
      { type: 0x11223344, data: binData },
      { type: CHUNK_BIN, data: binData },
    ]);
    expect(() => parseGlb(misplacedBin)).toThrow('BIN chunk must follow JSON chunk');

    const dupJson = buildGlb({ asset: { version: '2.0' } }, undefined, [{ type: CHUNK_JSON, data: binData }]);
    expect(() => parseGlb(dupJson)).toThrow('Duplicate JSON chunk');

    const valid = buildGlb({ asset: { version: '2.0' } });
    const truncated = new ArrayBuffer(valid.byteLength + 4);
    new Uint8Array(truncated).set(new Uint8Array(valid));
    new DataView(truncated).setUint32(8, truncated.byteLength, true);
    expect(() => inspectGlb(truncated)).toThrow('Truncated GLB chunk header');
  });

  test('rejects external URIs, multiple buffers, missing BIN chunk, and out-of-range bufferViews', () => {
    const externalBuf = buildGlb({ asset: { version: '2.0' }, buffers: [{ uri: 'https://example.com/a.bin', byteLength: 4 }] });
    expect(() => inspectGlb(externalBuf)).toThrow('Embedded binary assets only');

    const externalImg = buildGlb({ asset: { version: '2.0' }, images: [{ uri: 'data:image/png;base64,AA==' }] });
    expect(() => inspectGlb(externalImg)).toThrow('Embedded binary assets only');

    const multiBuf = buildGlb({
      asset: { version: '2.0' },
      buffers: [{ byteLength: 0 }, { byteLength: 0 }],
    });
    expect(() => inspectGlb(multiBuf)).toThrow('Embedded binary assets only');

    const missingBin = buildGlb({ asset: { version: '2.0' }, buffers: [{ byteLength: 16 }] });
    expect(() => inspectGlb(missingBin)).toThrow('Missing BIN chunk');

    const badBv = buildGlb(
      {
        asset: { version: '2.0' },
        buffers: [{ byteLength: 4 }],
        bufferViews: [{ buffer: 0, byteOffset: 2, byteLength: 4 }],
      },
      new Uint8Array([1, 2, 3, 4]).buffer,
    );
    expect(() => inspectGlb(badBv)).toThrow('exceeds buffer bounds');
  });

  test('rejects broken indices and node hierarchy cycles', () => {
    const cyclic = buildGlb({
      asset: { version: '2.0' },
      nodes: [{ children: [1] }, { children: [0] }],
    });
    expect(() => inspectGlb(cyclic)).toThrow('Cycle detected');

    const multiParent = buildGlb({
      asset: { version: '2.0' },
      nodes: [{ children: [2] }, { children: [2] }, {}],
    });
    expect(() => inspectGlb(multiParent)).toThrow('multiple parents');

    const badMeshRef = buildGlb({
      asset: { version: '2.0' },
      nodes: [{ mesh: 3 }],
    });
    expect(() => inspectGlb(badMeshRef)).toThrow('Invalid mesh index');

    const badMatRef = buildGlb({
      asset: { version: '2.0' },
      meshes: [{ primitives: [{ material: 0 }] }],
    });
    expect(() => inspectGlb(badMatRef)).toThrow('Invalid material index');
  });
});

describe('deterministic GLB metadata extraction', () => {
  test('computes transformed world bounds, materials, animations, dependencies, and catalog entries', () => {
    const glb = triangleGlb({
      withMinMax: true,
      includeAnimation: true,
      withMaterialAndTexture: true,
      parentTransform: {
        translation: [1, 2, 3],
        rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2], // +90° around Z
        scale: [2, 2, 2],
      },
    });
    const meta1 = extractGlbMetadata(glb);
    const meta2 = extractGlbMetadata(glb);
    expect(JSON.stringify(meta1)).toBe(JSON.stringify(meta2));
    expect(meta1.source).toEqual(sourceManifest(glb));
    expect(meta1.sceneName).toBe('MainScene');
    expect(meta1.vertices).toBe(3);
    expect(meta1.triangles).toBe(1);
    expect(meta1.bounds.empty).toBe(false);
    // [0..2, 0..1, 0] rotated +90° Z => [-1..0, 0..2, 0], scaled 2 => [-2..0, 0..4, 0], translated [1,2,3] => [-1..1, 2..6, 3]
    expect(meta1.bounds.min[0]).toBeCloseTo(-1, 5);
    expect(meta1.bounds.min[1]).toBeCloseTo(2, 5);
    expect(meta1.bounds.min[2]).toBeCloseTo(3, 5);
    expect(meta1.bounds.max[0]).toBeCloseTo(1, 5);
    expect(meta1.bounds.max[1]).toBeCloseTo(6, 5);
    expect(meta1.bounds.max[2]).toBeCloseTo(3, 5);

    expect(meta1.materials).toEqual([
      {
        index: 0,
        name: 'PaintedMetal',
        alphaMode: 'MASK',
        doubleSided: true,
        baseColorFactor: [0.2, 0.4, 0.8, 1],
        metallicFactor: 0.75,
        roughnessFactor: 0.3,
        emissiveFactor: [0.1, 0, 0],
        textureIndices: [0],
        unlit: true,
      },
    ]);
    expect(meta1.animations).toEqual([
      {
        index: 0,
        name: 'Wave',
        duration: 1.25,
        channels: 1,
        samplers: 1,
        targets: ['translation'],
        interpolations: ['STEP'],
      },
    ]);
    expect(meta1.dependencies).toEqual({
      buffers: 1,
      bufferViews: 4,
      images: 1,
      textures: 1,
      samplers: 1,
      skins: 0,
      cameras: 0,
      extensionsUsed: ['KHR_materials_unlit'],
      extensionsRequired: [],
      externalUris: [],
      imageMimeTypes: ['image/png'],
    });

    const entry = createAssetCatalogEntry('prop-1', 'tri.glb', glb, {
      path: 'assets/tri.glb',
      provenance: 'unit-test',
    });
    expect(entry.id).toBe('prop-1');
    expect(entry.path).toBe('assets/tri.glb');
    expect(entry.provenance).toBe('unit-test');
    expect(entry.metadata).toEqual(meta1);
  });

  test('computes fallback bounds from BIN chunk when POSITION accessor omits min/max and warns', () => {
    const glb = triangleGlb({ withMinMax: false, extensionsRequired: ['KHR_draco_mesh_compression'] });
    const meta = extractGlbMetadata(glb);
    expect(meta.bounds.empty).toBe(false);
    expect(meta.bounds.min).toEqual([0, 0, 0]);
    expect(meta.bounds.max).toEqual([2, 1, 0]);
    expect(meta.bounds.size).toEqual([2, 1, 0]);
    expect(meta.bounds.center).toEqual([1, 0.5, 0]);
    expect(meta.warnings).toContain('Mesh 0 primitive 0 POSITION accessor missing min/max bounds');
    expect(meta.warnings).toContain('Requires glTF extensions: KHR_draco_mesh_compression');
  });

  test('reports empty bounds warning for geometry-less GLB', () => {
    const empty = buildGlb({ asset: { version: '2.0' } });
    const meta = extractGlbMetadata(empty);
    expect(meta.bounds.empty).toBe(true);
    expect(meta.warnings).toContain('Model contains no measurable geometry bounds');
  });
});

describe('hardened project validation and ordering', () => {
  test('exports referenced assets in deterministic sorted ID order', () => {
    const scene: SceneDocument = {
      version: 1,
      nodes: [
        { ...box('n1'), model: 'zeta' },
        { ...box('n2'), model: 'alpha' },
      ],
    };
    const glb = triangleGlb();
    const exported = JSON.parse(
      exportProject({
        scene,
        models: new Map([
          ['zeta', { name: 'z.glb', data: glb }],
          ['alpha', { name: 'a.glb', data: glb }],
        ]),
      }),
    );
    expect(exported.format).toBe('fresnel-project-v2');
    expect(exported.assets.map((a: { id: string }) => a.id)).toEqual(['alpha', 'zeta']);
  });

  test('rejects invalid base64, missing v2 manifest, duplicate entries, and invalid roots', () => {
    const scene: SceneDocument = { version: 1, nodes: [{ ...box('n1'), model: 'ref' }] };
    const glb = triangleGlb();
    const packed = JSON.parse(
      exportProject({ scene, models: new Map([['ref', { name: 'tri.glb', data: glb }]]) }),
    );

    expect(() => importProject('[]')).toThrow('Invalid scene');
    expect(() => importProject(JSON.stringify({ format: 'fresnel-project-v2', assets: [] }))).toThrow(
      'Unsupported project',
    );

    const badB64 = structuredClone(packed);
    badB64.assets[0].glb = 'not-base64!!!';
    expect(() => importProject(JSON.stringify(badB64))).toThrow('Invalid base64');

    const missingManifest = structuredClone(packed);
    delete missingManifest.assets[0].source;
    expect(() => importProject(JSON.stringify(missingManifest))).toThrow('Missing source manifest');

    const dupEntry = structuredClone(packed);
    dupEntry.assets.push(structuredClone(dupEntry.assets[0]));
    expect(() => importProject(JSON.stringify(dupEntry))).toThrow('Duplicate asset entry');

    const badName = structuredClone(packed);
    badName.assets[0].name = '   ';
    expect(() => importProject(JSON.stringify(badName))).toThrow('Unexpected asset entry');
  });
});

describe('ModelCatalog metadata integration', () => {
  test('stores cloned metadata, sorted map, warnings, rejects bad inputs, and clears on dispose', async () => {
    const catalog = new ModelCatalog();
    const glb = triangleGlb({ withMinMax: false });
    const source = await catalog.add('b-tri', { name: 'tri.glb', data: glb });
    expect(source.revision).toBe(sourceManifest(glb).revision);

    const meta = catalog.metadata('b-tri');
    expect(meta?.bounds.max).toEqual([2, 1, 0]);
    expect(meta?.warnings).toContain('Mesh 0 primitive 0 POSITION accessor missing min/max bounds');

    // Returned metadata must be isolated from internal catalog state.
    meta!.bounds.max[0] = 999;
    expect(catalog.metadata('b-tri')?.bounds.max[0]).toBe(2);

    await catalog.add('a-tri', { name: 'tri2.glb', data: triangleGlb() });
    expect(Array.from(catalog.allMetadata().keys())).toEqual(['a-tri', 'b-tri']);
    expect(catalog.warnings('b-tri').length).toBeGreaterThan(0);
    expect(catalog.warnings().some((w) => w.startsWith('b-tri: '))).toBe(true);

    await expect(catalog.add('a-tri', { name: 'dup.glb', data: glb })).rejects.toThrow('Duplicate model ID');
    await expect(catalog.add('', { name: 'x.glb', data: glb })).rejects.toThrow('Invalid model ID');
    await expect(catalog.add('bad', { name: ' ', data: glb })).rejects.toThrow('Invalid model name');
    await expect(
      catalog.add('empty', { name: 'empty.glb', data: buildGlb({ asset: { version: '2.0' } }) }),
    ).rejects.toThrow('no visible geometry');
    expect(catalog.metadata('empty')).toBeUndefined();

    catalog.dispose();
    expect(catalog.metadata('a-tri')).toBeUndefined();
    expect(catalog.allMetadata().size).toBe(0);
  });
});
