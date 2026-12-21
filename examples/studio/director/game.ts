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
  const root = tag('section');
  root.id = 'directorOverlay';
  document.body.append(root);
  const back = () => location.assign('../studio/director.html?map=' + encodeURIComponent(payload.world));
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
  card(mission.title, mission.goals[0].label + ' · $' + mission.reward, button('Start', start));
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
      run.step(dt, f);
      const g = run.goal;
      if (run.failure) {
        card(
          run.failure,
          mission.title,
          button('Retry', () => location.reload()),
        );
        return;
      }
      if (!g) {
        award(run.reward);
        card(
          'Mission complete',
          mission.title + ' · +$' + run.reward,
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
        (mission.seconds ? ' · ' + Math.ceil(run.remaining) + 's left' : '');
    },
  };
}
