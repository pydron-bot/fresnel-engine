# Asset Import, Validation, and Metadata Pipeline

Tracks 01 and 03 harden self-contained GLB/project validation and expose deterministic asset metadata integrated into the standalone editor model catalog. All changes preserve existing `SceneDocument` v1, `fresnel-project-v1` (importable), and `fresnel-project-v2` (exportable) formats.

## Modules

- [`src/experimental/glb.ts`](../../src/experimental/glb.ts) — `parseGlb`, `inspectGlb`, `sourceManifest`
- [`src/experimental/assetMetadata.ts`](../../src/experimental/assetMetadata.ts) — `extractGlbMetadata`, `createAssetCatalogEntry`
- [`src/experimental/project.ts`](../../src/experimental/project.ts) — hardened `exportProject`, `importProject`, `duplicateSubtree`
- [`tools/editor/models.ts`](../../tools/editor/models.ts) — `ModelCatalog` with `metadata`, `allMetadata`, and `warnings`

## Usage Examples

### Validate and inspect a self-contained GLB

```ts
import { inspectGlb, parseGlb, sourceManifest } from 'fresnel-engine/experimental';

const info = inspectGlb(bytes); // { bytes, meshes, materials, clips }
const manifest = sourceManifest(bytes); // { ...info, revision }
const { doc, binByteOffset, binByteLength } = parseGlb(bytes);
```

### Extract deterministic metadata

```ts
import { createAssetCatalogEntry, extractGlbMetadata } from 'fresnel-engine/experimental';

const metadata = extractGlbMetadata(bytes);
// metadata.bounds: { min, max, size, center, radius, empty }
// metadata.materials, metadata.animations, metadata.dependencies, metadata.warnings

const entry = createAssetCatalogEntry('crate-01', 'crate.glb', bytes, {
  path: 'assets/crate.glb',
  provenance: 'local-import',
});
```

### Round-trip a portable project

```ts
import { exportProject, importProject } from 'fresnel-engine/experimental';

const json = exportProject({ scene, models }); // deterministic sorted asset IDs (fresnel-project-v2)
const reopened = importProject(json); // accepts v1 and v2; rejects bad base64, duplicates, manifest drift
```

### Query metadata in `ModelCatalog`

This editor-only example runs from a module at the repository root. Supply `bytes` from a local GLB file.

```ts
import { ModelCatalog } from './tools/editor/models';

const catalog = new ModelCatalog();
const source = await catalog.add('crate-01', { name: 'crate.glb', data: bytes });
const meta = catalog.metadata('crate-01'); // cloned snapshot
const warnings = catalog.warnings(); // aggregated 'id: warning' list
catalog.dispose(); // clears assets, metadata, thumbnails, and shared library resources
```

For models that change again and again, with settings that stay, see [Models that come in again](model-import.md).

## Limitations

- Only self-contained GLB 2.0 files are accepted (at most one `BIN` chunk immediately after `JSON`, no external buffer or image URIs).
- `sourceManifest.revision` uses a non-cryptographic 32-bit FNV-1a hash intended for accidental drift detection, not security integrity.
- World bounds use accessor `min`/`max` when present, falling back to `FLOAT` `VEC3` reads from the `BIN` chunk (with a warning). Other component types or compressed attributes (e.g. Draco/meshopt) cannot be measured without a decoder and emit a warning.
- Morph targets, skinning deformations, and runtime shader modifications are not baked into static GLB bounds.
- Coarser levels and compression are made by [the model builder](model-import.md).
