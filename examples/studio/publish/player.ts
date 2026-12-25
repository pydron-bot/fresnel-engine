import { crossedFinish } from './finish';
import { decodeAsset } from '../../../src/experimental/worldAssets';
import { tileAt, tileKey } from '../../../src/experimental/worldTiles';
import { mountHud } from '../../../src/ui/hudRuntime';
import { SceneMusic } from '../../../tools/editor/music/playback';
import { nodes } from '../shell/document';
import { viewport } from '../shell/viewport';
import { createMission, checkpoint } from '../mission/runtime';
declare const __STUDIO_MISSION__: boolean;
import type { Game } from './game';

const el = (id: string) => document.getElementById(id)!;
const cover = el('cover'),
  start = el('start'),
  pad = el('pad'),
  hud = el('hud'),
  hint = el('hint'),
  tag = el('tag');
const canvas = document.querySelector('canvas')!;
function failed(e: unknown) {
  cover.hidden = false;
  tag.textContent = 'COULD NOT PLAY';
  hint.textContent = String(e);
  start.hidden = false;
  start.textContent = 'Try WebGL 2';
  start.onclick = () => {
    const url = new URL(location.href);
    url.searchParams.set('backend', 'webgl');
    location.assign(url);
  };
}

async function boot() {
  const game = JSON.parse(el('data').textContent!) as Game;
  el('data').remove();
  const view = await viewport(
    canvas,
    document.createElement('output'),
    (msg, _, level) => {
      if (level === 'error') failed(msg);
    },
    () => {},
    () => {},
  );
  for (const [id, model] of Object.entries(game.models)) {
    await view.models.add(id, { name: model.name, data: decodeAsset(model.bytes) });
    delete game.models[id];
  }
  const presetLimit = Number(cover.dataset.limit);
  const items = nodes(game.layout);
  const mission = __STUDIO_MISSION__ ? game.mission : undefined;
  const limit = mission ? Math.min(mission.mission.seconds || Infinity, presetLimit || Infinity) : presetLimit;
  if (mission && Number.isFinite(limit)) {
    mission.mission.seconds = limit;
    mission.revision += ':' + limit;
  }
  let director: ReturnType<typeof createMission> | undefined;
  let blocked = false;
  const finish = !mission && items.find((n) => n.parent === null && n.name === 'Finish');
  const car = items.some((n) => n.parent === null && n.drive);
  tag.textContent = mission?.mission.title ?? (car ? 'TIME TRIAL' : 'ON FOOT');
  hint.textContent =
    (finish ? 'Reach the gold gate. ' : '') +
    (limit && Number.isFinite(limit) ? 'Time limit · ' + limit + ' s. ' : '') +
    (car ? 'Hold ↑ to drive. Steer with ◀ and ▶.' : 'Hold ↑ to walk. Turn with ◀ and ▶.') +
    ' On a keyboard use W and S, ' +
    (car ? 'A and D.' : '← and →.');
  start.hidden = false;
  let playing = false,
    menu = false,
    music = true,
    vibration = false,
    overlay: ReturnType<typeof mountHud> | undefined;
  let track: SceneMusic | undefined;
  const scores = new Map(
    ('tiles' in game.layout ? game.layout.tiles : []).map((t) => [tileKey(t.x, t.z), t.music]),
  );
  let current: Game['music'];
  function soundtrack(next?: Game['music']) {
    if (current === next) return;
    track?.dispose();
    track = undefined;
    current = next;
    if (next) {
      try {
        track = new SceneMusic(next);
        void track.pause(!music).catch(() => {});
      } catch {
        console.warn('Music unavailable on this device.');
      }
    }
  }
  function controls() {
    hud.hidden = blocked;
    pad.hidden = blocked || menu || !playing;
    hud.style.bottom = pad.hidden ? '0' : Math.ceil(innerHeight - pad.getBoundingClientRect().top + 6) + 'px';
  }
  window.addEventListener('resize', controls);
  function end(message: string) {
    if (!playing) return;
    playing = false;
    overlay?.dispose();
    overlay = undefined;
    soundtrack();
    view.stop();
    blocked = false;
    director = undefined;
    offerResume();
    controls();
    cover.hidden = false;
    tag.textContent = message;
    start.textContent = 'Play again';
    start.focus();
  }
  for (const [symbol, label, code] of [
    ['◀', 'Left', car ? 'KeyA' : 'ArrowLeft'],
    ['▶', 'Right', car ? 'KeyD' : 'ArrowRight'],
    ['↻', 'Restart', ''],
    ['↓', 'Back', 'KeyS'],
    ['↑', 'Forward', 'KeyW'],
  ]) {
    const button = document.createElement('button');
    button.textContent = symbol;
    button.setAttribute('aria-label', label);
    pad.append(button);
    if (!code) {
      button.onclick = () => end('READY TO RESTART');
      continue;
    }
    const press = (down: boolean) => {
      if (down && vibration) navigator.vibrate?.(12);
      button.setAttribute('aria-pressed', String(down));
      view.key(code, down);
    };
    button.onpointerdown = (e) => {
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      press(true);
    };
    button.onlostpointercapture = button.onpointercancel = button.onpointerup = () => press(false);
    button.onkeydown = (e) => {
      if (e.key === ' ' || e.key === 'Enter') press(true);
    };
    button.onkeyup = button.onblur = () => press(false);
  }
  let previous: { x: number; z: number } | undefined;
  const update = (values: Record<string, number>) => {
    if (director && blocked) return;
    overlay?.update(values);
    const { x, z, seconds } = values;
    if (scores.size) soundtrack(scores.get(tileKey(...tileAt(x, z))));
    const position = { x, z };
    const won = finish && crossedFinish(finish, previous, position);
    previous = position;
    if (won) queueMicrotask(() => end('FINISH · ' + seconds + ' S'));
    else if (!director && limit && seconds >= limit) queueMicrotask(() => end('TIME UP · ' + limit + ' S'));
  };
  const resume = document.createElement('button');
  function offerResume() {
    resume.remove();
    const save = __STUDIO_MISSION__ && mission ? checkpoint(mission, car) : undefined;
    if (!save) return;
    resume.textContent = 'Resume checkpoint';
    resume.style.marginTop = '8px';
    resume.onclick = () => begin(save);
    start.after(resume);
  }
  offerResume();
  start.onclick = () => begin();
  function begin(save?: string) {
    try {
      previous = undefined;
      playing = true;
      menu = false;
      cover.hidden = true;
      const score = 'tiles' in game.layout ? scores.get(tileKey(...tileAt(...game.layout.spawn))) : game.music;
      if (__STUDIO_MISSION__ && mission) {
        const sound = (mission.mission.sound ??= { cues: [] });
        sound.drive ??= score;
        director = createMission(mission, save, {
          controls(value) {
            blocked = value;
            controls();
          },
          pause: view.pause,
          focus: () => canvas.focus(),
          end,
        });
      } else soundtrack(score);
      view.start(score, update, game.layout, director);
      director?.music(music);
      controls();
      if (game.hud)
        overlay = mountHud(hud, game.hud, {
          state: { music, vibration },
          onPage: (page) => {
            menu = page === 'menu';
            controls();
            view.pause(menu);
            // The HUD focuses its first button after onPage. Restore driving keys once that navigation finishes.
            if (!menu)
              queueMicrotask(() => {
                if (playing && !menu && !blocked) canvas.focus();
              });
          },
          onAction: (widget, state) => {
            if (widget.binding === 'music') {
              music = !!state.music;
              director?.music(music);
              void track?.pause(!music).catch(() => {});
            }
            if (widget.binding === 'vibration') vibration = !!state.vibration;
          },
        });
    } catch (e) {
      end('PLAY STOPPED');
      failed(e);
    }
  }
  start.focus();
}
if (document.querySelector('link[rel="manifest"]') && 'serviceWorker' in navigator)
  void navigator.serviceWorker.register('./sw.js').catch(() => console.warn('Offline installation unavailable.'));
void boot().catch(failed);
