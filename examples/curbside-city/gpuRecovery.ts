/**
 * When the GPU goes (6.14.1): the WebGPU device lost (iOS Safari under memory pressure: a user's iPhone after crossing
 * City → Low Key → City lost it, and every frame after threw `createCommandEncoder`), the WebGL 2 context lost, or a
 * frame that throws. The game stops drawing (`GamePipeline.render` draws nothing once it has failed), and recovers
 * once: the same map reloaded behind the mist and the loading screen with play picked up where it was (the crossing's
 * hand-off, `Crossing.snapshot`: the car, health, stars, hour, weather and the spot). A second loss soon after isn't
 * retried in a loop: the page says what happened and offers a reload.
 *
 * Also here: letting go of the GPU before the page navigates, so the next page doesn't start while this one's device
 * still holds its memory (`releaseThenGo`; a crossing or a map switch did, until 6.16.1 moved them into the page).
 */
import { storeHandoff, type Handoff, type HandoffStores } from './crossing';

/** Where the last recovery's time is kept (sessionStorage): a loss again within RETRY_WINDOW of it gives up. */
export const RECOVERY_KEY = 'curbside.gpuRecovered';
/** A second loss this soon after a recovery isn't retried, ms (the reload itself takes up to a minute on a phone). */
export const RETRY_WINDOW = 150_000;
/** Wait at most this long for the GPU to be let go before navigating anyway, ms. */
const RELEASE_WAIT = 1500;

export interface GpuReleasable {
  /** `GamePipeline.release`: dispose, then the device destroyed / the context lost. */
  release(): Promise<void>;
}

/** Stop drawing, let go of the GPU (or give up waiting), then go to `url`. */
export async function releaseThenGo(loop: { stop(): void }, pipeline: GpuReleasable, go: () => void): Promise<void> {
  loop.stop();
  // Out of the frame that asked (a crossing's `leave` runs mid-frame): nothing of it touches the GPU after this.
  await new Promise<void>((r) => setTimeout(r, 0));
  try {
    await Promise.race([pipeline.release(), new Promise<void>((r) => setTimeout(r, RELEASE_WAIT))]);
  } catch {
    // Whatever's left goes with the page.
  }
  go();
}

export interface RecoveryDeps {
  loop: { stop(): void };
  pipeline: GpuReleasable;
  /** Play as it is now, to pick up after the reload (null: boot the map as usual). */
  snapshot(): Handoff | null;
  stores: HandoffStores;
  /** Save what the save keeps (cash, progress). */
  save(): void;
  /** Cover the screen while the page reloads (the loading screen). */
  cover(): void;
  /** Reload the page (`location.reload`). */
  reload(): void;
  /** Gave up: say so, with a way to reload by hand. */
  giveUp(why: string): void;
  now?: number;
}

/** What {@link recoverFromGpuLoss} did. */
export type RecoveryOutcome = 'reloading' | 'gave-up' | 'already';

let recovering = false;

/** For tests. */
export function resetRecoveryForTests(): void {
  recovering = false;
}

/**
 * Once per page: stop the loop and reload into the same map with play kept, unless a recovery happened within
 * RETRY_WINDOW (then give up, once). Never throws.
 */
export function recoverFromGpuLoss(why: string, d: RecoveryDeps): RecoveryOutcome {
  if (recovering) return 'already';
  recovering = true;
  try {
    d.loop.stop();
  } catch {
    /* already stopped */
  }
  const now = d.now ?? Date.now();
  const last = readNumber(d.stores, RECOVERY_KEY);
  if (last !== null && now - last >= 0 && now - last < RETRY_WINDOW) {
    d.giveUp(why);
    return 'gave-up';
  }
  writeNumber(d.stores, RECOVERY_KEY, now);
  try {
    d.save();
  } catch (e) {
    console.error(e);
  }
  let h: Handoff | null = null;
  try {
    h = d.snapshot();
  } catch (e) {
    console.error(e);
  }
  if (h) storeHandoff({ ...h, at: now }, d.stores);
  try {
    d.cover();
  } catch {
    /* the reload covers it anyway */
  }
  void releaseThenGo({ stop() {} }, d.pipeline, () => d.reload());
  return 'reloading';
}

function readNumber(stores: HandoffStores, key: string): number | null {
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

function writeNumber(stores: HandoffStores, key: string, v: number): void {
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

/** Gave up: one card over the game saying what happened, with a reload (never one per frame). */
export function showGpuLost(doc: Document, why: string, reload: () => void): void {
  if (doc.getElementById('curbside-gpu-lost')) return;
  const el = doc.createElement('div');
  el.id = 'curbside-gpu-lost';
  el.style.cssText =
    'position:fixed;inset:0;z-index:1002;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;' +
    'background:rgba(8,12,18,.88);color:#e8eef2;font:600 15px system-ui,-apple-system,sans-serif;text-align:center;padding:24px';
  const title = doc.createElement('b');
  title.textContent = 'THE GRAPHICS STOPPED';
  title.style.cssText = 'font-size:26px;font-style:italic;font-weight:900';
  const text = doc.createElement('div');
  text.textContent = 'The browser took the GPU away (usually low memory). Your cash and progress are saved.';
  const detail = doc.createElement('small');
  detail.textContent = why.split('\n')[0].slice(0, 160);
  detail.style.opacity = '0.6';
  const btn = doc.createElement('button');
  btn.textContent = 'RELOAD';
  btn.style.cssText = 'font:800 16px system-ui,sans-serif;padding:12px 28px;border-radius:10px;border:0;background:#f6c343;color:#111';
  btn.addEventListener('click', () => reload());
  el.append(title, text, detail, btn);
  doc.body.appendChild(el);
}
