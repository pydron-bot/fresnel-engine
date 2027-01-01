import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { attribute, Fn, ivec2, materialReference, mrt, normalView, OnAfterObjectUpdate, positionLocal, reference, renderGroup, texture, uniform, vec3 } from 'three/tsl';
import { shareInstanceBuilds, twinDifferences, twinState, type BuiltState } from '../src/webgpu/core/instanceTwins';
import { fx } from '../src/webgpu/core/shaderfx';
import { installStableShaderCode, stabilizeInstances } from '../src/webgpu/core/stableShaders';
import { installSsrProgramCacheKey } from '../src/webgpu/post/post';
import { installPrePassSlim } from '../src/webgpu/post/prePassSlim';
import { declareTwinShape } from '../src/webgpu/core/twinShape';
import { installShadowCuts, NO_CUT, setShadowCut } from '../src/webgpu/core/shadowCut';
import { addSeeThrough, createSeeThroughUniforms } from '../src/render/seeThrough';
import { finishCar } from '../src/assets/carFinish';
import { CarPartMaterial } from '../src/assets/carShading';
import { addWorldLight, headlightMode, setHeadlightMode } from '../src/world/worldLight';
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
  function renderer(language: 'wgsl' | 'glsl', { velocity = false, inputs = 16, lights, check }: { velocity?: boolean; inputs?: number; lights?: THREE.Light[]; check?: Parameters<typeof shareInstanceBuilds>[1] } = {}) {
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
          state = this._createNodeBuilderState(buildNodeMaterial(r.object, scene, camera, language, { material: r.material, velocity, lights }).builder);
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
    const draw = (object: THREE.InstancedMesh, m: THREE.Material = material, pass = 'main', own = () => ''): BuiltState =>
      nodes.getForRender({ object, material: m, getCacheKey: () => `${pass} ${own()} ${object.receiveShadow} ${object.uuid}` });
    return { nodes, draw, saved, builds: () => builds, uploaded, attributes, attributeCall };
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
  /** Everything of a mesh's own that a state reads, by its numbers: storage and uniform buffers, instanced attributes (resolving r188 ReferenceBufferAttributeNode against `owner`). */
  const reads = (s: BuiltState, owner?: THREE.Object3D) => new Set<unknown>([
    ...s.bindings.flatMap((g) => g.bindings.map((b: any) => (b.isStorageBuffer ? b.nodeUniform.value.array : b.nodeUniform?.value))),
    ...s.nodeAttributes.map((a) => {
      const n = a.node as any;
      if (n?.isReferenceBufferAttributeNode && owner) return n.getObjectAttribute(owner)?.array;
      return n?.attribute?.array;
    }),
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
            expect(reads(s, all[i]).has(m.instanceMatrix.array)).toBe(i === j);
            expect(reads(s, all[i]).has(m.instanceColor!.array)).toBe(i === j);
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
      const lastOf = (s: BuiltState, m: THREE.InstancedMesh) => [...reads(s, m)].filter((x): x is Float32Array => x instanceof Float32Array && x.length === m.count * 16 && x !== m.instanceMatrix.array)[0];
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
      declareTwinShape(m, 'test-slot-shape', { nodes: [u], textures: [t] });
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
      declareTwinShape(m, 'test-load-slot', { nodes: [tn] });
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

  /** A geometry exceeding r188's MAX_VERTEX_BUFFERS (8) so WebGL 2 takes the non-reference column-view fallback path. */
  const wideGeo = () => {
    const g = new THREE.BoxGeometry();
    const n = g.attributes.position.count;
    for (let i = 0; i < 5; i++) g.setAttribute(`aExtra${i}`, new THREE.BufferAttribute(new Float32Array(n), 1));
    return g;
  };

  it('on WebGL 2, uploads what changed since the mesh was last drawn, however its shaders take turns', () => {
    const r = renderer('glsl');
    const wg = wideGeo();
    const [a, b] = [fresh(4, false, wg), fresh(9, false, wg)];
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
    const wg = wideGeo();
    r.draw(fresh(4, true, wg));
    const m = fresh(9, true, wg);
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
    const wg = wideGeo();
    const [a, b, c] = [fresh(4, true, wg), fresh(4, true, wg), fresh(9, true, wg)];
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
    const m = fresh(4, false, wideGeo());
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

  // r188 remembers a material's own key for as long as its version is the same (`NodeManager.getCustomProgramCacheKey`).
  it('shares declared and featured materials whose own key three remembers', () => {
    const source = readFileSync('node_modules/three/src/renderers/common/nodes/NodeManager.js', 'utf8');
    expect(source).toMatch(/materialData\.cacheKeyVersion !== material\.version[\s\S]*materialData\.cacheKey = material\.customProgramCacheKey\(\)/);
    const r = renderer('wgsl');
    const draw = (mesh: THREE.InstancedMesh, m: THREE.NodeMaterial) => r.draw(mesh, m, 'main', () => {
      const kept = r.nodes.get(m);
      if (kept.cacheKeyVersion !== m.version) Object.assign(kept, { cacheKeyVersion: m.version, cacheKey: m.customProgramCacheKey() });
      return kept.cacheKey;
    });
    const declared = () => {
      const m = new THREE.MeshStandardNodeMaterial(), tint = uniform(new THREE.Color(0x4488cc));
      m.colorNode = tint.mul(2) as any;
      declareTwinShape(m, 'test-remembered', { nodes: [tint] });
      return m;
    };
    const all = [declared(), declared(), declared()];
    // (Asked before anything is built, as a render object does when it is made.)
    const keys = all.map((m) => { const k = m.customProgramCacheKey(); Object.assign(r.nodes.get(m), { cacheKeyVersion: m.version, cacheKey: k }); return k; });
    expect(new Set(keys).size).toBe(3);
    all.forEach((m, i) => draw(fresh(i + 2), m));
    expect(r.builds()).toBe(1);
    expect(r.saved()).toBe(2);
    // What three remembers is as it was.
    expect(all.map((m) => r.nodes.get(m).cacheKey)).toEqual(keys);
  });

  it('still shares a build after it has drawn another mesh', () => {
    const r = renderer('wgsl');
    const [a, b, c] = [fresh(4), fresh(9), fresh(1)];
    const m = () => new THREE.MeshStandardNodeMaterial();
    const first = r.draw(a, m());
    // As `NodeManager.updateForRender` does before each draw: the storage buffer's node goes with the mesh drawn.
    const drawn = (object: THREE.Object3D) => first.updateNodes.forEach((n: any) => { if (n.isStorageBufferNode) n.update({ object }); });
    expect(reads(first).has(a.instanceMatrix.array)).toBe(true);
    drawn(b);
    expect(reads(first).has(b.instanceMatrix.array)).toBe(true);
    const twin = r.draw(c, m());
    expect(r.builds()).toBe(1);
    expect(r.saved()).toBe(1);
    expect(reads(twin).has(c.instanceMatrix.array)).toBe(true);
    drawn(a);
    expect(reads(twin).has(c.instanceMatrix.array)).toBe(true);
    expect(reads(twin).has(a.instanceMatrix.array)).toBe(false);
  });

  it('shares a material with shader features only where each says what its code goes by', () => {
    const make = (shape?: string | (() => string | null), id = 'test-feature') => {
      const m = new THREE.MeshStandardNodeMaterial();
      if (id) fx(m).add({ id, slots: {}, shape });
      return m;
    };
    const draw = (...materials: THREE.Material[]) => {
      const r = renderer('wgsl');
      materials.forEach((m, i) => r.draw(fresh(i + 2), m));
      return r.saved();
    };
    expect(draw(make('a'), make('a'))).toBe(1);
    expect(draw(make('a'), make('b'))).toBe(0);
    expect(draw(make('a'), make('a', 'another'))).toBe(0);
    expect(draw(make('a'), make('a', ''))).toBe(0);
    expect(draw(make(), make())).toBe(0);
    expect(draw(make(() => null), make(() => null))).toBe(0);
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
      if (skip) m.userData.prePassSkipColor = true;
      const tint = uniform(new THREE.Color(0x4488cc));
      m.colorNode = Fn(() => tint.mul(positionLocal.y.add(1.0)))() as any;
      declareTwinShape(m, 'test-psc', { nodes: [tint] });
      return m;
    };
    const mKeep = make(false);
    const mSkip = make(true);
    const sKeep = buildNodeMaterial(fresh(4), scene, camera, 'wgsl', { material: mKeep, mrt: slimMrt });
    const sSkip = buildNodeMaterial(fresh(4), scene, camera, 'wgsl', { material: mSkip, mrt: slimMrt });
    // r188 dead-code eliminates unused colorNode in normal-only pre-passes automatically (both omit nodeUniform).
    expect(sKeep.fragment).not.toContain('nodeUniform');
    expect(sSkip.fragment).not.toContain('nodeUniform');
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

  /** Draws each material in turn, and tells what was reused and how that differs from three's own build for it. */
  const reuse = (materials: THREE.Material[], language: 'wgsl' | 'glsl' = 'wgsl') => {
    const differences: string[] = [];
    const r = renderer(language, { check: (ours, built) => differences.push(...twinDifferences(ours, built).map((d) => `${name}: ${d}`)) });
    let name = '';
    materials.forEach((m, i) => { name = m.name; r.draw(Object.assign(fresh(i + 2), { material: m }), m); });
    return { saved: r.saved(), differences };
  };
  const picture = (set: Partial<THREE.DataTexture> = {}) => Object.assign(new THREE.DataTexture(new Uint8Array(4), 1, 1), set);
  type Settings = Record<string, unknown>;

  for (const language of ['wgsl', 'glsl'] as const) {
    it(`${language}: what is reused between plain materials is what three builds, whatever they are set to`, () => {
      const kinds = [THREE.MeshBasicNodeMaterial, THREE.MeshLambertNodeMaterial, THREE.MeshPhongNodeMaterial, THREE.MeshStandardNodeMaterial, THREE.MeshPhysicalNodeMaterial];
      const one = picture();
      const settings: (() => Settings)[] = [
        () => ({}), () => ({ map: picture() }), () => ({ map: picture({ format: THREE.RedFormat }) }), () => ({ map: picture({ colorSpace: THREE.SRGBColorSpace }) }),
        () => ({ side: THREE.BackSide }), () => ({ vertexColors: true }), () => ({ flatShading: true }), () => ({ fog: false }), () => ({ transparent: true, opacity: 0.5 }),
        () => ({ alphaTest: 0.5, map: picture() }), () => ({ combine: THREE.MixOperation }), () => ({ combine: THREE.AddOperation }),
        () => ({ roughnessMap: picture(), metalnessMap: picture() }), () => ({ roughnessMap: one, metalnessMap: one }), () => ({ normalMap: picture() }),
        () => ({ normalMap: picture(), normalMapType: THREE.ObjectSpaceNormalMap }), () => ({ clearcoat: 1 }), () => ({ emissiveMap: picture({ channel: 1 }) }),
      ];
      for (const Kind of kinds) {
        const all = settings.flatMap((set, i) => [0, 1].map(() => {
          const m = new Kind();
          for (const [k, v] of Object.entries(set())) if (k in m) (m as unknown as Settings)[k] = v;
          m.name = `${m.type} ${i} ${Object.keys(set()).join()}`;
          return m as THREE.Material;
        }));
        const { saved, differences } = reuse(all, language);
        expect(differences).toEqual([]);
        expect(saved).toBeGreaterThan(5);
      }
    });
  }

  it('tells apart pictures used twice, other surroundings and other kinds of picture', () => {
    const make = (set: Settings) => Object.assign(new THREE.MeshStandardNodeMaterial(), set);
    const [a, b] = [picture(), picture()];
    expect(reuse([make({ roughnessMap: a, metalnessMap: a }), make({ roughnessMap: a, metalnessMap: b })]).saved).toBe(0);
    const sky = () => Object.assign(picture({ mapping: THREE.CubeReflectionMapping }), { image: { width: 4, height: 4 } });
    const pmremOut = new THREE.CubeRenderTarget(4);
    pmremOut.texture.mipmaps = [{ width: 4, height: 4 }] as never;
    const pmremSpy = vi.spyOn(THREE.PMREMGenerator.prototype, 'fromEquirectangular').mockReturnValue(pmremOut);
    expect(reuse([make({ envMap: sky() }), make({ envMap: sky() })]).saved).toBe(0);
    pmremSpy.mockRestore();
    expect(reuse([make({ map: a }), make({ map: Object.assign(picture(), { isVideoTexture: true }) })]).saved).toBe(0);
  });

  it('shares iridescent builds in r188 now that film thickness uses scalar uniforms instead of an array', () => {
    const film = (range: [number, number], iridescence = 1) => Object.assign(new THREE.MeshPhysicalNodeMaterial(), { iridescence, iridescenceThicknessMinimum: range[0], iridescenceThicknessMaximum: range[1] });
    const [a, b] = [film([100, 200]), film([100, 800])];
    const r = renderer('wgsl', { lights: [new THREE.DirectionalLight()] });
    [a, b].map((m, i) => r.draw(Object.assign(fresh(i + 2), { material: m }), m));
    expect(r.saved()).toBe(1);
    expect(reuse([a, a])).toEqual({ saved: 1, differences: [] });
    expect(reuse([film([100, 200], 0), film([100, 800], 0)])).toEqual({ saved: 1, differences: [] });
  });

  it('shares materials with a feature only where its nodes are the same objects, whatever `shape` says', () => {
    const half = vec3(0.5) as any;
    const withFeature = (color: () => any) => {
      const m = new THREE.MeshStandardNodeMaterial();
      fx(m).add({ id: 'test-colour', shape: '', slots: { color } });
      return m;
    };
    /** As three's: the nodes of a material are part of the key. */
    const saved = (...materials: THREE.NodeMaterial[]) => {
      const r = renderer('wgsl');
      materials.forEach((m, i) => r.draw(fresh(i + 2), m, m.customProgramCacheKey()));
      return r.saved();
    };
    expect(saved(withFeature(() => half), withFeature(() => half))).toBe(1);
    expect(saved(withFeature(() => vec3(0.5)), withFeature(() => vec3(0.5)))).toBe(0);
  });

  it('leaves alone a class of a game, a way of its own of doing something, and notes with nodes in them', () => {
    class Striped extends THREE.MeshStandardNodeMaterial { stripes = 3; }
    expect(reuse([new Striped(), Object.assign(new Striped(), { stripes: 4 })]).saved).toBe(0);
    const foggy = () => Object.assign(new THREE.MeshStandardNodeMaterial(), { setupFog: (_: unknown, lit: unknown) => lit });
    expect(reuse([foggy(), foggy()]).saved).toBe(0);
    const noted = (value: unknown) => { const m = new THREE.MeshStandardNodeMaterial(); m.userData.standsAt = value; return m; };
    expect(reuse([noted(uniform(1)), noted(uniform(2))]).saved).toBe(0);
    expect(reuse([noted(1), noted(2)]).saved).toBe(0);
    expect(reuse([noted(1), noted(1)]).saved).toBe(1);
  });

  describe('of a declared shape', () => {
    const tinted = (tint = uniform(new THREE.Color(1, 0, 0))) => {
      const m = new THREE.MeshLambertNodeMaterial();
      m.colorNode = tint as any;
      declareTwinShape(m, 'tinted', { nodes: [tint] });
      return m;
    };

    it('is given to no clone, and to none whose nodes were set again', () => {
      expect(reuse([tinted(), tinted()])).toEqual({ saved: 1, differences: [] });
      expect(reuse([tinted(), tinted().clone()]).saved).toBe(0);
      const changed = tinted();
      (changed as any).emissiveNode = uniform(new THREE.Color(0, 1, 0)) as any;
      expect(reuse([tinted(), changed]).saved).toBe(0);
      const featured = tinted();
      fx(featured).add({ id: 'test-half', shape: '', slots: { color: (prev) => prev.mul(0.5) as any } });
      const other = tinted();
      fx(other).add({ id: 'test-half', shape: '', slots: { color: (prev) => prev.mul(0.5) as any } });
      expect(reuse([tinted(), featured, other])).toEqual({ saved: 1, differences: [] });
    });

    it('is not shared where what differs is in a group all shaders have in common', () => {
      const shared = () => tinted((uniform(new THREE.Color()) as any).setGroup(renderGroup));
      expect(reuse([shared(), shared()]).saved).toBe(0);
    });

    it('is built again where a node reads a setting of its own material by name', () => {
      const make = (...at: 'material'[]) => {
        const m = new THREE.MeshLambertNodeMaterial();
        m.colorNode = vec3(1).mul(at.length ? materialReference('reflectivity', 'float', m) as any : reference('reflectivity', 'float', m) as any) as any;
        declareTwinShape(m, 'by name');
        return m;
      };
      expect(reuse([make(), make()]).saved).toBe(0);
      expect(reuse([make('material'), make('material')]).saved).toBe(0);
    });

    it('is built again for a picture turned on its surface', () => {
      const make = (turn: number) => {
        const m = new THREE.MeshLambertNodeMaterial();
        const t = picture({ rotation: turn } as Partial<THREE.DataTexture>);
        m.colorNode = texture(t) as any;
        declareTwinShape(m, 'turned', { textures: [t] });
        return m;
      };
      expect(reuse([make(0), make(0)])).toEqual({ saved: 1, differences: [] });
      expect(reuse([make(0), make(1)]).saved).toBe(0);
    });

    for (const language of ['wgsl', 'glsl'] as const) {
      it(`${language}: moves its own picture on its surface, not the first one’s, however the picture is read`, () => {
        vi.stubGlobal('ImageBitmap', class {});
        type Made = { m: THREE.NodeMaterial; t: THREE.Texture };
        const kinds: Record<string, () => Made> = {
          node: () => { const t = picture(), n = texture(t), m = new THREE.MeshLambertNodeMaterial(); m.colorNode = n as any; declareTwinShape(m, 'node', { nodes: [n] }); return { m, t }; },
          // In r188, custom UVs (`n.sample(uv)`) do NOT auto-apply `t.matrix`; default UVs (`texture(t)`) do.
          picture: () => { const t = picture(), m = new THREE.MeshLambertNodeMaterial(); m.colorNode = texture(t) as any; declareTwinShape(m, 'picture', { textures: [t] }); return { m, t }; },
        };
        for (const [kind, make] of Object.entries(kinds)) {
          expect(reuse([make().m, make().m], language), kind).toEqual({ saved: 1, differences: [] });
          const r = renderer(language);
          const all = [make(), make()];
          const states = all.map(({ m }, i) => r.draw(fresh(i + 2), m));
          expect(r.saved(), kind).toBe(1);
          all[0].t.offset.x = 0.25;
          all[1].t.offset.x = 0.5;
          /** What a draw of each uploads for where its picture lies, updated as three does it. */
          const lies = (s: BuiltState) => {
            const frame = { object: new THREE.Object3D(), material: null } as any;
            for (let i = 0; i < 2; i++) for (const n of s.updateNodes as any[]) if ((n.isTextureNode || n.value?.isMatrix3) && n.getUpdateType?.() === 'object') { try { n.update(frame); } catch { /* skip non-tex matrices */ } }
            return s.bindings.flatMap((g) => g.bindings).flatMap((b: any) => b.uniforms ?? []).map((u: any) => u.nodeUniform.value).filter((v: any) => v?.isMatrix3 && v.elements[6]).map((v: any) => v.elements[6]);
          };
          expect(states.map(lies), kind).toEqual([[0.25], [0.5]]);
          expect(lies(states[0]), kind).toEqual([0.25]);
          // Which way up it is, too, is asked of its own picture.
          const flips = (s: BuiltState) => (s.updateNodes as any[]).filter((n) => n.isTextureNode && n._flipYUniform).map((n) => n._flipYUniform);
          expect(flips(states[1]).length, kind).toBe(flips(states[0]).length);
          for (const u of flips(states[1])) expect(flips(states[0]), kind).not.toContain(u);
        }
        vi.unstubAllGlobals();
      });
    }

    it('is built again when the headlights go into the materials, or out of them', () => {
      const was = headlightMode();
      const lit = (opts = {}) => { const m = tinted(); addWorldLight(m, opts); return m; };
      try {
        setHeadlightMode('deferred');
        const [a, b] = [lit(), lit()];
        const r = renderer('wgsl');
        r.draw(fresh(2), a);
        r.draw(fresh(3), b);
        expect(r.saved()).toBe(1);
        // The quality is changed in play: `b` is built anew, while `a`'s old shader is still there.
        setHeadlightMode('surface');
        expect(r.draw(fresh(4), b).fragmentShader).toBe(buildNodeMaterial(fresh(4), scene, camera, 'wgsl', { material: b }).fragment);
        expect(r.saved()).toBe(1);
        // Sirens and blasts are now uniform-masked per material so all combinations share one shader build.
        expect(reuse([lit(), lit({ sirens: true }), lit({ sirens: true, blasts: true })])).toEqual({ saved: 2, differences: [] });
        expect(reuse([lit({ headlightTake: uniform(0.2) }), lit({ headlightTake: uniform(0.7) })]).saved).toBe(0);
        expect(reuse([lit({ sirens: true }), lit({ sirens: true })])).toEqual({ saved: 1, differences: [] });
      } finally { setHeadlightMode(was); }
    });

    it('is told apart by the sky its finish mirrors, and by its roundness', () => {
      const sky = () => ({ night: uniform(0), skyTint: uniform(new THREE.Color()) });
      const car = (over?: ReturnType<typeof sky>, roundness = 0) => {
        const m = new CarPartMaterial();
        declareTwinShape(m, 'car');
        if (over) finishCar(m, over);
        else m.roundness = roundness;
        return m;
      };
      const [a, b] = [sky(), sky()];
      expect(reuse([car(a), car(a)])).toEqual({ saved: 1, differences: [] });
      expect(reuse([car(a), car(b)]).saved).toBe(0);
      expect(reuse([car(a), car()]).saved).toBe(0);
      expect(reuse([car(undefined, 0.2), car(undefined, 0.6)]).saved).toBe(0);
    });
  });

  it('cuts the see-through into the pre-pass of a material whose colour it otherwise leaves out', () => {
    installPrePassSlim();
    const slim = mrt({ normalView });
    (slim as unknown as { userData: Settings }).userData = { slimPrePass: true, needAlbedo: false };
    const wall = (cut: boolean) => {
      const m = new THREE.MeshStandardNodeMaterial();
      m.colorNode = vec3(1, 0, 0) as any;
      m.userData.prePassSkipColor = true;
      if (cut) addSeeThrough(m, createSeeThroughUniforms(), { opaqueShadow: true });
      return buildNodeMaterial(fresh(2), scene, camera, 'wgsl', { material: m, mrt: slim }).fragment;
    };
    expect(wall(false)).not.toContain('discard');
    expect(wall(true)).toContain('discard');
  });

  for (const language of ['wgsl', 'glsl'] as const) {
    it(`${language}: reuses plain PBR builds across non-instanced meshes, index buffers, unused uv, and 0/non-0 uniform-only numbers`, () => {
      const differences: string[] = [];
      let checked = 0;
      const r = renderer(language, { check: (ours, built) => { checked++; differences.push(...twinDifferences(ours, built)); } });
      const mkStatic = (g: THREE.BufferGeometry, m: THREE.Material) => Object.assign(new THREE.Mesh(g, m), { material: m });
      const indexed = new THREE.BoxGeometry();
      const nonIdx = new THREE.BoxGeometry().toNonIndexed();
      const noUv = new THREE.BoxGeometry().toNonIndexed();
      noUv.deleteAttribute('uv');
      const a = new THREE.MeshStandardNodeMaterial({ color: 0xf2f8ff, roughness: 1, metalness: 0, emissive: 0xd8f0ff });
      const b = new THREE.MeshStandardNodeMaterial({ color: 0xe11d48, roughness: 0.35, metalness: 0.45, emissive: 0x000000 });
      const c = new THREE.MeshStandardNodeMaterial({ color: 0x16181c, roughness: 0.88, metalness: 0.02, emissive: 0x000000, emissiveIntensity: 0, envMapIntensity: 0 });
      r.draw(mkStatic(nonIdx, a) as any, a);
      r.draw(mkStatic(indexed, b) as any, b);
      r.draw(mkStatic(noUv, c) as any, c);
      expect(checked).toBe(2);
      expect(differences).toEqual([]);
      expect(r.saved()).toBe(2);

      // Instanced index & unused uv reuse:
      const ic1 = new THREE.InstancedMesh(nonIdx, new THREE.MeshStandardMaterial({ metalness: 0, roughness: 0.8 }), 3);
      const ic2 = new THREE.InstancedMesh(indexed, new THREE.MeshStandardMaterial({ metalness: 0.6, roughness: 0.2 }), 4);
      const ic3 = new THREE.InstancedMesh(noUv, new THREE.MeshStandardMaterial({ metalness: 0, roughness: 0.5 }), 5);
      r.draw(ic1, ic1.material as THREE.Material);
      r.draw(ic2, ic2.material as THREE.Material);
      r.draw(ic3, ic3.material as THREE.Material);
      expect(differences).toEqual([]);
      expect(r.saved()).toBe(4);
    });
  }

  it('wgsl: refreshes stale initialCacheKey after stabilizeInstances and hits nodeBuilderCache', () => {
    const data = new WeakMap<object, any>();
    const cache = new Map<number, BuiltState>();
    const cachedState = new State('v', 'f', '', [], [], [], [], [], {}, false, []) as unknown as BuiltState;
    const origGetForRender = vi.fn((r: any) => {
      const s = cache.get(r.initialCacheKey);
      if (s) {
        s.usedTimes++;
        data.get(r).nodeBuilderState = s;
        return s;
      }
      throw new Error(`missed cache key ${r.initialCacheKey}`);
    });
    const nodes: any = {
      nodeBuilderCache: cache,
      get: (o: object) => data.get(o) ?? data.set(o, {}).get(o),
      getForRenderCacheKey: (r: any) => r.initialCacheKey,
      getForRender: origGetForRender,
    };
    const saved = shareInstanceBuilds({ _nodes: nodes, backend: { isWebGPUBackend: true } } as never);
    const m = fresh(5);
    const keyOf = (obj: THREE.InstancedMesh) => ((obj.instanceMatrix as any).isStorageInstancedBufferAttribute ? 200 : 100);
    // Simulate a RenderObject constructed before stabilizeInstances flipped instanceMatrix to storage.
    const ro = { object: m, material, initialCacheKey: keyOf(m), getCacheKey: () => keyOf(m) };
    cache.set(200, cachedState);
    expect(nodes.getForRender(ro)).toBe(cachedState);
    expect(ro.initialCacheKey).toBe(200);
    expect(origGetForRender).toHaveBeenCalledTimes(1);
    expect(saved()).toBe(0);
  });

  it('wgsl: shares shadow-whole builds across ShadowMaterials with distinct r188 customProgramCacheKey', () => {
    const src = new THREE.MeshStandardNodeMaterial();
    setShadowCut(src, NO_CUT);
    const shadow = { colorNode: vec3(0, 0, 0) as any, depthNode: null, positionNode: null };
    const r = { _getShadowNodes: (_m: THREE.Material) => shadow };
    installShadowCuts(r as unknown as THREE.WebGPURenderer);
    const wholeColor = r._getShadowNodes(src).colorNode;
    const mkShadow = (tag: string) => Object.assign(new THREE.NodeMaterial(), {
      isShadowPassMaterial: true,
      colorNode: wholeColor,
      depthNode: null,
      positionNode: null,
      customProgramCacheKey: () => `NodeMaterial<${tag}>`,
    });
    const data = new WeakMap<object, any>();
    let builds = 0;
    const nodes: any = {
      nodeBuilderCache: new Map(),
      get: (o: object) => data.get(o) ?? data.set(o, {}).get(o),
      getForRenderCacheKey: (ro: any) => ro.getCacheKey(),
      _createNodeBuilderState: (b: any) => new State(b.vertexShader, b.fragmentShader, '', b.getAttributesArray(), b.getBindings(), b.updateNodes, b.updateBeforeNodes, b.updateAfterNodes, {}, false, []),
      getForRender(ro: any) {
        const key = this.getForRenderCacheKey(ro);
        let state = this.nodeBuilderCache.get(key);
        if (!state) {
          builds++;
          state = new State('v', 'f', '', [], [], [], [], [], {}, false, []) as unknown as BuiltState;
          this.nodeBuilderCache.set(key, state);
        }
        state.usedTimes++;
        return (this.get(ro).nodeBuilderState = state);
      },
    };
    const saved = shareInstanceBuilds({ _nodes: nodes, backend: { isWebGPUBackend: true } } as never);
    const drawShadow = (obj: THREE.Mesh, mat: THREE.Material) =>
      nodes.getForRender({ object: obj, material: mat, geometry: obj.geometry, getCacheKey: () => `shadow ${mat.customProgramCacheKey()} ${obj.receiveShadow}` });
    const a = new THREE.Mesh(geometry, mkShadow('aaa'));
    const b = new THREE.Mesh(geometry, mkShadow('bbb'));
    drawShadow(a, a.material as THREE.Material);
    drawShadow(b, b.material as THREE.Material);
    expect(builds).toBe(1);
    expect(saved()).toBe(1);
  });
});
