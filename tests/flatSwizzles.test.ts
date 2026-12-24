import * as THREE from 'three/webgpu';
import { Fn, positionLocal, uniform, vec4 } from 'three/tsl';
import { describe, expect, it } from 'vitest';
import { flattenSwizzles, installFlatSwizzles } from '../src/webgpu/core/flatSwizzles';
import { buildHyperForest, HYPER_SPECIES } from '../src/webgpu/foliage/hyperTrees';
import { buildHyperTextureLibrary } from '../src/webgpu/foliage/hyperTextures';
import { buildWind } from '../src/webgpu/foliage/wind';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const NESTED = /\.[xyzwrgba]{2,4}\.[xyzwrgba]{1,4}\b/g;

describe('flattenSwizzles', () => {
  it('reads the same components straight from the variable', () => {
    for (const [from, to] of [
      ['v.xy.x', 'v.x'],
      ['v.xy.y', 'v.y'],
      ['v.zyx.x', 'v.z'],
      ['v.xyz.zx', 'v.zx'],
      ['v.xyzw.wzy.y', 'v.z'],
      ['v.rgb.b', 'v.b'],
      ['v.rgb.x', 'v.r'],
      ['object.nodeUniform3.xy.y * 2.0', 'object.nodeUniform3.y * 2.0'],
      ['( a + b ).xy.x', '( a + b ).x'],
      ['m[ 1 ].xyz.y', 'm[ 1 ].y'],
      ['max( v.xyz.x, max( v.xyz.y, v.xyz.z ) )', 'max( v.x, max( v.y, v.z ) )'],
    ]) {
      expect(flattenSwizzles(from)).toBe(to);
    }
  });

  it('leaves everything else as it is', () => {
    for (const code of ['v.xy', 'v.x', 'v.xyz * w.xyz', 'light.color.xyz', 'a.xy.xScale', '1.0.xy', 'v.xy.z', 's.position.xy']) {
      expect(flattenSwizzles(code)).toBe(code);
    }
    const member = 'struct S {\n\tid : u32,\n\t@location( 1 ) xy : vec4<f32>\n}\nfn f( s : S ) -> f32 { return s.xy.z + s.xy.x; }';
    expect(flattenSwizzles(member)).toBe(member);
    // A parameter of that name is a plain variable, and doesn't keep the rest from being put right.
    expect(flattenSwizzles('struct S {\n\tid : u32\n}\nfn f( s : f32, xz : vec2<f32> ) -> f32 { return v.xy.x + xz.xy.y; }')).toContain('return v.x + xz.y;');
  });
});

describe('shaders sent to the browser', () => {
  const make = () => {
    const m = new THREE.MeshBasicNodeMaterial();
    const first = (v: THREE.Node) => (v as unknown as { x: { mul(n: number): unknown } }).x.mul(2);
    m.colorNode = Fn(() => {
      const v = vec4(positionLocal, 1).toVar();
      const u = uniform(new THREE.Vector4());
      return vec4(first(v.xy as never) as never, first(u.xyz as never) as never, 0, 1);
    })() as never;
    return m;
  };
  const camera = new THREE.PerspectiveCamera();
  const compile = (m: THREE.Material) => {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), m);
    scene.add(mesh);
    return compileNodeMaterial(mesh, scene, camera, 'wgsl');
  };

  it('have a swizzle of a swizzle as three writes them, and none once installed', () => {
    expect(compile(make()).fragment.match(NESTED)?.length).toBeGreaterThan(1);
    expect(installFlatSwizzles()).toBe(true);
    expect(installFlatSwizzles()).toBe(true);
    const { vertex, fragment } = compile(make());
    expect(fragment).toContain('fn main');
    expect(vertex.match(NESTED)).toBeNull();
    expect(fragment.match(NESTED)).toBeNull();
  });

  it("have none in the far trees that Chrome 153 couldn't draw", () => {
    installFlatSwizzles();
    const spots = HYPER_SPECIES.map((species, i) => ({ x: i * 9, y: 0, z: 0, rotY: 0, scaleXZ: 1, scaleY: 1, species, seed: 0.5 }));
    const forest = buildHyperForest(spots, [], null as never, buildWind(), buildHyperTextureLibrary(64, 64));
    const scene = new THREE.Scene();
    scene.add(forest.group);
    const far: string[] = [];
    forest.group.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      const { vertex, fragment } = compileNodeMaterial(o, scene, camera, 'wgsl');
      expect(vertex.match(NESTED), o.name).toBeNull();
      expect(fragment.match(NESTED), o.name).toBeNull();
      if (o.name.startsWith('hyper-impostor:')) far.push(o.name.slice(15));
    });
    expect(far.sort()).toEqual([...HYPER_SPECIES].sort());
  });
});
