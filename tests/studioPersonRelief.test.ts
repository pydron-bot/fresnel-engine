import { describe, expect, it } from 'vitest';
import { LinearMipmapLinearFilter } from 'three/webgpu';
import { relief } from '../examples/studio-person/relief';

describe('Detail baked in the garment and face patterns', () => {
  it.each(['face', 'coat', 'glove', 'jeans'] as const)(
    'keeps %s normals finite, paired with the same cavity map and filtered at a distance',
    (piece) => {
      const pair = relief(piece);
      expect(relief(piece)).toBe(pair);
      const { normalMap, aoMap } = pair;
      const n = normalMap.image.data,
        shade = aoMap.image.data;
      if (!n || !shade) throw new Error('Expected baked pixels for ' + piece);
      expect(normalMap.minFilter).toBe(LinearMipmapLinearFilter);
      expect(aoMap.generateMipmaps).toBe(true);
      expect(n.length).toBe(shade.length * 4);
      let tilted = 0,
        dark = 0,
        mismatch = 0,
        error = 0;
      for (let i = 0; i < shade.length; i++) {
        const at = i * 4;
        const x = n[at] - 128,
          y = n[at + 1] - 128,
          z = n[at + 2] - 128;
        if (x || y) tilted++;
        if (shade[i] < 246) dark++;
        if (shade[i] !== n[at + 3] || z <= 0) mismatch++;
        error = Math.max(error, Math.abs(Math.sqrt(x * x + y * y + z * z) - 127));
      }
      expect(tilted).toBeGreaterThan(500);
      expect(dark).toBeGreaterThan(100);
      expect(mismatch).toBe(0);
      expect(error).toBeLessThan(0.88);
    },
  );
});
