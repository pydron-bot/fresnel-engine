import { detectDevice } from '../../src/core/quality';
import { finish, note, type Ending, type Kind, type Run } from './runs';

const MIB = 1024 * 1024;
/** One step, MiB. */
export const STEP = 32;
/** An RGBA picture of this side is 16 MiB. */
const SIDE = 2048;

/** Noise, each time another: a phone packs memory that repeats itself, and would show far too much of it. */
function noise(into: Uint32Array, seed: number): void {
  let x = (seed * 2654435761) >>> 0 || 1;
  for (let i = 0; i < into.length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    into[i] = x;
  }
}

// The browser's own WebGPU objects: the examples are built without `@webgpu/types`, so only what is used here is named.
interface Texture { destroy(): void }
interface Device {
  lost: Promise<unknown>;
  queue: { writeTexture(to: { texture: Texture }, data: Uint8Array<ArrayBuffer>, layout: { bytesPerRow: number }, size: number[]): void; onSubmittedWorkDone(): Promise<unknown> };
  pushErrorScope(filter: 'out-of-memory'): void;
  popErrorScope(): Promise<unknown>;
  createTexture(d: { size: number[]; format: string; usage: number }): Texture;
  destroy(): void;
}
interface Gpu { requestAdapter(): Promise<{ requestDevice(): Promise<Device> } | null> }
/** `COPY_DST | TEXTURE_BINDING`. */
const HELD = 0x02 | 0x04;

/** What holds pictures: WebGPU, else WebGL 2. */
interface Graphics {
  name: string;
  /** Hold 16 MiB more. False: refused. */
  add(data: Uint8Array<ArrayBuffer>): Promise<boolean>;
  gone(): boolean;
  dispose(): void;
}

async function webgpu(): Promise<Graphics | null> {
  const adapter = await (navigator as Navigator & { gpu?: Gpu }).gpu?.requestAdapter().catch(() => null);
  const device = await adapter?.requestDevice().catch(() => null);
  if (!device) return null;
  let gone = false;
  void device.lost.then(() => (gone = true));
  const held: Texture[] = [];
  return {
    name: 'WebGPU',
    async add(data) {
      device.pushErrorScope('out-of-memory');
      const t = device.createTexture({ size: [SIDE, SIDE], format: 'rgba8unorm', usage: HELD });
      held.push(t);
      device.queue.writeTexture({ texture: t }, data, { bytesPerRow: SIDE * 4 }, [SIDE, SIDE]);
      const error = await device.popErrorScope().catch(() => null);
      await device.queue.onSubmittedWorkDone().catch(() => {});
      return !error;
    },
    gone: () => gone,
    dispose() {
      for (const t of held) t.destroy();
      device.destroy();
    },
  };
}

function webgl(): Graphics | null {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return null;
  const held: WebGLTexture[] = [];
  return {
    name: 'WebGL 2',
    async add(data) {
      const t = gl.createTexture();
      if (t) held.push(t);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SIDE, SIDE);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, SIDE, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.finish();
      return gl.getError() === gl.NO_ERROR;
    },
    gone: () => gl.isContextLost(),
    dispose() {
      for (const t of held) gl.deleteTexture(t);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

/**
 * Where the test ends by itself, MiB. A computer doesn't close the page: it starts to write memory to its disk. So one
 * that says it has 8 GB or more (browsers that don't tell get the small test) goes as far as a phone, and others stop
 * early. `?top=`: another end.
 */
export function top(): number {
  const asked = Number(new URLSearchParams(location.search).get('top'));
  if (asked > 0) return asked;
  const d = detectDevice();
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 0;
  return d.isPhone || d.isIPad || memory >= 8 ? 6144 : 2048;
}

export class Filling {
  readonly run: Run;
  over = false;
  graphics: Graphics | null = null;
  private pages: Uint32Array[] = [];
  private readonly spare: Uint32Array<ArrayBuffer> | null;
  private readonly start = performance.now();

  constructor(kind: Kind, private readonly store: Storage, private readonly end: (run: Run) => void, private readonly limit = top()) {
    this.run = { kind, held: 0, asked: 0, at: Date.now() };
    this.spare = kind === 'page' ? null : new Uint32Array(SIDE * SIDE);
  }

  get seconds(): number {
    return (performance.now() - this.start) / 1000;
  }

  /** Fill until something ends it. `held`: after each step. */
  async go(held: (run: Run) => void): Promise<void> {
    const { run } = this;
    note(this.store, run);
    if (run.kind !== 'page') this.graphics = (await webgpu()) ?? webgl();
    run.api = this.graphics?.name;
    if (run.kind !== 'page' && !this.graphics) return this.stop('refused');
    for (let step = 1; !this.over; step++) {
      if (document.visibilityState === 'hidden') {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      if (run.held >= this.limit) return this.stop('top');
      run.asked = STEP;
      note(this.store, run);
      // (A breath, for the note to leave the page and for the number to be seen.)
      await new Promise((r) => setTimeout(r, 120));
      if (this.over) return;
      const half = run.kind === 'both' ? STEP / 2 : STEP;
      try {
        if (run.kind !== 'graphics') {
          const a = new Uint32Array((half * MIB) / 4);
          noise(a, step);
          this.pages.push(a);
        }
        if (this.graphics && this.spare) {
          for (let k = 0; k < half / 16; k++) {
            noise(this.spare, step * 7 + k);
            const ok = await this.graphics.add(new Uint8Array(this.spare.buffer));
            if (this.graphics.gone()) return this.stop('lost');
            if (!ok) return this.stop('refused');
          }
        }
      } catch {
        return this.stop(this.graphics?.gone() ? 'lost' : 'refused');
      }
      if (this.over) return;
      run.held += STEP;
      run.asked = 0;
      note(this.store, run);
      held(run);
    }
  }

  /** The page goes out of sight, or comes back. */
  seen(seen: boolean): void {
    if (this.over) return;
    this.run.away = !seen;
    note(this.store, this.run);
  }

  stop(end: Ending): void {
    if (this.over) return;
    this.over = true;
    const done = finish(this.store, this.run, end);
    this.pages = [];
    this.graphics?.dispose();
    this.end(done);
  }
}
