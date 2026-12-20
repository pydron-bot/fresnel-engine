import { prepare, type Prepare, type Prepared, type Simplify } from './worldPrepareAsset';
import type { GlbAssetMetadata } from '../../src/experimental/assetMetadata';

/** One background queue per editor. Keep input owned by the caller so a blocked worker
 * can fall back to the same GLB checks without retrying a file picker. */
export class WorldPreparation {
  private worker?: Worker;
  private failed = false;
  private next = 0;
  private pending = new Map<
    number,
    { resolve: (v: Prepared | Uint32Array) => void; reject: (e: Error) => void }
  >();
  readonly metadata = new WeakMap<ArrayBuffer, GlbAssetMetadata>();
  readonly stats = { worker: 0, fallback: 0, reduced: 0 };

  private start() {
    if (this.worker || this.failed) return;
    try {
      const worker = new Worker(new URL('./worldWorker.ts', import.meta.url), { type: 'module' });
      this.worker = worker;
      worker.onmessage = ({ data }) => {
        const promise = this.pending.get(data.job);
        if (!promise) return;
        this.pending.delete(data.job);
        if (data.error) promise.reject(Error(data.error));
        else promise.resolve(data.result);
      };
      worker.onerror = (e) => {
        e.preventDefault();
        this.dispose();
      };
      worker.onmessageerror = () => this.dispose();
    } catch {
      this.dispose();
    }
  }
  private run(input: Prepare | Simplify): Promise<Prepared | Uint32Array> {
    this.start();
    return new Promise((resolve, reject) => {
      if (!this.worker) return reject(Error('Worker unavailable'));
      const job = this.next++;
      this.pending.set(job, { resolve, reject });
      try {
        this.worker.postMessage(
          { job, input },
          'indices' in input ? [input.indices.buffer, input.positions.buffer] : [],
        );
      } catch {
        this.dispose();
      }
    });
  }
  async model(input: Prepare): Promise<Prepared> {
    let result: Prepared;
    try {
      result = (await this.run(input)) as Prepared;
      this.stats.worker++;
    } catch (e) {
      if (!this.failed) throw e;
      this.stats.fallback++;
      await new Promise((resolve) => setTimeout(resolve, 0));
      result = await prepare(input);
    }
    this.metadata.set(result.data, result.metadata);
    return result;
  }
  async simplify(input: Simplify) {
    const indices = (await this.run(input)) as Uint32Array;
    if (indices.length) this.stats.reduced++;
    return indices;
  }
  dispose() {
    this.worker?.terminate();
    this.worker = undefined;
    this.failed = true;
    for (const { reject } of this.pending.values()) reject(Error('Worker unavailable'));
    this.pending.clear();
  }
}
