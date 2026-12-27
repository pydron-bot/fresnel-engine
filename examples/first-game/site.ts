/** Plays any step of the first game on the site: `?step=1` … `?step=10` (the finished game without it). */
import './project/src/style.css';
import { DefaultLoadingManager } from 'three/webgpu';
import walker from './project/public/walker.glb?url';
import page from './project/index.html?raw';

// The game's own page, without its script.
const body = new DOMParser().parseFromString(page, 'text/html').body;
body.querySelector('script')?.remove();
document.body.prepend(...body.children);

// In the project this file lies beside index.html.
DefaultLoadingManager.setURLModifier((url) => (url === 'walker.glb' ? walker : url));

const steps = Object.entries(import.meta.glob('./steps/*.ts'));
const step = Number(new URLSearchParams(location.search).get('step')) || steps.length;
await steps.find(([file]) => file.startsWith(`./steps/${step}-`))?.[1]();
