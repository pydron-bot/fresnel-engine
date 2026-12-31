import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NO_FLOAT_FILTER, type ShaderBook } from '../src/webgpu/core/shaderBook';

const book: ShaderBook = JSON.parse(
  readFileSync(new URL('../examples/public/assets/curbside/shaders/phone.json', import.meta.url), 'utf8'),
);

describe('the shipped Curbside phone shader book', () => {
  it.each(['city', 'lowkey', 'northridge', 'testlake', 'sterling', 'northpass', 'palmera'])(
    'covers %s with and without float32 filtering',
    (town) => {
      for (const key of [town, town + NO_FLOAT_FILTER]) {
        const indices = book.levels[key];
        expect(indices?.length, key).toBeGreaterThan(0);
        expect(indices.every((i) => book.pipelines[i] !== undefined), key).toBe(true);
      }
    },
  );

  it('resolves all shader, line and layout references', () => {
    expect(book.version).toBe(1);
    expect(book.codes.every((code) => code.length && code.every((i) => typeof book.lines[i] === 'string'))).toBe(true);
    for (const [vertex, fragment, groups, state] of book.pipelines) {
      expect(book.codes[vertex]).toBeDefined();
      if (fragment !== -1) expect(book.codes[fragment]).toBeDefined();
      expect(groups.every((i) => typeof book.layouts[i] === 'string')).toBe(true);
      expect(JSON.parse(state)).toBeTypeOf('object');
    }
  });
});
