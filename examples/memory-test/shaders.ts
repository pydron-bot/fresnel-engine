/**
 * How long does a shader take to get ready, and does the page stand still meanwhile? A game's own shaders (Curbside's,
 * from its shader book), each time with another number in them, so that no browser has them from before.
 */
import type { ShaderBook } from '../../src/webgpu/core/shaderBook';

// (As in fill.ts: only what is used here is named.)
export interface ShaderDevice {
  queue: { submit(b: unknown[]): void; onSubmittedWorkDone(): Promise<unknown> };
  createShaderModule(d: { code: string }): { getCompilationInfo?(): Promise<unknown> };
  createBindGroupLayout(d: { entries: object[] }): object;
  createPipelineLayout(d: { bindGroupLayouts: object[] }): object;
  createRenderPipeline(d: object): object;
  createRenderPipelineAsync(d: object): Promise<object>;
  createCommandEncoder(): { beginRenderPass(d: object): { end(): void }; finish(): unknown };
  pushErrorScope(filter: 'validation'): void;
  popErrorScope(): Promise<{ message: string } | null>;
  destroy(): void;
}
interface Gpu { requestAdapter(): Promise<{ requestDevice(): Promise<ShaderDevice> } | null>; getPreferredCanvasFormat(): string }
export const gpuOf = (): Gpu | undefined => (navigator as unknown as { gpu?: Gpu }).gpu;

/** What has to be known to compile one page of the book: plain data, for a worker too. */
export interface Page { vertex: string; fragment: string; layouts: object[][]; state: string }

const END = /output\.color=([\w.]+);return output;\}\s*$/;

/** The `count` pages of a town nearest to `chars` long, the nearest first. */
export function pagesOf(book: ShaderBook, level: string, chars: number, count: number): Page[] {
  const text = (i: number): string => book.codes[i].map((l) => book.lines[l]).join('\n');
  return (book.levels[level] ?? []).flatMap((i) => {
    const [vertex, fragment, groups, state] = book.pipelines[i];
    if (fragment < 0) return [];
    const page: Page = { vertex: text(vertex), fragment: text(fragment), layouts: groups.map((g) => JSON.parse(book.layouts[g]) as object[]), state };
    return END.test(page.fragment) ? [page] : [];
  }).sort((a, b) => Math.abs(long(a) - chars) - Math.abs(long(b) - chars)).slice(0, count);
}
export const long = (p: Page): number => p.vertex.length + p.fragment.length;

/** The same shader to the eye, another to the browser. */
export const salted = (p: Page, n: number): Page => ({ ...p, fragment: p.fragment.replace(END, `output.color=$1+vec4f(${(n * 1e-9).toFixed(12)});return output;}`) });

/** Everything up to the pipeline itself, and how long the browser took to read the text, ms. */
export async function read(device: ShaderDevice, p: Page): Promise<{ ms: number; d: object }> {
  const t = performance.now();
  const d = JSON.parse(p.state) as { layout: unknown; vertex: { module: unknown }; fragment: { module: unknown } };
  d.layout = device.createPipelineLayout({ bindGroupLayouts: p.layouts.map((entries) => device.createBindGroupLayout({ entries })) });
  const modules = [device.createShaderModule({ code: p.vertex }), device.createShaderModule({ code: p.fragment })];
  [d.vertex.module, d.fragment.module] = modules;
  await Promise.all(modules.map((m) => m.getCompilationInfo?.()));
  return { ms: performance.now() - t, d };
}

export async function compile(device: ShaderDevice, p: Page): Promise<number> {
  const t = performance.now();
  await device.createRenderPipelineAsync((await read(device, p)).d);
  return performance.now() - t;
}

const s = (ms: number): string => (ms < 995 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** The longest the page, its picture and its graphics stood still since {@link begin}. */
class Still {
  private page = 0;
  private picture = 0;
  private graphics = 0;
  private ticked = 0;
  private drawn = 0;
  private over = false;
  private readonly context: { configure(d: object): void; getCurrentTexture(): { createView(): object } } | null;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(private readonly device: ShaderDevice, canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('webgpu') as unknown as Still['context'];
    this.context?.configure({ device, format: gpuOf()!.getPreferredCanvasFormat() });
    this.timer = setInterval(() => {
      const t = performance.now();
      this.page = Math.max(this.page, t - this.ticked);
      this.ticked = t;
    }, 4);
    const frame = (): void => {
      if (this.over) return;
      const t = performance.now();
      this.picture = Math.max(this.picture, t - this.drawn);
      this.drawn = t;
      const k = (t / 900) % 1, e = device.createCommandEncoder();
      e.beginRenderPass({ colorAttachments: [{ view: this.context!.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0.1 + 0.3 * k, g: 0.5, b: 0.9 - 0.4 * k, a: 1 } }] }).end();
      device.queue.submit([e.finish()]);
      void device.queue.onSubmittedWorkDone().then(() => (this.graphics = Math.max(this.graphics, performance.now() - t)), () => {});
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  begin(): void {
    this.ticked = this.drawn = performance.now();
    this.page = this.picture = this.graphics = 0;
  }
  async told(): Promise<string> {
    await sleep(120);
    return `page still ${s(this.page)}, picture ${s(this.picture)}, graphics behind ${s(this.graphics)}`;
  }
  end(): void {
    this.over = true;
    clearInterval(this.timer);
  }
}

/** Runs the test, telling each line as it is known. `stopped`: give up. */
export async function shaderTest(canvas: HTMLCanvasElement, book: ShaderBook, tell: (line: string, share: number) => void, stopped: () => boolean): Promise<void> {
  const device = await gpuOf()?.requestAdapter().then((a) => a?.requestDevice()).catch(() => null);
  if (!device) return tell('This browser has no WebGPU to test', 1);
  const pages = pagesOf(book, 'city~no-float32-filterable', 30_000, 4), [one] = pages;
  const still = new Still(device, canvas);
  let n = Date.now() % 1e6, share = 0;
  const step = async (what: string, run: () => Promise<string>): Promise<void> => {
    if (stopped()) return;
    device.pushErrorScope('validation');
    await sleep(300);
    still.begin();
    let said: string;
    try {
      said = await run();
    } catch (e) {
      said = `failed: ${String(e).slice(0, 90)}`;
    }
    const held = await still.told(), error = await device.popErrorScope().catch(() => null);
    tell(`${what}: ${said}; ${held}${error ? ` [${error.message.slice(0, 90)}]` : ''}`, (share += 1 / 9));
  };
  const timed = async (run: () => Promise<unknown>): Promise<number> => {
    const t = performance.now();
    await run();
    return performance.now() - t;
  };
  try {
    const first = salted(one, ++n);
    await step(`One shader, ${Math.round(long(one) / 1000)} thousand characters`, async () => {
      const r = await read(device, first), ms = await timed(() => device.createRenderPipelineAsync(r.d));
      return `read in ${s(r.ms)}, made in ${s(ms)}`;
    });
    await step('The same again', async () => s(await compile(device, first)));
    await step('Four, one after another', async () => s(await timed(async () => { for (const p of pages) await compile(device, salted(p, ++n)); })));
    await step('The four at once', async () => s(await timed(() => Promise.all(pages.map((p) => compile(device, salted(p, ++n)))))));
    await step('One, and the page waits for it', async () => {
      const { d } = await read(device, salted(one, ++n));
      return s(await timed(async () => { device.createRenderPipeline(d); await device.queue.onSubmittedWorkDone(); }));
    });
    const aside = salted(one, ++n);
    const beside = (p: Page): Promise<number> => new Promise((resolve, reject) => {
      const w = new Worker(new URL('./shaderWorker.ts', import.meta.url), { type: 'module' });
      const over = (fn: () => void): void => { clearTimeout(patience); w.terminate(); fn(); };
      const patience = setTimeout(() => over(() => reject(new Error('no answer'))), 30_000);
      w.onmessage = (e: MessageEvent<number | string>) => over(() => (typeof e.data === 'number' ? resolve(e.data) : reject(new Error(e.data))));
      w.onerror = (e) => over(() => reject(new Error(e.message || 'no worker')));
      w.postMessage(p);
    });
    await step('One in a worker', async () => s(await beside(aside)));
    await step('That one again on the page', async () => s(await compile(device, aside)));
    // Each worker has a device of its own: do they wait for each other?
    for (const [name, many] of [['Two', 2], ['Four', 4]] as const) await step(`${name} in ${many} workers at once`, async () => {
      let each: number[] = [];
      const all = await timed(async () => { each = await Promise.all(pages.slice(0, many).map((p) => beside(salted(p, ++n)))); });
      return `${s(all)} for all (${each.map(s).join(', ')})`;
    });
  } finally {
    still.end();
    device.destroy();
  }
}
