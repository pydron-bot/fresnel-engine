import { createCrossing } from './simulation';
const byId = (id: string) => document.getElementById(id)!;
const delay = byId('delay') as HTMLInputElement;
const jump = byId('jump') as HTMLButtonElement;
const drop = byId('drop') as HTMLButtonElement;
let sim = createCrossing(),
  paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
let last = performance.now(),
  elapsed = 0,
  accepted = 0,
  facing = 1;
function set(id: string, value: string) {
  if (byId(id).textContent !== value) byId(id).textContent = value;
}
function draw() {
  const s = sim.read();
  if (accepted !== s.accepted) facing = Math.sign(s.accepted - accepted);
  accepted = s.accepted;
  const a = 400 + 8.8 * s.x,
    b = 400 + 8.8 * s.accepted;
  byId('predicted').setAttribute('transform', `translate(${a} 96) scale(${s.direction} 1)`);
  byId('accepted').setAttribute('transform', `translate(${b} 188) scale(${facing} 1)`);
  byId('gap').setAttribute('d', `M${a} 111V142H${b}V173`);
  set('delta', Math.abs(s.x - s.accepted).toFixed(1) + ' m');
  set('pending', String(s.pending));
  set('fixes', String(s.corrections));
  set('change', s.lastChange.toFixed(1) + ' m');
  set('status', paused ? 'Paused' : s.status);
  set('pause', paused ? 'Resume' : 'Pause');
  set('latency', s.lag + ' ms');
  jump.disabled = drop.disabled = s.offline;
}
delay.oninput = () => {
  sim.lag(delay.valueAsNumber);
  draw();
};
jump.onclick = () => {
  sim.jump();
  paused = false;
  draw();
};
drop.onclick = () => {
  sim.drop();
  paused = false;
  draw();
};
byId('pause').onclick = () => {
  paused = !paused;
  draw();
};
byId('reset').onclick = () => {
  sim = createCrossing();
  delay.value = '320';
  accepted = 0;
  facing = 1;
  elapsed = 0;
  draw();
};
function frame(now: number) {
  if (!paused) {
    elapsed += Math.min(100, now - last);
    while (elapsed >= 10) {
      sim.tick();
      elapsed -= 10;
    }
    draw();
  }
  last = now;
  requestAnimationFrame(frame);
}
draw();
requestAnimationFrame(frame);
