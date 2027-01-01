import { keyboardAccess } from '../keyboard';
keyboardAccess();
import { LivelyFace } from '../../../src/assets/livelyFaces';
import { FACE_MOODS } from '../../../src/assets/humanoid/faceMotion';
import { compileFaceTake, checkFaceTake, type FaceTake } from '../../../src/kits/characters/faceTake';
import { make, button, pickFile } from '../project/sheet';
import { portrait } from './portrait';
const get = (id: string) => document.getElementById(id)!;
const input = (id: string) => get(id) as HTMLInputElement;
const face = new LivelyFace({
  skin: 0xcc8862,
  hair: 0x342124,
  eyes: 0x366360,
  hairStyle: 'parted',
  soft: 0.6,
  brows: 1.1,
  lipColour: 0.52,
});
let take: FaceTake = {
  version: 1,
  text: 'Wait, look at the moon!',
  mood: 'happy',
  strength: 0.88,
  gazeX: 0.22,
  gazeY: 0.22,
  lids: 0,
  brow: 0,
  speed: 1,
  speech: 0.95,
  autoBlink: true,
  blinks: [],
};
let clip = compileFaceTake(take);
let frame = 0;
let time = 0,
  playing = false,
  last = 0,
  render = () => {};
const history: FaceTake[] = [];
let saved = JSON.stringify(take);
const undo = get('undo') as HTMLButtonElement;
const text = get('text') as HTMLTextAreaElement;
const auto = input('autoBlink'),
  scrub = input('time'),
  track = get('track'),
  play = get('play');
const cursor = make('b');
function pose() {
  const c = clip.pose(time, face);
  get('cue').textContent = c.letter.trim() ? c.letter + ' · ' + c.shape : 'Rest';
  get('stamp').textContent = time.toFixed(2) + ' / ' + clip.duration.toFixed(2) + ' s';
  scrub.value = String(time);
  cursor.style.left = (100 * time) / clip.duration + '%';
  render();
}
function stop() {
  cancelAnimationFrame(frame);
  playing = false;
  play.textContent = 'Play';
}
function tick(now: number) {
  if (!playing) return;
  time = Math.min(clip.duration, time + (now - last) / 1000);
  last = now;
  pose();
  if (time >= clip.duration) stop();
  else frame = requestAnimationFrame(tick);
}
play.onclick = () => {
  if (playing) {
    stop();
    return;
  }
  if (time >= clip.duration) time = 0;
  last = performance.now();
  playing = true;
  play.textContent = 'Pause';
  frame = requestAnimationFrame(tick);
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop();
});
scrub.oninput = () => {
  stop();
  time = scrub.valueAsNumber;
  pose();
};
const redraw: Array<() => void> = [];
function draw() {
  clip = compileFaceTake(take);
  time = Math.min(time, clip.duration);
  undo.disabled = !history.length;
  scrub.max = String(clip.duration);
  if (text.value !== take.text) text.value = take.text;
  auto.checked = take.autoBlink;
  for (const refresh of redraw) refresh();
  track.replaceChildren();
  const levels = { rest: 6, closed: 20, open: 98, wide: 66, round: 78, soft: 35 };
  for (const c of clip.cues) {
    const bar = make('span');
    bar.style.flex = '0 1 ' + ((c.end - c.start) * 100) / clip.duration + '%';
    bar.style.height = levels[c.shape] + '%';
    track.append(bar);
  }
  for (const t of clip.blinks) {
    const mark = make('i');
    mark.style.left = (t * 100) / clip.duration + '%';
    track.append(mark);
  }
  track.append(cursor);
  const marks = get('markers');
  marks.replaceChildren();
  take.blinks.forEach((t, i) => {
    const remove = button(
      t.toFixed(2) + ' s ×',
      () => {
        remember();
        take.blinks.splice(i, 1);
        draw();
      },
      'Remove blink at ' + t.toFixed(2) + ' seconds',
    );
    if (t >= clip.duration) remove.textContent += ' (past end)';
    marks.append(remove);
  });
  get('status').textContent =
    JSON.stringify(take) === saved
      ? 'Save a take to keep a local JSON copy.'
      : 'Edited here · Save take to keep this version.';
  pose();
}
function remember() {
  history.push(structuredClone(take));
  if (history.length > 50) history.shift();
}
function bind(el: HTMLInputElement | HTMLTextAreaElement, change: () => void) {
  let started = false;
  el.oninput = () => {
    if (!started) remember();
    started = true;
    change();
    draw();
  };
  el.onchange = el.onblur = () => {
    started = false;
  };
}
for (const mood of FACE_MOODS) {
  const b = button(mood, () => {
    if (mood === take.mood) return;
    remember();
    take.mood = mood;
    draw();
  });
  get('moods').append(b);
  redraw.push(() => b.setAttribute('aria-pressed', String(mood === take.mood)));
}
function control(
  block: string,
  key: 'brow' | 'strength' | 'lids' | 'speech' | 'gazeX' | 'gazeY' | 'speed',
  name: string,
  min = 0,
  max = 1,
) {
  const line = make('label', '', 'control'),
    slider = make('input'),
    value = make('output');
  slider.type = 'range';
  slider.min = String(min);
  slider.max = String(max);
  slider.step = '0.01';
  slider.id = key;
  slider.setAttribute('aria-label', name);
  bind(slider, () => (take[key] = slider.valueAsNumber));
  redraw.push(() => {
    slider.value = String(take[key]);
    value.value = key === 'speed' ? take[key].toFixed(2) + '×' : Math.round(100 * take[key]) + '%';
  });
  line.append(make('span', name), slider, value);
  get(block).append(line);
}
control('expression', 'strength', 'Strength');
control('expression', 'brow', 'Brows', -1);
control('eyes', 'gazeX', 'Across', -1);
control('eyes', 'gazeY', 'Up / down', -1);
control('eyes', 'lids', 'Eyelids');
control('reading', 'speed', 'Speed', 0.5, 2);
control('reading', 'speech', 'Mouth');
bind(text, () => {
  take.text = text.value;
  stop();
  time = 0;
});
auto.onchange = () => {
  remember();
  take.autoBlink = auto.checked;
  draw();
};
get('blink').onclick = () => {
  stop();
  if (take.blinks.length >= 64) {
    get('status').textContent = 'Remove a blink first. The limit is 64.';
    return;
  }
  const t = Math.max(0, Math.min(time, clip.duration - 0.255));
  if (take.blinks.every((b) => Math.abs(b - t) > 0.01)) {
    remember();
    take.blinks.push(t);
    take.blinks.sort((a, b) => a - b);
  }
  time = t + 0.085;
  draw();
};
undo.onclick = () => {
  const prev = history.pop();
  if (prev) {
    stop();
    take = prev;
    draw();
  }
};
get('open').onclick = async () => {
  stop();
  const file = await pickFile('.json');
  if (!file) return;
  try {
    if (file.size > 16384) throw Error('Choose a face take up to 16 KiB.');
    const data: unknown = JSON.parse(await file.text());
    checkFaceTake(data);
    remember();
    take = data;
    saved = JSON.stringify(take);
    time = 0;
    draw();
  } catch (err) {
    get('status').textContent = err instanceof Error ? err.message : String(err);
  }
};
get('save').onclick = () => {
  const a = make('a');
  a.download = 'performance.face.json';
  a.href = URL.createObjectURL(new Blob([JSON.stringify(take, null, 2)], { type: 'application/json' }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  saved = JSON.stringify(take);
  get('status').textContent = 'Downloaded performance.face.json';
};
draw();
portrait(get('stage'), face, get('backend'))
  .then((paint) => {
    render = paint;
    pose();
  })
  .catch((err) => {
    get('backend').textContent = 'Preview unavailable. ' + String(err);
  });
