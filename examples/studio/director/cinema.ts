import { sampleSequence, type DirectorSequence } from '../../../src/experimental/directorSequence';
import type { DirectorMission } from '../../../src/experimental/director';
import type { MapFile } from '../../curbside-city/workshop/mapFile';
import { sequencePanel } from './sequence';
import { button, tag } from './ui';
import { directorSubtitle } from '../../../src/experimental/directorSound';
import { DirectorAudio, soundPanel, stopSoundPreview } from './sound';
import './sound.css';
const audio = new DirectorAudio();
const view = document.getElementById('view')!;
const canvas = tag('canvas');
canvas.id = 'stage';
const transport = tag('div', '', 'transport');
const play = button('▶ Preview', toggle);
const caption = tag('div', '', 'caption');
transport.append(
  play,
  button('↤', () => seek(0)),
);
view.append(canvas, transport, caption);
let playback = 0,
  seconds = 0,
  then = 0,
  current: DirectorMission | undefined,
  map: MapFile,
  sync: ((s: number) => void) | undefined;
let preview: Awaited<ReturnType<typeof import('./preview').createPreview>> | undefined;
let pending = false;
function draw() {
  if (!current?.sequence) return;
  if (preview) {
    caption.textContent = current.sound ? directorSubtitle(current.sound, seconds) : '';
    preview(map, current.sequence, seconds);
  } else if (!pending) {
    pending = true;
    caption.textContent = 'Preparing stage…';
    import('./preview')
      .then((m) => m.createPreview(canvas))
      .then((fn) => {
        preview = fn;
        caption.textContent = '';
        draw();
      })
      .catch(() => {
        caption.textContent = '3D preview unavailable. Try WebGL 2.';
      });
  }
}
new ResizeObserver(draw).observe(canvas);
function pause() {
  audio.stop();
  cancelAnimationFrame(playback);
  playback = 0;
  play.textContent = '▶ Preview';
}
function tick(now: number) {
  if (!current?.sequence) return;
  const duration = current.sequence.duration;
  seconds = Math.min(duration, seconds + Math.max(0, now - then) / 1000);
  then = now;
  if (current.sound) audio.play(current.sound, 'intro', seconds);
  sync?.(seconds);
  draw();
  if (seconds >= duration) pause();
  else playback = requestAnimationFrame(tick);
}
function toggle() {
  if (!current?.sequence) return;
  if (playback) return pause();
  if (seconds >= current.sequence.duration) seconds = 0;
  stopSoundPreview();
  audio.unlock();
  play.textContent = 'Ⅱ Pause';
  then = performance.now();
  playback = requestAnimationFrame(tick);
}
function seek(t: number) {
  pause();
  seconds = t;
  sync?.(t);
  draw();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
export function cinemaPanel(
  panel: HTMLElement,
  m: DirectorMission,
  world: MapFile,
  tab: string,
  edit: (fn: (d: DirectorMission) => void) => void,
) {
  pause();
  if (current?.id !== m.id || world !== map) seconds = 0;
  sync = undefined;
  map = world;
  stopSoundPreview();
  const active = tab === 'Cinema' || tab === 'Sound';
  current = active ? m : undefined;
  view.classList.toggle('cinematic', active && !!m.sequence);
  if (!active) return;
  const origin = m.goals[0];
  if (tab === 'Sound') {
    soundPanel(panel, m.sound ?? { cues: [] }, (s) => edit((d) => (d.sound = s)), seek, m.sequence?.duration ?? 0);
    if (!m.sequence)
      panel.prepend(tag('p', 'Add an opening in Cinema to play timed cues. Driving music works without one.'));
    else {
      seconds = Math.min(seconds, m.sequence.duration);
      draw();
    }
    return;
  }
  if (!m.sequence) {
    panel.append(
      tag('h2', 'Opening cinematic'),
      tag('p', 'Stage a six-second take at the first objective, then adjust its tracks.'),
      button('Create opening', () => edit((d) => (d.sequence = sampleSequence(origin.x, origin.z)))),
    );
    return;
  }
  seconds = Math.min(seconds, m.sequence.duration);
  sync = sequencePanel(
    panel,
    m.sequence,
    (s: DirectorSequence) => edit((d) => (d.sequence = s)),
    seek,
    origin,
    seconds,
  );
  panel.append(
    tag(
      'p',
      'Flat preview of streets and buildings. Positions are in world metres. Heights are relative to the ground.',
    ),
    button(
      'Remove opening',
      () => {
        if (confirm('Remove the full opening?')) edit((d) => delete d.sequence);
      },
      'danger',
    ),
  );
  draw();
}
