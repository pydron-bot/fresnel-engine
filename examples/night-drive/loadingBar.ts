/**
 * The bar on the night drive's loading screen (`index.html`, `#loading`).
 *
 * Each step owns a share of the bar. Inside a step the bar glides toward the step's end and stops just short of it,
 * so it never claims work that is not done. It moves by a CSS transition on `transform`, which goes on while
 * the page itself is busy building or compiling.
 */
export const LOAD_STEPS = [
  // id, words on the screen, where the bar stands when the step is done, usual seconds on a phone
  ['graphics', 'Starting the graphics', 0.12, 0.6],
  ['route', 'Reading the map', 0.2, 1],
  ['world', 'Building the road and your car', 0.38, 2],
  ['signs', 'Putting up the signs', 0.52, 1.5],
  ['places', 'Lighting the towns', 0.6, 1],
  ['shaders', 'Preparing light and paint', 0.8, 3],
  ['view', 'Checking the mirrors', 1, 4],
] as const;
export type LoadStep = (typeof LOAD_STEPS)[number][0];

const NEARLY = 0.9;

/** Where the bar starts, glides to and how long that takes. Pure, so that it can be tested. */
export function stepSpan(id: LoadStep): { from: number; toward: number; done: number; seconds: number; text: string } {
  const i = LOAD_STEPS.findIndex((s) => s[0] === id);
  const from = i > 0 ? LOAD_STEPS[i - 1][2] : 0.06;
  const [, text, done, seconds] = LOAD_STEPS[i];
  return { from, toward: from + (done - from) * NEARLY, done, seconds, text };
}

const root = document.getElementById('loading');
const fill = document.getElementById('loadFill');
const label = document.getElementById('loadText');
const bar = document.getElementById('loadBar');
const log: { id: LoadStep; at: number }[] = [];
(window as unknown as { __nightDriveLoad: typeof log }).__nightDriveLoad = log;

function place(share: number, seconds: number) {
  if (!fill) return;
  fill.style.transition = `transform ${seconds}s cubic-bezier(0.2, 0.7, 0.4, 1)`;
  fill.style.transform = `scaleX(${share})`;
}

/** Wait until the browser has drawn the bar. The timer is for tabs in the background, which draw nothing. */
const drawn = () => new Promise<void>((done) => {
  const timer = setTimeout(done, 120);
  requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(timer); done(); }));
});

/** Begin a step: `await loadStep('signs')`. */
export async function loadStep(id: LoadStep) {
  if (!root?.isConnected) return;
  const s = stepSpan(id);
  log.push({ id, at: Math.round(performance.now()) });
  if (label) label.textContent = s.text;
  bar?.setAttribute('aria-valuenow', String(Math.round(s.from * 100)));
  place(s.from, 0.15);
  await drawn();
  place(s.toward, s.seconds);
  await drawn();
}

/** Everything is ready: fill the bar and fade the screen away over the first pictures. */
export function loadDone() {
  if (!root) return;
  bar?.setAttribute('aria-valuenow', '100');
  place(1, 0.12);
  root.classList.add('done');
  setTimeout(() => root.remove(), 450);
}
