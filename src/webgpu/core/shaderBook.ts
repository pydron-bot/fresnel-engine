/**
 * A book of finished shaders: what the levels of a game compile, written down once, so that it can be compiled before
 * the level that needs it is there. No scene, no material and no geometry is needed for it: a page of the book is the
 * code, the layout of what is bound to it, and the state, as `createRenderPipelineAsync` takes them.
 *
 * Why: on some phones nothing is shown while a pipeline compiles, however it was asked for (Safari on an iPhone, up to
 * two seconds for one). Such a thing can't be done in smaller steps behind a game that is being played; it can be done
 * behind the loading screen, or while nobody is moving. `scripts/curbside-shader-book.mjs` shows how a book is written:
 * it plays each level in a browser and notes every pipeline (`bookOf`).
 *
 * A book may be old, or written on a machine that differs: a page nobody asks for has only cost its compile, and a
 * shader that isn't in it is compiled when it is met, as without one. {@link ShaderAhead.taken} says how it did. WebGPU
 * only: on WebGL 2 {@link ShaderAhead.of} gives null.
 */
import type * as THREE from 'three/webgpu';
import { sharedPipelinesOf, type PipelineDescriptor, type PipelineDevice, type SharedPipelines } from './sharedPipelines';

export const NO_FLOAT_FILTER = '~no-float32-filterable';

export interface ShaderBook {
  readonly version: 1;
  /** Every line of code once: the shaders of one game share most of theirs. */
  readonly lines: readonly string[];
  /** A shader is a list of its lines. */
  readonly codes: readonly (readonly number[])[];
  /** What is bound: the entries of each bind group layout, as JSON. */
  readonly layouts: readonly string[];
  /** Vertex code, fragment code (-1: none), the layouts of its groups, and the rest of the descriptor as JSON. */
  readonly pipelines: readonly (readonly [vertex: number, fragment: number, groups: readonly number[], state: string])[];
  /**
   * Which pipelines each level needs, the longest shaders first. A level's name with {@link NO_FLOAT_FILTER} behind it:
   * the same for a GPU that can't filter 32-bit float textures (many phones), where three declares and reads them otherwise.
   */
  readonly levels: Readonly<Record<string, readonly number[]>>;
}

/** One pipeline as it was asked for (what a recorder notes). */
export interface NotedPipeline {
  vertex: string;
  fragment: string | null;
  /** The entries of each group's layout. */
  groups: readonly object[][];
  /** The descriptor, its modules and layout left out. */
  state: object;
}

/** Write a book of what each level compiled. */
export function bookOf(levels: Readonly<Record<string, readonly NotedPipeline[]>>): ShaderBook {
  const index = <T>(list: T[], seen: Map<string, number>, k: string, make: () => T): number => {
    let i = seen.get(k);
    if (i === undefined) seen.set(k, (i = list.push(make()) - 1));
    return i;
  };
  const lines: string[] = [], codes: number[][] = [], layouts: string[] = [], pipelines: [number, number, number[], string][] = [];
  const seen = { lines: new Map<string, number>(), codes: new Map<string, number>(), layouts: new Map<string, number>(), pipelines: new Map<string, number>() };
  const code = (text: string): number => index(codes, seen.codes, text, () => text.split('\n').map((l) => index(lines, seen.lines, l, () => l)));
  const size = new Map<number, number>();
  const out: Record<string, number[]> = {};
  for (const [level, list] of Object.entries(levels)) {
    const at = new Set<number>();
    for (const p of list) {
      const page: [number, number, number[], string] = [code(p.vertex), p.fragment === null ? -1 : code(p.fragment), p.groups.map((g) => { const j = JSON.stringify(g); return index(layouts, seen.layouts, j, () => j); }), JSON.stringify(p.state)];
      const i = index(pipelines, seen.pipelines, JSON.stringify(page), () => page);
      size.set(i, p.vertex.length + (p.fragment?.length ?? 0));
      at.add(i);
    }
    out[level] = [...at].sort((a, b) => size.get(b)! - size.get(a)! || a - b);
  }
  return { version: 1, lines, codes, layouts, pipelines, levels: out };
}

/** Compiles a book's pages when the game says it may. */
export class ShaderAhead {
  /** For `renderer`, once it is initialised; null where there is nothing to compile ahead (WebGL 2). */
  static of(renderer: THREE.WebGPURenderer, book: ShaderBook): ShaderAhead | null {
    const device = (renderer.backend as unknown as { device?: PipelineDevice }).device;
    const shared = sharedPipelinesOf(renderer);
    return device && shared && book.version === 1 ? new ShaderAhead(device, shared, book) : null;
  }

  /** Being compiled now. */
  busy = 0;
  /** Compiled from the book so far, and those that couldn't be. */
  made = 0;
  failed = 0;
  private readonly done = new Set<number>();
  private readonly layouts = new Map<number, object>();
  private readonly pipelineLayouts = new Map<string, object>();

  constructor(private readonly device: PipelineDevice, private readonly shared: SharedPipelines, private readonly book: ShaderBook) {}

  /** Of the pages compiled, how many the game has asked for since. */
  get taken(): number {
    return this.shared.taken;
  }

  /** The pages of `level` for this GPU. */
  private pages(level: string): readonly number[] {
    const { levels } = this.book;
    return (this.device.features?.has('float32-filterable') === false ? levels[level + NO_FLOAT_FILTER] : undefined) ?? levels[level] ?? [];
  }

  /** Pages of these levels that haven't been turned to yet. */
  left(levels: readonly string[]): number {
    let n = 0;
    const seen = new Set<number>();
    for (const l of levels) for (const i of this.pages(l)) if (!this.done.has(i) && !seen.has(i)) { seen.add(i); n++; }
    return n;
  }

  /**
   * Begin on the next page of these levels that isn't there yet, the first level's before the next one's. Null: none is
   * left. `besides`: only what this level doesn't need as well.
   */
  next(levels: readonly string[], besides?: string): Promise<void> | null {
    const not = besides === undefined ? null : new Set(this.pages(besides));
    for (const l of levels) for (const i of this.pages(l)) {
      if (this.done.has(i) || not?.has(i)) continue;
      this.done.add(i);
      const p = this.compile(i);
      if (p) return p;
    }
    return null;
  }

  /** All of `levels`, `most` at a time. */
  async all(levels: readonly string[], most = 8): Promise<void> {
    const row = async (): Promise<void> => {
      for (let p = this.next(levels); p; p = this.next(levels)) await p;
    };
    await Promise.all(Array.from({ length: most }, row));
  }

  private text(i: number): string {
    const { lines, codes } = this.book;
    return codes[i].map((l) => lines[l]).join('\n');
  }

  /** Null: it is there already. */
  private compile(i: number): Promise<void> | null {
    const { device, book } = this;
    const [vertex, fragment, groups, state] = book.pipelines[i];
    // What the device doesn't take (a format, a limit) is this page's trouble alone, and no error of the game's.
    device.pushErrorScope?.('validation');
    let p: Promise<object> | false = false;
    try {
      const of = groups.join();
      let layout = this.pipelineLayouts.get(of);
      if (!layout) {
        const bindGroupLayouts = groups.map((g) => {
          let l = this.layouts.get(g);
          if (!l) this.layouts.set(g, (l = device.createBindGroupLayout({ entries: JSON.parse(book.layouts[g]) as object[] })));
          return l;
        });
        this.pipelineLayouts.set(of, (layout = device.createPipelineLayout({ bindGroupLayouts })));
      }
      const d = JSON.parse(state) as PipelineDescriptor;
      d.layout = layout;
      d.vertex.module = device.createShaderModule({ code: this.text(vertex) });
      if (d.fragment && fragment >= 0) d.fragment.module = device.createShaderModule({ code: this.text(fragment) });
      d.label = 'from the shader book';
      p = this.shared.ahead(d);
    } catch {
      this.failed++;
    }
    void device.popErrorScope?.().catch(() => {});
    if (!p) return null;
    this.busy++;
    return p.then(() => void this.made++, () => void this.failed++).then(() => void this.busy--);
  }
}
