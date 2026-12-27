/** What a thumb needs, always in reach: up and down, the places, the time of day, and how high one is. */
import { planetLatitude as latitude, planetLongitude as longitude, type PlanetJourney } from 'fresnel-engine/experimental';
import type { Stop } from './places';

export interface Hands {
  places: readonly Stop[];
  up: () => void;
  down: () => void;
  visit: (at: Stop) => void;
  /** The hour by the sun at the place under the camera. */
  hour: (local: number) => void;
}

const CSS = `
.pl-foot{position:fixed;z-index:6;left:max(12px,env(safe-area-inset-left));right:max(12px,env(safe-area-inset-right));bottom:calc(12px + env(safe-area-inset-bottom));display:grid;justify-items:center;gap:9px;pointer-events:none}
.pl-row{display:flex;gap:7px;max-width:100%;overflow-x:auto;scrollbar-width:none;pointer-events:auto;border-radius:999px}
.pl-row::-webkit-scrollbar{display:none}
.pl-row.more{-webkit-mask:linear-gradient(90deg,#000 calc(100% - 46px),transparent);mask:linear-gradient(90deg,#000 calc(100% - 46px),transparent)}
.pl-hint{color:#fff;font-size:13px;text-shadow:0 1px 8px rgba(0,0,0,.8),0 0 2px rgba(0,0,0,.6);opacity:0;transition:opacity .6s}
.pl-hint.on{opacity:.92}
.pl-foot button{min-height:42px;padding:0 15px;font-size:14px;flex:none}
.pl-foot .pl-go{background:#f3f6fb;color:#0b1220;border-color:transparent;min-width:104px}
.pl-day{pointer-events:auto;position:relative;width:min(430px,100%);height:34px;border-radius:999px;border:1px solid rgba(255,255,255,.22);cursor:ew-resize;touch-action:none;
background:linear-gradient(90deg,#070b1c 0,#0c1330 19%,#6b3f5e 24%,#e79b5c 27%,#8fbbe0 33%,#a9d2f0 50%,#8fbbe0 67%,#e79b5c 73%,#6b3f5e 76%,#0c1330 81%,#070b1c 100%);opacity:.92}
.pl-day i{position:absolute;top:50%;width:24px;height:24px;margin:-12px 0 0 -12px;border-radius:50%;background:#fff3cf;box-shadow:0 0 0 3px rgba(10,15,24,.45),0 0 16px 4px rgba(255,214,130,.75);pointer-events:none}
.pl-where{position:fixed;z-index:5;right:max(16px,env(safe-area-inset-right));top:calc(56px + env(safe-area-inset-top));text-align:right;color:#fff;pointer-events:none;font-variant-numeric:tabular-nums;text-shadow:0 1px 10px rgba(0,0,0,.6),0 0 2px rgba(0,0,0,.5)}
.pl-where b{display:block;font-size:34px;line-height:1.05;font-weight:650;letter-spacing:-.01em}
.pl-where span{font-size:12.5px;opacity:.92}
@media (max-width:720px){.pl-where{top:calc(78px + env(safe-area-inset-top))}.pl-where b{font-size:28px}}
@media (max-height:500px){.pl-foot{grid-template-columns:minmax(0,1fr) 210px;align-items:center;gap:8px 12px}.pl-hint{grid-column:1/-1}.pl-row{justify-self:start}.pl-foot button{min-height:38px;padding:0 12px;font-size:13px}.pl-day{width:100%;height:28px}.pl-where{top:44px}.pl-where b{font-size:26px}}
`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};

export function makeControls(on: Hands): { show: (j: PlanetJourney, hour: number, playing: boolean) => void } {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const foot = el('div', 'pl-foot ui'), row = el('div', 'pl-row'), go = el('button', 'pill pl-go', 'Take off');
  let low = true;
  go.onclick = () => (low ? on.up() : on.down());
  row.append(go);
  for (const p of on.places) {
    const b = el('button', 'pill', p.name);
    b.onclick = () => on.visit(p);
    row.append(b);
  }
  const day = el('div', 'pl-day'), knob = document.createElement('i');
  day.append(knob);
  day.setAttribute('role', 'slider');
  day.setAttribute('aria-label', 'Time of day here');
  day.setAttribute('aria-valuemin', '0');
  day.setAttribute('aria-valuemax', '24');
  day.tabIndex = 0;
  let held = false, shown = -1;
  const at = (e: PointerEvent): void => {
    const r = day.getBoundingClientRect();
    on.hour(Math.min(23.99, Math.max(0, ((e.clientX - r.left - 14) / (r.width - 28)) * 24)));
  };
  day.addEventListener('pointerdown', (e) => {
    held = true;
    day.setPointerCapture(e.pointerId);
    at(e);
  });
  day.addEventListener('pointermove', (e) => { if (held) at(e); });
  for (const t of ['pointerup', 'pointercancel'] as const) day.addEventListener(t, () => { held = false; });
  day.addEventListener('keydown', (e) => {
    const by = e.key === 'ArrowRight' ? 0.25 : e.key === 'ArrowLeft' ? -0.25 : 0;
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    on.hour((shown + by + 24) % 24);
  });
  const hint = el('div', 'pl-hint', matchMedia('(pointer: coarse)').matches ? 'Drag to turn · pinch to climb · tap a place to dive' : 'Drag to turn · scroll to climb · click a place to dive');
  foot.append(hint, row, day);
  // The row runs on past the edge of a phone: it fades out there as long as there is more of it.
  const more = (): void => { row.classList.toggle('more', row.scrollLeft + row.clientWidth < row.scrollWidth - 6); };
  row.addEventListener('scroll', more, { passive: true });
  addEventListener('resize', more);
  const where = el('div', 'pl-where ui'), high = document.createElement('b'), spot = document.createElement('span');
  where.append(high, spot);
  document.body.append(foot, where);
  more();

  let told = 0, hinted = false, a = '', b = '';
  return {
    show(j, hour) {
      if (Math.abs(hour - shown) > 0.004) {
        shown = hour;
        knob.style.left = `calc(14px + ${((hour / 24) * 100).toFixed(2)}% - ${((hour / 24) * 28).toFixed(1)}px)`;
      }
      const now = performance.now();
      if (now - told < 90) return;
      told = now;
      const h = j.height, tall = h < 1000 ? `${h < 10 ? h.toFixed(1) : Math.round(h)} m` : h < 10_000 ? `${(h / 1000).toFixed(1)} km` : `${Math.round(h / 1000).toLocaleString('en')} km`;
      const lat = latitude(j.place), lon = longitude(j.place), m = Math.floor(hour * 60);
      const text = `${Math.abs(lat).toFixed(1)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(1)}° ${lon < 0 ? 'W' : 'E'} · ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')} there`;
      if (tall !== a) high.textContent = a = tall;
      if (text !== b) spot.textContent = b = text;
      const was = low;
      low = j.climb < 0.12;
      if (was !== low) go.textContent = low ? 'Take off' : 'Land';
      const tell = j.climb > 0.55 && !j.diving;
      if (tell !== hinted) hint.classList.toggle('on', (hinted = tell));
      day.setAttribute('aria-valuenow', hour.toFixed(1));
    },
  };
}
