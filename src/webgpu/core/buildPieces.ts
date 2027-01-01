/**
 * A shader build cut into pieces, for a world that is prepared between the frames of another one.
 *
 * three r186 writes a material's shader code in one go, and for a lit material that takes as long as several frames on a
 * phone. Its own `buildAsync()` rests between the stages of it, but goes on at any moment, when the renderer may be
 * drawing the other world. Here the build goes on only when the same object comes up again in the same pass of the same
 * world (`GamePipeline.prewarm` walks the whole chain in every slice of time), so all it asks the renderer for is as it
 * was. The code is what three's `build()` writes.
 */
import type * as THREE from 'three/webgpu';
import { stabilizeForBuild } from './stableShaders';

interface FlowNode { build(b: Builder): unknown }
interface Builder {
  object: THREE.Object3D | null;
  objectSpecific?: boolean;
  context: { position?: { isNode?: boolean } };
  flowNodes: Record<string, FlowNode[]>;
  /** All it has come past. */
  nodes: Set<{ updateReference?(b: Builder): unknown; updateValue?(): void }>;
  prebuild(): void;
  setBuildStage(stage: string | null): void;
  setShaderStage(stage: string | null): void;
  flowNodeFromShaderStage(stage: string, node: object): unknown;
  flowNode(node: FlowNode): unknown;
  buildCode(): void;
  buildUpdateNodes(): void;
}
interface RenderObject { material: THREE.Material }
/** three's `Bindings`: what an object's shader reads. `initialized` once that is made. */
interface Bindings { get(o: object): { initialized?: boolean }; delete(o: object): unknown; deleteForRender(r: object): void }
interface Nodes {
  get(o: object): { nodeBuilderState?: object };
  nodeBuilderCache: Map<unknown, object>;
  getForRenderCacheKey(r: RenderObject): unknown;
  getForRender(r: RenderObject, useAsync?: boolean): object | Promise<object>;
  _createNodeBuilder(r: RenderObject, material: THREE.Material): Builder;
  _createNodeBuilderState(b: Builder): object;
}

/** r186's `defaultBuildStages` and `shaderStages`. */
const STAGES = ['setup', 'analyze', 'generate'];
const SHADERS = ['fragment', 'vertex', 'compute'];

/**
 * `material.map`, `object.userData.x` and the like are one node for every material there is. three points it at the one
 * being built or drawn, and reads off it what kind of picture that has: whatever came in between left it at its own.
 */
function pointBack(b: Builder): void {
  for (const node of b.nodes) {
    if (typeof node.updateReference !== 'function' || typeof node.updateValue !== 'function') continue;
    node.updateReference(b);
    node.updateValue();
  }
}

/** r186's `NodeBuilder.build()`, with a rest wherever its `buildAsync()` has one, and before the code is put together. */
export function* buildSteps(builder: object): Generator<void, void> {
  const b = builder as Builder;
  stabilizeForBuild(b);
  b.prebuild();
  yield;
  pointBack(b);
  for (const stage of STAGES) {
    b.setBuildStage(stage);
    const { position } = b.context;
    if (position?.isNode) b.flowNodeFromShaderStage('vertex', position);
    for (const shader of SHADERS) {
      const nodes = b.flowNodes[shader];
      if (!nodes.length) continue;
      b.setShaderStage(shader);
      for (const node of nodes) {
        if (stage === 'generate') b.flowNode(node);
        else node.build(b);
        if (nodes.length > 1) {
          yield;
          pointBack(b);
        }
      }
      if (nodes.length <= 1) {
        yield;
        pointBack(b);
      }
    }
    b.setShaderStage(SHADERS[SHADERS.length - 1]);
  }
  b.setBuildStage(null);
  b.setShaderStage(null);
  yield;
  pointBack(b);
  b.buildCode();
  yield;
  pointBack(b);
  b.buildUpdateNodes();
}

/**
 * three numbers a buffer in GLSL by how many things it has made, and lists what is in a block of uniforms by which of
 * them was ever made first: a light's own are made by the first shader that reads them, so to that one they come last.
 */
const plain = (code: string): string => code.replace(/\b(NodeBuffer_|buffer)\d+/g, '$1')
  .replace(/^(layout\( std140 \) uniform \w+ \{\n)([^}]*)(?=\};)/gm, (_, head: string, list: string) => head + list.split('\n').sort().join('\n'));

/** What the code says, whatever the numbers of its variables, uniforms and bindings, and wherever each line stands. */
const statements = (code: string): string => code.replace(/\bnode(Uniform|Var|Const)\d+/g, '$1').replace(/@binding\( \d+ \)/g, '')
  .split('\n').map((line) => line.replace(/[\s,;}]+$/, '').trim()).filter(Boolean).sort().join('\n');

/**
 * `?buildPieces=check`: each build once more in one go, as three does it, and whether the code is the same. Where it is
 * not, three builds it a second time: `UNSTEADY` is what comes out another way each time without this too. `MOVED`: every
 * line is there, some elsewhere. three's own later builds do that to a few materials, with nothing cut: helper functions in
 * another order, or a shadow read inside an `If` (the lamps' light on High and Ultra) looked up before it, where its place
 * isn't set yet. The game draws with the first build, which has it right.
 */
export function checkPieces(renderer: THREE.WebGPURenderer): (r: object, state: object, cut: boolean) => void {
  type Code = { vertexShader: string; fragmentShader: string };
  const nodes = (renderer as unknown as { _nodes: Nodes })._nodes;
  return (r, state, cut) => {
    const { material } = r as RenderObject;
    const code = (c: Code): string => `${plain(c.vertexShader)}\n${plain(c.fragmentShader)}`;
    const whole = (): string => {
      const b = nodes._createNodeBuilder(r as RenderObject, material) as unknown as Code & { build(): void };
      b.build();
      return code(b);
    };
    const ours = code(state as Code), three = whole();
    const name = `${material.name || material.type}${cut ? ' (cut)' : ''}`;
    if (ours === three) return console.log(`[buildPieces] same ${name}`);
    const a = ours.split('\n'), b = three.split('\n'), at = a.findIndex((line, i) => line !== b[i]);
    console.log(`[buildPieces] ${whole() !== three ? 'UNSTEADY' : statements(ours) === statements(three) ? 'MOVED' : 'DIFFERENT'} ${name}, line ${at} of ${a.length}, ${b.length}: ${a[at]?.trim()} | ${b[at]?.trim()}`);
  };
}

/** Thrown out of `getForRender` where a build isn't finished: whoever began it (`instanceTwins.ts`) tidies up after it. */
const UNFINISHED = new Error('this shader build goes on in another slice');

interface Begun { key: unknown; material: THREE.Material; version: number; builder: Builder; steps: Generator<void, void> }

export class BuildPieces {
  private readonly nodes: Nodes | null;
  private readonly begun = new WeakMap<object, Begun>();
  private more: (() => boolean) | null = null;
  private remaining: (() => number) | null = null;
  /** Builds that took more than one slice, and pieces they went on in. */
  readonly stats = { cut: 0, pieces: 0 };

  /** Before anything else is put round the renderer's `getForRender`. `check` is told of each build done here, for tests. */
  constructor(renderer: THREE.WebGPURenderer, check?: (r: object, state: object, cut: boolean) => void) {
    const nodes = (renderer as unknown as { _nodes?: Nodes })._nodes;
    const known = ['getForRender', 'getForRenderCacheKey', '_createNodeBuilder', '_createNodeBuilderState', 'get'] as const;
    this.nodes = nodes?.nodeBuilderCache && known.every((k) => typeof nodes[k] === 'function') ? nodes : null;
    if (!this.nodes) return;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const pieces = this;
    const original = this.nodes.getForRender;
    this.nodes.getForRender = function (r, useAsync) {
      const { more, remaining } = pieces;
      if (!more || useAsync || this.get(r).nodeBuilderState !== undefined) return original.call(this, r, useAsync);
      const key = this.getForRenderCacheKey(r);
      if (this.nodeBuilderCache.has(key)) return original.call(this, r);
      const { material } = r;
      let b = pieces.begun.get(r);
      const goesOn = b !== undefined && b.key === key && b.material === material && b.version === material.version;
      if (goesOn) pieces.stats.pieces++;
      // What is built on the way (a pass of a node's own, drawn while it is set up) is built whole.
      pieces.more = null;
      pieces.remaining = null;
      let state: (object & { usedTimes?: number }) | null = null;
      let objectSpecific = false;
      try {
        if (!goesOn) {
          const builder = this._createNodeBuilder(r, material);
          if (typeof builder.prebuild !== 'function' || typeof builder.buildUpdateNodes !== 'function') return original.call(this, r);
          pieces.begun.set(r, (b = { key, material, version: material.version, builder, steps: buildSteps(builder) }));
        }
        let stepStart = performance.now();
        while (!b!.steps.next().done) {
          const took = performance.now() - stepStart;
          if (more() && (remaining === null || took < 2 || remaining() >= took * 1.15)) {
            stepStart = performance.now();
            continue;
          }
          if (!goesOn) pieces.stats.cut++;
          throw UNFINISHED;
        }
        pieces.begun.delete(r);
        state = this._createNodeBuilderState(b!.builder) as object & { usedTimes?: number };
        // r188 drops `object.id` from `getForRenderCacheKey` and skips caching builds whose builder sets `objectSpecific = true`
        // (e.g. instanced meshes with > MAX_VERTEX_BUFFERS attributes whose `instanceMatrix`/`instanceColor` are baked directly).
        objectSpecific = b!.builder.objectSpecific === true;
        if (objectSpecific) {
          if (typeof state.usedTimes === 'number') state.usedTimes++;
          this.get(r).nodeBuilderState = state;
        } else {
          this.nodeBuilderCache.set(key, state);
        }
      } catch (e) {
        if (e === UNFINISHED) throw e;
        // It can't be built: three says so in its own way, and puts something plain in its place.
        pieces.begun.delete(r);
      } finally {
        pieces.more = more;
        pieces.remaining = remaining;
      }
      if (state) check?.(r, state, goesOn);
      return objectSpecific && state ? state : original.call(this, r);
    };
    // three builds the whole shader of an object that is let go, to take back what was never made for it.
    const bindings = (renderer as unknown as { _bindings?: Bindings })._bindings;
    if (typeof bindings?.deleteForRender !== 'function') return;
    const { deleteForRender } = bindings;
    bindings.deleteForRender = function (r) {
      pieces.begun.delete(r);
      if (this.get(r).initialized === true) deleteForRender.call(this, r);
      else this.delete(r);
    };
  }

  /**
   * Go on building the shader of `r` for as long as `more()` says there is time, a piece at the least. With
   * `remaining`, also stops before starting another step if the previous heavy step suggests it would overshoot the
   * slice budget. True where it is there and there is time for more; false: ask again, the next time the renderer
   * comes to `r`.
   */
  build(r: object, more: () => boolean, remaining?: () => number): boolean {
    if (!this.nodes || this.nodes.get(r).nodeBuilderState !== undefined) return true;
    const before = this.more;
    const beforeRem = this.remaining;
    this.more = more;
    this.remaining = remaining ?? null;
    try {
      void this.nodes.getForRender(r as RenderObject);
      return more();
    } catch (e) {
      if (e === UNFINISHED) return false;
      throw e;
    } finally {
      this.more = before;
      this.remaining = beforeRem;
    }
  }
}
