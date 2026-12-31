import { ENGINE_VERSION } from '../../../src/version';
import { levels, offSwitch, runQuery, type Report, type Reading } from './data';

export function localReport(): Report {
  return {
    device: 'This browser · ' + navigator.userAgent,
    date: new Date().toISOString(),
    version: ENGINE_VERSION,
    size: '640 × 360 CSS px',
    rows: {},
  };
}

/** Only one same-origin frame exists at a time. Removing it releases its device even on a timed-out pass. */
async function measure(url: URL, signal: AbortSignal): Promise<Reading> {
  const frame = document.createElement('iframe');
  frame.title = 'Local quality measurement';
  frame.inert = true;
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText =
    'position:fixed;top:0;left:0;width:640px;height:360px;opacity:0.001;pointer-events:none;border:0;z-index:-1';
  frame.src = url.href;
  const begin = performance.now();
  let hidden = document.hidden;
  const flag = () => {
    hidden ||= document.hidden;
  };
  document.addEventListener('visibilitychange', flag);
  try {
    document.body.append(frame);
    return await new Promise<Reading>((resolve) => {
      const close = (result: Reading) => {
        clearInterval(timer);
        signal.removeEventListener('abort', stop);
        if (hidden && !result.notes?.some((n) => n.includes('hidden')))
          result.notes = [...(result.notes ?? []), 'Tab hidden'];
        resolve(result);
      };
      const stop = () => close({ error: 'Stopped' });
      signal.addEventListener('abort', stop, { once: true });
      const timer = window.setInterval(() => {
        try {
          const win = frame.contentWindow as (Window & { __qualityResult?: Reading }) | null;
          if (win?.__qualityResult) close(structuredClone(win.__qualityResult));
          else if (performance.now() - begin > 60000) close({ error: 'Level timed out' });
        } catch {
          close({ error: 'Level unavailable' });
        }
      }, 100);
    });
  } finally {
    frame.remove();
    document.removeEventListener('visibilitychange', flag);
  }
}
async function series(slug: string, report: Report, signal: AbortSignal, show: (status: string) => void) {
  const url = new URL(
    (location.pathname.endsWith('/features/index.html') || location.pathname.endsWith('/features/')
      ? './'
      : '../') +
      slug +
      '/index.html',
    location.href,
  );
  for (const tier of levels) {
    const pair = (report.rows[tier] = {} as NonNullable<Report['rows'][typeof tier]>);
    for (const off of offSwitch[slug] ? [false, true] : [false]) {
      if (signal.aborted) return;
      url.search = runQuery(slug, tier, off, 'test').toString();
      show('Warming up and testing ' + tier + (off ? ' · off' : ' · on') + '…');
      pair[off ? 'off' : 'on'] = await measure(url, signal).catch(() => ({ error: 'Level unavailable' }));
      if (signal.aborted) return;
    }
  }
}

// Prevent the original lab from competing for GPU time with its test frame.
// Only defer this page's next frame. The iframe has its own clock.
export async function runLocal(...args: Parameters<typeof series>) {
  const request = window.requestAnimationFrame,
    cancel = window.cancelAnimationFrame;
  const paused = new Map<number, FrameRequestCallback>();
  let id = -1;
  window.requestAnimationFrame = (fn) => {
    paused.set(--id, fn);
    return id;
  };
  window.cancelAnimationFrame = (handle) => {
    if (!paused.delete(handle)) cancel.call(window, handle);
  };
  try {
    await series(...args);
  } finally {
    window.requestAnimationFrame = request;
    window.cancelAnimationFrame = cancel;
    for (const fn of paused.values()) request.call(window, fn);
  }
}
