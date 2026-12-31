/**
 * A shader built in pieces (`buildPieces.ts`), in Node with three's own builders: the code is what `build()` writes,
 * whatever else is built between the pieces.
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { Fn, mix, positionLocal, sin, texture, time, uniform, uv, vec3 } from 'three/tsl';
import { BuildPieces, buildSteps, checkPieces } from '../src/webgpu/core/buildPieces';
import { shareInstanceBuilds } from '../src/webgpu/core/instanceTwins';
import { installStableShaderCode } from '../src/webgpu/core/stableShaders';
import { buildNodeMaterial } from './fixtures/nodeShaders';

installStableShaderCode();
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera();
/** (three numbers a buffer in GLSL by how many things it has made.) */
const plain = (code: string) => code.replace(/\b(NodeBuffer_|buffer)\d+/g, '$1');
type Built = { vertexShader: string; fragmentShader: string };

/** A builder as the renderer sets one up, not built yet. */
function begin(object: THREE.Object3D, material: THREE.Material, language: 'wgsl' | 'glsl'): THREE.NodeBuilder & Built & { build(): void } {
  const done = buildNodeMaterial(object, scene, camera, language, { material }).builder as unknown as Record<string, any>;
  const b = new (done.constructor as new (...a: unknown[]) => any)(object, done.renderer);
  b.context.material = material;
  return Object.assign(b, { scene, camera, material, lightsNode: done.lightsNode });
}

function materials(): THREE.NodeMaterial[] {
  const lit = new THREE.MeshStandardNodeMaterial({ roughness: 0.4, map: new THREE.DataTexture(new Uint8Array(4), 1, 1) });
  const moved = new THREE.MeshPhysicalNodeMaterial({ clearcoat: 1, transparent: true });
  const wave = Fn(([p]: [THREE.Node<'vec3'>]) => p.add(vec3(0, sin(time.add(p.x)), 0)));
  moved.positionNode = wave(positionLocal);
  moved.colorNode = mix(vec3(1, 0, 0), texture(new THREE.DataTexture(new Uint8Array(4), 1, 1), uv()).rgb, uniform(0.3));
  // One picture in two places is read once; `material.map` is one node for every material there is, `lit`'s too.
  const picture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const twice = new THREE.MeshStandardNodeMaterial({ map: picture });
  twice.emissiveNode = texture(picture, uv()).rgb;
  return [twice, lit, moved, new THREE.MeshBasicNodeMaterial({ color: 0xff0000 })];
}

describe('a build cut into pieces', () => {
  for (const language of ['wgsl', 'glsl'] as const) {
    it(`writes what three does in one go, also with others built in between (${language})`, () => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry());
      const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(), undefined, 3);
      for (const object of [mesh, crowd]) {
        const all = materials();
        const whole = all.map((m) => { const b = begin(object, m, language); b.build(); return [plain(b.vertexShader), plain(b.fragmentShader)]; });
        const cut = all.map((m) => begin(object, m, language));
        const steps = cut.map((b) => buildSteps(b));
        let rounds = 0;
        for (let left = steps.length; left > 0; rounds++) left = steps.filter((s) => !s.next().done).length;
        expect(rounds).toBeGreaterThan(6);
        expect(cut.map((b) => [plain(b.vertexShader), plain(b.fragmentShader)])).toEqual(whole);
      }
    });
  }
});

describe('pictures of two kinds, built in turns', () => {
  it('a shader declares the samplers its layout has, whichever picture the other material reads', () => {
    const picture = (filter: THREE.MagnificationTextureFilter) => {
      const t = new THREE.DataTexture(new Uint8Array(4), 1, 1);
      t.minFilter = t.magFilter = filter; // (one read to the nearest pixel has no sampler in WGSL)
      return t;
    };
    const object = new THREE.Mesh(new THREE.BoxGeometry());
    const kinds = [THREE.LinearFilter, THREE.NearestFilter];
    const seen: number[][][] = [];
    // Every way two builds can fall into step: the second begins after 0, 1, 2... pieces of the first.
    for (let ahead = 0; ahead < 8; ahead++) {
      const builds = kinds.map((f) => begin(object, new THREE.MeshStandardNodeMaterial({ map: picture(f) }), 'wgsl'));
      const steps = builds.map((b) => buildSteps(b));
      for (let i = 0; i < ahead; i++) steps[0].next();
      for (let left = 2; left > 0;) left = steps.filter((s) => !s.next().done).length;
      const samplers = builds.map((b) => {
        const groups = (b as unknown as { getBindings(): { bindings: { isSampler?: boolean; isSampledTexture?: boolean }[] }[] }).getBindings();
        return [groups.flatMap((g) => g.bindings).filter((x) => x.isSampler && !x.isSampledTexture).length, (b.fragmentShader.match(/: sampler;/g) ?? []).length];
      });
      seen.push(samplers);
    }
    expect(seen).toEqual(seen.map(() => [[1, 1], [0, 0]]));
  });
});

class State {
  usedTimes = 0;
  constructor(public vertexShader: string, public fragmentShader: string, public computeShader: string, public nodeAttributes: any[], public bindings: any[],
    public updateNodes: object[], public updateBeforeNodes: object[], public updateAfterNodes: object[]) {}
}

/** The renderer's book of builds, with three's builders behind it. */
function renderer() {
  const data = new WeakMap<object, any>();
  let begun = 0, whole = 0;
  const nodes: any = {
    nodeBuilderCache: new Map(),
    get: (o: object) => data.get(o) ?? data.set(o, {}).get(o),
    getForRenderCacheKey: (r: any) => r.getCacheKey(),
    _createNodeBuilder(r: any, material: THREE.Material) { begun++; return begin(r.object, material, 'wgsl'); },
    _createNodeBuilderState: (b: any) => new State(b.vertexShader, b.fragmentShader, '', b.getAttributesArray(), b.getBindings(), b.updateNodes, b.updateBeforeNodes, b.updateAfterNodes),
    getForRender(r: any) {
      const key = this.getForRenderCacheKey(r);
      let state = this.nodeBuilderCache.get(key);
      if (!state) {
        whole++;
        const b = this._createNodeBuilder(r, r.material);
        b.build();
        this.nodeBuilderCache.set(key, (state = this._createNodeBuilderState(b)));
      }
      state.usedTimes++;
      return (this.get(r).nodeBuilderState = state);
    },
  };
  /** three's own: what an object's shader reads is asked of its build, which is made for that where there is none. */
  const made = new WeakMap<object, { initialized?: boolean }>(), taken: object[] = [];
  const bindings: any = {
    get: (o: object) => made.get(o) ?? made.set(o, {}).get(o),
    delete: (o: object) => made.delete(o),
    getForRender(o: object) { nodes.getForRender(o); this.get(o).initialized = true; },
    deleteForRender(o: object) { nodes.get(o).nodeBuilderState ?? nodes.getForRender(o); taken.push(o); this.delete(o); },
  };
  const r = { _nodes: nodes, _bindings: bindings, _attributes: { delete: () => true }, backend: { isWebGPUBackend: true } } as never;
  const object = (o: THREE.Mesh, material = o.material as THREE.Material) => ({ object: o, material, getCacheKey: () => `${o.uuid} ${material.uuid} ${material.version}` });
  return { r, nodes, bindings, taken, object, begun: () => begun, whole: () => whole };
}

describe('BuildPieces', () => {
  const never = () => false;
  it('goes on with a build where it stopped, a piece each time there is no more time, and hands three the result', () => {
    const { r, nodes, object, begun, whole } = renderer();
    const pieces = new BuildPieces(r);
    const ro = object(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial()));
    let turns = 1;
    while (!pieces.build(ro, never)) turns++;
    expect(turns).toBeGreaterThan(6);
    expect([begun(), whole()]).toEqual([1, 0]);
    expect(nodes.get(ro).nodeBuilderState.usedTimes).toBe(1);
    expect(nodes.get(ro).nodeBuilderState.fragmentShader).toContain('fn main');
    // With time, all in one go; and outside `build` nothing is cut.
    const other = object(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial()));
    expect(pieces.build(other, () => true)).toBe(true);
    nodes.getForRender(object(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial())));
    expect(whole()).toBe(1);
  });

  it('begins again where the material was changed meanwhile', () => {
    const { r, nodes, object, begun } = renderer();
    const pieces = new BuildPieces(r);
    const material = new THREE.MeshStandardNodeMaterial();
    const ro = object(new THREE.Mesh(new THREE.BoxGeometry(), material));
    for (let i = 0; i < 4; i++) expect(pieces.build(ro, never)).toBe(false);
    material.colorNode = vec3(0.123, 0, 0);
    material.needsUpdate = true;
    while (!pieces.build(ro, never));
    expect(begun()).toBe(2);
    expect(nodes.get(ro).nodeBuilderState.fragmentShader).toContain('0.123');
  });

  it('drops a build that was begun with its object, and builds nothing to take back what was never made', () => {
    const { r, bindings, taken, object, begun, whole } = renderer();
    const pieces = new BuildPieces(r);
    const [half, built, drawn] = [0, 1, 2].map(() => object(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial())));
    for (let i = 0; i < 4; i++) expect(pieces.build(half, never)).toBe(false);
    pieces.build(built, () => true);
    pieces.build(drawn, () => true);
    bindings.getForRender(drawn);
    for (const ro of [half, built, drawn]) bindings.deleteForRender(ro);
    expect([begun(), whole()]).toEqual([3, 0]);
    // What was made is taken back as three does it, and nothing else.
    expect(taken).toEqual([drawn]);
    // Come up again, it is begun anew.
    pieces.build(half, never);
    expect(begun()).toBe(4);
  });

  it('leaves a material that can’t be built to three', () => {
    const { r, nodes, object } = renderer();
    const pieces = new BuildPieces(r);
    const material = new THREE.MeshStandardNodeMaterial();
    const ro = object(new THREE.Mesh(new THREE.BoxGeometry(), material));
    const create = nodes._createNodeBuilder;
    nodes._createNodeBuilder = function (...a: unknown[]) { const b = create.apply(this, a); b.flowNode = () => { throw new Error('no such node'); }; return b; };
    const says = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => { while (!pieces.build(ro, never)); }).toThrow('no such node');
    says.mockRestore();
    expect(nodes.nodeBuilderCache.size).toBe(0);
  });

  it('instanced meshes built in pieces still share, and get their own matrices back between the pieces', () => {
    const { r, nodes, object, begun } = renderer();
    const pieces = new BuildPieces(r);
    const saved = shareInstanceBuilds(r);
    const material = new THREE.MeshStandardNodeMaterial();
    const [a, b] = [new THREE.InstancedMesh(new THREE.BoxGeometry(), material, 3), new THREE.InstancedMesh(new THREE.BoxGeometry(), material, 5)];
    const [ra, rb] = [object(a), object(b)].map((o) => ({ ...o, getCacheKey: () => (o.object.uuid ? `${o.object.uuid}` : 'same') as never }));
    let turns = 0;
    for (; !pieces.build(ra, never); turns++) expect(Object.hasOwn(a.instanceMatrix, 'clone')).toBe(false);
    expect(turns).toBeGreaterThan(5);
    pieces.build(rb, never);
    expect([begun(), saved()]).toEqual([1, 1]);
    const buffers = (ro: object) => nodes.get(ro).nodeBuilderState.bindings.flatMap((g: any) => g.bindings.map((x: any) => x.nodeUniform?.value));
    expect(buffers(ra)).toContain(a.instanceMatrix);
    expect(buffers(rb)).toContain(b.instanceMatrix);
    expect(buffers(rb)).not.toContain(a.instanceMatrix);
  });

  it('never caches objectSpecific builds under a shared r188 cache key (instanceColor length stays per mesh)', () => {
    const { r, nodes, object } = renderer();
    const pieces = new BuildPieces(r);
    const makeWide = (count: number) => {
      const geo = new THREE.BoxGeometry();
      for (let i = 0; i < 7; i++) geo.setAttribute(`aExtra${i}`, new THREE.BufferAttribute(new Float32Array(24), 1));
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardNodeMaterial(), count);
      mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      return mesh;
    };
    const small = makeWide(10);
    const big = makeWide(21);
    const [rSmall, rBig] = [small, big].map((m) => ({ ...object(m), getCacheKey: () => 'shared-r188-key' }));
    while (!pieces.build(rSmall, never));
    expect(nodes.nodeBuilderCache.size).toBe(0);
    expect(nodes.get(rSmall).nodeBuilderState.usedTimes).toBe(1);
    while (!pieces.build(rBig, never));
    expect(nodes.nodeBuilderCache.size).toBe(0);
    const colCounts = (ro: object) => nodes.get(ro).nodeBuilderState.nodeAttributes
      .filter((a: any) => a.node?.attribute?.isInstancedBufferAttribute)
      .map((a: any) => a.node.attribute.count);
    expect(colCounts(rSmall)).toEqual([10]);
    expect(colCounts(rBig)).toEqual([21]);
  });
});

describe('?buildPieces=check', () => {
  /** What it says of `ours` where three writes `theirs`, in turn. */
  function says(ours: string, ...theirs: string[]): string {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const built = (fragmentShader: string) => ({ vertexShader: 'fn main() {}', fragmentShader });
    const nodes = { _createNodeBuilder: () => ({ ...built(theirs.length > 1 ? theirs.shift()! : theirs[0]), build() {} }) };
    checkPieces({ _nodes: nodes } as never)({ material: { type: 'Glass' } }, built(ours), true);
    const [[said], ...more] = log.mock.calls;
    log.mockRestore();
    expect(more).toEqual([]);
    return (said as string).replace('[buildPieces] ', '');
  }
  const first = '@binding( 1 ) @group( 1 ) var nodeUniform3 : sampler;\nif ( lit ) {\n\tat = nodeVar0;\n\tnodeVar1 = at * 2.0;\n}\ncolor = nodeVar1;';
  const later = '@binding( 2 ) @group( 1 ) var nodeUniform5 : sampler;\nnodeVar0 = at * 2.0;\nif ( lit ) {\n\tat = nodeVar1;\n}\ncolor = nodeVar0;';

  it('tells code that is another from the same lines elsewhere', () => {
    expect(says(first, first)).toBe('same Glass (cut)');
    expect(says(first, later)).toMatch(/^MOVED Glass \(cut\), line 1 of 7, 7/);
    expect(says(first, first.replace('2.0', '3.0'))).toMatch(/^DIFFERENT/);
    expect(says(first, first.replace('sampler', 'sampler_comparison'))).toMatch(/^DIFFERENT/);
    expect(says(first, later, first)).toMatch(/^UNSTEADY/);
  });
});
