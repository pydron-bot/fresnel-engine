/**
 * How long may graphics work take before the browser gives up on it? Longer and longer work is sent to WebGPU, as one
 * command buffer (`long`) or as many short ones in line (`line`, as when a game's town arrives), until the graphics stop.
 */
import { finish, note, type Ending, type Run } from './runs';

/** What is tried, ms. */
export const TRIES = [1000, 1500, 2000, 2500, 2800, 3200, 3500, 4000, 5000, 6000, 8000, 10000];
/** One piece of work, ms, about. */
const PIECE = 20;
/** One command buffer of those in line, ms. */
const SHORT = 200;

// (As in fill.ts: only what is used here is named.)
interface Pass { setPipeline(p: unknown): void; setBindGroup(i: number, g: unknown): void; dispatchWorkgroups(x: number): void; end(): void }
interface Encoder { beginComputePass(): Pass; finish(): unknown }
export interface WaitDevice {
  lost: Promise<{ reason?: string; message?: string }>;
  queue: { submit(b: unknown[]): void; onSubmittedWorkDone(): Promise<unknown> };
  createShaderModule(d: { code: string }): unknown;
  createComputePipelineAsync(d: object): Promise<{ getBindGroupLayout(i: number): unknown }>;
  createBuffer(d: { size: number; usage: number }): unknown;
  createBindGroup(d: object): unknown;
  createCommandEncoder(): Encoder;
  destroy(): void;
}

/** Nothing but arithmetic, kept in a buffer so that it can't be left out. */
const CODE = `@group(0) @binding(0) var<storage, read_write> kept: array<u32, 64>;
@compute @workgroup_size(64) fn main(@builtin(local_invocation_index) i: u32, @builtin(workgroup_id) g: vec3u) {
  var x = kept[i] + g.x + 1u;
  for (var k = 0u; k < 512u; k++) { x ^= x << 13u; x ^= x >> 17u; x ^= x << 5u; }
  kept[i] = x;
}`;

async function open(): Promise<WaitDevice | null> {
  const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ requestDevice(): Promise<WaitDevice> } | null> } }).gpu;
  const adapter = await gpu?.requestAdapter().catch(() => null);
  return (await adapter?.requestDevice().catch(() => null)) ?? null;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export class Waiting {
  readonly run: Run;
  over = false;
  private device: WaitDevice | null = null;
  private gone: string | null = null;
  private lost: Promise<void> = new Promise(() => {});
  private use: ((pass: Pass) => void) | null = null;
  /** Workgroups of one piece, and what one takes, ms. */
  private groups = 64;
  private piece = PIECE;

  constructor(kind: 'long' | 'line', private readonly store: Storage, private readonly end: (run: Run) => void, private readonly get = open, private readonly tries = TRIES) {
    this.run = { kind, held: 0, asked: 0, at: Date.now(), api: 'WebGPU' };
  }

  /** `count` pieces in command buffers of `each`; how long until all are done, ms, or null: the graphics are gone. */
  private async send(count: number, each: number): Promise<number | null> {
    const d = this.device!;
    const t = performance.now();
    const waited = () => performance.now() - t;
    let patience: ReturnType<typeof setTimeout> | undefined;
    try {
      for (let left = count; left > 0; left -= each) {
        const e = d.createCommandEncoder(), pass = e.beginComputePass();
        this.use!(pass);
        for (let i = Math.min(each, left); i > 0; i--) pass.dispatchWorkgroups(this.groups);
        pass.end();
        d.queue.submit([e.finish()]);
      }
      await Promise.race([d.queue.onSubmittedWorkDone().catch(() => sleep(2000)), this.lost, new Promise<void>((r) => (patience = setTimeout(() => { this.gone ??= 'no answer'; r(); }, 40_000)))]);
    } catch (e) {
      this.gone ??= String(e);
    }
    clearTimeout(patience);
    const ms = waited();
    // (A browser may answer first and say a moment later that they are gone.)
    if (!this.gone) await Promise.race([this.lost, sleep(400)]);
    if (this.gone) this.run.waited = Math.round(ms);
    return this.gone ? null : ms;
  }

  async go(held: (run: Run) => void): Promise<void> {
    const { run } = this;
    note(this.store, run);
    const d = (this.device = await this.get());
    if (this.over) return void d?.destroy();
    if (!d) return this.stop('none');
    this.lost = d.lost.then((i) => void (this.gone = [i.reason, i.message].filter(Boolean).join(': ') || 'no reason given'));
    try {
      const pipeline = await d.createComputePipelineAsync({ layout: 'auto', compute: { module: d.createShaderModule({ code: CODE }), entryPoint: 'main' } });
      const buffer = d.createBuffer({ size: 256, usage: 0x80 });
      const group = d.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer } }] });
      this.use = (pass) => { pass.setPipeline(pipeline); pass.setBindGroup(0, group); };
    } catch {
      return this.stop('none');
    }
    // How much is 20 ms on this device? Eight pieces are timed, for one alone is over before a slow clock wakes.
    for (;;) {
      const ms = await this.send(8, 8);
      if (this.over) return;
      if (ms === null) return this.stop('lost');
      this.piece = Math.max(0.05, ms / 8);
      if (this.piece >= PIECE * 0.6 || this.groups >= 65535) break;
      this.groups = Math.min(65535, Math.ceil(this.groups * Math.min(8, PIECE / this.piece)));
    }
    for (const target of this.tries) {
      while (document.visibilityState === 'hidden' && !this.over) await sleep(300);
      run.asked = target;
      note(this.store, run);
      held(run);
      // (A breath, for the note to leave the page and for the number to be seen.)
      await sleep(400);
      if (this.over) return;
      const count = Math.max(1, Math.round(target / this.piece));
      const ms = await this.send(count, run.kind === 'long' ? count : Math.max(1, Math.round(SHORT / this.piece)));
      if (this.over) return;
      if (ms === null) return this.stop('lost');
      // A phone's graphics change their speed: the next try is measured with this one.
      this.piece = Math.max(0.05, ms / count);
      run.held = Math.max(run.held, Math.round(ms));
      run.asked = 0;
      note(this.store, run);
      held(run);
    }
    this.stop('top');
  }

  seen(seen: boolean): void {
    if (this.over) return;
    this.run.away = !seen;
    note(this.store, this.run);
  }

  stop(end: Ending): void {
    if (this.over) return;
    this.over = true;
    if (end === 'lost') this.run.why = (this.gone ?? '').slice(0, 160);
    const done = finish(this.store, this.run, end);
    this.device?.destroy();
    this.end(done);
  }
}
