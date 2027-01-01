import {allItems} from '../logic/session';
import { stopQuickTapZoom } from '../../../src/input/gestures';
import { decodeAsset } from '../../../src/experimental/worldAssets';
import { tileAt, tileKey } from '../../../src/experimental/worldTiles';
import { hold } from '../touch/hold';
import { mountHud } from '../../../src/ui/hudRuntime';
import { SceneMusic } from '../../../tools/editor/music/playback';
import { goalOf, nodes } from '../shell/document';
import { GRAPHICS_LOST, viewport, type Report } from '../shell/viewport';
import { createMission, checkpoint } from '../mission/runtime';
import { cast } from '../motion/runtime';
declare const __STUDIO_TREES__: boolean;
declare const __STUDIO_MOTION__: boolean;
declare const __STUDIO_MISSION__: boolean;
import { installable } from './app';
import { gamepad } from './gamepad';
import { reached, type Spot } from './gate';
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
  hint.textContent = e instanceof Error ? e.message : String(e);
  // A srcdoc has no address to reload with ?backend=webgl. Its host can
  // replace the entire frame, including a lost graphics device.
  if (location.href === 'about:srcdoc') {
    start.hidden = true;
    hint.append(' Use Restart above the preview, or go back to download the game.');
    return;
  }
  start.hidden = false;
  const simpler = e !== GRAPHICS_LOST && !new URLSearchParams(location.search).has('backend');
  start.textContent = simpler ? 'Try WebGL 2' : 'Try again';
  start.onclick = () => {
    if (!simpler) return location.reload();
    const url = new URL(location.href);
    url.searchParams.set('backend', 'webgl');
    location.assign(url);
  };
}

/** Something gave way while the game ran. Until it has started there is nothing to stop. */
let broken: (e: unknown) => void = failed;

async function boot() {
  const game = JSON.parse(el('data').textContent!) as Game;
  el('data').remove();
  const view = await viewport(
    canvas,
    document.createElement('output'),
    (msg, _, level, source) => {
      // A behavior failure already stops that instance and displays its source line.
      // Stopping the viewport during this tick also tears down the other instances.
      if (level === 'error' && source !== 'behavior') broken(msg);
    },
    () => {},
    () => {},
    __STUDIO_MOTION__ ? cast : undefined,
    __STUDIO_TREES__ ? (await import('../trees/stand')).stand : undefined,
  );
  for (const [id, model] of Object.entries(game.models)) {
    await view.models.add(id, { name: model.name, data: decodeAsset(model.bytes) });
    delete game.models[id];
  }
  const presetLimit = Number(cover.dataset.limit);
  const items = nodes(game.layout);
  // Yield between the (at most three) distinct outfits while the loading
  // screen still owns the viewport. Play reuses those skins and tracks.
  let releaseUniforms = __STUDIO_MOTION__ ? await cast.prepareUniforms(items, hint) : undefined;
  const mission = __STUDIO_MISSION__ ? game.mission : undefined;
  const limit = mission ? Math.min(mission.mission.seconds || Infinity, presetLimit || Infinity) : presetLimit;
  if (mission && Number.isFinite(limit)) {
    mission.mission.seconds = limit;
    mission.revision += ':' + limit;
    if (mission.legacyRevision) mission.legacyRevision += ':' + limit;
    if(mission.story&&presetLimit){
      mission.revision+='/'+presetLimit;
      for(const c of mission.story.chapters)c.script.seconds=Math.min(c.script.seconds||Infinity,presetLimit);
    }
  }
  let director: ReturnType<typeof createMission> | undefined;
  let blocked = false;
  let finish = !mission && goalOf(items);
  const car = items.some((n) => n.parent === null && n.drive);
  tag.textContent = mission?.mission.title ?? (car ? 'TIME TRIAL' : 'ON FOOT');
  hint.textContent =
    (finish && finish.required ? 'Find ' + finish.required + ' to open the gate. ' : finish ? 'Reach the gold gate. ' : '') +
    (limit && Number.isFinite(limit) ? 'Time limit · ' + limit + ' s. ' : '') +
    (car ? 'Hold ↑ to drive. Steer with ◀ and ▶.' : 'Hold ↑ to walk. Turn with ◀ and ▶.') +
    (matchMedia('(any-pointer: fine)').matches
      ? ' On a keyboard use W and S, ' + (car ? 'A and D.' : '← and →.') + ' A gamepad works, too.'
      : '');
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
    // The scene's own displays stay above the controls, and above a mission's line where that is at the bottom.
    let top = pad.hidden ? innerHeight : pad.getBoundingClientRect().top;
    const line = document.querySelector('#mission[data-mode=play] section')?.getBoundingClientRect();
    if (line?.height && line.top > innerHeight / 2) top = Math.min(top, line.top);
    hud.style.bottom = top < innerHeight ? Math.ceil(innerHeight - top + 6) + 'px' : '0';
  }
  window.addEventListener('resize', controls);
  function end(message: string) {
    if (!playing) return;
    playing = false;
    overlay?.dispose();
    overlay = undefined;
    soundtrack();
    view.stop();
    blocked = menu = false;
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
    hold(button, press);
  }
  broken = (e) => {
    if (e === GRAPHICS_LOST) director?.keep();
    end('PLAY STOPPED');
    resume.hidden = true; // Nothing here can go on. The next page offers it.
    failed(e);
  };
  let from: Spot | undefined;
  const update: Report = (values, { x, z, seconds, respawned, collected = 0 }) => {
    if (director && blocked) return;
    overlay?.update(values);
    if (scores.size) soundtrack(scores.get(tileKey(...tileAt(x, z))));
    if (respawned) from = undefined;
    const there = finish && collected >= finish.required && reached(finish, (from ??= { x, z }), { x, z });
    from = { x, z };
    if (there) {
      const message = finish && finish.winText;
      if (message) view.winSound();
      queueMicrotask(() => end(message || 'FINISH · ' + seconds.toFixed(1) + ' S'));
    }
    else if (!director && limit && seconds >= limit) queueMicrotask(() => end('TIME UP · ' + limit + ' S'));
  };
  const resume = document.createElement('button');
  const note = document.createElement('p');
  note.textContent = 'This game has changed since your checkpoint, so the mission starts from the beginning.';
  note.style.marginBottom = '0';
  start.after(note);
  function offerResume() {
    resume.remove();
    note.hidden = true;
    if (!__STUDIO_MISSION__ || !mission) return;
    const { save, stale } = checkpoint(mission, car);
    note.hidden = !stale;
    if (!save) return;
    resume.textContent = 'Resume checkpoint';
    resume.style.cssText = 'margin-top:8px;padding:0 22px;justify-self:center;min-width:180px';
    resume.onclick = () => begin(save);
    start.after(resume);
  }
  offerResume();
  if(game.behaviors) {
    const names = [...new Set(allItems(game.layout,game.stages).flatMap(n=>n.behavior?[n.behavior.name]:[]))];
    if(names.length) hint.append(document.createTextNode(' Start runs project behaviors · '+names.join(', ')));
  }
  start.onclick = () => begin();
  async function begin(save?: string) {
    try {
      playing = true;
      menu = false;
      from = undefined;
      finish = !mission && goalOf(items);
      cover.hidden = true;
      const score = 'tiles' in game.layout ? scores.get(tileKey(...tileAt(...game.layout.spawn))) : game.music;
      if (__STUDIO_MISSION__ && mission) {
        const sound = (mission.mission.sound ??= { cues: [] });
        sound.drive ??= score;
        if(mission.story) for(const c of mission.story.chapters)(c.script.sound??={cues:[]}).drive??=score;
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
      if ((await view.start(score, update, game.layout, director, !!game.behaviors,false,{
        stages:game.stages,first:game.first,
        entered(_name,scene){
          from=undefined;
          finish=goalOf(nodes(scene));
        },
      })) === undefined) return;
      director?.music(music);
      controls();
      if (game.hud)
        overlay = mountHud(hud, game.hud, {
          state: { music, vibration },
          gamepad: false, // The game reads it, for the HUD as well.
          onPage: (page) => {
            menu = page !== 'hud';
            controls();
            view.pause(menu);
            // The HUD focuses its first button after onPage. Restore driving keys once that navigation finishes.
            if (!menu) queueMicrotask(() => {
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
      broken(e);
    } finally {
      releaseUniforms?.();
      releaseUniforms = undefined;
    }
  }
  function pause() {
    if (!playing) return;
    if (menu) overlay!.navigate('back');
    else if (director) director.toggle();
    else if (hasMenu) overlay?.show('menu', true);
  }
  const hasMenu = !!game.hud?.widgets.some((w) => w.page === 'menu');
  gamepad({ car, steering: () => playing && !menu && !blocked, key: view.key, pause });
  // The scene hears its keys only while the canvas has the focus, and a tap or a click can take that away.
  const moves: Record<string, string> = { ArrowUp: 'KeyW', ArrowDown: 'KeyS', KeyW: 'KeyW', KeyS: 'KeyS', KeyA: 'KeyA', KeyD: 'KeyD' };
  for (const [arrow, turn] of [['ArrowLeft', 'KeyA'], ['ArrowRight', 'KeyD']]) moves[arrow] = car ? turn : arrow;
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !playing) return;
    if (e.code === 'Escape') pause();
    else if (moves[e.code] && !menu && !blocked) view.key(moves[e.code], true);
    else return;
    e.preventDefault();
  });
  window.addEventListener('keyup', (e) => moves[e.code] && view.key(moves[e.code], false));
  // In a frame on somebody else's page (or in Studio's trial) the focus isn't ours before they have touched the game.
  if (window.parent === window) start.focus();
  installable(cover);
}
// Standalone exports run without the site shell and may never create an InputManager.
stopQuickTapZoom();
void boot().catch(failed);
