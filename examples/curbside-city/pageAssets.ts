/**
 * What every map loads the same, kept by the page from map to map (`main.ts` runs one session per map, in one page).
 *
 * - **Versioned downloads** (`?v=<engine version>`: the GLBs, the map JSON): a URL that names its version can't change
 *   under it, so the page keeps the bytes and every next map gets them without asking the server again (a
 *   revalidation each, ~20 files: a round trip or two on a phone's network). Each response is a copy: three's GLTF
 *   parser makes the geometry's arrays views onto the file's bytes, so a map that edits a model in place must not
 *   edit the next map's. Bytes, not parsed models: a model a map changed (its materials, its geometry) is that
 *   map's alone. The JSON and GLBs are ~8 MB together.
 * - **The KTX2 loader** for the effects' atlases, disposed once they are in: each starts its own transcoder
 *   workers, and a map's was never let go (every crossing left a pool of workers behind; three warns "Multiple active
 *   KTX2 loaders").
 */
import type { GamePipeline } from '../../src/webgpu';
import type { StandbyPage } from './standbyPage';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

interface Kept {
  buf: ArrayBuffer;
  status: number;
  statusText: string;
  headers: [string, string][];
}

let fetchCacheOn = false;
const kept = new Map<string, Promise<Kept>>();

/** A GET for one of our own versioned assets. */
function cacheable(url: URL, init?: RequestInit): boolean {
  if (init?.method && init.method.toUpperCase() !== 'GET') return false;
  return url.origin === location.origin && url.searchParams.has('v') && url.pathname.includes('/assets/');
}

/**
 * The page's own download, awaited and not `then`ed: the session that asked may be let go on the way, and its
 * `then`s with it (`standbyPage.ts`); the next one to ask gets the same download. So it isn't stopped by that session's
 * signal either, and what it waits for between two tries is a timer of the page's (`retryFetch`, called in `main.ts`
 * before a session's timers are told apart). It always ends: with the file, or with what went wrong.
 */
async function download(get: typeof fetch, input: RequestInfo | URL, init?: RequestInit): Promise<Kept> {
  const res = await get(input, { ...init, signal: null });
  const headers: [string, string][] = [];
  res.headers.forEach((v, k) => {
    // The body is decoded: its encoding and compressed length no longer apply.
    if (k !== 'content-encoding' && k !== 'content-length') headers.push([k, v]);
  });
  return { buf: await res.arrayBuffer(), status: res.status, statusText: res.statusText, headers };
}

/**
 * Each session's loads are its own. three asks once for a file wanted twice at the same time, and tells both when it
 * is there: one session waiting for a file that another, let go meanwhile, had asked for would wait for ever. So each
 * session's addresses differ, by a fragment, which no server sees. `session`: whose code is running.
 */
export function separateLoads(manager: { setURLModifier(fn: (url: string) => string): unknown }, session: () => number): void {
  manager.setURLModifier((url) => (/^(data|blob):/i.test(url) || url.includes('#') ? url : `${url}#${session()}`));
}

type Load = (this: unknown, url: string, onLoad?: unknown, onProgress?: unknown, onError?: unknown) => unknown;

/**
 * three notes who waits for each file, until the file is there: in the `then`s of the session that asked. Let go
 * meanwhile, those never ran, so the note stayed, and with it the whole place it would have told. So the page sees
 * every download through, whoever asked; only telling them is the session's (`loader`: three's `FileLoader`).
 */
export function finishLoads(loader: { prototype: { load: Load } }, waiting: () => StandbyPage | null): void {
  const { load } = loader.prototype;
  loader.prototype.load = function (url, onLoad, onProgress, onError) {
    const page = waiting();
    if (!page) return load.call(this, url, onLoad, onProgress, onError);
    return page.seeThrough((own) => load.call(this, url, own(onLoad), own(onProgress), own(onError)));
  };
}

/**
 * Keep the page's versioned downloads (see above). Once for the page, before the first session (so the sessions'
 * own fetch wrappers, the loading screen's byte counter, sit on top of it).
 */
export function keepVersionedDownloads(): void {
  if (fetchCacheOn || typeof fetch === 'undefined' || typeof Response === 'undefined') return;
  fetchCacheOn = true;
  const orig = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    let url: URL;
    try {
      url = new URL(href, location.href);
    } catch {
      return orig(input, init);
    }
    if (typeof input !== 'string' && !(input instanceof URL) && input.method !== 'GET') return orig(input, init);
    if (!cacheable(url, init)) return orig(input, init);
    url.hash = '';
    const key = url.href;
    let p = kept.get(key);
    if (!p) {
      kept.set(key, (p = download(orig, input, init)));
    }
    // Only a file is kept: after an error, the next to ask has it fetched again.
    const forget = (): void => void (kept.get(key) === p && kept.delete(key));
    let k: Kept;
    try {
      k = await p;
    } catch (error) {
      forget();
      throw error;
    }
    if (k.status !== 200) forget();
    (init?.signal ?? (input instanceof Request ? input.signal : null))?.throwIfAborted();
    const headers = new Headers(k.headers);
    headers.set('content-length', String(k.buf.byteLength));
    return new Response(k.buf.slice(0), { status: k.status, statusText: k.statusText, headers });
  };
}

/** Each running map's loader, by the pipeline that draws it (two while the next is got ready). */
const ktx2 = new WeakMap<object, KTX2Loader>();

/**
 * A map's KTX2 loader (its transcoder at `transcoderPath`), made once for the map `pipeline` draws. Not one for the
 * page: its workers' message listeners are the session's (`PageScope` takes them off when the map goes), so a loader
 * kept for the next map would never hear back from its workers. {@link endMapAssets} disposes it. Throws
 * where KTX2 can't be used.
 */
export function mapKtx2(pipeline: GamePipeline, transcoderPath: string): KTX2Loader {
  let l = ktx2.get(pipeline);
  if (!l) {
    l = new KTX2Loader().setTranscoderPath(transcoderPath);
    l.detectSupport(pipeline.renderer);
    ktx2.set(pipeline, l);
  }
  return l;
}

/** The map `pipeline` draws has its textures, or is going: let go of its KTX2 loader's transcoder workers and raw download buffers (HTTP/SW cache holds them on disk). */
export function endMapAssets(pipeline: GamePipeline): void {
  ktx2.get(pipeline)?.dispose();
  ktx2.delete(pipeline);
  kept.clear();
}
