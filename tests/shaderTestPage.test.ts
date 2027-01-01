import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ShaderBook } from '../src/webgpu/core/shaderBook';
import { long, pagesOf, salted } from '../examples/memory-test/shaders';

const book: ShaderBook = JSON.parse(readFileSync(new URL('../examples/public/assets/curbside/shaders/phone.json', import.meta.url), 'utf8'));

describe('the shader test on the phone test page', () => {
  it('takes four of the game\'s own shaders, all about as long', () => {
    const pages = pagesOf(book, 'city~no-float32-filterable', 30_000, 4);
    expect(pages).toHaveLength(4);
    for (const p of pages) expect(Math.abs(long(p) - 30_000)).toBeLessThan(6000);
  });

  it('makes each new to the browser without changing what it draws', () => {
    const [p] = pagesOf(book, 'city', 30_000, 1);
    const a = salted(p, 1).fragment, b = salted(p, 999_999).fragment;
    expect(new Set([p.fragment, a, b]).size).toBe(3);
    const [, added] = /\+vec4f\((0\.\d+)\);return output;\}$/.exec(b)!;
    // Less than a tenth of one step of an 8 bit picture.
    expect(Number(added)).toBeGreaterThan(0);
    expect(Number(added)).toBeLessThan(0.0011);
  });
});
