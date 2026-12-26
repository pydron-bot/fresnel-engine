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
      }
      yield;
      pointBack(b);
    }
    b.setShaderStage(SHADERS[SHADERS.length - 1]);
  }
  b.setBuildStage(null);
  b.setShaderStage(null);
  b.buildCode();
  b.buildUpdateNodes();
}

/**
 * three numbers a buffer in GLSL by how many things it has made, and lists what is in a block of uniforms by which of
 * them was ever made first: a light's own are made by the first shader that reads them, so to that one they come last.
 */
const plain = (code: string): string => code.replace(/\b(NodeBuffer_|buffer)\d+/g, '$1')
  .replace(/^(layout\( std140 \) uniform \w+ \{\n)([^}]*)(?=\};)/gm, (_, head: string, list: string) => head + list.split('\n').sort().join('\n'));

/** A declaration, in WGSL (`@binding( 1 ) @group( 0 ) var nodeUniform3 : sampler;`, `nodeUniform4 : vec2<f32>,`) and in GLSL (`vec4 nodeVar1;`): what of, and its name. */
const DECLARED = /^\s*(?:(?:@binding\([^)]*\)\s*@group\([^)]*\)\s*)?(?:var(?:<[^>]*>)?\s+)?(node[A-Z]\w*) : ([^=]+)[;,]?|(?!return\b)((?:\w+ )*\w+) (node[A-Z]\w*);)\s*$/;
/**
 * Both stages with their variables and uniforms numbered as the code first uses them, and what is declared in a list of
 * its own, in order: the first build of a material may number and declare them another way than the ones after it.
 */
function byFirstUse(stages: readonly string[]): string {
  // (A uniform is one in both stages, a variable is its stage's own.)
  const uniforms = new Map<string, string>();
  const declared: string[] = [];
  const code = stages.map((stage) => {
    const own = new Map<string, string>();
    const number = (text: string, known?: string) => text.replace(/\bnode(Uniform|Var|Const)\d+/g, (name, kind: string) => {
      const names = kind === 'Uniform' ? uniforms : own;
      if (!names.has(name)) {
        if (known) return `${known}${kind}`;
        names.set(name, `${kind}#${names.size}`);
      }
      return names.get(name)!;
    });
    const lines = stage.split('\n'), used = lines.filter((line) => !DECLARED.test(line)).map((line) => number(line));
    const list = lines.flatMap((line) => {
      const m = DECLARED.exec(line);
      return m ? `${number(m[1] ?? m[4], 'unused ')} : ${(m[2] ?? m[3]).trim()}` : [];
    });
    declared.push(...list.sort());
    return used.join('\n');
  });
  return [...code, ...declared].join('\n');
}

/**
 * `?buildPieces=check`: each build once more in one go, as three does it, and whether the code is the same (`renumbered`:
 * but for the numbers of its variables and uniforms, and the order they are declared in). Where it is not, three builds
 * it a second time: `UNSTEADY` is what comes out another way each time without this too.
 */
export function checkPieces(renderer: THREE.WebGPURenderer): (r: object, state: object, cut: boolean) => void {
  type Code = { vertexShader: string; fragmentShader: string };
  const nodes = (renderer as unknown as { _nodes: Nodes })._nodes;
  return (r, state, cut) => {
    const { material } = r as RenderObject;
    const code = (c: Code): string[] => [plain(c.vertexShader), plain(c.fragmentShader)];
    const whole = (): string[] => {
      const b = nodes._createNodeBuilder(r as RenderObject, material) as unknown as Code & { build(): void };
      b.build();
      return code(b);
    };
    const written = code(state as Code), again = whole();
    const name = `${material.name || material.type}${cut ? ' (cut)' : ''}`;
    if (written.join('\n') === again.join('\n')) return console.log(`[buildPieces] same ${name}`);
    const ours = byFirstUse(written), three = byFirstUse(again);
    if (ours === three) return console.log(`[buildPieces] same, renumbered ${name}`);
    const a = ours.split('\n'), b = three.split('\n'), at = a.findIndex((line, i) => line !== b[i]);
    console.log(`[buildPieces] ${byFirstUse(whole()) === three ? 'DIFFERENT' : 'UNSTEADY'} ${name}, line ${at} of ${a.length}, ${b.length}: ${a[at]?.trim()} | ${b[at]?.trim()}`);
  };
}

/** Thrown out of `getForRender` where a build isn't finished: whoever began it (`instanceTwins.ts`) tidies up after it. */
const UNFINISHED = new Error('this shader build goes on in another slice');

interface Begun { key: unknown; material: THREE.Material; version: number; builder: Builder; steps: Generator<void, void> }

export class BuildPieces {
  private readonly nodes: Nodes | null;
  private readonly begun = new WeakMap<object, Begun>();
  private more: (() => boolean) | null = null;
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
      const { more } = pieces;
      if (!more || useAsync || this.get(r).nodeBuilderState !== undefined) return original.call(this, r, useAsync);
      const key = this.getForRenderCacheKey(r);
      if (this.nodeBuilderCache.has(key)) return original.call(this, r);
      const { material } = r;
      let b = pieces.begun.get(r);
      const goesOn = b !== undefined && b.key === key && b.material === material && b.version === material.version;
      if (goesOn) pieces.stats.pieces++;
      // What is built on the way (a pass of a node's own, drawn while it is set up) is built whole.
      pieces.more = null;
      let state: object | null = null;
      try {
        if (!goesOn) {
          const builder = this._createNodeBuilder(r, material);
          if (typeof builder.prebuild !== 'function' || typeof builder.buildUpdateNodes !== 'function') return original.call(this, r);
          pieces.begun.set(r, (b = { key, material, version: material.version, builder, steps: buildSteps(builder) }));
        }
        while (!b!.steps.next().done) {
          if (more()) continue;
          if (!goesOn) pieces.stats.cut++;
          throw UNFINISHED;
        }
        pieces.begun.delete(r);
        state = this._createNodeBuilderState(b!.builder);
        this.nodeBuilderCache.set(key, state);
      } catch (e) {
        if (e === UNFINISHED) throw e;
        // It can't be built: three says so in its own way, and puts something plain in its place.
        pieces.begun.delete(r);
      } finally {
        pieces.more = more;
      }
      if (state) check?.(r, state, goesOn);
      return original.call(this, r);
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
   * Go on building the shader of `r` for as long as `more()` says there is time, a piece at the least. True where it is
   * there and there is time for more; false: ask again, the next time the renderer comes to `r`.
   */
  build(r: object, more: () => boolean): boolean {
    if (!this.nodes || this.nodes.get(r).nodeBuilderState !== undefined) return true;
    const before = this.more;
    this.more = more;
    try {
      void this.nodes.getForRender(r as RenderObject);
      return more();
    } catch (e) {
      if (e === UNFINISHED) return false;
      throw e;
    } finally {
      this.more = before;
    }
  }
}
