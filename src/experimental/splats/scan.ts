/**
 * From a file to something that can be drawn and driven on: read, thinned to what the device can take, set upright, packed,
 * and its floor found. All of that takes seconds for a big scan, so a worker of the page can do it: see `ScanOpener`.
 */
import { splatBounds, thinSplats, type SplatCloud, type SplatDegree, type SplatFocus } from './cloud';
import { readSplats, type SplatFormat } from './formats';
import { findGround, guessPose, type GroundData, type GroundOptions, type ScanPose } from './ground';
import { packSplats, type PackedSplats } from './pack';

export interface OpenedScan {
  cloud: SplatCloud;
  packed: PackedSplats;
  format: SplatFormat;
  /** Splats in the file; `cloud.count` of them are left. */
  given: number;
  /** The file broke off early. */
  cut: boolean;
  pose: ScanPose;
  ground: GroundData;
}
export interface OpenOptions {
  /** Most splats, and most harmonics, to keep: `splatLimitsFor` knows. */
  splats: number;
  degree: SplatDegree;
  /** How it stands, when that is known. */
  pose?: ScanPose;
  /** From this splat on they give way to the wind. */
  swayFrom?: number;
  ground?: GroundOptions;
  /** Where it is mostly seen from, for thinning; the middle of the scan if left out. */
  focus?: SplatFocus;
}
export type OpenStep = 'read' | 'sort out' | 'floor' | 'pack';
export type OpenProgress = (step: OpenStep, done: number) => void;

/** Ground options for a place of this size. */
function groundFor(cloud: SplatCloud, pose: ScanPose, asked: GroundOptions = {}): GroundOptions {
  const reach = Math.min(14, Math.max(2.5, splatBounds(cloud).radius * pose.scale * 1.3));
  return { reach, cell: Math.max(0.05, Math.min(0.09, reach / 100)), ...asked };
}

/** `keep` is given the whole cloud, before it was thinned: to find another floor in it later. */
export async function openScan(data: ArrayBuffer | Blob, name: string, options: OpenOptions, progress: OpenProgress = () => {}, keep: (all: SplatCloud) => void = () => {}): Promise<OpenedScan> {
  progress('read', 0);
  const { cloud: all, format, cut = false } = await readSplats(data, name, (p) => progress('read', p), options.degree);
  if (!all.count) throw new Error('There is nothing in this file.');
  if (options.swayFrom !== undefined) {
    all.sway = new Uint8Array(all.count);
    // Thin and small ones move most.
    for (let i = options.swayFrom; i < all.count; i++) all.sway[i] = Math.min(255, 60 + Math.max(0, all.position[i * 3 + 1]) * 55);
  }
  progress('floor', 0);
  // From all of them: a thinned floor has holes to fall into.
  const pose = options.pose ?? guessPose(all), ground = findGround(all, pose, groundFor(all, pose, options.ground));
  progress('sort out', 0);
  const bounds = splatBounds(all), cloud = thinSplats(all, options.splats, options.focus ?? { at: bounds.center, reach: bounds.radius });
  progress('pack', 0);
  keep(all);
  return { cloud, packed: packSplats(cloud, options.degree), format, given: all.count, cut, pose, ground };
}

type Ask = { id: number; open: { data: ArrayBuffer | Blob; name: string; options: OpenOptions } } | { id: number; pose: ScanPose; ground?: GroundOptions };
type Answer = { id: number; step?: OpenStep; done?: number; scan?: OpenedScan; ground?: GroundData; error?: string };
/** The part of a worker's global object that is used. */
export interface WorkerScope {
  onmessage: ((e: MessageEvent) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
}

/** What the page's worker file runs: `serveScans(self)`. It keeps the last scan, to find its floor again when it is turned. */
export function serveScans(scope: WorkerScope): void {
  let kept: SplatCloud | null = null, told = 0;
  const send = (a: Answer, transfer: Transferable[] = []): void => scope.postMessage(a, transfer);
  scope.onmessage = ({ data }: MessageEvent<Ask>) => {
    void (async () => {
      try {
        if ('open' in data) {
          kept = null;
          const { open } = data, scan = await openScan(open.data, open.name, open.options, (step, done) => {
            const now = performance.now();
            if (done && now - told < 60) return;
            told = now;
            send({ id: data.id, step, done });
          }, (all) => { kept = { ...all, sh: new Int8Array(0), degree: 0 }; });
          // The page needs only where they are, to sort them; the worker keeps the rest.
          const nothing = new Float32Array(0), position = scan.cloud.position.slice(), cloud: SplatCloud = { ...scan.cloud, position, scale: nothing, rotation: nothing, color: new Uint8Array(0), sh: new Int8Array(0), sway: undefined };
          send({ id: data.id, scan: { ...scan, cloud } }, [position.buffer, scan.packed.data.buffer, scan.packed.solid.buffer, ...(scan.packed.sh ? [scan.packed.sh.buffer] : []), scan.ground.height.buffer, scan.ground.open.buffer, scan.ground.solid.buffer]);
        } else if (kept) {
          const ground = findGround(kept, data.pose, groundFor(kept, data.pose, data.ground));
          send({ id: data.id, ground }, [ground.height.buffer, ground.open.buffer, ground.solid.buffer]);
        } else throw new Error('No scan is open.');
      } catch (e) {
        send({ id: data.id, error: e instanceof Error ? e.message : String(e) });
      }
    })();
  };
}

/**
 * Opens scans in a worker the page has made, or here, without one.
 *
 *   // scan.worker.ts
 *   serveScans(self);
 *   // page
 *   const opener = new ScanOpener(new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' }));
 */
export class ScanOpener {
  private id = 0;
  private kept: SplatCloud | null = null;
  private readonly waiting = new Map<number, { resolve: (a: Answer) => void; reject: (e: Error) => void; progress?: OpenProgress }>();

  constructor(private worker: Worker | null = null) {
    if (!worker) return;
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      const w = this.waiting.get(data.id);
      if (!w) return;
      if (data.step) return w.progress?.(data.step, data.done ?? 0);
      this.waiting.delete(data.id);
      if (data.error !== undefined) w.reject(new Error(data.error));
      else w.resolve(data);
    };
    worker.onerror = (e) => {
      e.preventDefault?.();
      this.worker = null;
      for (const w of this.waiting.values()) w.reject(new Error(e.message || 'The worker that opens scans stopped.'));
      this.waiting.clear();
    };
  }

  /** Takes a `File` as it is. The bytes of an ArrayBuffer are handed over: they are gone from the caller afterwards. */
  async open(data: ArrayBuffer | Blob, name: string, options: OpenOptions, progress?: OpenProgress): Promise<OpenedScan> {
    if (this.worker) return (await this.ask({ open: { data, name, options } }, data instanceof ArrayBuffer ? [data] : [], progress)).scan!;
    const scan = await openScan(data, name, options, progress, (all) => { this.kept = all; });
    return scan;
  }
  /** The floor of the open scan when it stands another way. */
  async ground(pose: ScanPose, options?: GroundOptions): Promise<GroundData> {
    if (this.worker) return (await this.ask({ pose, ground: options }, [])).ground!;
    if (!this.kept) throw new Error('No scan is open.');
    return findGround(this.kept, pose, groundFor(this.kept, pose, options));
  }
  private ask(what: object, transfer: Transferable[], progress?: OpenProgress): Promise<Answer> {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject, progress });
      this.worker!.postMessage({ id, ...what }, transfer);
    });
  }
  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const w of this.waiting.values()) w.reject(new Error('Closed.'));
    this.waiting.clear();
  }
}
