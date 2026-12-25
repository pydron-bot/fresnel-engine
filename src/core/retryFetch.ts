/**
 * Downloads that try again. One failed answer (a 503, a lost connection in a tunnel) otherwise leaves a game without
 * that model, sound or map until it is started again.
 *
 *   retryFetch();                                   // first thing in the game's entry, before any loader runs
 *   const untrack = trackFetchProgress(load, ...);  // counts what arrives, also after a break
 *
 * Three's loaders use `fetch`, so it covers them, except textures loaded through an `<img>` (`TextureLoader`).
 */
export interface RetryFetchOptions {
  /** Which GET requests to try again. Default: those to the page's own origin. */
  filter?: (url: string) => boolean;
  /** Waits before each further try, ms. Default 400, 1500 and 4000: four tries in all. */
  delays?: readonly number[];
}

/** Answers that another try may change. A 404 stays a 404. */
const PASSING = new Set([408, 425, 429, 500, 502, 503, 504]);

const ownOrigin = (url: string): boolean => {
  if (typeof location === 'undefined') return true;
  try {
    const u = new URL(url, location.href);
    return u.origin === location.origin && u.protocol.startsWith('http');
  } catch {
    return false;
  }
};

/** Resolves after `ms`, or rejects with the signal's reason if that comes first. */
const wait = (ms: number, signal: AbortSignal | null | undefined): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const stop = (): void => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });

/**
 * Makes `fetch` try GET requests again when the connection or the server fails, and go on with a body that breaks off
 * in the middle, from the byte where it stopped. Cancelled requests stay cancelled. When all tries fail, the caller
 * gets the last answer or error, as without it. Returns a function that puts the old `fetch` back.
 */
export function retryFetch(options: RetryFetchOptions = {}): () => void {
  const g = globalThis as { fetch?: typeof fetch };
  const orig = g.fetch;
  if (!orig || typeof Response === 'undefined' || typeof ReadableStream === 'undefined') return () => {};
  const { filter = ownOrigin, delays = [400, 1500, 4000] } = options;

  const wrapped = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = typeof input === 'object' && 'url' in input ? input : null;
    const url = request ? request.url : String(input);
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
    if (method !== 'GET' || !filter(url)) return orig(input, init);
    const signal = init?.signal ?? request?.signal;
    let tries = 0;

    const open = async (): Promise<Response> => {
      for (;;) {
        const last = tries >= delays.length;
        try {
          const res = await orig(input, init);
          if (last || !PASSING.has(res.status)) return res;
          void res.body?.cancel().catch(() => {});
        } catch (error) {
          if (last || signal?.aborted) throw error;
        }
        await wait(delays[tries++], signal);
      }
    };

    const first = await open();
    if (!first.ok || !first.body || first.type === 'opaque') return first;
    const tag = first.headers.get('ETag');
    let reader = first.body.getReader();
    let given = 0;
    /** Bytes of a new answer that the caller has already. */
    let skip = 0;
    const stream = new ReadableStream<Uint8Array>({
      async pull(ctrl) {
        for (;;) {
          let part: ReadableStreamReadResult<Uint8Array>;
          try {
            part = await reader.read();
          } catch (error) {
            if (signal?.aborted || tries >= delays.length) throw error;
            await wait(delays[tries++], signal);
            const next = await open();
            // Another file under the same address (a new release) can't go on from the middle of the old one.
            if (!next.ok || !next.body || next.headers.get('ETag') !== tag) throw error;
            reader = next.body.getReader();
            skip = given;
            continue;
          }
          if (part.done) {
            if (skip > 0) throw new TypeError(`${url} is shorter than before`);
            return ctrl.close();
          }
          const fresh = part.value.subarray(Math.min(skip, part.value.byteLength));
          skip -= part.value.byteLength - fresh.byteLength;
          if (fresh.byteLength === 0) continue;
          given += fresh.byteLength;
          return ctrl.enqueue(fresh);
        }
      },
      cancel: (reason) => reader.cancel(reason),
    });
    const res = new Response(stream, { status: first.status, statusText: first.statusText, headers: first.headers });
    // A rebuilt answer has no address, and loaders resolve paths against it.
    Object.defineProperty(res, 'url', { value: first.url });
    return res;
  };
  g.fetch = wrapped as typeof fetch;
  return () => {
    if (g.fetch === wrapped) g.fetch = orig;
  };
}
