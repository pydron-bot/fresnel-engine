/**
 * Fresnel Engine — one frame's overrides on a persistent frame object (`GamePipeline.render(dt, sun, extra)`).
 *
 * `apply` writes `extra` onto the frame and remembers what each key held; `restore` puts it back, so an override
 * passed for one frame (e.g. `underwater`, `fireIntensity`) does not stick to every later frame. No allocation per
 * frame after the first few: the saved keys and values live in reused arrays.
 */
export class FrameOverrides<F extends object> {
  private readonly keys: (keyof F)[] = [];
  private readonly values: unknown[] = [];

  /** Write `extra` onto `frame`, remembering the previous values. Call {@link restore} before the next apply. */
  apply(frame: F, extra: Partial<F> | undefined): void {
    if (!extra) return;
    for (const k in extra) {
      const key = k as keyof F;
      this.keys.push(key);
      this.values.push(frame[key]);
      frame[key] = extra[key] as F[keyof F];
    }
  }

  /** Put back what the last {@link apply} replaced (in reverse, so a key given twice ends at its original value). */
  restore(frame: F): void {
    for (let i = this.keys.length - 1; i >= 0; i--) frame[this.keys[i]] = this.values[i] as F[keyof F];
    this.keys.length = 0;
    this.values.length = 0;
  }
}
