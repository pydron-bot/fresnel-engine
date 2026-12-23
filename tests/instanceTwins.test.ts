import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { shareInstanceBuilds, twinState, type BuiltState } from '../src/webgpu/core/instanceTwins';
import { installStableShaderCode, stabilizeInstances } from '../src/webgpu/core/stableShaders';

class Binding {
  isStorageBuffer = false;
  isNodeUniformBuffer = false;
  nodeUniform: any = null;
  groupNode = { shared: false };
  clone() { return Object.assign(new Binding(), this); }
  static of(nodeUniform: object, kind: 'isStorageBuffer' | 'isNodeUniformBuffer') { return Object.assign(new Binding(), { nodeUniform, [kind]: true }); }
}
class State {
  usedTimes = 0;
  constructor(public vertexShader: string, public fragmentShader: string, public computeShader: string, public nodeAttributes: any[], public bindings: any[],
    public updateNodes: object[], public updateBeforeNodes: any[], public updateAfterNodes: object[], public observer: unknown, public hardwareClipping: boolean, public transforms: unknown[]) {}
}

// As the pipeline does: a copy of the matrices (last frame's) is marked as one.
installStableShaderCode();

const material = new THREE.MeshStandardNodeMaterial();
const geometry = new THREE.BoxGeometry();
function mesh(count: number, colours = false) {
  const m = new THREE.InstancedMesh(geometry, material, count);
  if (colours) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  stabilizeInstances(m);
  return m;
}
/** What three's build of `m` holds, in the parts that matter here. */
function build(m: THREE.InstancedMesh, more: Binding[] = []): BuiltState {
  const attributes: any[] = [{ name: 'position', type: 'vec3', node: null }];
  if (m.instanceColor) attributes.push({ name: 'nodeAttribute1', type: 'vec3', node: { attribute: new THREE.InstancedBufferAttribute(m.instanceColor.array, 3) } });
  const shared = { name: 'render', bindings: [Object.assign(new Binding(), { groupNode: { shared: true } })] };
  const own = { name: 'object', bindings: [Binding.of({ value: m.instanceMatrix }, 'isStorageBuffer'), ...more] };
  return new State('v', 'f', '', attributes, [shared, own], [], [], [], {}, false, []) as unknown as BuiltState;
}
const matricesOf = (s: BuiltState) => (s.bindings[1].bindings[0] as unknown as Binding).nodeUniform.value;

describe('twinState', () => {
  it('puts the other mesh’s matrices and colours in, and leaves the first one’s alone', () => {
    const [a, b] = [mesh(4, true), mesh(9, true)];
    const state = build(a);
    const twin = twinState(state, a, b)!;
    expect(matricesOf(twin)).toBe(b.instanceMatrix);
    expect(matricesOf(state)).toBe(a.instanceMatrix);
    expect(twin.nodeAttributes[1].node!.attribute!.array).toBe(b.instanceColor!.array);
    expect(state.nodeAttributes[1].node!.attribute!.array).toBe(a.instanceColor!.array);
    expect(twin.bindings[0]).toBe(state.bindings[0]);
    // The buffer a render object is given is a clone of the binding.
    expect((twin.bindings[1].bindings[0].clone() as unknown as Binding).nodeUniform.value).toBe(b.instanceMatrix);
  });

  it('keeps the colours in step when the mesh changes them', () => {
    const [a, b] = [mesh(4, true), mesh(9, true)];
    const twin = twinState(build(a), a, b)!;
    const view = twin.nodeAttributes[1].node!.attribute!;
    const update = twin.updateBeforeNodes.at(-1) as unknown as { updateBefore(frame: object): void };
    const before = view.version;
    b.instanceColor!.addUpdateRange(3, 6);
    b.instanceColor!.needsUpdate = true;
    update.updateBefore({});
    expect(view.version).toBe(before + 1);
    expect(view.updateRanges).toEqual([{ start: 3, count: 6 }]);
    expect(b.instanceColor!.updateRanges).toEqual([]);
  });

  it('refuses a build that holds more of its mesh, or colours the other has none of', () => {
    const [a, b] = [mesh(4), mesh(9)];
    expect(twinState(build(a), a, b)).not.toBeNull();
    const lastFrame = Binding.of({ value: a.instanceMatrix.clone() }, 'isStorageBuffer');
    expect(twinState(build(a, [lastFrame]), a, b)).toBeNull();
    expect(twinState(build(a, [Binding.of({ value: new Float32Array(16) }, 'isNodeUniformBuffer')]), a, b)).toBeNull();
    expect(twinState(build(a, [Binding.of({ value: new Float32Array(16), isArrayBufferNode: true }, 'isNodeUniformBuffer')]), a, b)).not.toBeNull();
    const coloured = mesh(4, true);
    expect(twinState(build(coloured), coloured, b)).toBeNull();
    // Motion vectors its material has no use for: last frame's matrices are not in the code, but still kept after each draw.
    const moving = build(a);
    moving.updateAfterNodes.push(new (THREE as any).EventNode((THREE as any).EventNode.AFTER_OBJECT, () => {}));
    expect(twinState(moving, a, b)).toBeNull();
  });
});

describe('shareInstanceBuilds', () => {
  function renderer(isWebGPUBackend = true) {
    let builds = 0;
    const data = new WeakMap<object, any>();
    const nodes = {
      nodeBuilderCache: new Map(),
      get: (o: object) => data.get(o) ?? data.set(o, {}).get(o),
      getForRenderCacheKey: (r: any) => r.getCacheKey(),
      getForRender(r: any) {
        const key = this.getForRenderCacheKey(r);
        let state = this.nodeBuilderCache.get(key);
        if (!state) { builds++; this.nodeBuilderCache.set(key, (state = build(r.object))); }
        return (this.get(r).nodeBuilderState = state);
      },
    };
    const saved = shareInstanceBuilds({ _nodes: nodes, backend: { isWebGPUBackend } } as never);
    const draw = (object: THREE.InstancedMesh, m: THREE.Material = material, pass = 'main') =>
      nodes.getForRender({ object, material: m, getCacheKey: () => `${pass} ${object.receiveShadow} ${object.uuid}` });
    return { draw, saved, builds: () => builds };
  }

  it('builds once for meshes that draw a material alike, each with its own matrices', () => {
    const r = renderer();
    const all = [mesh(4), mesh(9), mesh(1)];
    const ids = all.map((m) => m.uuid);
    const states = all.map((m) => r.draw(m));
    expect(r.builds()).toBe(1);
    expect(r.saved()).toBe(2);
    expect(states.map(matricesOf)).toEqual(all.map((m) => m.instanceMatrix));
    expect(all.map((m) => m.uuid)).toEqual(ids);
  });

  it('builds again for another pass, another material, other settings, or colours', () => {
    const r = renderer();
    r.draw(mesh(4));
    r.draw(mesh(4), material, 'shadow');
    r.draw(mesh(4), new THREE.MeshStandardNodeMaterial());
    r.draw(Object.assign(mesh(4), { receiveShadow: true }));
    r.draw(mesh(4, true));
    expect(r.builds()).toBe(5);
    expect(r.saved()).toBe(0);
  });

  it('leaves WebGL 2 as it is: its shaders have the count in them', () => {
    const r = renderer(false);
    r.draw(mesh(4));
    r.draw(mesh(9));
    expect(r.builds()).toBe(2);
  });
});
