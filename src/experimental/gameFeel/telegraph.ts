export type TelegraphPhase = 'ready' | 'warning' | 'strike' | 'recover';

const AFTER: Record<TelegraphPhase, TelegraphPhase> = { ready: 'ready', warning: 'strike', strike: 'recover', recover: 'ready' };

export interface TelegraphOptions {
  /** How long the player is warned, seconds. Default 0.5; people need about 0.25 to see it and more to act. */
  warning?: number;
  /** How long the blow can hit, seconds. Default 0.12. */
  strike?: number;
  /** How long the attacker is open afterwards, seconds. Default 0.5. */
  recover?: number;
  /** At each change of phase, in order, also when a long frame passes several: the place for the sound and the pose. */
  onPhase?: (phase: TelegraphPhase) => void;
}

/**
 * An attack that is announced: wind up, strike, recover. Nothing hits before the warning is over.
 *
 * ```ts
 * if (near && attack.phase === 'ready') attack.start();
 * attack.update(dt);
 * arm.lift = attack.lift; eyes.glow = attack.lift;
 * if (attack.phase === 'strike' && touches(player)) hurt(player);
 * ```
 */
export class Telegraph {
  phase: TelegraphPhase = 'ready';
  private readonly length: Record<TelegraphPhase, number>;
  private readonly onPhase?: (phase: TelegraphPhase) => void;
  private t = 0;

  constructor({ warning = 0.5, strike = 0.12, recover = 0.5, onPhase }: TelegraphOptions = {}) {
    this.length = { ready: Infinity, warning, strike, recover };
    this.onPhase = onPhase;
  }

  /** How far through the phase, 0 to 1. */
  get progress(): number {
    return this.phase === 'ready' ? 0 : Math.min(1, this.t / this.length[this.phase]);
  }

  /** How far the arm is drawn back, 0 to 1: quickly at first, so that it is seen at once, then held until the strike. */
  get lift(): number {
    return this.phase === 'warning' ? 1 - (1 - this.progress) ** 3 : 0;
  }

  /** Begin the warning. False while an attack is still on. */
  start(): boolean {
    if (this.phase !== 'ready') return false;
    this.go('warning');
    return true;
  }

  /** Broken off, as when the attacker is hit during the warning. */
  cancel(): void {
    if (this.phase !== 'ready') this.go('ready');
  }

  update(dt: number): void {
    this.t += dt;
    while (this.t >= this.length[this.phase]) {
      const over = this.t - this.length[this.phase], next = AFTER[this.phase];
      this.go(next);
      this.t = over;
      // A strike is never skipped: after a long frame it is there for one update, or the blow would miss without a reason.
      if (next === 'strike') return;
    }
  }

  private go(phase: TelegraphPhase): void {
    this.phase = phase;
    this.t = 0;
    this.onPhase?.(phase);
  }
}
