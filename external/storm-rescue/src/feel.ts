/**
 * Opt-in Game Feel helpers for Storm Rescue (Job 348).
 * Strictly OFF by default. Enable all with `?feel=1`, or individual tricks with:
 * `?feelKept=1`, `?feelHitPause=1`, `?feelTelegraph=1`, `?feelLost=1`,
 * `?feelLessons=1`, `?feelReadable=1`, `?feelGauges=1` (or `?feel=hitpause,gauges`).
 *
 * Only presentation and input buffering are touched; story timers, sea physics,
 * and saves remain unchanged.
 */
import { gameFeel } from 'fresnel-engine/experimental';

export interface StormFeelFlags {
  readonly any: boolean;
  readonly kept: boolean;
  readonly hitPause: boolean;
  readonly telegraph: boolean;
  readonly lost: boolean;
  readonly lessons: boolean;
  readonly readable: boolean;
  readonly gauges: boolean;
}

const OFF: StormFeelFlags = {
  any: false,
  kept: false,
  hitPause: false,
  telegraph: false,
  lost: false,
  lessons: false,
  readable: false,
  gauges: false,
};

export function parseStormFeel(query: URLSearchParams): StormFeelFlags {
  const raw = (query.get('feel') ?? '').toLowerCase();
  const all = raw === '1' || raw === 'all' || raw === 'true';
  const list = raw && !all ? new Set(raw.split(',').map((s) => s.trim())) : null;
  const on = (key: string, param: string): boolean => all || !!list?.has(key) || query.get(param) === '1';
  const flags: Omit<StormFeelFlags, 'any'> = {
    kept: on('kept', 'feelKept'),
    hitPause: on('hitpause', 'feelHitPause'),
    telegraph: on('telegraph', 'feelTelegraph'),
    lost: on('lost', 'feelLost'),
    lessons: on('lessons', 'feelLessons'),
    readable: on('readable', 'feelReadable'),
    gauges: on('gauges', 'feelGauges'),
  };
  const any = flags.kept || flags.hitPause || flags.telegraph || flags.lost || flags.lessons || flags.readable || flags.gauges;
  return any ? { any, ...flags } : OFF;
}

export class StormFeel {
  readonly flags: StormFeelFlags;
  readonly keptPower = new gameFeel.KeptPress({ keep: 0.18 });
  readonly keptSkip = new gameFeel.KeptPress({ keep: 0.18 });
  readonly hitPause = new gameFeel.HitPause({ shortest: 0.03, longest: 0.07, apart: 0.16 });
  readonly rogueTelegraph = new gameFeel.Telegraph({ warning: 0.85, strike: 0.25, recover: 0.65 });
  readonly lost = new gameFeel.LostHelp({ after: 18, grow: 12, closer: 4 });
  readonly lessons = new gameFeel.FirstLessons([
    { id: 'steer', after: 6 },
    { id: 'boost', after: 10 },
    { id: 'search', after: 14 },
  ]);
  private static readonly LESSON_TEXT: Record<string, string> = {
    steer: 'W/S or stick: ahead & astern. A/D to steer.',
    boost: 'Shift / Space: full power into big waves.',
    search: 'Sweep the searchlight to find survivors.',
  };
  private gaugeEl: HTMLElement | null = null;
  private dots: HTMLElement[] = [];
  private lastTargetKey = '';
  private lastContrast: number | null = null;
  private hullBar: HTMLElement | null = null;
  private lessonTimer = 0;

  constructor(flags: StormFeelFlags) {
    this.flags = flags;
    this.hitPause.enabled = flags.hitPause;
  }

  /** Buffer early boost/skip presses only when `?feelKept=1` or `?feel=1`. */
  bufferPower(pressed: boolean): void {
    if (this.flags.kept && pressed) this.keptPower.press();
  }
  consumePower(dt: number, allowed: boolean): boolean {
    if (!this.flags.kept) return false;
    return this.keptPower.update(dt, allowed);
  }
  bufferSkip(pressed: boolean): void {
    if (this.flags.kept && pressed) this.keptSkip.press();
  }
  consumeSkip(dt: number, allowed: boolean): boolean {
    if (!this.flags.kept) return false;
    return this.keptSkip.update(dt, allowed);
  }

  /** Presentation-only impact micro-hold on heavy hull hits or rogue slams (never pauses sim). */
  impact(weight: number): void {
    if (this.flags.hitPause) this.hitPause.hit(weight);
  }
  takePresentationDt(dt: number): number {
    if (!this.flags.hitPause) return dt;
    return this.hitPause.take(dt);
  }

  /** Start/step rogue wave telegraph animation. */
  rogueWarn(): void {
    if (this.flags.telegraph) this.rogueTelegraph.start();
  }
  stepTelegraph(dt: number): number {
    if (!this.flags.telegraph) return 0;
    this.rogueTelegraph.update(dt);
    return this.rogueTelegraph.lift;
  }

  /** Optional gradual lost-player beacon pulse when stalling away from target. */
  stepLost(dt: number, targetKey: string, distanceM: number): number {
    if (!this.flags.lost) return 0;
    if (targetKey !== this.lastTargetKey) {
      this.lastTargetKey = targetKey;
      this.lost.reset();
    }
    return this.lost.update(dt, distanceM);
  }

  /** Optional one-time onboarding cues via `FirstLessons`. */
  stepLessons(dt: number, playing: boolean, hasMoved: boolean, hasBoosted: boolean, notify: (text: string) => void): void {
    if (!this.flags.lessons || !playing) return;
    if (hasMoved) this.lessons.did('steer');
    if (hasBoosted) this.lessons.did('boost');
    this.lessonTimer += dt;
    const due = this.lessons.update(dt);
    if (due && this.lessonTimer >= 2.2) {
      this.lessonTimer = 0;
      const text = StormFeel.LESSON_TEXT[due];
      if (text) notify(text);
      this.lessons.did(due);
    }
  }

  /** Optional HUD contrast check & high-contrast backing (`contrastRatio`) + segmented hull lights (`gaugeLights`). */
  updateHud(hull: number, lostStrength: number, telegraphLift: number): void {
    if (!this.flags.any) return;
    if (this.flags.readable && this.lastContrast === null) {
      // Storm Rescue HUD parchment text (#f4efe2) over dark translucent pill (#081822)
      const ratio = gameFeel.contrastRatio(0xf4efe2, 0x081822);
      this.lastContrast = ratio;
      document.body.dataset.feelReadable = ratio >= 4.5 ? 'pass' : 'boost';
      const obj = document.getElementById('objective');
      const warn = document.getElementById('warn');
      if (obj) obj.style.textShadow = '0 1px 4px rgba(0,0,0,0.92)';
      if (warn) warn.style.textShadow = '0 1px 4px rgba(0,0,0,0.95)';
      const marker = document.getElementById('marker');
      if (marker) marker.style.filter = 'drop-shadow(0 0 6px rgba(255,214,102,0.9))';
    }
    if (this.flags.lost) {
      const marker = document.getElementById('marker');
      if (marker) {
        marker.style.transform += lostStrength > 0.05 ? ` scale(${(1 + lostStrength * 0.35).toFixed(3)})` : '';
        marker.style.boxShadow = lostStrength > 0.05 ? `0 0 ${(lostStrength * 22).toFixed(1)}px rgba(255,204,77,${(lostStrength * 0.95).toFixed(2)})` : '';
      }
    }
    if (this.flags.telegraph) {
      const warn = document.getElementById('warn');
      if (warn && telegraphLift > 0) {
        warn.style.outline = `2px solid rgba(255,107,53,${(0.35 + 0.65 * telegraphLift).toFixed(2)})`;
      } else if (warn) {
        warn.style.outline = '';
      }
    }
    if (this.flags.gauges) {
      if (!this.gaugeEl) {
        this.hullBar = document.getElementById('hull-row');
        if (this.hullBar) {
          const wrap = document.createElement('span');
          wrap.id = 'feel-hull-lights';
          wrap.setAttribute('aria-hidden', 'true');
          wrap.style.cssText = 'display:inline-flex;gap:3px;margin-left:6px;vertical-align:middle;';
          this.dots = [];
          for (let i = 0; i < 5; i++) {
            const d = document.createElement('i');
            d.style.cssText = 'width:8px;height:8px;border-radius:50%;display:inline-block;background:#f4efe2;transition:opacity 0.08s;';
            wrap.append(d);
            this.dots.push(d);
          }
          this.hullBar.append(wrap);
          this.gaugeEl = wrap;
        }
      }
      if (this.gaugeEl) {
        const g = gameFeel.gaugeLights(hull, this.dots.length);
        for (let i = 0; i < this.dots.length; i++) {
          this.dots[i].style.opacity = (0.14 + 0.86 * g.lights[i]).toFixed(2);
          this.dots[i].style.background = g.low ? '#ff5a3c' : '#8ef0c0';
        }
      }
    }
  }

  get state() {
    return {
      flags: this.flags,
      contrastRatio: this.lastContrast,
      hitPauseHolding: this.hitPause.holding,
      telegraphPhase: this.rogueTelegraph.phase,
      lostStrength: this.lost.strength,
    };
  }
}
