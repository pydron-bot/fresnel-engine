# Studio Materials (Track 09)

See the [Studio material shelf](studio-material-shelf.md) for the 44 finishes, face picker and weathering controls.

Portable, validated material presets (`fresnel-material-v1`) and deterministic built-in procedural texture references for Fresnel Editor, Play mode, and streamed props.

## Procedural texture references

`Surface` in `src/experimental/scene.ts` now supports two optional fields:

- `map?: TextureRef` — procedural color/albedo pattern (`SRGBColorSpace`)
- `roughnessMap?: TextureRef` — procedural roughness modulation pattern (`NoColorSpace`)

Built-in patterns (zero external files or URLs): `checker`, `grid`, `stripes`, `noise`, `bricks`, `dots`.

Fields on `TextureRef`:

| Field | Range / format | Default |
|---|---|---|
| `pattern` | one of `TEXTURE_PATTERNS` | required |
| `scale` | finite number in `(0, 64]` | `1` |
| `seed` | integer in `[-1e9, 1e9]` | `0` |
| `colorA` | `#rrggbb` | `#ffffff` |
| `colorB` | `#rrggbb` | `#9aa4b2` (`map`) / `#555555` (`roughnessMap`) |
| `strength` | finite number in `[0, 1]` | `1` |

Unknown fields (such as `url` or file paths) are rejected during validation.

## Usage examples

### Validate and round-trip a preset

```ts
import {
  applyMaterialPreset,
  decodeMaterialPreset,
  encodeMaterialPreset,
  type MaterialPresetDocument,
} from 'fresnel-engine/experimental';
import { SceneHistory, box } from 'fresnel-engine/experimental';

const preset: MaterialPresetDocument = {
  format: 'fresnel-material-v1',
  id: 'BrickWall',
  surface: {
    color: '#d8c4b0',
    metalness: 0.05,
    roughness: 0.85,
    map: { pattern: 'bricks', scale: 2, colorA: '#f5efe6', colorB: '#6e5f52', strength: 0.9 },
    roughnessMap: { pattern: 'noise', scale: 3, seed: 11, strength: 0.5 },
  },
};

const json = encodeMaterialPreset(preset);
const parsed = decodeMaterialPreset(json);

const history = new SceneHistory({ version: 1, nodes: [box('wall-a'), box('wall-b')] });
history.edit((doc) => {
  applyMaterialPreset(doc, ['wall-a', 'wall-b'], parsed);
});
```

### Runtime material and texture cache

`tools/editor/materials.ts` provides `createSurfaceMaterial(surface)` and `disposeSurfaceMaterial(material)` backed by a ref-counted `DataTexture` cache (`textureCacheStats()`). Both `tools/editor/parts.ts` and `tools/editor/streamedProps.ts` use these helpers, so editor preview, Play mode, and streamed prop cells share textures and dispose them cleanly on teardown or eviction.

### Editor workflow

In the **Material** inspector section:

1. Select a primitive or prop node.
2. Adjust **Color**, **metalness**, **roughness**, **Color pattern**, or **Roughness pattern**.
3. Use **Create shared preset** / **Material preset** to link nodes; edits propagate across the shared preset and undo/redo atomically.
4. Use **Export preset** to save `<id>.material.json` and **Import preset** to validate and apply a preset JSON to the current selection. Invalid imports report an error and leave the scene untouched.

## Limitations

- Only primitive and prop surfaces participate in presets and procedural textures; imported GLB models retain their embedded materials.
- Built-in procedural patterns render at a fixed `64×64` tileable resolution with `RepeatWrapping` (no arbitrary shader node graphs or external image files yet).
- Updating a material in the editor recreates the node's Three.js material and refreshes the cache entry rather than mutating GPU uniforms in place.
