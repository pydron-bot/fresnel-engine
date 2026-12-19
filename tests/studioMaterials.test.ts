import { describe, expect, test } from 'vitest';
import { SceneHistory, box, decodeScene, encodeScene, type SceneDocument } from '../src/experimental/scene';
import {
  TEXTURE_PATTERNS,
  applyMaterialPreset,
  cloneSurface,
  decodeMaterialPreset,
  encodeMaterialPreset,
  generatePatternPixels,
  surfaceKey,
  surfacesEqual,
  type MaterialPresetDocument,
} from '../src/experimental/materials';

describe('studio materials and procedural texture refs', () => {
  test('maintains backward compatibility with legacy scenes without texture refs', () => {
    const legacy: SceneDocument = { version: 1, nodes: [box('legacy')] };
    const encoded = encodeScene(legacy);
    const decoded = decodeScene(encoded);
    expect(decoded.nodes[0].surface).toEqual({ color: '#52bba6', roughness: 0.6, metalness: 0.1 });
    expect(decoded.nodes[0].surface.map).toBeUndefined();
    expect(decoded.nodes[0].surface.roughnessMap).toBeUndefined();
  });

  test('preset encode/decode stabilizes across repeated round trips and canonicalizes hex case', () => {
    const preset: MaterialPresetDocument = {
      format: 'fresnel-material-v1',
      id: 'Brushed Tiles',
      surface: {
        color: '#AABBCC',
        metalness: 0.25,
        roughness: 0.7,
        map: { pattern: 'bricks', scale: 2, seed: 7, colorA: '#DDEEFF', colorB: '#112233', strength: 0.8 },
        roughnessMap: { pattern: 'noise', scale: 4, seed: 42, strength: 0.5 },
      },
    };
    const first = encodeMaterialPreset(preset);
    const second = encodeMaterialPreset(decodeMaterialPreset(first));
    expect(second).toBe(first);
    const decoded = decodeMaterialPreset(second);
    expect(decoded.surface.color).toBe('#aabbcc');
    expect(decoded.surface.map?.colorA).toBe('#ddeeff');
    expect(decoded.surface.map?.colorB).toBe('#112233');
  });

  test('rejects invalid presets and external texture fields', () => {
    const valid = {
      format: 'fresnel-material-v1',
      id: 'Stone',
      surface: { color: '#888888', metalness: 0, roughness: 0.9 },
    };
    expect(() => decodeMaterialPreset('{bad json')).toThrow('Invalid material preset JSON');
    expect(() => decodeMaterialPreset(JSON.stringify({ ...valid, format: 'fresnel-material-v9' }))).toThrow(
      'Unsupported material preset format',
    );
    expect(() => decodeMaterialPreset(JSON.stringify({ ...valid, id: '   ' }))).toThrow('Invalid preset ID');
    expect(() =>
      decodeMaterialPreset(
        JSON.stringify({ ...valid, surface: { ...valid.surface, map: { pattern: 'checker', url: 'https://x.test/a.png' } } }),
      ),
    ).toThrow('Unsupported texture field: url');
    expect(() =>
      decodeMaterialPreset(JSON.stringify({ ...valid, surface: { ...valid.surface, map: { pattern: 'marble' } } })),
    ).toThrow('Invalid texture pattern');
    expect(() =>
      decodeMaterialPreset(JSON.stringify({ ...valid, surface: { ...valid.surface, map: { pattern: 'grid', scale: 0 } } })),
    ).toThrow('Invalid texture scale');
    expect(() =>
      decodeMaterialPreset(JSON.stringify({ ...valid, surface: { ...valid.surface, map: { pattern: 'noise', seed: 1.5 } } })),
    ).toThrow('Invalid texture seed');
    expect(() =>
      decodeMaterialPreset(
        JSON.stringify({ ...valid, surface: { ...valid.surface, roughnessMap: { pattern: 'dots', strength: 1.2 } } }),
      ),
    ).toThrow('Invalid texture strength');
    expect(() =>
      decodeMaterialPreset(
        JSON.stringify({ ...valid, surface: { ...valid.surface, map: { pattern: 'checker', colorA: 'red' } } }),
      ),
    ).toThrow('Invalid texture colorA');
  });

  test('enforces texture consistency for shared presets and supports atomic undo/redo', () => {
    const history = new SceneHistory({
      version: 1,
      nodes: [
        { ...box('a'), preset: 'Tile' },
        { ...box('b'), preset: 'Tile' },
        { ...box('lamp'), light: { kind: 'point', color: '#ffffff', intensity: 10 } },
      ],
    });

    expect(() =>
      history.edit((d) => {
        d.nodes[1].surface.map = { pattern: 'checker', scale: 2 };
      }),
    ).toThrow('Inconsistent preset');
    expect(history.dirty).toBe(false);

    const tilePreset: MaterialPresetDocument = {
      format: 'fresnel-material-v1',
      id: 'Tile',
      surface: {
        color: '#d9d9d9',
        metalness: 0.05,
        roughness: 0.45,
        map: { pattern: 'checker', scale: 2, colorA: '#ffffff', colorB: '#667085', strength: 0.9 },
        roughnessMap: { pattern: 'grid', scale: 2, strength: 0.6 },
      },
    };
    history.edit((d) => {
      const count = applyMaterialPreset(d, ['a', 'lamp'], tilePreset);
      expect(count).toBe(2); // skips light node
    });

    const after = history.read();
    expect(after.nodes[0].surface).toEqual(after.nodes[1].surface);
    expect(after.nodes[2].preset).toBeUndefined();
    expect(surfacesEqual(after.nodes[0].surface, tilePreset.surface)).toBe(true);

    history.undo();
    expect(history.read().nodes[0].surface.map).toBeUndefined();
    history.redo();
    expect(history.read().nodes[1].surface.map?.pattern).toBe('checker');
  });

  test('cloneSurface isolates nested texture references and surfaceKey distinguishes them', () => {
    const original = {
      color: '#FFFFFF',
      metalness: 0.2,
      roughness: 0.5,
      map: { pattern: 'stripes' as const, scale: 2, colorA: '#FFFFFF', colorB: '#000000' },
    };
    const copy = cloneSurface(original);
    copy.map!.scale = 8;
    expect(original.map.scale).toBe(2);

    const lower = {
      color: '#ffffff',
      metalness: 0.2,
      roughness: 0.5,
      map: { pattern: 'stripes' as const, scale: 2, colorA: '#ffffff', colorB: '#000000' },
    };
    expect(surfaceKey(original)).toBe(surfaceKey(lower));
    expect(surfaceKey(copy)).not.toBe(surfaceKey(original));
  });

  test('generatePatternPixels is deterministic for every built-in pattern', () => {
    for (const pattern of TEXTURE_PATTERNS) {
      const a = generatePatternPixels({ pattern, seed: 3, strength: 1 }, { size: 16 });
      const b = generatePatternPixels({ pattern, seed: 3, strength: 1 }, { size: 16 });
      expect(a).toHaveLength(16 * 16 * 4);
      expect(Array.from(a)).toEqual(Array.from(b));
    }

    const n1 = generatePatternPixels({ pattern: 'noise', seed: 1 }, { size: 16 });
    const n2 = generatePatternPixels({ pattern: 'noise', seed: 2 }, { size: 16 });
    expect(Array.from(n1)).not.toEqual(Array.from(n2));

    const flat = generatePatternPixels(
      { pattern: 'checker', colorA: '#102030', colorB: '#f0e0d0', strength: 0 },
      { size: 4 },
    );
    expect([flat[0], flat[1], flat[2], flat[3]]).toEqual([0x10, 0x20, 0x30, 255]);
    expect([flat[12], flat[13], flat[14], flat[15]]).toEqual([0x10, 0x20, 0x30, 255]);

    expect(() => generatePatternPixels({ pattern: 'grid' }, { size: 0 })).toThrow('Invalid pattern size');
  });
});
