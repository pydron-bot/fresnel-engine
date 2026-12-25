const SETTLED = 300;
const TRIES = 4;
const LOOKS = 5;
const NEAR = 4;
function missingHeight(s) {
  const short = Math.min(s.screenWidth, s.screenHeight);
  if (!s.installed || short >= 500 || s.width !== Math.max(s.screenWidth, s.screenHeight)) return 0;
  const missing = short - s.height;
  return missing >= 1 && missing < short / 4 ? missing : 0;
}
function withoutViewportFit(content) {
  return content.split(",").filter((part) => !/^\s*viewport-fit\s*=/i.test(part)).join(",");
}
function standsStill(win) {
  const { documentElement: root, body } = win.document;
  return [root, body].some((el) => el && /hidden|clip/.test(win.getComputedStyle(el).overflowY));
}
function typing(win) {
  const seen = win.visualViewport;
  const tall = win.innerWidth > win.innerHeight ? Math.min : Math.max;
  return !!seen && seen.height * seen.scale < tall(win.screen.width, win.screen.height) * 0.75;
}
function movedBy(win) {
  const seen = win.visualViewport;
  const view = seen && Math.abs(seen.scale - 1) < 0.01 ? [seen.offsetTop, seen.pageTop] : [];
  return [win.scrollY, ...view].reduce((far, y) => Math.abs(y) > Math.abs(far) ? y : far, 0);
}
const count = { on: false, turns: 0, cures: 0, resets: 0, moved: 0, finger: 0 };
function homeScreenReport(win = window) {
  if (!count.on) return "";
  const view = win.visualViewport;
  return `Home Screen: page ${win.innerWidth}x${win.innerHeight}, screen ${win.screen.width}x${win.screen.height}, scrolled ${Math.round(win.scrollY)}, view at ${Math.round(view?.offsetTop ?? 0)}/${Math.round(view?.pageTop ?? 0)}; ${count.turns} turns, height given back ${count.cures}x, touches lined up ${count.resets}x, page found moved by ${Math.round(count.moved)}, finger off by ${Math.round(count.finger)}`;
}
function fillHomeScreen(win = window) {
  const doc = win.document;
  const meta = doc.querySelector('meta[name="viewport"]');
  Object.assign(count, { on: false, turns: 0, cures: 0, resets: 0, moved: 0, finger: 0 });
  if (!meta || win.navigator.standalone !== true) return;
  count.on = true;
  const root = doc.documentElement;
  const upright = doc.createElement("style");
  upright.textContent = "@media (orientation: portrait) { html { min-height: calc(100% + env(safe-area-inset-top)); } }";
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
  const twoFrames = (fn) => void win.requestAnimationFrame(() => win.requestAnimationFrame(fn));
  const lineUp = () => {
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
    root.style.minHeight = "calc(100% + env(safe-area-inset-top) + 1px)";
    win.scrollTo(0, 1);
    twoFrames(() => {
      win.scrollTo(0, 0);
      root.style.minHeight = own;
      busy = false;
    });
  };
  const check = () => {
    const missing = missingHeight({ installed: true, width: win.innerWidth, height: win.innerHeight, screenWidth: win.screen.width, screenHeight: win.screen.height });
    if (doc.hidden) return;
    if (!missing) {
      if (looks === 0 || looks === LOOKS || movedBy(win)) lineUp();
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
  const wait = (ms) => {
    win.clearTimeout(timer);
    timer = win.setTimeout(check, ms);
  };
  const settle = () => {
    looks = 0;
    wait(SETTLED * 2 ** tries);
  };
  const start = () => {
    tries = 0;
    corrected = 0;
    settle();
  };
  const touched = (e) => {
    fingers = e.touches.length;
    if (corrected >= 2 || win.innerHeight !== Math.min(win.screen.width, win.screen.height)) return;
    const { screenY, clientY } = e.changedTouches[0];
    const off = screenY - clientY;
    if (Math.abs(off) <= NEAR && !movedBy(win)) return;
    if (Math.abs(off) > Math.abs(count.finger)) count.finger = off;
    corrected++;
    owed = true;
  };
  const lifted = (e) => {
    fingers = e.touches.length;
    if (!fingers && owed) lineUp();
  };
  const quiet = { capture: true, passive: true };
  win.addEventListener("touchstart", touched, quiet);
  win.addEventListener("touchend", lifted, quiet);
  win.addEventListener("touchcancel", lifted, quiet);
  win.addEventListener("resize", settle);
  win.visualViewport?.addEventListener("resize", settle);
  win.addEventListener("orientationchange", () => {
    count.turns++;
    start();
  });
  win.addEventListener("pageshow", start);
  doc.addEventListener("visibilitychange", start);
  start();
}
export {
  fillHomeScreen,
  homeScreenReport,
  missingHeight,
  withoutViewportFit
};
