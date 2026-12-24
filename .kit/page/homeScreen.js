const SETTLED = 300;
const TRIES = 4;
function missingHeight(s) {
  const short = Math.min(s.screenWidth, s.screenHeight);
  if (!s.installed || short >= 500 || s.width !== Math.max(s.screenWidth, s.screenHeight)) return 0;
  const missing = short - s.height;
  return missing >= 1 && missing < short / 4 ? missing : 0;
}
function withoutViewportFit(content) {
  return content.split(",").filter((part) => !/^\s*viewport-fit\s*=/i.test(part)).join(",");
}
function fillHomeScreen(win = window) {
  const meta = win.document.querySelector('meta[name="viewport"]');
  if (!meta || win.navigator.standalone !== true) return;
  const content = meta.content;
  const bare = withoutViewportFit(content);
  let timer = 0;
  let tries = 0;
  const check = () => {
    const missing = missingHeight({ installed: true, width: win.innerWidth, height: win.innerHeight, screenWidth: win.screen.width, screenHeight: win.screen.height });
    if (!missing || tries >= TRIES || win.document.hidden) return;
    tries++;
    meta.content = bare;
    win.requestAnimationFrame(
      () => win.requestAnimationFrame(() => {
        meta.content = content;
        settle();
      })
    );
  };
  const settle = () => {
    win.clearTimeout(timer);
    timer = win.setTimeout(check, SETTLED);
  };
  const start = () => {
    tries = 0;
    settle();
  };
  win.addEventListener("resize", settle);
  win.addEventListener("orientationchange", start);
  win.addEventListener("pageshow", start);
  win.document.addEventListener("visibilitychange", start);
  start();
}
export {
  fillHomeScreen,
  missingHeight,
  withoutViewportFit
};
