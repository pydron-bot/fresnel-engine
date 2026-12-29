import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { float, uniform, vec2, vec3 } from 'three/tsl';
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

  it('caches repeated getDataFromNode calls and respects shaderStage, cache, parent, subBuildLayers, and isGlobal', () => {
    installFastNodeBuild();
    const node = uniform(7) as unknown as THREE.Node & { global: boolean; isGlobal(b: unknown): boolean };
    const other = uniform(8) as unknown as THREE.Node & { global: boolean; isGlobal(b: unknown): boolean };
    const makeCache = (parent: object | null = null) => {
      const nodesData = new WeakMap<object, Record<string, Record<string, unknown>>>();
      return {
        parent,
        nodesData,
        getData(n: object) {
          let d = nodesData.get(n);
          if (d === undefined && parent !== null) d = (parent as ReturnType<typeof makeCache>).getData(n);
          return d;
        },
      };
    };
    const localCache = makeCache();
    const globalCache = makeCache();
    const parentData = { fragment: { fromParent: true } };
    const parentCache = makeCache();
    parentCache.nodesData.set(node, parentData);
    const childCache = makeCache(parentCache);

    const builder = {
      shaderStage: 'fragment',
      cache: localCache,
      globalCache,
      subBuildLayers: [] as unknown[],
      getDataFromNode: (THREE as unknown as { NodeBuilder: { prototype: { getDataFromNode: (...a: unknown[]) => Record<string, unknown> } } }).NodeBuilder.prototype.getDataFromNode,
    };

    const f1 = builder.getDataFromNode(node);
    const f2 = builder.getDataFromNode(node);
    expect(f2).toBe(f1);
    const v1 = builder.getDataFromNode(node, 'vertex');
    expect(v1).not.toBe(f1);
    expect(builder.getDataFromNode(node, 'fragment')).toBe(f1);
    expect(builder.getDataFromNode(other)).not.toBe(f1);
    expect(builder.getDataFromNode(node, 'fragment', globalCache)).not.toBe(f1);
    expect(builder.getDataFromNode(node, 'fragment', childCache)).toBe(parentData.fragment);

    // Custom `isGlobal` override is honored.
    const customGlobal = Object.assign(float(9), { isGlobal: () => true });
    expect(builder.getDataFromNode(customGlobal)).toBe(builder.getDataFromNode(customGlobal, 'fragment', globalCache));
  });
});
