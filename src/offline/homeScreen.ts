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
 * bar's height off the bottom, unless the page is as tall as the screen. That is for upright only: sideways a page
 * taller than the screen is one that iOS can leave scrolled.
 *
 * A turn can also leave a finger and the picture apart: a press on a button lands about a status bar's height beside it
 * (WebKit bugs 235684 and 254861 are the same fault). iOS then draws the page in place and counts touches from a scroll
 * position that is no longer true. It works that position out again whenever the page scrolls itself, so after every turn
 * and return a page that nobody can scroll goes down one pixel and back up, with no finger on the screen.
 */

/** The page has settled when its size has stood still this long (ms). */
const SETTLED = 300;
/** How often to try after a turn, a start or a return, each time after twice the wait: iOS may not listen while it opens a game. */
const TRIES = 4;
/** How often to look again when nothing is missing: opened sideways, iOS takes the height away a second or two later, without a `resize`. */
const LOOKS = 5;

/** How far a finger may be from where the page puts it (px): rounding, on any screen. */
const NEAR = 4;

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

/** A page that is meant to stand still. One that scrolls by finger is left alone. */
function standsStill(win: Window): boolean {
  const { documentElement: root, body } = win.document;
  return [root, body].some((el) => el && /hidden|clip/.test(win.getComputedStyle(el).overflowY));
}

/** The keyboard is up: iOS has moved the page to show what is being typed, and it is to stay there. */
function typing(win: Window): boolean {
  const seen = win.visualViewport;
  const tall = win.innerWidth > win.innerHeight ? Math.min : Math.max;
  return !!seen && seen.height * seen.scale < tall(win.screen.width, win.screen.height) * 0.75;
}

/** How far a page that stands still has been moved, whichever way iOS tells it. */
function movedBy(win: Window): number {
  const seen = win.visualViewport;
  // Pinched in, the part you see is meant to move.
  const view = seen && Math.abs(seen.scale - 1) < 0.01 ? [seen.offsetTop, seen.pageTop] : [];
  return [win.scrollY, ...view].reduce((far, y) => (Math.abs(y) > Math.abs(far) ? y : far), 0);
}

const count = { on: false, turns: 0, cures: 0, resets: 0, moved: 0, finger: 0 };

/**
 * One line for a debug report: what happened to the whole screen since the game was opened from a Home Screen. Empty
 * anywhere else. Numbers only, kept in memory.
 */
export function homeScreenReport(win: Window & typeof globalThis = window): string {
  if (!count.on) return '';
  const view = win.visualViewport;
  return (
    `Home Screen: page ${win.innerWidth}x${win.innerHeight}, screen ${win.screen.width}x${win.screen.height}, ` +
    `scrolled ${Math.round(win.scrollY)}, view at ${Math.round(view?.offsetTop ?? 0)}/${Math.round(view?.pageTop ?? 0)}; ` +
    `${count.turns} turns, height given back ${count.cures}x, touches lined up ${count.resets}x, ` +
    `page found moved by ${Math.round(count.moved)}, finger off by ${Math.round(count.finger)}`
  );
}

/**
 * Keep a Home Screen app as tall as the screen, and its touches where it is drawn, for as long as the page lives. Call it
 * once, early; it does nothing anywhere else. The page needs `viewport-fit=cover` in its viewport tag, and a `resize`
 * listener that sizes the canvas.
 */
export function fillHomeScreen(win: Window & typeof globalThis = window): void {
  const doc = win.document;
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  Object.assign(count, { on: false, turns: 0, cures: 0, resets: 0, moved: 0, finger: 0 });
  if (!meta || (win.navigator as Navigator & { standalone?: boolean }).standalone !== true) return;
  count.on = true;
  const root = doc.documentElement;
  // In the style sheet, so that it goes in the same layout as the turn. Without `black-translucent` there is no inset at
  // the top and this is the page's usual height.
  const upright = doc.createElement('style');
  upright.textContent = '@media (orientation: portrait) { html { min-height: calc(100% + env(safe-area-inset-top)); } }';
  doc.head.append(upright);
  const content = meta.content;
  const bare = withoutViewportFit(content);
  let timer = 0;
  let tries = 0;
  let looks = 0;
  let fingers = 0;
  let owed = false;
  let busy = false;
  let corrected = 0;
  const twoFrames = (fn: () => void): void => void win.requestAnimationFrame(() => win.requestAnimationFrame(fn));

  /** Have iOS work out again where the page is. Under a finger it waits: a stick or a pedal is being held. */
  const lineUp = (): void => {
    owed = false;
    if (busy || doc.hidden || typing(win) || !standsStill(win)) return;
    if (fingers) {
      owed = true;
      return;
    }
    const moved = movedBy(win);
    if (Math.abs(moved) > Math.abs(count.moved)) count.moved = moved;
    busy = true;
    count.resets++;
    const own = root.style.minHeight;
    // A page as tall as the screen has nowhere to scroll to, and iOS isn't asked.
    root.style.minHeight = 'calc(100% + env(safe-area-inset-top) + 1px)';
    win.scrollTo(0, 1);
    twoFrames(() => {
      win.scrollTo(0, 0);
      root.style.minHeight = own;
      busy = false;
    });
  };

  const check = (): void => {
    const missing = missingHeight({ installed: true, width: win.innerWidth, height: win.innerHeight, screenWidth: win.screen.width, screenHeight: win.screen.height });
    if (doc.hidden) return;
    if (!missing) {
      // At every look but the last but one: iOS may still be busy with the turn at the first, and nothing tells the page
      // when a position it can't see has gone wrong.
      if (looks !== LOOKS - 1 || movedBy(win)) lineUp();
      if (looks < LOOKS) wait(SETTLED * 2 ** ++looks);
      return;
    }
    if (tries >= TRIES) return lineUp();
    tries++;
    count.cures++;
    meta.content = bare;
    twoFrames(() => {
      meta.content = content;
      settle();
    });
  };
  // A game may drop the page's timers when it changes maps: nothing here waits for one to have run.
  const wait = (ms: number): void => {
    win.clearTimeout(timer);
    timer = win.setTimeout(check, ms);
  };
  const settle = (): void => {
    looks = 0;
    wait(SETTLED * 2 ** tries);
  };
  const start = (): void => {
    tries = 0;
    corrected = 0;
    settle();
  };

  // When iOS gives a finger one place on the screen and another on the page, the touches are off, and are lined up as soon
  // as the finger is gone. Twice at most between turns: if that is no help, it's no use. An iPhone counts both from the
  // page (seen on iOS 27.2), so this finds a page that has been scrolled and not a position only iOS knows.
  const touched = (e: TouchEvent): void => {
    fingers = e.touches.length;
    if (corrected >= 2 || win.innerHeight !== Math.min(win.screen.width, win.screen.height)) return;
    const { screenY, clientY } = e.changedTouches[0];
    const off = screenY - clientY;
    if (Math.abs(off) <= NEAR && !movedBy(win)) return;
    if (Math.abs(off) > Math.abs(count.finger)) count.finger = off;
    corrected++;
    owed = true;
  };
  const lifted = (e: TouchEvent): void => {
    fingers = e.touches.length;
    if (!fingers && owed) lineUp();
  };
  const quiet = { capture: true, passive: true };
  win.addEventListener('touchstart', touched, quiet);
  win.addEventListener('touchend', lifted, quiet);
  win.addEventListener('touchcancel', lifted, quiet);
  win.addEventListener('resize', settle);
  win.visualViewport?.addEventListener('resize', settle);
  win.addEventListener('orientationchange', () => {
    count.turns++;
    start();
  });
  win.addEventListener('pageshow', start);
  doc.addEventListener('visibilitychange', start);
  start();
}
