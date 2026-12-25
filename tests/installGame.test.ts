/** What a game needs to be installed: how each browser does it, what the player reads, and a manifest that is whole. */
import { describe, expect, it, vi } from 'vitest';
import { InstallOffer, installOffline, installSteps, installWay, isInstalledApp, offlineText, type InstallVisitor, type OfflineStatus } from '../src/offline';
import { installScreenshots, manifestProblems, offlineApp, pictureSize } from '../src/vite';

const APPLE = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';
const IPHONE = `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) ${APPLE}`;
const MAC = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${APPLE}`;
const visitor = (userAgent: string, more: Partial<InstallVisitor> = {}): InstallVisitor => ({ userAgent, touchPoints: 0, installed: false, prompt: false, ...more });

describe('installWay', () => {
  it('is Share on every iPhone and iPad browser that can', () => {
    expect(installWay(visitor(`${IPHONE} Version/26.0 Mobile/15E148 Safari/604.1`, { touchPoints: 5 }))).toBe('share');
    expect(installWay(visitor(`${IPHONE} CriOS/143.0 Mobile/15E148 Safari/604.1`, { touchPoints: 5 }))).toBe('share');
    expect(installWay(visitor(`${IPHONE} FxiOS/140.0 Mobile/15E148 Safari/605.1.15`, { touchPoints: 5 }))).toBe('share');
  });
  it('knows an iPad that calls itself a Mac from a Mac', () => {
    const safari = `${MAC} Version/26.0 Safari/605.1.15`;
    expect(installWay(visitor(safari, { touchPoints: 5 }))).toBe('share');
    expect(installWay(visitor(safari))).toBe('dock');
    expect(installWay(visitor(`${MAC} Version/16.6 Safari/605.1.15`))).toBe(null);
  });
  it('sends browsers inside other apps, and Chrome before iOS 16.4, to Safari', () => {
    expect(installWay(visitor(`${IPHONE} Mobile/15E148 Instagram 390.0`, { touchPoints: 5 }))).toBe('safari');
    expect(installWay(visitor(`${IPHONE} GSA/390.0 Mobile/15E148 Safari/604.1`, { touchPoints: 5 }))).toBe('safari');
    const old = IPHONE.replace('18_6', '16_3');
    expect(installWay(visitor(`${old} CriOS/120.0 Mobile/15E148 Safari/604.1`, { touchPoints: 5 }))).toBe('safari');
    expect(installWay(visitor(`${old} Version/16.3 Mobile/15E148 Safari/604.1`, { touchPoints: 5 }))).toBe('share');
  });
  it('uses the browser’s own dialog where there is one, the menu in Firefox on Android, and offers nothing elsewhere', () => {
    const chrome = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
    expect(installWay(visitor(chrome, { touchPoints: 5, prompt: true }))).toBe('prompt');
    expect(installWay(visitor(chrome, { touchPoints: 5 }))).toBe(null);
    expect(installWay(visitor('Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0', { touchPoints: 5 }))).toBe('menu');
    expect(installWay(visitor('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0'))).toBe(null);
    expect(installWay(visitor(`${MAC.replace('605.1.15', '537.36')} Chrome/143.0.0.0 Safari/537.36`))).toBe(null);
  });
  it('is over once the game is installed', () => {
    expect(installWay(visitor(`${IPHONE} Version/26.0 Mobile/15E148 Safari/604.1`, { touchPoints: 5, installed: true }))).toBe(null);
    expect(installWay(visitor('Chrome', { installed: true, prompt: true }))).toBe(null);
  });
  it('has words for every way but the browser’s own', () => {
    for (const way of ['share', 'safari', 'dock', 'menu'] as const) expect(installSteps(way)).toMatch(/Add to|Install/);
    expect(installSteps('prompt')).toBe('');
  });
});

/** Just enough of a window: its events, storage and display mode. */
function page(userAgent: string, over: { stored?: Record<string, string>; mode?: string; blocked?: boolean } = {}) {
  const stored = over.stored ?? {};
  const blocked = (): never => {
    throw new DOMException('blocked', 'SecurityError');
  };
  const storage = { getItem: (key: string) => stored[key] ?? null, setItem: (key: string, value: string) => void (stored[key] = value) };
  const win = Object.assign(new EventTarget(), {
    navigator: { userAgent, maxTouchPoints: 5 },
    matchMedia: (query: string) => ({ matches: query === `(display-mode: ${over.mode ?? 'browser'})` }),
    localStorage: over.blocked ? { getItem: blocked, setItem: blocked } : storage,
  });
  return win as unknown as Window;
}
const offered = (outcome: string) => Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: vi.fn(async () => {}), userChoice: Promise.resolve({ outcome }) });
const SAFARI = `${IPHONE} Version/26.0 Mobile/15E148 Safari/604.1`;

describe('InstallOffer', () => {
  it('suggests the steps on an iPhone until they are dismissed, for good', () => {
    const stored = {};
    const offer = new InstallOffer('game.install', page(SAFARI, { stored }));
    const changed = vi.fn();
    const stop = offer.onChange(changed);
    expect(offer.suggest).toBe(true);
    offer.dismiss();
    expect([offer.suggest, offer.way, changed.mock.calls.length]).toEqual([false, 'share', 1]);
    expect(new InstallOffer('game.install', page(SAFARI, { stored })).suggest).toBe(false);
    expect(new InstallOffer('other.install', page(SAFARI, { stored })).suggest).toBe(true);
    stop();
    offer.dismiss();
    expect(changed).toHaveBeenCalledTimes(1);
  });
  it('works with storage blocked', () => {
    const offer = new InstallOffer('game.install', page(SAFARI, { blocked: true }));
    expect(() => offer.dismiss()).not.toThrow();
    expect(offer.suggest).toBe(true);
  });
  it('keeps the browser’s dialog for the button, opens it once, and takes the next one', async () => {
    const win = page('Chrome');
    const offer = new InstallOffer('game.install', win);
    expect(offer.way).toBe(null);
    const first = offered('dismissed');
    win.dispatchEvent(first);
    expect([first.defaultPrevented, offer.way, offer.suggest]).toEqual([true, 'prompt', false]);
    expect(await offer.install()).toBe(false);
    expect([first.prompt.mock.calls.length, offer.way]).toEqual([1, null]);
    win.dispatchEvent(offered('accepted'));
    expect(await offer.install()).toBe(true);
    expect(await offer.install()).toBe(false);
  });
  it('offers nothing after the installation, nor in the installed game', () => {
    const win = page('Chrome');
    const offer = new InstallOffer('game.install', win);
    win.dispatchEvent(offered('accepted'));
    win.dispatchEvent(new Event('appinstalled'));
    expect(offer.way).toBe(null);
    for (const mode of ['fullscreen', 'standalone']) {
      expect(isInstalledApp(page(SAFARI, { mode }))).toBe(true);
      expect(new InstallOffer('game.install', page(SAFARI, { mode })).way).toBe(null);
    }
    expect(isInstalledApp(page(SAFARI))).toBe(false);
  });
});

it('says plainly how much is stored, and why not', () => {
  const say = (status: Partial<OfflineStatus>): string => offlineText({ state: 'unavailable', updateReady: false, stored: 0, size: 0, ...status });
  expect(say({ state: 'ready', stored: 64e6, size: 64e6 })).toBe('Ready to play offline · 64 MB');
  expect(say({ state: 'ready' })).toBe('Ready to play offline');
  expect(say({ state: 'installing', stored: 12e6, size: 64e6 })).toBe('Saving for offline play · 12 MB of 64 MB');
  expect(say({ why: 'full', size: 64e6 })).toBe('Not enough space to play offline · 64 MB');
  expect(say({ why: 'network' })).toMatch(/goes on when you are online/);
  expect(say({ why: 'unsupported' })).toMatch(/can’t save/);
});

/** The first bytes of a PNG or JPEG of this size. */
function png(width: number, height: number, alpha = false): Uint8Array {
  const file = new Uint8Array(40);
  const view = new DataView(file.buffer);
  view.setUint32(0, 0x89504e47);
  view.setUint32(16, width);
  view.setUint32(20, height);
  file[25] = alpha ? 6 : 2;
  return file;
}
function jpeg(width: number, height: number): Uint8Array {
  const file = new Uint8Array(40);
  const view = new DataView(file.buffer);
  view.setUint32(0, 0xffd8ffe0);
  view.setUint16(4, 6);
  view.setUint16(10, 0xffc0);
  view.setUint16(12, 17);
  view.setUint16(15, height);
  view.setUint16(17, width);
  return file;
}

describe('the manifest', () => {
  const icon = (src: string, sizes: string, purpose = 'any') => ({ src, sizes, type: 'image/png', purpose });
  const whole = {
    name: 'My Game', short_name: 'My Game', description: 'A game.', id: '/my-game/', start_url: './', scope: './', display: 'fullscreen', orientation: 'landscape', background_color: '#101820', theme_color: '#101820',
    icons: [icon('./180.png', '180x180'), icon('./192.png', '192x192'), icon('./512.png', '512x512'), icon('./mask.png', '512x512', 'maskable')],
    screenshots: [{ src: './shots/wide.jpg', sizes: '1280x720', type: 'image/jpeg', form_factor: 'wide' }],
  };
  const files: Record<string, Uint8Array> = { '180.png': png(180, 180), '192.png': png(192, 192), '512.png': png(512, 512), 'mask.png': png(512, 512), 'shots/wide.jpg': jpeg(1280, 720) };
  const problems = (change: object, more: Record<string, Uint8Array> = {}): string => manifestProblems({ ...whole, ...change }, (path) => ({ ...files, ...more })[path] ?? null).join('\n');

  it('reads a picture’s own size', () => {
    expect(pictureSize(png(192, 180, true))).toEqual({ width: 192, height: 180, alpha: true });
    expect(pictureSize(jpeg(1280, 590))).toEqual({ width: 1280, height: 590, alpha: false });
    expect(pictureSize(new Uint8Array(3))).toBe(null);
    expect(pictureSize(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe(null);
  });
  it('is whole, or says what is missing', () => {
    expect(problems({})).toBe('');
    expect(problems({ id: undefined })).toBe('no id');
    for (const id of ['./', '.', '../']) expect(problems({ id })).toMatch(/root of the address/);
    for (const id of ['/', '/games/one/', 'one', 'https://example.com/one']) expect(problems({ id })).toBe('');
    expect(problems({ display: 'browser' })).toMatch(/opens in a browser tab/);
    expect(problems({ short_name: 'A very long name' })).toMatch(/12 letters/);
    expect(problems({ icons: whole.icons.slice(0, 3) })).toMatch(/maskable/);
    expect(problems({}, { '192.png': png(190, 192) })).toMatch(/says 192x192 and is 190x192/);
    expect(problems({ icons: [...whole.icons, icon('./gone.png', '64x64')] })).toMatch(/gone.png is not in the build/);
    expect(problems({ screenshots: [{ src: './long.jpg', sizes: '1280x320' }] }, { 'long.jpg': jpeg(1280, 320) })).toMatch(/2.3 times/);
  });
  it('gives the page the tags an iPhone reads, unless it has its own', () => {
    const plugin = offlineApp({ id: 'my-game', version: '1.0.0', manifest: whole });
    const names = (html: string) => plugin.transformIndexHtml(html).map((tag) => tag.attrs.name ?? tag.attrs.rel);
    expect(names('<head></head>')).toEqual(['manifest', 'theme-color', 'apple-mobile-web-app-capable', 'apple-mobile-web-app-title', 'apple-touch-icon']);
    expect(names('<meta name="theme-color" content="#000"><meta name="apple-mobile-web-app-capable" content="yes"><link rel="apple-touch-icon" href="a.png">')).toEqual(['manifest', 'apple-mobile-web-app-title']);
    expect(installScreenshots(whole)).toEqual(['shots/wide.jpg']);
  });
});

describe('installOffline', () => {
  it('says ready when the page finds the worker between downloaded and activated', async () => {
    const worker = Object.assign(new EventTarget(), { state: 'activating', postMessage: vi.fn() });
    const registration = Object.assign(new EventTarget(), { installing: null, waiting: null, active: worker });
    const workers = Object.assign(new EventTarget(), { controller: worker, ready: Promise.resolve(registration), register: async () => registration });
    const root = { dataset: {} as Record<string, string> };
    vi.stubGlobal('document', Object.assign(new EventTarget(), { documentElement: root }));
    vi.stubGlobal('window', Object.assign(new EventTarget(), { isSecureContext: true, navigator: {} }));
    vi.stubGlobal('navigator', { serviceWorker: workers, onLine: true });
    try {
      const status = await installOffline();
      expect(status.state).toBe('installing');
      worker.state = 'activated';
      worker.dispatchEvent(new Event('statechange'));
      expect(status.state).toBe('ready');
      expect(root.dataset.offline).toBe('ready');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
