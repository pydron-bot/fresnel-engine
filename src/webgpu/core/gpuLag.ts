/**
 * How far the graphics are behind what they were sent, on WebGPU, and a way to wait for them.
 *
 * WebKit (from its 7625 branch on) ends its whole graphics process when a command buffer isn't done 3 s after it was
 * sent, and in that version the time it waits in line counts too. The page is then told `device lost (destroyed)`. A
 * phone that is handed a town's pictures, shaders and first frames in one go can get that far behind, so there a game
 * waits for it while it loads, and leaves frames out while it is behind in play (`GamePipeline`'s `holdBehindMs`).
 */
import type * as THREE from 'three/webgpu';

export interface WorkQueue {
  submit(...a: unknown[]): unknown;
  onSubmittedWorkDone(): Promise<unknown>;
}

/** A browser that never answers isn't waited for longer than this, ms. */
const GIVE_UP = 5000;
/** A screen that keeps up has two or three frames under way. */
const FRAMES_IN_LINE = 4;

export class GpuLag {
  private since: number | null = null;
  private next: number | null = null;
  private last = { ms: 0, at: -Infinity };
  private most = 0;
  private turn = 0;
  private frames = 0;

  constructor(private readonly queue: WorkQueue, private readonly now: () => number = () => performance.now()) {
    const submit = queue.submit;
    queue.submit = (...a) => {
      const r = submit.apply(queue, a);
      this.sent();
      return r;
    };
  }

  /** Something was sent just now. One question at a time is open; what is sent meanwhile is asked for after it. */
  private sent(): void {
    const t = this.now();
    if (this.since !== null && t - this.since < GIVE_UP) this.next ??= t;
    else this.watch(t);
  }

  private watch(sentAt: number): void {
    this.since = sentAt;
    const turn = ++this.turn;
    const done = (): void => {
      if (turn !== this.turn) return;
      const at = this.now();
      this.last = { ms: at - sentAt, at };
      this.most = Math.max(this.most, this.last.ms);
      this.since = null;
      const { next } = this;
      this.next = null;
      if (next !== null) this.watch(next);
    };
    this.queue.onSubmittedWorkDone().then(done, done);
  }

  /** How long the oldest work not done yet has waited, ms (0: all done). */
  get behind(): number {
    const ms = this.since === null ? 0 : this.now() - this.since;
    return ms < GIVE_UP ? ms : 0;
  }

  /** A frame of the game has been sent. */
  frame(): void {
    this.frames++;
    const done = (): void => void (this.frames = Math.max(0, this.frames - 1));
    this.queue.onSubmittedWorkDone().then(done, done);
  }

  /** Better no new frame now: the work is `ms` behind, or several frames wait in line that should long be over. */
  tooMuch(ms: number): boolean {
    const { behind } = this;
    return behind > ms || (behind > 100 && this.frames >= FRAMES_IN_LINE);
  }

  /** The longest wait since this was last asked, ms. */
  takeMost(): number {
    const ms = Math.max(this.most, this.behind);
    this.most = 0;
    return ms;
  }

  /** The wait at the end: a browser that loses its graphics may answer what was open first, ms. */
  get atTheEnd(): number {
    return Math.max(this.since === null ? 0 : this.now() - this.since, this.now() - this.last.at < 1000 ? this.last.ms : 0);
  }

  /** Resolves when what was sent so far is done. Never rejects. */
  async caughtUp(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([this.queue.onSubmittedWorkDone().catch(() => undefined), new Promise<void>((r) => (timer = setTimeout(r, GIVE_UP)))]);
    clearTimeout(timer);
  }
}

const lags = new WeakMap<object, GpuLag>();

/** The one of `renderer`'s queue; null on WebGL 2. */
export function gpuLagOf(renderer: THREE.WebGPURenderer): GpuLag | null {
  const queue = (renderer.backend as unknown as { device?: { queue?: WorkQueue } }).device?.queue;
  if (!queue?.submit || !queue.onSubmittedWorkDone) return null;
  let lag = lags.get(queue);
  if (!lag) lags.set(queue, (lag = new GpuLag(queue)));
  return lag;
}
