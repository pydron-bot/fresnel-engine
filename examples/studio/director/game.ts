import {
  directorProgressKey,
  readDirectorProgress,
  unlocked,
  recordDirectorProgress,
} from '../../../src/experimental/directorCampaign';
import { keepOriginal } from '../../../src/core/storage';
import { DirectorAudio } from './sound';
import { directorSubtitle } from '../../../src/experimental/directorSound';
import { playTake } from './take';
import * as THREE from 'three/webgpu';
import { DirectorRun, readDirector, type DirectorFrame } from '../../../src/experimental/director';
import { button, tag } from './ui';
import './game.css';

export function startDirector(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  ground: (x: number, z: number) => number,
  award: (amount: number) => void,
  settings: { sound: boolean; musicVol: number; sfxVol: number },
  warp: (x: number, z: number, foot?: boolean) => void,
  radio: (lower: boolean) => void,
) {
  const payload = JSON.parse(sessionStorage.getItem('director:play') ?? 'null');
  if (!payload || !Number.isInteger(payload.selected)) throw Error('Open Director and press Play.');
  const project = readDirector(JSON.stringify(payload.project));
  const mission = project.missions[payload.selected];
  if (!mission) throw Error('Missing mission.');
  const audio = new DirectorAudio();
  function intro(t: number, paused: boolean) {
    if (!mission.sound) return '';
    if (paused) {
      audio.stop();
      return directorSubtitle(mission.sound, t);
    }
    return audio.play(mission.sound, 'intro', t);
  }
  const run = new DirectorRun(mission);
  const key = directorProgressKey(project, payload.world);
  const campaign = payload.campaign === true;
  const debug = !campaign && payload.debug === true;
  const trace: string[] = [];
  function note(text: string) {
    trace.push(run.elapsed.toFixed(1) + 's · ' + text);
    if (trace.length > 80) trace.shift();
    try {
      sessionStorage.setItem('director:trace', JSON.stringify(trace));
    } catch {}
  }
  note(mission.title + (debug ? ' · Debug' : ''));
  let unsaved = false;
  let progress = readDirectorProgress(project, campaign ? localStorage.getItem(key) : null);
  function save() {
    if (!campaign) return true;
    try {
      const held = localStorage.getItem(key);
      const stored = readDirectorProgress(project, held);
      if (JSON.stringify(stored) !== JSON.stringify(progress)) {
        unsaved = true;
        return false;
      }
      const next = recordDirectorProgress(progress, run);
      // Saved progress is never empty, so an empty reading means this version couldn't use it.
      if (held && !stored.completed.length && !stored.checkpoint) keepOriginal(localStorage, key, held);
      localStorage.setItem(key, JSON.stringify(next));
      unsaved = false;
      progress = next;
      return true;
    } catch {
      unsaved = true;
      return false;
    }
  }
  const root = tag('section');
  root.id = 'directorOverlay';
  document.body.append(root);
  const back = () =>
    location.assign(
      '../studio/director.html?map=' +
        encodeURIComponent(payload.world) +
        '&mission=' +
        mission.id +
        (campaign ? '&tab=Campaign' : debug ? '&tab=Publish' : ''),
    );
  const exit = button('Studio', back);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1, 64),
    new THREE.MeshBasicMaterial({ color: 0x63ffcd, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  scene.add(ring);
  let blocked = true;
  const hud = tag('div', '', 'directorHud');
  const label = tag('span');
  hud.append(label);
  let last: DirectorFrame | undefined;
  if (debug)
    hud.append(
      button('Inspect', () => {
        const g = run.goal;
        if (!g || !last) return;
        const f = last;
        const message =
          'Target ' +
          g.x +
          ', ' +
          g.z +
          ' · radius ' +
          g.radius +
          ' m · ' +
          g.kind +
          ' · hold ' +
          run.held.toFixed(1) +
          '/' +
          g.hold +
          's · speed ' +
          f.speed.toFixed(1) +
          ' m/s · stars ' +
          f.stars +
          ' · ' +
          (f.driving ? 'driving' : 'on foot');
        note(message);
        card(
          'Objective ' + (run.index + 1),
          message,
          button('Continue', drive),
          button('Jump to target', () => {
            note('Jump to ' + g.label);
            warp(g.x, g.z, g.kind === 'walk');
            drive();
          }),
        );
      }),
    );
  function card(title: string, body: string, ...actions: HTMLElement[]) {
    audio.stop();
    radio(false);
    blocked = true;
    ring.visible = false;
    root.className = 'directorCover';
    const sheet = tag('div', '', 'directorSheet');
    sheet.append(tag('small', project.title), tag('h2', title), tag('p', body), ...actions, exit);
    root.replaceChildren(sheet);
  }
  function drive() {
    if (mission.sound?.drive) radio(true);
    note('Objective ' + (run.index + 1) + ' · ' + run.goal?.label);
    save();
    blocked = false;
    root.className = '';
    hud.append(exit);
    root.replaceChildren(hud);
  }
  function say(i: number) {
    const line = mission.story?.[i];
    if (!line) return drive();
    card(
      line.speaker,
      line.line,
      ...line.choices.map((c) =>
        button(c.text, () => {
          note(line.speaker + ' → ' + c.text);
          if (c.next !== null) return say(c.next);
          run.index = c.start ?? 0;
          drive();
        }),
      ),
    );
  }
  let take: ReturnType<typeof playTake> | undefined;
  function start() {
    if (mission.sound) audio.unlock();
    if (!mission.sequence) return say(0);
    if (mission.sound) radio(true);
    take = playTake(root, scene, camera, ground, mission.sequence, intro, () => {
      audio.stop();
      radio(false);
      take = undefined;
      say(0);
    });
  }
  const cp = progress.checkpoint;
  const resume = () => {
    if (!cp) return;
    if (mission.sound) audio.unlock();
    run.index = cp.index;
    run.elapsed = cp.elapsed;
    drive();
  };
  if (campaign && (!unlocked(mission, progress) || progress.completed.includes(mission.id)))
    card('Campaign updated', 'Return to Studio to choose the next available mission.');
  else if (cp?.id === mission.id)
    card(
      mission.title,
      mission.goals[cp.index].label,
      button('Resume checkpoint', resume),
      button('Restart', start),
    );
  else card(mission.title, mission.goals[0].label + ' · $' + mission.reward, button('Start', start));
  return {
    frame(dt: number) {
      if (!dt) audio.stop();
      return take?.frame(dt);
    },
    dispose() {
      audio.dispose();
      take?.dispose();
      scene.remove(ring);
      ring.geometry.dispose();
      ring.material.dispose();
      root.remove();
    },
    get blocked() {
      return blocked;
    },
    step(dt: number, f: DirectorFrame) {
      if (mission.sound)
        audio.levels(settings.sound ? settings.musicVol : 0, settings.sound ? settings.sfxVol : 0);
      if (blocked) return;
      last = f;
      const before = run.index;
      run.step(dt, f);
      if (run.index !== before) {
        note('Completed ' + mission.goals[before].label);
        if (!run.complete) save();
      }
      const g = run.goal;
      if (run.failure) {
        note(run.failure);
        card(
          run.failure,
          mission.title,
          button('Retry', () => location.reload()),
        );
        return;
      }
      if (!g) {
        if (!save()) {
          card(
            'Could not save progress',
            'Storage is full or the checkpoint changed in another tab. Reopen Campaign to check progress.',
            button('Retry save', () => {
              blocked = false;
            }),
          );
          return;
        }
        note((debug ? 'Would award $' : 'Awarded $') + run.reward);
        if (!debug) award(run.reward);
        const next = project.missions.findIndex(
          (m) => unlocked(m, progress) && !progress.completed.includes(m.id),
        );
        if (campaign) {
          const actions =
            next < 0
              ? []
              : [
                  button('Next · ' + project.missions[next].title, () => {
                    payload.selected = next;
                    sessionStorage.setItem('director:play', JSON.stringify(payload));
                    location.reload();
                  }),
                ];
          card(
            next < 0 ? 'Campaign complete' : 'Mission complete',
            mission.title + ' · +$' + run.reward,
            ...actions,
          );
          return;
        }
        card(
          'Mission complete',
          mission.title + (debug ? ' · Test reward $' : ' · +$') + run.reward,
          button('Replay', () => location.reload()),
        );
        return;
      }
      if (mission.sound) {
        const pressure = f.stars > 0 || run.remaining <= 15;
        radio(!!(mission.sound.drive || (pressure && mission.sound.pressure)));
        audio.play(mission.sound, pressure ? 'pressure' : 'drive', run.elapsed);
      }
      ring.visible = true;
      ring.scale.setScalar(g.radius);
      ring.position.set(g.x, ground(g.x, g.z) + 0.22, g.z);
      const dx = g.x - f.x,
        dz = g.z - f.z;
      const bearing = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][
        (Math.round((Math.atan2(dx, -dz) * 4) / Math.PI) + 8) % 8
      ];
      const rule = { reach: 'Arrive', drive: 'Drive', stop: 'Park', walk: 'On foot', escape: 'Lose heat' }[g.kind];
      label.textContent =
        (unsaved ? 'Checkpoint unsaved · ' : '') +
        String(
          run.index +
            1 +
            '/' +
            mission.goals.length +
            ' · ' +
            g.label +
            ' · ' +
            Math.ceil(Math.hypot(dx, dz)) +
            ' m ' +
            bearing +
            ' · ' +
            rule +
            (g.hold ? ' ' + Math.ceil(g.hold - run.held) + 's' : '') +
            (mission.seconds ? ' · ' + Math.ceil(run.remaining) + 's left' : ''),
        );
    },
  };
}
