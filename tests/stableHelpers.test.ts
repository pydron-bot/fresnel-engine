import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { installStableShaderCode } from '../src/webgpu/core/stableShaders';

type Codes = { getCodes(this: object, stage: string): string };
const proto = (name: string): Codes => (THREE as unknown as Record<string, { prototype: Codes }>)[name].prototype;

describe('the helper functions of a WGSL shader', () => {
  it('are written out the same whichever the build met first', () => {
    expect(installStableShaderCode()).toBe(true);
    const a = { code: 'fn a() -> f32 { return b(); }' };
    const b = { code: 'fn b() -> f32 { return 1.0; }' };
    const write = (codes: object[]): string => proto('WGSLNodeBuilder').getCodes.call({ codes: { fragment: codes } }, 'fragment');
    expect(write([a, b])).toBe(write([b, a]));
    expect(write([b, a])).toContain(a.code);
    expect(write([b, a])).toContain(b.code);
    expect(proto('WGSLNodeBuilder').getCodes.call({ codes: {} }, 'vertex')).toBe('');
  });

  it("don't reorder the list the builder keeps, nor what other builders write", () => {
    const codes = [{ code: 'b' }, { code: 'a' }];
    proto('WGSLNodeBuilder').getCodes.call({ codes: { fragment: codes } }, 'fragment');
    expect(codes.map((c) => c.code)).toEqual(['b', 'a']);
    expect(proto('NodeBuilder').getCodes.call({ codes: { fragment: codes } }, 'fragment')).toBe('b\na\n');
  });
});
