/**
 * Downloads that try again. One failed answer (a 503, a lost connection in a tunnel) otherwise leaves a game without
 * that model, sound or map until it is started again.
 *
 *   retryFetch();                                   // first thing in the game's entry, before any loader runs
 *   const untrack = trackFetchProgress(load, ...);  // counts what arrives, also after a break
 *
 * A try that sends nothing for a while counts as failed too: a phone in a tunnel can hold a connection open for minutes.
 * The waiting is done on the timers the page has when this is called, so a game that wraps them (to take a level's off
 * again with the level) calls this before it does: a download that several levels share must not be one level's.
 *
 * Three's loaders use `fetch`, so it covers them, except textures loaded through an `<img>`
 * (`TextureLoader`; `pictureLoader` uses `fetch`).
 */
export interface RetryFetchOptions {
  /** Which GET requests to try again. Default: those to the page's own origin. */
  filter?: (url: string) => boolean;
  /** Waits before each further try, ms. Default 400, 1500 and 4000: four tries in all. */
  delays?: readonly number[];
  /** A try is given up after so long without an answer or a new byte, ms, however slowly it comes. Default 20 000; 0: never. */
  stall?: number;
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

/** A silence is counted in parts, not by the clock: a phone that slept through it has used up one of them. */
const PARTS = 4;

/**
 * Makes `fetch` try GET requests again when the connection or the server fails, and go on with a body that breaks off
 * in the middle, from the byte where it stopped. Cancelled requests stay cancelled. When all tries fail, the caller
 * gets the last answer or error, as without it. Returns a function that puts the old `fetch` back.
 */
export function retryFetch(options: RetryFetchOptions = {}): () => void {
  const g = globalThis as { fetch?: typeof fetch };
  const orig = g.fetch;
  if (!orig || typeof Response === 'undefined' || typeof ReadableStream === 'undefined') return () => {};
  const { filter = ownOrigin, delays = [400, 1500, 4000], stall = 20_000 } = options;
  const later = globalThis.setTimeout.bind(globalThis), cancel = globalThis.clearTimeout.bind(globalThis);

  /** Resolves after `ms`, or rejects with the signal's reason if that comes first. */
  const wait = (ms: number, signal: AbortSignal | null | undefined): Promise<void> =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      const stop = (): void => {
        cancel(timer);
        reject(signal!.reason);
      };
      const timer = later(() => {
        signal?.removeEventListener('abort', stop);
        resolve();
      }, ms);
      signal?.addEventListener('abort', stop, { once: true });
    });

  /** What `p` gives, unless it takes longer than `stall`: then `silent` is called and this rejects. */
  const heard = <T>(p: Promise<T>, silent: () => void, url: string): Promise<T> => {
    if (!(stall > 0)) return p;
    return new Promise((resolve, reject) => {
      let left = PARTS;
      const part = (): void => {
        if (--left > 0) return void (timer = later(part, stall / PARTS));
        reject(new TypeError(`${url} sent nothing for ${stall / 1000} s`));
        silent();
      };
      let timer = later(part, stall / PARTS);
      // (Awaited, not `then`ed: a page may have a `then` of its own for the level that asked.)
      void (async () => {
        try {
          resolve(await p);
        } catch (error) {
          reject(error);
        } finally {
          cancel(timer);
        }
      })();
    });
  };

  const wrapped = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = typeof input === 'object' && 'url' in input ? input : null;
    const url = request ? request.url : String(input);
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
    if (method !== 'GET' || !filter(url)) return orig(input, init);
    // (`signal: null` takes a request's own away.)
    const signal = init?.signal === undefined ? request?.signal : init.signal;
    let tries = 0;
    /** The try under way: stopped by the caller's signal, or by a silence. */
    let current = new AbortController();
    const passOn = (): void => current.abort(signal!.reason);
    signal?.addEventListener('abort', passOn, { once: true });
    const over = (): void => signal?.removeEventListener('abort', passOn);
    const silent = (): void => current.abort();

    const open = async (): Promise<Response> => {
      for (;;) {
        const last = tries >= delays.length;
        current = new AbortController();
        if (signal?.aborted) passOn();
        try {
          const res = await heard(orig(input, { ...init, signal: current.signal }), silent, url);
          if (last || !PASSING.has(res.status)) return res;
          void res.body?.cancel().catch(() => {});
        } catch (error) {
          if (last || signal?.aborted) throw error;
        }
        await wait(delays[tries++], signal);
      }
    };

    let first: Response;
    try {
      first = await open();
    } catch (error) {
      over();
      throw error;
    }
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
            part = await heard(reader.read(), silent, url);
          } catch (error) {
            try {
              if (signal?.aborted || tries >= delays.length) throw error;
              await wait(delays[tries++], signal);
              const next = await open();
              // Another file under the same address (a new release) can't go on from the middle of the old one.
              if (!next.ok || !next.body || next.headers.get('ETag') !== tag) throw error;
              reader = next.body.getReader();
            } catch (failed) {
              over();
              throw failed;
            }
            skip = given;
            continue;
          }
          if (part.done) {
            over();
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
      cancel: (reason) => {
        over();
        return reader.cancel(reason);
      },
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
