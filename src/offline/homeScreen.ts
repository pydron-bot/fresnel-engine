/**
 * The whole screen for a game opened from an iPhone's Home Screen.
 *
 * iOS keeps the status bar's height off the top of a Home Screen app that is opened upright and then turned, or opened
 * already turned: sideways there is no status bar, but the page stays 59 points short (WebKit bugs 298405 and 336512)
 * and iOS fills the strip with the page's background. Nothing the page draws reaches that strip. iOS works the page's
 * size out again when `viewport-fit` changes, so it is taken away for two frames and put back. Once per launch is
 * enough: later turns are right.
 *
 * `apple-mobile-web-app-status-bar-style` is no cure: it is read when the icon is added, so it misses every icon already
 * on a Home Screen, and a game opened sideways has the strip with it too, along the bottom.
 *
 * A game that is held upright and has `black-translucent` there is drawn under the status bar, and iOS then leaves the
 * bar's height off the bottom, unless the page is as tall as the screen.
 */

/** The page has settled when its size has stood still this long (ms). */
const SETTLED = 300;
/** How often to try after a turn, a start or a return, each time after twice the wait: iOS may not listen while it opens a game. */
const TRIES = 4;
/** How often to look again when nothing is missing: opened sideways, iOS takes the height away a second or two later, without a `resize`. */
const LOOKS = 5;

export interface ScreenSize {
  /** Opened from an iPhone's or iPad's Home Screen (`navigator.standalone`). */
  installed: boolean;
  /** The page. */
  width: number;
  height: number;
  /** The screen, either way round: iOS gives its upright size when it is turned. */
  screenWidth: number;
  screenHeight: number;
}

/** The height a turned iPhone's Home Screen app is missing, or 0. */
export function missingHeight(s: ScreenSize): number {
  const short = Math.min(s.screenWidth, s.screenHeight);
  // An iPad has a status bar when it is turned, too; a window or a turn half done isn't as wide as the screen.
  if (!s.installed || short >= 500 || s.width !== Math.max(s.screenWidth, s.screenHeight)) return 0;
  const missing = short - s.height;
  // More than a status bar is the keyboard.
  return missing >= 1 && missing < short / 4 ? missing : 0;
}

/** `content` of the viewport tag with `viewport-fit` left out. */
export function withoutViewportFit(content: string): string {
  return content
    .split(',')
    .filter((part) => !/^\s*viewport-fit\s*=/i.test(part))
    .join(',');
}

/**
 * Keep a Home Screen app as tall as the screen, for as long as the page lives. Call it once, early; it does nothing
 * anywhere else. The page needs `viewport-fit=cover` in its viewport tag, and a `resize` listener that sizes the canvas.
 */
export function fillHomeScreen(win: Window & typeof globalThis = window): void {
  const meta = win.document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta || (win.navigator as Navigator & { standalone?: boolean }).standalone !== true) return;
  // Without `black-translucent`, and sideways, there is no inset at the top and this is the page's usual height.
  win.document.documentElement.style.minHeight = 'calc(100% + env(safe-area-inset-top))';
  const content = meta.content;
  const bare = withoutViewportFit(content);
  let timer = 0;
  let tries = 0;
  let looks = 0;
  const check = (): void => {
    const missing = missingHeight({ installed: true, width: win.innerWidth, height: win.innerHeight, screenWidth: win.screen.width, screenHeight: win.screen.height });
    if (win.document.hidden) return;
    if (!missing && looks < LOOKS) return wait(SETTLED * 2 ** ++looks);
    if (!missing || tries >= TRIES) return;
    tries++;
    meta.content = bare;
    win.requestAnimationFrame(() =>
      win.requestAnimationFrame(() => {
        meta.content = content;
        settle();
      }),
    );
  };
  // A game may drop the page's timers when it changes maps: nothing here waits for one to have run.
  const wait = (ms: number): void => {
    win.clearTimeout(timer);
    timer = win.setTimeout(check, ms);
  };
  const settle = (): void => wait(SETTLED * 2 ** tries);
  const start = (): void => {
    tries = looks = 0;
    settle();
  };
  win.addEventListener('resize', settle);
  win.visualViewport?.addEventListener('resize', settle);
  win.addEventListener('orientationchange', start);
  win.addEventListener('pageshow', start);
  win.document.addEventListener('visibilitychange', start);
  start();
}
