import * as T from 'three/webgpu';
import { createVehicleState } from '../../../src/physics/arcadeVehicle';
import { DirectorStage } from '../director/stage';
import { DirectorAudio } from '../director/sound';
import { button, tag } from '../director/ui';
import type { Direction } from '../shell/viewport';
import { Session, type MissionGame } from './session';

function slot(data: MissionGame) {
  return 'studio:mission:' + (data.previewAt !== undefined ? 'preview:' : '') + data.revision;
}
export function checkpoint(data: MissionGame, car: boolean) {
  try {
    const value = localStorage.getItem(slot(data));
    const pawn = car ? createVehicleState(0, 0, 0) : { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vy: 0 };
    if (value && new Session(data, pawn).restore(value)) return value;
  } catch {
    /* A game can run entirely in memory. */
  }
}
const css = `
#mission{position:absolute;inset:0;pointer-events:none;display:flex;justify-content:center;align-items:end;padding:12px max(12px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left))}
#mission section{background:#0e2033ed;box-shadow:0 5px 26px #0003;border-radius:20px;border:1px solid #ffffff35;padding:13px;display:flex;align-items:center;gap:10px;max-width:34rem;overflow-wrap:anywhere}
#mission section>*{min-width:0}
#mission strong{color:var(--accent);display:block;font-size:.9em}
#mission span{display:block;font-size:.85em;font-variant-numeric:tabular-nums;color:#bed2dc}
#mission button{padding:7px 14px;flex:none;pointer-events:auto}
#mission button:active{background:var(--accent);color:#101c29}
#mission[data-mode=play]{bottom:calc(max(12px,env(safe-area-inset-bottom)) + clamp(50px,15vh,78px) + 8px);padding-bottom:0}
#mission[data-mode=play] section{font-size:.88rem;padding:6px 7px 6px 14px}
#mission[data-mode=play] strong{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#mission[data-mode=story] section,#mission[data-mode=paused] section{pointer-events:auto;flex-direction:column;align-items:stretch;max-height:100%;overflow:auto;touch-action:pan-y;line-height:1.45}
#mission[data-mode=paused]{align-items:center;background:#08132080}
#mission label{display:flex;gap:12px;justify-content:space-between;align-items:center}
#mission input{height:36px;accent-color:var(--accent)}
`;

export function createMission(
  data: MissionGame,
  save: string | undefined,
  host: {
    controls: (blocked: boolean) => void;
    pause: (paused: boolean) => void;
    focus: () => void;
    end: (message: string) => void;
  },
): Direction & { music: (enabled: boolean) => void } {
  const { mission } = data;
  const root = tag('div'),
    style = tag('style', css),
    panel = tag('section'),
    copy = tag('div'),
    title = tag('strong'),
    details = tag('span');
  root.id = 'mission';
  root.append(style, panel);
  const audio = new DirectorAudio();
  const ring = new T.Mesh(
    new T.RingGeometry(0.91, 1, 48),
    new T.MeshBasicMaterial({ color: 0xffc84a, side: T.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  let session: Session,
    stage: DirectorStage,
    camera: T.PerspectiveCamera,
    fov: number,
    ground: (x: number, z: number) => number;
  let paused = false,
    ownPause = false,
    enabled = true,
    notice = '',
    until = 0,
    shown = '',
    lastPose = -1;
  const levels = () => audio.levels(enabled ? session.mix.music : 0, session.mix.effects);
  function saveNow() {
    try {
      localStorage.setItem(slot(data), session.checkpoint());
      notice = 'Checkpoint saved';
    } catch {
      notice = 'No save space on this device';
    }
    until = performance.now() + 2400;
    details.textContent = notice;
  }
  function toggle() {
    ownPause = !ownPause;
    host.pause(ownPause);
    draw();
    if (!ownPause) host.focus();
  }
  function slider(label: string, key: 'music' | 'effects') {
    const row = tag('label', label),
      input = tag('input');
    input.type = 'range';
    input.value = String(Math.round(session.mix[key] * 100));
    input.oninput = () => {
      session.mix[key] = Number(input.value) / 100;
      levels();
    };
    row.append(input);
    return row;
  }
  function draw() {
    const mode = ownPause ? 'paused' : session.mode;
    const key = mode + session.line + ':' + session.replies.length;
    if (shown === key) return;
    shown = key;
    root.dataset.mode = mode;
    host.controls(mode !== 'play');
    panel.replaceChildren(copy);
    copy.replaceChildren(title, details);
    title.textContent = mission.title;
    details.textContent = '';
    if (mode === 'paused') {
      panel.append(slider('Music', 'music'), slider('Effects', 'effects'));
      if (session.mode === 'play') panel.append(button('Save checkpoint', saveNow));
      panel.append(
        button('Continue', toggle),
        button('End run', () => host.end('RUN ENDED')),
      );
    } else if (mode === 'story') {
      const line = session.dialogue!;
      title.textContent = line.speaker;
      copy.append(document.createTextNode(line.line));
      line.choices.forEach((choice, i) =>
        panel.append(
          button(choice.text, () => {
            session.choose(i);
            draw();
            if (session.mode === 'play') host.focus();
          }),
        ),
      );
    } else {
      if (mode === 'intro')
        panel.append(
          button('Skip', () => {
            session.skip();
            draw();
            if (session.mode === 'play') host.focus();
          }),
        );
      panel.append(button('Pause', toggle));
    }
  }
  function score() {
    const { sound } = mission;
    if (!sound) return;
    const source =
      session.mode === 'intro' && session.mix.source && session.cast.find((a) => a.name === session.mix.source);
    if (source) {
      const v = camera.worldToLocal(new T.Vector3(source.x, ground(source.x, source.z) + 1, source.z));
      audio.spatial(v.x, -v.z);
    }
    const caption = audio.play(sound, session.phase, session.time, session.bar);
    if (session.mode === 'intro' && details.textContent !== caption) details.textContent = caption;
    session.bar = audio.bar();
  }
  function pose() {
    if (mission.sequence && lastPose !== session.time) {
      lastPose = session.time;
      stage.show(mission.sequence, session.time, ground, session.mode !== 'play');
    } else if (mission.sequence && session.mode !== 'play') {
      // The scene camera has just been updated for the player. Reapply the held shot during dialogue.
      stage.show(mission.sequence, session.time, ground);
    }
    if (session.mode === 'play' && camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
  return {
    attach(scene, cam, pawn, height) {
      camera = cam;
      fov = cam.fov;
      ground = height;
      stage = new DirectorStage(scene, camera);
      session = new Session(data, pawn);
      if (save && !session.restore(save)) throw Error('This checkpoint no longer matches the game.');
      scene.add(ring);
      ring.visible = false;
      document.body.append(root);
      root.dataset.cast = String(session.cast.length);
      audio.unlock();
      levels();
      draw();
    },
    music(value) {
      enabled = value;
      levels();
    },
    elapsed: () => session.run.elapsed,
    blocked: () => session.mode !== 'play',
    step(dt) {
      const before = session.run.index;
      const prev = session.mode;
      session.tick(dt);
      if (prev === session.mode && before === session.run.index) return;
      if (session.mode === 'complete' || session.mode === 'failed') {
        if (session.mode === 'complete') {
          try {
            localStorage.removeItem(slot(data));
          } catch {
            /* Storage is optional. */
          }
        }
        queueMicrotask(() => host.end(session.run.failure || 'COMPLETE · +' + session.run.reward));
      } else if (session.mode === 'play' && session.run.index !== before) saveNow();
    },
    pause(value) {
      paused = value;
      root.hidden = value && !ownPause;
      if (paused) audio.stop();
      else audio.unlock();
    },
    render() {
      if (paused || session.mode === 'complete' || session.mode === 'failed') return;
      draw();
      pose();
      score();
      const { run, pawn } = session;
      if (root.dataset.phase !== session.phase) root.dataset.phase = session.phase;
      if (root.dataset.bar !== String(session.bar)) root.dataset.bar = String(session.bar);
      if (session.mode !== 'play') return;
      const goal = run.goal!;
      ring.visible = true;
      ring.position.set(goal.x, ground(goal.x, goal.z) + 0.15, goal.z);
      ring.scale.setScalar(goal.radius);
      if (root.dataset.goal !== String(run.index)) root.dataset.goal = String(run.index);
      const delta = new T.Vector3(goal.x - pawn.x, 0, goal.z - pawn.z).applyQuaternion(
        camera.quaternion.clone().invert(),
      );
      const arrow = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][
        (8 + Math.round((Math.atan2(delta.x, -delta.z) * 4) / Math.PI)) % 8
      ];
      const distance = Math.ceil(Math.hypot(goal.x - pawn.x, goal.z - pawn.z));
      const text = arrow + ' ' + goal.label + ' · ' + distance + ' m';
      if (title.textContent !== text) title.textContent = text;
      const status =
        performance.now() < until
          ? notice
          : [
              goal.kind === 'stop' ? 'Stop' : '',
              goal.hold ? 'Hold ' + run.held.toFixed(1) + ' / ' + goal.hold + ' s' : '',
              mission.seconds ? Math.ceil(run.remaining) + ' s' : '',
              '+' + mission.reward,
            ]
              .filter(Boolean)
              .join(' · ');
      if (details.textContent !== status) details.textContent = status;
    },
    dispose() {
      stage?.dispose();
      audio.dispose();
      ring.removeFromParent();
      ring.geometry.dispose();
      ring.material.dispose();
      root.remove();
    },
  };
}
