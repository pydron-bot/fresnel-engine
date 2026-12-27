/** Plays any step of the first game on the site: `?step=1` … `?step=10` (the finished game without it). */
import './project/src/style.css';
import { DefaultLoadingManager } from 'three/webgpu';
import { TouchControls } from 'fresnel-engine';
import walker from './project/public/walker.glb?url';
import page from './project/index.html?raw';

// The game's own page, without its script.
const body = new DOMParser().parseFromString(page, 'text/html').body;
body.querySelector('script')?.remove();
document.body.prepend(...body.children);

// In the project this file lies beside index.html.
DefaultLoadingManager.setURLModifier((url) => (url === 'walker.glb' ? walker : url));

const steps = Object.entries(import.meta.glob('./steps/*.ts'));
const asked = Number(new URLSearchParams(location.search).get('step'));
const step = asked >= 1 && asked <= steps.length ? Math.floor(asked) : steps.length;
await steps.find(([file]) => file.startsWith(`./steps/${step}-`))![1]();

let frames = 0;
let eachFrame = () => {};
// The touch controls come in the last step. On a phone the steps before it borrow some, which press the keys.
if (step > 2 && step < steps.length) {
  const key = (code: string, down: boolean) => dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
  const car = { id: 'KeyE', label: 'E', accent: true, onPress: () => (key('KeyE', true), key('KeyE', false)) };
  const { state } = new TouchControls([...(step > 6 ? [car] : []), { id: 'ShiftLeft', label: 'Shift', hold: true }]);
  const held = new Map<string, boolean>();
  eachFrame = () => {
    const { moveX, moveY, holds } = state;
    const now = { KeyW: moveY > 0.3, KeyS: moveY < -0.3, KeyD: moveX > 0.3, KeyA: moveX < -0.3, ShiftLeft: holds.ShiftLeft };
    for (const [code, down] of Object.entries(now)) {
      if (down !== (held.get(code) ?? false)) key(code, down);
      held.set(code, down);
    }
  };
}

// For the site's own test (`npm run test:smoke`): the pictures shown since the game began.
Object.assign(globalThis, { __fresnel: { stats: () => ({ step, frames }) } });
const count = () => (frames++, eachFrame(), requestAnimationFrame(count));
count();
