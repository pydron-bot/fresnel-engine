/**
 * Opt-in, strictly LOCAL presentation Game Feel helpers for TETHER (Job 348).
 * OFF by default. Enable all fitting tricks with `?feel=1`, or individual ones with:
 * `?feelHitPause=1`, `?feelReadable=1`, `?feelGauges=1` (or `?feel=hitpause,gauges`).
 *
 * Rules, scores, simulation steps, and network traffic NEVER read from this module,
 * so what one player switches on cannot change what another sees.
 */
import { HitPause } from '../../../../src/experimental/gameFeel/hitPause.ts';
import { contrastRatio, gaugeLights } from '../../../../src/experimental/gameFeel/readable.ts';

export interface TetherFeelFlags {
  readonly any: boolean;
  readonly hitPause: boolean;
  readonly readable: boolean;
  readonly gauges: boolean;
}

const OFF: TetherFeelFlags = { any: false, hitPause: false, readable: false, gauges: false };

export function parseTetherFeel(params: URLSearchParams): TetherFeelFlags {
  const raw = (params.get('feel') ?? '').toLowerCase();
  const all = raw === '1' || raw === 'all' || raw === 'true';
  const list = raw && !all ? new Set(raw.split(',').map((s) => s.trim())) : null;
  const on = (key: string, param: string): boolean => all || !!list?.has(key) || params.get(param) === '1';
  const hitPause = on('hitpause', 'feelHitPause');
  const readable = on('readable', 'feelReadable');
  const gauges = on('gauges', 'feelGauges');
  return hitPause || readable || gauges ? { any: true, hitPause, readable, gauges } : OFF;
}

export class TetherFeel {
  readonly flags: TetherFeelFlags;
  readonly hitPause = new HitPause({ shortest: 0.03, longest: 0.06, apart: 0.14 });
  private contrastApplied = false;
  private strip: HTMLElement | null = null;
  private hpDots: HTMLElement[] = [];
  private shDots: HTMLElement[] = [];
  lastContrast: number | null = null;

  constructor(flags: TetherFeelFlags) {
    this.flags = flags;
    this.hitPause.enabled = flags.hitPause;
  }

  /** Local presentation-only impact micro-hold for `CombatFeel` viewmodel recoil (never pauses sim/net). */
  impact(weight: number): void {
    if (this.flags.hitPause) this.hitPause.hit(weight);
  }
  takeViewDt(dt: number): number {
    if (!this.flags.hitPause) return dt;
    return this.hitPause.take(dt);
  }

  /** Local-only contrast check & crisp backing ring + segmented health/shield indicator lights. */
  updateHud(root: HTMLElement, hpFrac: number, shieldFrac: number, alive: boolean): void {
    if (!this.flags.any) return;
    if (this.flags.readable && !this.contrastApplied) {
      this.contrastApplied = true;
      const ratio = contrastRatio(0xeaf8ff, 0x0a141c);
      this.lastContrast = ratio;
      root.dataset.feelReadable = ratio >= 4.5 ? 'pass' : 'boost';
      const style = document.createElement('style');
      style.id = 'tether-feel-readable';
      style.textContent =
        '#hud .hud-val, #hud .ammo-val, #hud .hp-val { text-shadow: 0 1px 3px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.8); }' +
        '#crosshair { filter: drop-shadow(0 0 2px rgba(0,0,0,0.95)) drop-shadow(0 0 4px rgba(0,0,0,0.6)); }';
      document.head.append(style);
    }
    if (this.flags.gauges) {
      if (!this.strip) {
        const wrap = document.createElement('div');
        wrap.id = 'tether-feel-gauges';
        wrap.setAttribute('aria-hidden', 'true');
        wrap.style.cssText =
          'position:fixed;left:50%;bottom:58px;transform:translateX(-50%);display:flex;gap:14px;' +
          'padding:4px 9px;border-radius:8px;background:rgba(8,18,28,0.68);pointer-events:none;z-index:12;';
        const makeRow = (label: string, color: string, arr: HTMLElement[]) => {
          const row = document.createElement('div');
          row.style.cssText = 'display:flex;align-items:center;gap:4px;font:700 9px/1 ui-monospace,monospace;color:#dceef8;';
          const tag = document.createElement('span');
          tag.textContent = label;
          row.append(tag);
          for (let i = 0; i < 5; i++) {
            const d = document.createElement('i');
            d.style.cssText = `width:10px;height:6px;border-radius:2px;display:inline-block;background:${color};`;
            row.append(d);
            arr.push(d);
          }
          return row;
        };
        wrap.append(makeRow('HP', '#62f0a8', this.hpDots));
        wrap.append(makeRow('SH', '#5fd6ff', this.shDots));
        root.append(wrap);
        this.strip = wrap;
      }
      this.strip.style.opacity = alive ? '1' : '0.25';
      const hg = gaugeLights(hpFrac, 5);
      for (let i = 0; i < 5; i++) {
        this.hpDots[i].style.opacity = (0.14 + 0.86 * hg.lights[i]).toFixed(2);
        this.hpDots[i].style.background = hg.low ? '#ff5242' : '#62f0a8';
      }
      const sg = gaugeLights(shieldFrac, 5);
      for (let i = 0; i < 5; i++) {
        this.shDots[i].style.opacity = (0.14 + 0.86 * sg.lights[i]).toFixed(2);
        this.shDots[i].style.background = sg.low ? '#ffb84d' : '#5fd6ff';
      }
    }
  }

  get state() {
    return {
      flags: this.flags,
      contrastRatio: this.lastContrast,
      hitPauseHolding: this.hitPause.holding,
    };
  }
}
