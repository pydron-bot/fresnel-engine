import { describe, expect, it } from 'vitest';
import { compactWgsl } from '../src/webgpu/core/leanWgsl';

describe('compactWgsl', () => {
  it('strips comments, blank lines, and redundant spacing while preserving diagnostic directives', () => {
    const src = `
      // leading comment
      diagnostic( off, derivative_uniformity );

      fn foo( a : f32, b : f32 ) -> f32 {
        // inline comment
        return ( a - -b ) + a * 2.0;
      }
    `;
    const out = compactWgsl(src);
    expect(out).not.toContain('//');
    expect(out).not.toContain('--');
    expect(out).toContain('diagnostic(off,derivative_uniformity);');
    expect(out).toContain('a - -b');
    expect(out).toContain('->f32{');
    // Idempotent.
    expect(compactWgsl(out)).toBe(out);
  });

  it('shortens TSL internal identifiers and WGSL f32 vector/matrix aliases', () => {
    const src = `
      struct objectStruct {
        nodeUniform12 : vec4<f32>,
      }
      var<private> nodeVar3 : vec3<f32>;
      var<private> nodeConst1 : mat4x4<f32>;
      @fragment
      fn main() -> vec4<f32> {
        nodeVar3 = vec3<f32>(0.0, 0.0, 0.0);
        return vec4<f32>(nodeVar3 + object.nodeUniform12.xyz, 1.0);
      }
    `;
    const out = compactWgsl(src);
    expect(out).toContain('_u12:vec4f');
    expect(out).toContain('_v3:vec3f');
    expect(out).toContain('_c1:mat4x4f');
    expect(out).toContain('vec3f(0.0)');
    expect(out).not.toContain('nodeUniform12');
    expect(out).not.toContain('nodeVar3');
    expect(out).not.toContain('nodeConst1');
    expect(out).not.toContain('vec3<f32>');
    // `_v3` is only referenced inside `main`, so it moves into function scope.
    expect(out).not.toContain('var<private>_v3');
    expect(out).toContain('fn main()->vec4f{var _v3:vec3f;');
  });

  it('skips renaming when paired stages already declare colliding identifiers', () => {
    const vs = 'var _u0 : f32;\nfn vsMain() -> f32 { return object.nodeUniform0 + _u0; }';
    const fs = 'struct objectStruct { nodeUniform0 : f32 }\n@fragment fn main() -> vec4<f32> { return vec4<f32>(object.nodeUniform0); }';
    const flags = { v: true, c: true, u: !/\b_u\d+\b/.test(`${vs}\n${fs}`) };
    const outVs = compactWgsl(vs, flags);
    const outFs = compactWgsl(fs, flags);
    expect(outVs).toContain('object.nodeUniform0');
    expect(outFs).toContain('nodeUniform0:f32');
    expect(outFs).toContain('object.nodeUniform0');
  });

  it('keeps var<private> at module scope when referenced by helper functions', () => {
    const src = `
      var<private> nodeVar0 : f32;
      var<private> nodeVar1 : f32;
      fn helper() -> f32 { return nodeVar0; }
      @fragment
      fn main() -> vec4<f32> {
        nodeVar1 = helper();
        return vec4<f32>(nodeVar1);
      }
    `;
    const out = compactWgsl(src);
    expect(out).toContain('var<private>_v0:f32;');
    expect(out).not.toContain('var<private>_v1:f32;');
    expect(out).toContain('{var _v1:f32;');
  });

  it('trims overly long decimal float literals without touching scientific notation or short literals', () => {
    const src = 'let a = 0.31830988618; let b = 1.25; let c = 1.23456789e-5;';
    const out = compactWgsl(src);
    expect(out).toContain('let a=0.318309886;');
    expect(out).toContain('let b=1.25;');
    expect(out).toContain('1.23456789e-5');
  });

  it('keeps every number the same 32-bit float', () => {
    for (const n of ['43758.5453123', '0.15915494309189535', '0.30000000000000004', '12.98980001', '3.141592653589793', '0.3333333333333333', '1.0000001192']) {
      const out = compactWgsl(`let a = ${n};`).slice(6, -1);
      expect(Math.fround(Number(out)), n).toBe(Math.fround(Number(n)));
      expect(out.length).toBeLessThanOrEqual(n.length);
    }
  });

  it('joins no two signs into another', () => {
    const out = compactWgsl('let a : array<f32, 3> = b;\nlet c = d / *p;\nif (e >= f) { g(); }');
    expect(out).toContain('array<f32,3> =b');
    expect(out).toContain('d/ *p');
    expect(out).toContain('e>=f');
    expect(compactWgsl(out)).toBe(out);
  });
});
