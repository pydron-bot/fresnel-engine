import type { Steps } from '../../core/steps';

/**
 * Work in a running game, a little in each frame: things broken there and then.
 *
 *   const work = new InFrames();
 *   void work.add(breakModel(mesh, { pieces: 30 })).then((broken) => …);
 *   work.frame(1); // each frame: about 1 ms, less when there is nothing to do
 */
export class InFrames {
  private readonly queue: { steps: Steps<unknown>; done: (v: unknown) => void; failed: (e: unknown) => void }[] = [];

  /** Works in progress or waiting. */
  get waiting(): number {
    return this.queue.length;
  }

  /** In turn, one after the other. */
  add<T>(steps: Steps<T>): Promise<T> {
    return new Promise<T>((done, failed) => void this.queue.push({ steps, done: done as (v: unknown) => void, failed }));
  }

  /** Works for about `ms`: begins no step after that, always does one. A step takes well under a millisecond on a computer. */
  frame(ms = 1, now: () => number = () => performance.now()): void {
    const until = now() + ms;
    while (this.queue.length) {
      const { steps, done, failed } = this.queue[0];
      try {
        const r = steps.next();
        if (r.done) {
          this.queue.shift();
          done(r.value);
        }
      } catch (e) {
        this.queue.shift();
        failed(e);
      }
      if (now() >= until) return;
    }
  }

  /** Forgets what isn't done: those promises never settle. */
  clear(): void {
    this.queue.length = 0;
  }
}
