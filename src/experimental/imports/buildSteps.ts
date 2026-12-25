/**
 * Work that is done once per input (`BuildSteps`). A step's result is kept under a key made of the step, its version,
 * its settings and what goes in. While none of these changes, the result is read back instead of made again.
 */
import { canonicalJson, hashText } from '../canonicalJson';
import { sha256Hex } from '../worldAssets';

/** Where results are kept: `MemoryBuildCache`, a folder, a database. It may forget at any time. */
export interface BuildCache {
  get(key: string): Promise<ArrayBuffer | undefined>;
  put(key: string, data: ArrayBuffer): Promise<void>;
}
export class MemoryBuildCache implements BuildCache {
  readonly data = new Map<string, ArrayBuffer>();
  async get(key: string): Promise<ArrayBuffer | undefined> {
    return this.data.get(key)?.slice(0);
  }
  async put(key: string, data: ArrayBuffer): Promise<void> {
    this.data.set(key, data.slice(0));
  }
}

const SEAL = 64;
/** With its own checksum in front, so that a file cut off or damaged on disk is made again and not used. */
async function seal(data: ArrayBuffer): Promise<ArrayBuffer> {
  const out = new Uint8Array(SEAL + data.byteLength);
  out.set(new TextEncoder().encode(await sha256Hex(data)));
  out.set(new Uint8Array(data), SEAL);
  return out.buffer;
}
async function unseal(kept: ArrayBuffer): Promise<ArrayBuffer | undefined> {
  if (kept.byteLength < SEAL) return undefined;
  const data = kept.slice(SEAL);
  return new TextDecoder().decode(new Uint8Array(kept, 0, SEAL)) === (await sha256Hex(data)) ? data : undefined;
}

export const hashBytes = (data: Uint8Array): Promise<string> => sha256Hex(data.slice().buffer as ArrayBuffer);

export class BuildSteps {
  /** How often each step was worked out, and how often its result was still there. */
  readonly made: Record<string, number> = {};
  readonly kept: Record<string, number> = {};
  /** Every key used, for a cache that wants to let go of the others. */
  readonly keys = new Set<string>();
  constructor(readonly cache: BuildCache) {}

  /** Raise `version` when `make` gives something else for the same input. */
  async run(step: string, version: number, input: unknown, make: () => Promise<ArrayBuffer>): Promise<ArrayBuffer> {
    const key = await hashText(canonicalJson([step, version, input]));
    this.keys.add(key);
    const there = await this.cache.get(key).catch(() => undefined), good = there && (await unseal(there));
    if (good) {
      this.kept[step] = (this.kept[step] ?? 0) + 1;
      return good;
    }
    const data = await make();
    this.made[step] = (this.made[step] ?? 0) + 1;
    // A cache that is full or gone costs time, not the result.
    await seal(data).then((s) => this.cache.put(key, s)).catch(() => {});
    return data;
  }
}
