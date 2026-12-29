import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { float, vec2, vec3 } from 'three/tsl';
import { installFastNodeBuild } from '../src/webgpu/core/fastNodeBuild';

describe('installFastNodeBuild', () => {
  it('preserves exact _getChildren / getChildren output including ignores, arrays, plain objects, and overrides', () => {
    const a = float(1);
    const b = float(2);
    const c = vec2(a, b);
    const d = vec3(a, b, 3);
    const sample = Object.assign(float(4), {
      _hidden: float(9),
      plainObj: { x: a, _skip: b, num: 42 },
      arr: [c, null, d],
      flag: true,
      text: 'hi',
    }) as unknown as THREE.Node & {
      selfRef?: THREE.Node;
      _getChildren(ignores?: Set<unknown>): Array<{ property: string; index?: number | string; childNode: THREE.Node }>;
      getChildren(): Iterable<THREE.Node>;
    };
    sample.selfRef = sample;

    const beforeRaw = sample._getChildren();
    const beforeChildren = [...sample.getChildren()];
    const ignoresBefore = new Set<unknown>([c]);
    const beforeIgnored = sample._getChildren(ignoresBefore);

    expect(installFastNodeBuild()).toBe(true);
    expect(installFastNodeBuild()).toBe(true);

    const afterRaw = sample._getChildren();
    const afterChildren = [...sample.getChildren()];
    const ignoresAfter = new Set<unknown>([c]);
    const afterIgnored = sample._getChildren(ignoresAfter);

    expect(afterRaw).toEqual(beforeRaw);
    expect(afterChildren).toEqual(beforeChildren);
    expect(afterIgnored).toEqual(beforeIgnored);
    expect(ignoresAfter.has(sample)).toBe(true);

    // Subclass overriding `_getChildren` (like `StructNode`) still controls `getChildren()`.
    const custom = Object.assign(float(5), {
      _getChildren() {
        return [{ property: 'last', childNode: b }, { property: 'first', childNode: a }];
      },
    });
    expect([...custom.getChildren()]).toEqual([b, a]);
  });
});
