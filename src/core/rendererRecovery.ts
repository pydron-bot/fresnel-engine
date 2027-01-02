/**
 * When the GPU goes (`src/core/rendererRecovery.ts`): the WebGPU device lost, the WebGL 2 context lost, or a frame
 * that throws (`GamePipeline`'s `onLost`). iOS Safari takes the GPU from a page under memory pressure, most often
 * while it is in the background, and a phone's driver can reset mid-game. Everything drawn after it fails, so a game
 * has to stop, keep the player's progress, and start its renderer again.
 *
 * {@link RendererRecovery} is that decision, for a game that reloads its page and for one that builds a new renderer
 * in place:
 *  - it recovers by itself once. A second loss soon after isn't retried, or a phone that can't hold the scene would
 *    reload for ever: the player is told what happened and picks what to do ({@link showRendererLost});
 *  - a page that loses its GPU while hidden waits until it is shown again. Rebuilding in the background asks for the
 *    memory the system has just taken back, and gets the whole tab dropped;
 *  - progress is kept first, before anything that can fail.
 */

import { onTap } from '../ui/tap';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Where the last recovery's time is kept: sessionStorage, or localStorage where that's blocked. */
export interface RecoveryStores {
  session: Store | null;
  local: Store | null;
}

/** Shared storage key written by {@link RendererRecovery} so `createGpuRenderer` knows a start follows a loss. */
export const LAST_RECOVERY_KEY = 'fresnel.gpuRecovered';
/** A loss this soon after a recovery isn't retried by itself, ms (starting again takes up to a minute on a phone). */
export const RECOVERY_WINDOW = 150_000;
/** Wait at most this long for the old GPU to be let go, ms. */
const RELEASE_WAIT = 1500;

/** The page's storage, each null where the browser refuses it. */
export function recoveryStores(): RecoveryStores {
  if (typeof window === 'undefined') return { session: null, local: null };
  const get = (k: 'sessionStorage' | 'localStorage'): Store | null => {
    try {
      return window[k];
    } catch {
      return null;
    }
  };
  return { session: get('sessionStorage'), local: get('localStorage') };
}

/** True when `RendererRecovery` recorded a loss recovery under `key` (or {@link LAST_RECOVERY_KEY}) inside `windowMs`. */
export function hasRecentRecovery(
  stores: RecoveryStores,
  key?: string,
  windowMs = RECOVERY_WINDOW,
  now = Date.now(),
): boolean {
  const keys = key && key !== LAST_RECOVERY_KEY ? [key, LAST_RECOVERY_KEY] : [LAST_RECOVERY_KEY];
  for (const k of keys) {
    const last = readTime(stores, k);
    if (last !== null && now - last >= 0 && now - last < windowMs) return true;
  }
  return false;
}

export interface GpuReleasable {
  /** `GamePipeline.release`: dispose, then the device destroyed / the context lost. */
  release(): Promise<void>;
}

/** Let go of a renderer's GPU, giving up the wait after 1.5 s. Never throws: whatever is left goes with the page. */
export async function releaseGpu(pipeline: GpuReleasable): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([pipeline.release(), new Promise<void>((r) => (timer = setTimeout(r, RELEASE_WAIT)))]);
  } catch {
    // Already gone.
  } finally {
    clearTimeout(timer);
  }
}

/** Stop drawing, let go of the GPU (or give up waiting), then go to the next page. */
export async function releaseThenGo(loop: { stop(): void }, pipeline: GpuReleasable, go: () => void): Promise<void> {
  loop.stop();
  // Out of the frame that asked: nothing of it touches the GPU after this.
  await new Promise<void>((r) => setTimeout(r, 0));
  await releaseGpu(pipeline);
  go();
}

export interface RendererRecoveryOptions {
  /** Storage key for the last recovery's time, one per game. */
  key: string;
  stores: RecoveryStores;
  /** Stop drawing and hold the game. */
  stop(): void;
  /**
   * Save the player's progress, and what is needed to pick play up again. Called at the loss, and once more just
   * before the restore when that had to wait for the page to be shown.
   */
  keep(now: number): void;
  /** Cover the picture while the renderer starts again. */
  cover(): void;
  /** Start again: reload the page, or build a new renderer. Rejecting gives up. */
  restore(): void | Promise<void>;
  /** Not recovering by itself: tell the player, with a way to go on ({@link RendererRecovery.retry}, a safer restart). */
  giveUp(why: string): void;
  /** Default {@link RECOVERY_WINDOW}. */
  window?: number;
  now?: () => number;
}

/** What {@link RendererRecovery.lost} did. */
export type RecoveryOutcome = 'recovering' | 'waiting' | 'gave-up' | 'already';

export class RendererRecovery {
  private busy = false;
  private stopped = false;

  constructor(private readonly o: RendererRecoveryOptions) {}

  /** From the loss until the renderer is back (or, after giving up, until {@link retry}). */
  get active(): boolean {
    return this.busy;
  }

  /** Waiting for the player to choose. */
  get gaveUp(): boolean {
    return this.stopped;
  }

  /** The GPU is gone. Safe to call again for the same loss; never throws. */
  lost(why: string): RecoveryOutcome {
    if (this.busy) return 'already';
    this.busy = true;
    attempt(() => this.o.stop());
    const now = this.now();
    const last = readTime(this.o.stores, this.o.key);
    if (last !== null && now - last >= 0 && now - last < (this.o.window ?? RECOVERY_WINDOW)) {
      this.quit(why);
      return 'gave-up';
    }
    return this.start(now);
  }

  /** The player asked to try again after it gave up. */
  retry(): RecoveryOutcome {
    this.busy = true;
    this.stopped = false;
    return this.start(this.now());
  }

  private quit(why: string): void {
    this.stopped = true;
    this.o.giveUp(why);
  }

  private now(): number {
    return this.o.now?.() ?? Date.now();
  }

  private start(now: number): RecoveryOutcome {
    attempt(() => this.o.keep(now));
    attempt(() => this.o.cover());
    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
      this.restore(now);
      return 'recovering';
    }
    const shown = () => {
      if (document.visibilityState === 'hidden') return;
      document.removeEventListener('visibilitychange', shown);
      const at = this.now();
      attempt(() => this.o.keep(at));
      this.restore(at);
    };
    document.addEventListener('visibilitychange', shown);
    return 'waiting';
  }

  private restore(now: number): void {
    writeTime(this.o.stores, this.o.key, now);
    if (this.o.key !== LAST_RECOVERY_KEY) writeTime(this.o.stores, LAST_RECOVERY_KEY, now);
    void (async () => {
      try {
        await this.o.restore();
        this.busy = false;
      } catch (e) {
        console.error(e);
        this.quit(String((e as Error)?.message ?? e));
      }
    })();
  }
}

/** One step of a recovery: a failure in it must not stop the ones after. */
function attempt(fn: () => void): void {
  try {
    fn();
  } catch (e) {
    console.error(e);
  }
}

function readTime(stores: RecoveryStores, key: string): number | null {
  for (const s of [stores.session, stores.local]) {
    try {
      const v = s?.getItem(key);
      if (v != null && Number.isFinite(Number(v))) return Number(v);
    } catch {
      /* blocked */
    }
  }
  return null;
}

function writeTime(stores: RecoveryStores, key: string, v: number): void {
  for (const s of [stores.session, stores.local]) {
    try {
      if (!s) continue;
      s.setItem(key, String(v));
      return;
    } catch {
      /* blocked or full: the next */
    }
  }
}

/** What a browser is told whose WebGL 2 can't draw into float pictures. Loading again changes nothing. */
export const NO_FLOAT_RT_MESSAGE =
  'This browser’s WebGL 2 graphics cannot draw to floating-point textures, so this page cannot render here.';

export interface RendererLostCard {
  title: string;
  text: string;
  /** The technical reason, in small print (its first line). */
  why: string;
  /** The first is the one to press; each closes the card. */
  actions: readonly { label: string; run: () => void }[];
  /** Element id (default `renderer-lost`): one card at a time. */
  id?: string;
  accent?: string;
}

/** A card over the game saying what happened, with a way on. Showing it again while it's up does nothing. */
export function showRendererLost(doc: Document, card: RendererLostCard): void {
  const id = card.id ?? 'renderer-lost';
  if (doc.getElementById(id)) return;
  const el = doc.createElement('div');
  el.id = id;
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-label', card.title);
  el.style.cssText =
    'position:fixed;inset:0;z-index:1002;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;' +
    'background:rgba(8,12,18,.97);color:#e8eef2;font:600 15px/1.45 system-ui,-apple-system,sans-serif;text-align:center;pointer-events:auto;' +
    'padding:max(20px,env(safe-area-inset-top)) max(24px,env(safe-area-inset-right)) max(20px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left))';
  const title = doc.createElement('b');
  title.textContent = card.title;
  title.style.cssText = 'font-size:26px;line-height:1.1;font-style:italic;font-weight:900';
  const text = doc.createElement('div');
  text.textContent = card.text;
  text.style.maxWidth = '44ch';
  const detail = doc.createElement('small');
  detail.textContent = card.why.split('\n')[0].slice(0, 160);
  detail.style.opacity = '0.6';
  const row = doc.createElement('div');
  row.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:center;gap:10px';
  card.actions.forEach((a, i) => {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.textContent = a.label;
    btn.style.cssText =
      'font:800 16px system-ui,sans-serif;min-height:48px;padding:12px 24px;border-radius:10px;cursor:pointer;' +
      (i === 0 ? `border:0;background:${card.accent ?? '#f6c343'};color:#111` : 'border:1px solid #8aa0b4;background:transparent;color:#e8eef2');
    // The player may still hold the stick the picture stopped under.
    onTap(btn, () => {
      el.remove();
      a.run();
    });
    row.appendChild(btn);
  });
  el.append(title, text, detail, row);
  doc.body.appendChild(el);
  (row.firstElementChild as HTMLElement | null)?.focus?.({ preventScroll: true });
}
