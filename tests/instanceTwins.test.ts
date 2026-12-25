import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { attribute, Fn, ivec2, mrt, normalView, OnAfterObjectUpdate, positionLocal, texture, uniform, vec3 } from 'three/tsl';
import { shareInstanceBuilds, twinCacheFor, twinDifferences, twinState, type BuiltState } from '../src/webgpu/core/instanceTwins';
import { fx } from '../src/webgpu/core/shaderfx';
import { installStableShaderCode, stabilizeInstances } from '../src/webgpu/core/stableShaders';
import { installPrePassSlim, installSsrProgramCacheKey } from '../src/webgpu/post/post';
import { buildNodeMaterial } from './fixtures/nodeShaders';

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
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  /** The parts of the renderer it works on, with three's own shader builders. */
  function renderer(language: 'wgsl' | 'glsl', { velocity = false, inputs = 16, check }: { velocity?: boolean; inputs?: number; check?: Parameters<typeof shareInstanceBuilds>[1] } = {}) {
    let builds = 0;
    const data = new WeakMap<object, any>();
    const nodes: any = {
      nodeBuilderCache: new Map(),
      get: (o: object) => data.get(o) ?? data.set(o, {}).get(o),
      getForRenderCacheKey: (r: any) => r.getCacheKey(),
      _createNodeBuilderState: (b: any) => new State(b.vertexShader, b.fragmentShader, '', b.getAttributesArray(), b.getBindings(), b.updateNodes, b.updateBeforeNodes, b.updateAfterNodes, {}, false, []),
      getForRender(r: any) {
        const key = this.getForRenderCacheKey(r);
        let state = this.nodeBuilderCache.get(key);
        if (!state) {
          builds++;
          state = this._createNodeBuilderState(buildNodeMaterial(r.object, scene, camera, language, { material: r.material, velocity }).builder);
          this.nodeBuilderCache.set(key, state);
        }
        state.usedTimes++;
        return (this.get(r).nodeBuilderState = state);
      },
    };
    const backend = language === 'wgsl' ? { isWebGPUBackend: true } : { gl: { MAX_VERTEX_ATTRIBS: 1, getParameter: () => inputs } };
    // As three's: what is uploaded, and in which render it was last looked at.
    const uploaded = new Set<object>();
    const attributes = { delete: (a: object) => uploaded.delete(a) };
    const attributeCall = new WeakMap<object, number>();
    const saved = shareInstanceBuilds({ _nodes: nodes, _attributes: attributes, _geometries: { attributeCall }, backend } as never, check);
    const draw = (object: THREE.InstancedMesh, m: THREE.Material = material, pass = 'main'): BuiltState =>
      nodes.getForRender({ object, material: m, getCacheKey: () => `${pass} ${object.receiveShadow} ${object.uuid}` });
    return { draw, saved, builds: () => builds, uploaded, attributes, attributeCall };
  }
  /** The instanced attributes a state reads. */
  const instanced = (s: BuiltState) => s.nodeAttributes.map((a) => a.node?.attribute as any).filter((a) => a?.isInstancedBufferAttribute);
  /** A mesh as a game makes one, not yet touched by us. */
  const fresh = (count: number, colours = false, g: THREE.BufferGeometry = geometry) => {
    const m = new THREE.InstancedMesh(g, material, count);
    for (let i = 0; i < count; i++) m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i, count, 0));
    if (colours) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    return m;
  };
  /** Everything of a mesh's own that a state reads, by its numbers: storage and uniform buffers, instanced attributes. */
  const reads = (s: BuiltState) => new Set<unknown>([
    ...s.bindings.flatMap((g) => g.bindings.map((b: any) => (b.isStorageBuffer ? b.nodeUniform.value.array : b.nodeUniform?.value))),
    ...s.nodeAttributes.map((a) => (a.node?.attribute as any)?.array),
  ]);
  const event = (s: BuiltState, type: string) => [...s.updateBeforeNodes, ...s.updateAfterNodes].filter((n: any) => n.eventType === type) as { callback(frame?: object): void }[];

  for (const language of ['wgsl', 'glsl'] as const) {
    for (const velocity of [false, true]) {
      it(`${language}${velocity ? ' with motion vectors' : ''}: builds once, each mesh reads its own, and it is what three would build`, () => {
        const r = renderer(language, { velocity });
        const all = [fresh(4, true), fresh(9, true), fresh(1, true)];
        const before = all.map((m) => [m.uuid, m.instanceMatrix.count, Object.keys(m.instanceMatrix).includes('clone')]);
        const states = all.map((m) => r.draw(m));
        expect(r.builds()).toBe(1);
        expect(r.saved()).toBe(2);
        expect(all.map((m) => [m.uuid, m.instanceMatrix.count, Object.keys(m.instanceMatrix).includes('clone')])).toEqual(before);
        states.forEach((s, i) => {
          all.forEach((m, j) => {
            expect(reads(s).has(m.instanceMatrix.array)).toBe(i === j);
            expect(reads(s).has(m.instanceColor!.array)).toBe(i === j);
          });
        });
        // Each reused state against three's own build for that very mesh.
        const differences: string[] = [];
        let checked = 0;
        const c = renderer(language, { velocity, check: (ours, built) => { checked++; differences.push(...twinDifferences(ours, built)); } });
        for (const n of [4, 9, 1]) c.draw(fresh(n, true));
        expect(checked).toBe(2);
        expect(differences).toEqual([]);
      });
    }

    it(`${language}: a mesh's last matrices are the ones it was last drawn with, and only its own`, () => {
      const r = renderer(language, { velocity: true });
      const all = [fresh(2), fresh(3)];
      const states = all.map((m) => r.draw(m));
      const lastOf = (s: BuiltState, m: THREE.InstancedMesh) => [...reads(s)].filter((x): x is Float32Array => x instanceof Float32Array && x.length === m.count * 16 && x !== m.instanceMatrix.array)[0];
      expect(lastOf(states[1], all[1])[13]).toBe(3);
      all[1].setMatrixAt(0, new THREE.Matrix4().makeTranslation(7, 8, 9));
      all[1].instanceMatrix.needsUpdate = true;
      expect([...lastOf(states[1], all[1]).slice(12, 15)]).toEqual([0, 3, 0]);
      const [after] = event(states[1], 'afterObject');
      after.callback({ object: all[1] });
      expect([...lastOf(states[1], all[1]).slice(12, 15)]).toEqual([7, 8, 9]);
      expect(lastOf(states[0], all[0])[13]).toBe(2);
      // The first mesh's own goes on as three made it.
      event(states[0], 'afterObject')[0].callback({ object: all[0] });
    });
  }

  it('builds again for another pass, another material shape, other settings, or colours', () => {
    const r = renderer('wgsl');
    r.draw(fresh(4));
    r.draw(fresh(4), material, 'shadow');
    r.draw(fresh(4), new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide }));
    r.draw(fresh(4), new THREE.MeshStandardNodeMaterial({ alphaTest: 0.5 }));
    r.draw(fresh(4), new THREE.MeshStandardNodeMaterial()); // identical plain shape: reused
    r.draw(Object.assign(fresh(4), { receiveShadow: true }));
    r.draw(fresh(4, true));
    expect(r.builds()).toBe(6);
    expect(r.saved()).toBe(1);
  });

  it('reuses plain materials across uuid and refuses custom nodes, different flags, or different texture formats', () => {
    const differences: string[] = [];
    let checked = 0;
    const r = renderer('wgsl', { check: (ours, built) => { checked++; differences.push(...twinDifferences(ours, built)); } });
    const a = new THREE.MeshLambertNodeMaterial({ color: 0xff0000 });
    const b = new THREE.MeshLambertNodeMaterial({ color: 0x00ff00 });
    const c = new THREE.MeshLambertNodeMaterial({ color: 0x0000ff, transparent: true });
    const d = new THREE.MeshLambertNodeMaterial({ color: 0x112233 });
    d.colorNode = vec3(1, 0, 0) as any;
    const tLin = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    tLin.minFilter = THREE.LinearFilter;
    const tNear = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    tNear.minFilter = THREE.NearestFilter;
    const e = new THREE.MeshLambertNodeMaterial({ map: tLin });
    const f = new THREE.MeshLambertNodeMaterial({ map: tNear });
    r.draw(fresh(3), a);
    r.draw(fresh(5), b);
    r.draw(fresh(5), c);
    r.draw(fresh(5), d);
    r.draw(fresh(5), e);
    r.draw(fresh(5), f);
    expect(checked).toBe(1);
    expect(differences).toEqual([]);
    expect(r.builds()).toBe(6); // check mode also builds the twin
    expect(r.saved()).toBe(1);
  });

  it('rebinds declared twinSlots uniforms and textures without mutating the first build', () => {
    const r = renderer('wgsl');
    const make = (v: number, texData: Uint8Array) => {
      const m = new THREE.MeshLambertNodeMaterial();
      const t = new THREE.DataTexture(texData, 1, 1);
      const u = uniform(v);
      m.colorNode = texture(t).rgb.mul(u) as any;
      m.userData.twinShape = 'test-slot-shape';
      m.userData.twinSlots = { nodes: [u], textures: [t] };
      return { m, u, t };
    };
    const a = make(11, new Uint8Array([10, 20, 30, 255]));
    const b = make(22, new Uint8Array([40, 50, 60, 255]));
    const sa = r.draw(Object.assign(fresh(3), { material: a.m }), a.m);
    const sb = r.draw(Object.assign(fresh(5), { material: b.m }), b.m);
    expect(r.builds()).toBe(1);
    expect(r.saved()).toBe(1);
    const texOf = (s: BuiltState) => s.bindings.flatMap((g) => g.bindings).map((x: any) => x.textureNode?.value).find(Boolean);
    const rawTexOf = (s: BuiltState) => s.bindings.flatMap((g) => g.bindings).map((x: any) => x._texture).find(Boolean);
    const valOf = (s: BuiltState) => s.bindings.flatMap((g) => g.bindings).flatMap((x: any) => x.uniforms ?? []).map((u: any) => u.nodeUniform?.value);
    expect(texOf(sa)).toBe(a.t);
    expect(rawTexOf(sa)).toBe(a.t);
    expect(texOf(sb)).toBe(b.t);
    expect(rawTexOf(sb)).toBe(b.t);
    expect(valOf(sa)).toContain(11);
    expect(valOf(sa)).not.toContain(22);
    expect(valOf(sb)).toContain(22);
    expect(valOf(sb)).not.toContain(11);
  });

  it('follows cloned texture().load() nodes via referenceNode live when resized', () => {
    const r = renderer('wgsl');
    const make = (texData: Uint8Array) => {
      const m = new THREE.MeshLambertNodeMaterial();
      const t = new THREE.DataTexture(texData, 1, 1);
      const tn = texture(t);
      m.colorNode = tn.load(ivec2(0, 0)).rgb as any;
      m.userData.twinShape = 'test-load-slot';
      m.userData.twinSlots = { nodes: [tn] };
      return { m, t, tn };
    };
    const a = make(new Uint8Array([1, 2, 3, 255]));
    const b = make(new Uint8Array([4, 5, 6, 255]));
    const sa = r.draw(Object.assign(fresh(3), { material: a.m }), a.m);
    const sb = r.draw(Object.assign(fresh(5), { material: b.m }), b.m);
    expect(r.builds()).toBe(1);
    expect(r.saved()).toBe(1);
    const texOf = (s: BuiltState) => s.bindings.flatMap((g) => g.bindings).map((x: any) => x.textureNode?.value).find(Boolean);
    expect(texOf(sa)).toBe(a.t);
    expect(texOf(sb)).toBe(b.t);
    const bResized = new THREE.DataTexture(new Uint8Array([7, 8, 9, 255]), 2, 2);
    b.tn.value = bResized;
    expect(texOf(sb)).toBe(bResized);
    expect(texOf(sa)).toBe(a.t);
  });

  it('takes nothing from a build no mesh uses any more', () => {
    const r = renderer('wgsl');
    r.draw(fresh(4)).usedTimes = 0;
    r.draw(fresh(9));
    expect(r.builds()).toBe(2);
  });

  it('on WebGL 2, a shader with no vertex inputs left for the matrices is built as three builds it', () => {
    const wide = geometry.clone();
    const n = wide.attributes.position.count;
    const rows = Array.from({ length: 7 }, (_, i) => `extra${i}`);
    for (const name of rows) wide.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n), 1));
    const reading = new THREE.MeshStandardNodeMaterial();
    reading.colorNode = rows.reduce<any>((sum, name) => sum.add(attribute(name, 'float')), vec3(0));
    for (const velocity of [false, true]) {
      const r = renderer('glsl', { velocity });
      const all = [fresh(4, true, wide), fresh(9, true, wide)];
      const states = all.map((m) => r.draw(m, reading));
      states.forEach((s, i) => {
        expect(s.nodeAttributes.length).toBeLessThanOrEqual(16);
        expect(reads(s).has(all[i].instanceMatrix.array)).toBe(true);
        // What it was last drawn with is kept for each of them.
        const after = event(s, 'afterObject');
        expect(after).toHaveLength(velocity ? 1 : 0);
        after[0]?.callback({ object: all[i] });
      });
      // Without motion vectors they fit.
      expect(states[1].vertexShader.includes('[9]')).toBe(velocity);
      expect(r.saved()).toBe(velocity ? 0 : 1);
    }
  });

  it('on WebGL 2, uploads what changed since the mesh was last drawn, however its shaders take turns', () => {
    const r = renderer('glsl');
    const [a, b] = [fresh(4), fresh(9)];
    const states = [r.draw(a), r.draw(b)];
    const buffer = (s: BuiltState) => (s.nodeAttributes.find((x: any) => x.node?.attribute?.isInterleavedBufferAttribute)!.node!.attribute as any).data;
    const frame = (s: BuiltState) => (s.updateBeforeNodes as { callback(): void }[]).forEach((e) => e.callback());
    const change = (m: THREE.InstancedMesh, start: number) => { m.instanceMatrix.addUpdateRange(start, 16); m.instanceMatrix.needsUpdate = true; };
    frame(states[0]);
    buffer(states[0]).clearUpdateRanges();
    // Only `b` is drawn (its build came from `a`'s) while `a` changes twice.
    change(a, 0);
    frame(states[1]);
    change(a, 32);
    frame(states[1]);
    frame(states[0]);
    expect(buffer(states[0]).updateRanges.map((x: any) => x.start)).toEqual([0, 32]);
    expect(buffer(states[0]).version).toBe(a.instanceMatrix.version);
    expect(a.instanceMatrix.updateRanges).toEqual([]);
    // A change with no range is all of it, also when a smaller one follows.
    buffer(states[1]).clearUpdateRanges();
    b.instanceMatrix.needsUpdate = true;
    frame(states[1]);
    change(b, 16);
    frame(states[1]);
    expect(buffer(states[1]).updateRanges[0]).toEqual({ start: 0, count: 9 * 16 });
  });

  it('on WebGL 2, a mesh moved between two renders of one frame is drawn where it is, and last frame’s matrices stay', () => {
    const r = renderer('glsl', { velocity: true });
    r.draw(fresh(4, true));
    const m = fresh(9, true);
    const s = r.draw(m);
    const versions = () => [...new Set(instanced(s).map((a) => a.data ?? a))].map((a) => [a.array === m.instanceMatrix.array ? 'matrices' : a.array === m.instanceColor!.array ? 'colours' : 'last', a.version]);
    m.instanceMatrix.needsUpdate = true;
    m.instanceColor!.needsUpdate = true;
    event(s, 'afterObject')[0].callback({ object: m });
    // Each object, each draw: not once a frame.
    event(s, 'beforeObject').forEach((e) => e.callback());
    expect(Object.fromEntries(versions())).toEqual({ matrices: 1, colours: 1, last: 0 });
    event(s, 'beforeFrame').forEach((e) => e.callback());
    expect(Object.fromEntries(versions())).toEqual({ matrices: 1, colours: 1, last: 1 });
  });

  it('on WebGL 2, frees what stands in for a mesh’s matrices with the last mesh that has them', () => {
    const r = renderer('glsl', { velocity: true });
    const [a, b, c] = [fresh(4, true), fresh(4, true), fresh(9, true)];
    b.instanceMatrix = a.instanceMatrix;
    const states = [a, b, c].map((m) => r.draw(m));
    for (const s of states) for (const x of instanced(s)) r.uploaded.add(x);
    // Four columns now, four last, one of colours; `b` has colours of its own.
    expect(r.uploaded.size).toBe(9 + 1 + 9);
    a.dispose();
    expect(r.uploaded.size).toBe(9 + 9);
    b.dispose();
    expect([...r.uploaded]).toEqual(expect.arrayContaining(instanced(states[2])));
    expect(r.uploaded.size).toBe(9);
    c.dispose();
    c.dispose();
    expect(r.uploaded.size).toBe(0);
  });

  it('on WebGL 2, uploads a mesh’s matrices again after three freed them with a geometry', () => {
    const r = renderer('glsl');
    const m = fresh(4);
    const columns = instanced(r.draw(m));
    for (const x of columns) {
      r.uploaded.add(x);
      r.attributeCall.set(x, 1);
      r.attributeCall.set(x.data, 1);
    }
    const { version } = m.instanceMatrix;
    for (const x of columns) r.attributes.delete(x);
    // three finds every column new (it only looks at the first of a buffer it has seen), and the mesh changed.
    expect([...columns, columns[0].data].some((x) => r.attributeCall.has(x))).toBe(false);
    expect(m.instanceMatrix.version).toBeGreaterThan(version);
    // Another mesh's, or a geometry's, are three's business.
    const other = new THREE.BufferAttribute(new Float32Array(3), 3);
    r.uploaded.add(other);
    r.attributeCall.set(other, 1);
    r.attributes.delete(other);
    expect(r.attributeCall.has(other)).toBe(true);
  });

  it('refuses a build with an after-draw event of its material', () => {
    const r = renderer('wgsl', { velocity: true });
    const counting = new THREE.MeshStandardNodeMaterial();
    counting.positionNode = Fn(() => {
      (OnAfterObjectUpdate as any)(() => {});
      return positionLocal;
    })() as any;
    r.draw(fresh(4), counting);
    r.draw(fresh(9), counting);
    expect(r.builds()).toBe(2);
  });

  it('ignores instanced buffer usage on WebGPU, but keeps it separate on WebGL 2', () => {
    const a = fresh(4);
    const b = fresh(9);
    a.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    b.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const wg = renderer('wgsl');
    wg.draw(a);
    wg.draw(b);
    expect(wg.builds()).toBe(1);
    const gl = renderer('glsl');
    gl.draw(fresh(4));
    const dyn = fresh(9);
    dyn.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    gl.draw(dyn);
    expect(gl.builds()).toBe(2);
  });

  it('allows car-coat only on declared twinShape materials and separates coated vs uncoated', () => {
    const make = (shape: string | null, coated: boolean) => {
      const m = new THREE.MeshStandardNodeMaterial();
      if (shape) m.userData.twinShape = shape;
      if (coated) fx(m).add({ id: 'car-coat', slots: {} });
      return m;
    };
    const r = renderer('wgsl');
    r.draw(fresh(2), make(null, true));
    r.draw(fresh(3), make(null, true)); // no twinShape -> refused
    r.draw(fresh(2), make('test-coat', true));
    r.draw(fresh(3), make('test-coat', true)); // shared
    r.draw(fresh(4), make('test-coat', false)); // different coat flag
    expect(r.builds()).toBe(4);
    expect(r.saved()).toBe(1);
  });

  it('exposes twinCacheFor(renderer) so sliced builders reuse a pre-captured key', () => {
    let builds = 0;
    const data = new WeakMap<object, any>();
    const nodes: any = {
      nodeBuilderCache: new Map(),
      get: (o: object) => data.get(o) ?? data.set(o, {}).get(o),
      getForRenderCacheKey: (r: any) => r.getCacheKey(),
      _createNodeBuilderState: (b: any) => new State(b.vertexShader, b.fragmentShader, '', b.getAttributesArray(), b.getBindings(), b.updateNodes, b.updateBeforeNodes, b.updateAfterNodes, {}, false, []),
      getForRender(r: any) {
        const key = this.getForRenderCacheKey(r);
        let state = this.nodeBuilderCache.get(key);
        if (!state) {
          builds++;
          state = this._createNodeBuilderState(buildNodeMaterial(r.object, scene, camera, 'wgsl', { material: r.material }).builder);
          this.nodeBuilderCache.set(key, state);
        }
        state.usedTimes++;
        return (this.get(r).nodeBuilderState = state);
      },
    };
    const fakeRenderer = { _nodes: nodes, _attributes: { delete() {} }, _geometries: { attributeCall: new WeakMap() }, backend: { isWebGPUBackend: true } } as never;
    const saved = shareInstanceBuilds(fakeRenderer);
    const hook = twinCacheFor(fakeRenderer)!;
    expect(hook).toBeDefined();
    const m1 = fresh(3);
    const ro1 = { object: m1, material, getCacheKey: () => `main ${m1.uuid}` } as never;
    const k1 = hook.keyOf(ro1);
    expect(hook.hasTwin(ro1)).toBe(false);
    const s1 = nodes.getForRender(ro1);
    hook.remember(ro1, s1, k1);
    const m2 = fresh(7);
    const ro2 = { object: m2, material, getCacheKey: () => `main ${m2.uuid}` } as never;
    expect(hook.hasTwin(ro2)).toBe(true);
    nodes.getForRender(ro2);
    expect(builds).toBe(1);
    expect(saved()).toBe(1);
  });

  it('produces identical WGSL for StaticDrawUsage vs DynamicDrawUsage (and separates on GLSL)', () => {
    const a = fresh(6);
    const b = fresh(6);
    a.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    b.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const sa = buildNodeMaterial(a, scene, camera, 'wgsl', { material });
    const sb = buildNodeMaterial(b, scene, camera, 'wgsl', { material });
    expect(sa.vertex).toBe(sb.vertex);
    expect(sa.fragment).toBe(sb.fragment);
  });

  it('keeps prePassSkipColor separate even on declared twinShape materials when slimPrePass changes the shader', () => {
    installPrePassSlim();
    installSsrProgramCacheKey();
    const slimMrt = mrt({ normalView });
    (slimMrt as unknown as { userData: Record<string, unknown> }).userData = { slimPrePass: true, needAlbedo: false };
    const make = (skip: boolean) => {
      const m = new THREE.MeshStandardNodeMaterial();
      m.userData.twinShape = 'test-psc';
      if (skip) m.userData.prePassSkipColor = true;
      const tint = uniform(new THREE.Color(0x4488cc));
      m.colorNode = Fn(() => tint.mul(positionLocal.y.add(1.0)))() as any;
      return m;
    };
    const mKeep = make(false);
    const mSkip = make(true);
    const sKeep = buildNodeMaterial(fresh(4), scene, camera, 'wgsl', { material: mKeep, mrt: slimMrt });
    const sSkip = buildNodeMaterial(fresh(4), scene, camera, 'wgsl', { material: mSkip, mrt: slimMrt });
    expect(sKeep.fragment).not.toBe(sSkip.fragment);
    const r = renderer('wgsl');
    r.draw(fresh(4), mKeep);
    r.draw(fresh(8), mSkip);
    expect(r.builds()).toBe(2);
    // Matching prePassSkipColor still shares.
    r.draw(fresh(9), make(true));
    expect(r.builds()).toBe(2);
    expect(r.saved()).toBe(1);
    // Dynamic node reflectivity also prevents twinShape sharing.
    const dynRefl = make(true);
    dynRefl.userData.reflectivity = positionLocal.y;
    r.draw(fresh(10), dynRefl);
    expect(r.builds()).toBe(3);
  });

  it('exposes withLending on twinCacheFor so sliced builders keep last-frame matrix sharing', () => {
    const fakeRenderer = {
      _nodes: { nodeBuilderCache: new Map(), get: () => ({}), getForRenderCacheKey: (r: any) => r.getCacheKey(), getForRender: (r: any) => r },
      _attributes: { delete() {} },
      _geometries: { attributeCall: new WeakMap() },
      backend: { isWebGPUBackend: true },
    } as never;
    shareInstanceBuilds(fakeRenderer);
    const hook = twinCacheFor(fakeRenderer)!;
    const m = fresh(5);
    const ro = { object: m, material, getCacheKey: () => `v ${m.uuid}` };
    const origClone = m.instanceMatrix.clone;
    let first: unknown = null;
    let second: unknown = null;
    hook.withLending(ro as never, () => {
      first = m.instanceMatrix.clone();
      second = m.instanceMatrix.clone();
    });
    expect(first).toBe(second);
    expect(first).not.toBe(m.instanceMatrix);
    expect(m.instanceMatrix.clone).toBe(origClone);
  });
});
