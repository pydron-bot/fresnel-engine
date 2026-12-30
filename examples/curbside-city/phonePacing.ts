import { MobileDetailBudget } from '../../src/experimental/mobileBudget';

// Lower the number of distant objects before reducing fill. Avoid resizing for one expensive frame.
const levels = [
  { resolution: 1, traffic: 100, props: 105 },
  { resolution: 1, traffic: 86, props: 76 },
  { resolution: 0.88, traffic: 82, props: 69 },
  { resolution: 0.76, traffic: 76, props: 62 },
] as const;

export class PhonePacing {
  readonly frameCap: number;
  private readonly automatic: boolean;
  private readonly monitor: MobileDetailBudget<(typeof levels)[number]>;
  private active = false;
  constructor(params: URLSearchParams, battery = false) {
    const mode = params.get('pace') ?? (battery && !params.has('bench') && !params.has('smoke') ? 'battery' : null);
    this.frameCap = mode === 'battery' ? 30 : 0;
    this.automatic =
      mode !== 'fixed' && params.get('weatherQuality') !== 'full' && !params.has('bench') && !params.has('smoke');
    this.monitor = new MobileDetailBudget(levels, {
      highMs: this.frameCap ? 39 : 23,
      lowMs: this.frameCap ? 35 : 18.5,
      pressureMs: 1150,
      recoveryMs: 5500,
      cooldownMs: 1800,
      // A phone that just can't hold the full picture tried it again every ten seconds, too slow for three of them.
      relapseMs: 20_000,
    });
  }
  update(phone: boolean, paused: boolean, frameMs: number) {
    if (!phone || !this.automatic) {
      if (this.active) this.monitor.reset();
      this.active = false;
      return 1;
    }
    this.active = true;
    if (paused) this.monitor.pause();
    else this.monitor.sample(frameMs);
    return this.monitor.current.resolution;
  }
  get resolution() {
    return this.monitor.current.resolution;
  }
  carry() {
    return this.monitor.snapshot();
  }
  carryOn(state: ReturnType<PhonePacing['carry']>) {
    this.monitor.restore(state);
  }
  get range() {
    return this.monitor.current.traffic;
  }
  get props() {
    return this.monitor.current.props;
  }
  get stats() {
    return { ...this.monitor.stats, ...this.monitor.current, frameCap: this.frameCap, active: this.active };
  }
}
