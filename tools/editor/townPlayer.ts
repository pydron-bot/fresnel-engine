import { readTown } from '../../src/experimental/townFile';
import { RoadProject } from './roadProject';
import { roadView } from './roadView';

const cover = document.getElementById('cover')!;
const tag = document.getElementById('tag')!;
const hint = document.getElementById('hint')!;
const start = document.getElementById('start') as HTMLButtonElement;
function fail(reason: string) {
  cover.hidden = false;
  tag.textContent = 'CAN’T START';
  start.hidden = true;
  hint.textContent = reason;
}
async function boot() {
  const { file, hour } = JSON.parse(document.getElementById('data')!.textContent!);
  const { source, document: doc } = readTown(JSON.stringify(file));
  const project = new RoadProject(source, doc.roads, doc.town);
  const viewport = document.createElement('main');
  viewport.style.cssText = 'position:absolute;inset:0;overflow:hidden';
  document.querySelector('canvas')!.replaceWith(viewport);
  const wheel = document.getElementById('pad')!;
  wheel.id = 'wheel';
  viewport.append(wheel);
  const view = await roadView(viewport, project, fail);
  view.setHour(hour);
  view.rebuild();
  view.play('above');
  if (new URLSearchParams(location.search).has('probe')) Object.assign(window, { __roads: { project, view } });
  while (!view.metrics.ready) {
    if (view.metrics.failed) return fail(String(view.metrics.failed));
    await new Promise(requestAnimationFrame);
  }
  tag.textContent = 'EXPLORE';
  hint.textContent = navigator.maxTouchPoints
    ? 'Move with the stick. Drag to look around. Tap Enter car beside a vehicle.'
    : 'Move with WASD. Drag to look or use the arrow keys. Press E to enter or leave a car.';
  start.hidden = false;
  start.onclick = () => {
    if (!view.walk()) return fail('The town needs dry land to start on.');
    cover.hidden = true;
    view.canvas.focus();
  };
}
void boot().catch((error) => fail(error.message));
