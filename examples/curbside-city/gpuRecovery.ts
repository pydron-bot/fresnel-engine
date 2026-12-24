/**
 * When the GPU goes (6.14.1): the WebGPU device lost (iOS Safari under memory pressure: a user's iPhone after crossing
 * City → Low Key → City lost it, and every frame after threw `createCommandEncoder`), the WebGL 2 context lost, or a
 * frame that throws. The game stops drawing (`GamePipeline.render` draws nothing once it has failed), and recovers
 * once: the same map reloaded behind the mist and the loading screen with play picked up where it was (the crossing's
 * hand-off, `Crossing.snapshot`: the car, health, stars, hour, weather and the spot). A second loss soon after isn't
 * retried in a loop: the page says what happened and offers a restart. The decision itself is the engine's
 * (`src/core/rendererRecovery.ts`); here is what Curbside keeps and how it starts again.
 */
import { RECOVERY_WINDOW, RendererRecovery, releaseThenGo, showRendererLost, type GpuReleasable } from '../../src/index';
import { storeHandoff, type Handoff, type HandoffStores } from './crossing';

export { releaseThenGo, type GpuReleasable };

/** Where the last recovery's time is kept (sessionStorage): a loss again within RETRY_WINDOW of it gives up. */
export const RECOVERY_KEY = 'curbside.gpuRecovered';
/** A second loss this soon after a recovery isn't retried, ms (the reload itself takes up to a minute on a phone). */
export const RETRY_WINDOW = RECOVERY_WINDOW;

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
  /** Gave up: say so, with a way to restart by hand. */
  giveUp(why: string): void;
  now?: number;
}

/** What {@link recoverFromGpuLoss} did ('waiting': the page is hidden; it reloads when it is shown again). */
export type RecoveryOutcome = 'reloading' | 'waiting' | 'gave-up' | 'already';

let recovery: RendererRecovery | null = null;

/** For tests. */
export function resetRecoveryForTests(): void {
  recovery = null;
}

/** Save the game and leave play as it is for the next page ({@link RecoveryDeps.snapshot}). Never throws. */
export function keepPlay(d: Pick<RecoveryDeps, 'save' | 'snapshot' | 'stores'>, now: number): void {
  try {
    d.save();
  } catch (e) {
    console.error(e);
  }
  try {
    const h = d.snapshot();
    if (h) storeHandoff({ ...h, at: now }, d.stores);
  } catch (e) {
    console.error(e);
  }
}

/**
 * Once per page: stop the loop and reload into the same map with play kept, unless a recovery happened within
 * RETRY_WINDOW (then give up, once). Never throws.
 */
export function recoverFromGpuLoss(why: string, d: RecoveryDeps): RecoveryOutcome {
  recovery ??= new RendererRecovery({
    key: RECOVERY_KEY,
    stores: d.stores,
    now: d.now === undefined ? undefined : () => d.now!,
    stop: () => d.loop.stop(),
    keep: (now) => keepPlay(d, now),
    cover: () => d.cover(),
    // The page goes with it, so this never settles: the recovery stays active to the end of the page.
    restore: () => releaseThenGo({ stop() {} }, d.pipeline, () => d.reload()).then(() => new Promise<void>(() => {})),
    giveUp: (w) => d.giveUp(w),
  });
  const outcome = recovery.lost(why);
  return outcome === 'recovering' ? 'reloading' : outcome;
}

/**
 * Gave up: one card over the game saying what happened (never one per frame), with two ways on: the same again, or
 * the lightest settings (the phone tier on WebGL 2), which a device short of memory can hold.
 */
export function showGpuLost(doc: Document, why: string, again: () => void, lighter: () => void): void {
  showRendererLost(doc, {
    id: 'curbside-gpu-lost',
    title: 'THE GRAPHICS STOPPED',
    text: 'The browser took the GPU away, usually because memory ran low. Your cash and progress are saved, and you’ll be back where you were.',
    why,
    actions: [
      { label: 'START AGAIN', run: again },
      { label: 'USE LIGHTER GRAPHICS', run: lighter },
    ],
  });
}
