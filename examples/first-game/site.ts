/** Plays any step of the first game on the site: `?step=1` … `?step=6` (the finished game without it). */
import './project/src/style.css';
import page from './project/index.html?raw';

// The game's own page, without its script.
const body = new DOMParser().parseFromString(page, 'text/html').body;
body.querySelector('script')?.remove();
document.body.prepend(...body.children);

const steps = Object.values(import.meta.glob('./steps/*.ts'));
const step = Number(new URLSearchParams(location.search).get('step') ?? steps.length);
await steps[Math.min(Math.max(step, 1), steps.length) - 1]();
