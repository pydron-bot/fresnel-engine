import { Filling, top } from './fill';
import { DONE_KEY, KINDS, cutShort, isWait, runs, seconds, size, told, type Kind, type Run } from './runs';
import { TRIES, Waiting } from './wait';
import type { ShaderBook } from '../../src/webgpu/core/shaderBook';
import { shaderTest } from './shaders';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const store = localStorage;
let now: Filling | Waiting | { seen(): void; stop(): void } | null = null;
/** What the shader test said last, a line each. */
const SHADERS_KEY = 'memory-test.shaders';
const shaderLines = (): string => store.getItem(SHADERS_KEY) ?? '';

const app = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

function list(): void {
  const all = runs(store);
  $('results').hidden = !all.length && !shaderLines();
  $('shaderLines').hidden = !shaderLines();
  $('shaderLines').textContent = shaderLines();
  $('list').replaceChildren(...all.map((r) => {
    const li = document.createElement('li'), b = document.createElement('b'), t = document.createElement('span');
    b.textContent = KINDS[r.kind];
    t.textContent = told(r);
    li.append(b, t);
    li.dataset.end = r.end;
    return li;
  }));
}

function news(run: Run | null): void {
  $('news').hidden = !run;
  if (run) $('news').textContent = `${KINDS[run.kind]}: ${told(run)}.`;
}

function report(): string {
  return [
    `Memory test, Fresnel Engine ${import.meta.env.VITE_APP_VERSION}`,
    ...runs(store).map((r) => `${KINDS[r.kind]}${r.api ? `, ${r.api}` : ''}: ${told(r)}${!isWait(r.kind) && r.asked && ['closed', 'refused', 'lost'].includes(r.end ?? '') ? ` (asking for ${size(r.asked)} more)` : ''}${r.why ? ` [${r.why}]` : ''}, ${new Date(r.at).toISOString().slice(0, 16)}Z`),
    ...(shaderLines() ? [shaderLines()] : []),
    `${app ? 'Home Screen' : 'Browser'}, ${screen.width}x${screen.height} at ${devicePixelRatio}`,
    navigator.userAgent,
  ].join('\n');
}

function show(run: Run): void {
  if (isWait(run.kind)) {
    $('held').textContent = seconds(run.asked || run.held);
    $('bar').style.width = `${Math.min(100, ((run.asked || run.held) / TRIES[TRIES.length - 1]) * 100)}%`;
    return;
  }
  $('held').textContent = size(run.held);
  $('bar').style.width = `${Math.min(100, (run.held / top()) * 100)}%`;
}

/** The shader test. Its lines are kept as they come: the browser may close the page over them. */
async function shaders(): Promise<void> {
  news(null);
  document.body.dataset.running = '1';
  $('kind').textContent = 'Shaders';
  $('held').textContent = '0 %';
  $('bar').style.width = '0';
  // (A canvas belongs to the device it was first used with.)
  const old = $('view'), view = old.cloneNode() as HTMLCanvasElement;
  old.replaceWith(view);
  view.hidden = false;
  let stopped = false;
  now = { seen() {}, stop() { stopped = true; } };
  store.setItem(SHADERS_KEY, `Shaders, ${new Date().toISOString().slice(0, 16)}Z`);
  const tell = (line: string, share: number): void => {
    store.setItem(SHADERS_KEY, `${shaderLines()}\n${line}`);
    $('held').textContent = `${Math.round(share * 100)} %`;
    $('bar').style.width = `${share * 100}%`;
  };
  try {
    const answer = await fetch('../assets/curbside/shaders/phone.json');
    if (!answer.ok) throw new Error(`the shaders did not arrive (${answer.status})`);
    await shaderTest(view, (await answer.json()) as ShaderBook, tell, () => stopped);
    if (stopped) tell('Stopped', 1);
  } catch (e) {
    tell(`Not finished: ${String(e).slice(0, 120)}`, 1);
  }
  now = null;
  view.hidden = true;
  delete document.body.dataset.running;
  list();
  $('results').scrollIntoView();
}

function begin(kind: Kind): void {
  news(null);
  document.body.dataset.running = '1';
  $('kind').textContent = KINDS[kind];
  const ended = (run: Run): void => {
    now = null;
    delete document.body.dataset.running;
    news(run);
    list();
  };
  const run = kind === 'long' || kind === 'line' ? new Waiting(kind, store, ended) : new Filling(kind, store, ended);
  now = run;
  show(run.run);
  void run.go(show);
}

for (const b of document.querySelectorAll<HTMLButtonElement>('[data-kind]')) b.addEventListener('click', () => !now && begin(b.dataset.kind as Kind));
$('shaders').addEventListener('click', () => !now && void shaders());
$('stop').addEventListener('click', () => now?.stop('stopped'));
$('copy').addEventListener('click', async () => {
  const text = report(), area = $<HTMLTextAreaElement>('text');
  try {
    await navigator.clipboard.writeText(text);
    $('copy').textContent = 'Copied';
    setTimeout(() => ($('copy').textContent = 'Copy the results'), 2000);
  } catch {
    // (No clipboard: the text itself, to be copied by hand.)
    area.hidden = false;
    area.value = text;
    area.select();
  }
});
$('clear').addEventListener('click', () => {
  store.removeItem(DONE_KEY);
  store.removeItem(SHADERS_KEY);
  news(null);
  list();
});
document.addEventListener('visibilitychange', () => now?.seen(document.visibilityState !== 'hidden'));
// Left the ordinary way: that is said, being closed isn't.
addEventListener('pagehide', () => now?.stop('left'));

$('top').textContent = size(top());
news(cutShort(store));
list();
