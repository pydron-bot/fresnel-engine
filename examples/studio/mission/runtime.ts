import * as T from 'three/webgpu';
import { createVehicleState } from '../../../src/physics/arcadeVehicle';
import { DirectorStage } from '../director/stage';
import { MissionAudio } from './audio';
import { button, tag } from '../director/ui';
import type { Direction } from '../shell/viewport';
import { escort } from './guide';
import { Journey } from './journey';
import type { Session, MissionGame } from './session';

/** One place in this browser's storage for a mission, whatever becomes of the mission. */
function slot(data: MissionGame) {
  return 'studio:mission:' + (data.previewAt !== undefined ? 'preview:' : '') + data.slot;
}
/** The checkpoint this game can go on from, or whether there is one from before the game was changed. */
export function checkpoint(data: MissionGame, car: boolean): { save?: string; stale?: boolean } {
  try {
    const save = localStorage.getItem(slot(data));
    if (!save) return {};
    const pawn = car ? createVehicleState(0, 0, 0) : { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vy: 0 };
    return new Journey(data, pawn).restore(save) ? { save } : { stale: true };
  } catch {
    return {}; // Storage is blocked. The game runs in memory.
  }
}
const css = `
#mission{position:absolute;inset:0;pointer-events:none;display:flex;justify-content:center;align-items:end;padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left))}
#mission section{background:#0e2033ed;box-shadow:0 5px 26px #0003;border-radius:20px;border:1px solid #ffffff35;padding:13px;display:flex;align-items:center;gap:10px;max-width:34rem;overflow-wrap:anywhere}
#mission section>*{min-width:0}
#mission strong{color:var(--accent);display:block;font-size:.9em}
#mission span{display:block;font-size:.85em;font-variant-numeric:tabular-nums;color:#bed2dc}
#mission button{padding:7px 14px;flex:none;pointer-events:auto}
#mission button:active{background:var(--accent);color:#101c29}
#mission[data-mode=play]{bottom:calc(max(12px,env(safe-area-inset-bottom)) + clamp(50px,15vh,78px) + 8px);padding-bottom:0}
@media(orientation:landscape) and (max-height:500px){#mission[data-mode=play]{bottom:0;align-items:start}}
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
): Direction & { music: (enabled: boolean) => void; toggle: () => void; keep: () => void } {
  let { mission } = data;
  const root = tag('div'),
    style = tag('style', css),
    panel = tag('section'),
    copy = tag('div'),
    title = tag('strong'),
    details = tag('span');
  root.id = 'mission';
  root.append(style, panel);
  const audio = new MissionAudio();
  const ring = new T.Mesh(
    new T.RingGeometry(0.91, 1, 48),
    new T.MeshBasicMaterial({ color: 0xffc84a, side: T.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  const behind = new T.PerspectiveCamera();
  let guide: ReturnType<typeof escort> | undefined;
  let journey: Journey,
    scene: T.Scene,
    session: Session,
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
  function store() {
    try {
      if (guide) journey.guide = guide.spot();
      localStorage.setItem(slot(data), journey.checkpoint());
      return 'Checkpoint saved';
    } catch {
      return 'This browser keeps no checkpoints';
    }
  }
  function saveNow() {
    notice = store();
    until = performance.now() + 2400;
    details.textContent = notice;
  }
  // A phone may end a game that is out of sight, and says nothing before it does.
  const keep = () => {
    if (session.mode === 'play') store();
  };
  const away = () => {
    if (document.visibilityState === 'hidden') keep();
  };
  // Its line grows and shrinks with the objective, and the scene's displays make room for it.
  const fit = new ResizeObserver(() => host.controls(root.dataset.mode !== 'play'));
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
    if (data.story) {
      root.dataset.chapter = String(journey.index + 1);
      if (mode === 'play') store();
    }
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
    const directed = session.mode !== 'play';
    // The scene has just put its own camera behind the player: a shot is shown again over it, until the last one ends.
    if (mission.sequence && (directed || lastPose !== session.time)) {
      if (!directed) behind.copy(camera, false);
      stage.show(mission.sequence, session.time, ground);
      if (!directed) camera.copy(behind, false);
      lastPose = session.time;
    }
    if (!directed && camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
  return {
    attach(world, cam, pawn, height, collision, loaded) {
      scene = world;
      camera = cam;
      fov = cam.fov;
      ground = height;
      stage = new DirectorStage(scene, camera);
      journey = new Journey(data, pawn);
      if (save && !journey.restore(save)) throw Error('This checkpoint no longer matches the game.');
      session = journey.session;
      mission = session.data.mission;
      if (data.story?.guide)
        guide = escort(data.story.guide, scene, height, loaded, collision, pawn, journey.guide);
      scene.add(ring);
      ring.visible = false;
      document.body.append(root);
      fit.observe(panel);
      document.addEventListener('visibilitychange', away);
      root.dataset.cast = String(session.cast.length);
      audio.unlock();
      levels();
      draw();
    },
    toggle,
    keep,
    music(value) {
      enabled = value;
      levels();
    },
    elapsed: () => session.run.elapsed,
    blocked: () => session.mode !== 'play',
    step(dt) {
      const before = session.run.index;
      const prev = session.mode;
      if (guide) {
        const state = guide.step(dt, session.mode === 'play' ? session.run.goal : undefined);
        if (root.dataset.guide !== state) root.dataset.guide = state;
      }
      session.tick(dt);
      if (prev === session.mode && before === session.run.index) return;
      if (session.mode === 'complete' || session.mode === 'failed') {
        if (journey.advance()) {
          audio.stop();
          stage.dispose();
          stage = new DirectorStage(scene, camera);
          session = journey.session;
          mission = session.data.mission;
          ring.visible = false;
          root.dataset.cast = String(session.cast.length);
          shown = '';
          until = 0;
          lastPose = -1;
          levels();
          if (session.mode !== 'play') store();
          draw();
          return;
        }
        if (session.mode === 'complete') {
          try {
            localStorage.removeItem(slot(data));
          } catch {
            /* Storage is optional. */
          }
        }
        queueMicrotask(() =>
          host.end(session.run.failure || 'COMPLETE · +' + (journey.reward + session.run.reward)),
        );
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
              root.dataset.guide === 'waiting' ? data.story?.guide?.name + ' is waiting' : '',
              goal.kind === 'stop' ? 'Stop' : '',
              goal.hold ? 'Hold ' + run.held.toFixed(1) + ' / ' + goal.hold + ' s' : '',
              mission.seconds ? Math.ceil(run.remaining) + ' s' : '',
              data.story ? mission.title + ' · +' + (journey.reward + mission.reward) : '+' + mission.reward,
            ]
              .filter(Boolean)
              .join(' · ');
      if (details.textContent !== status) details.textContent = status;
    },
    dispose() {
      document.removeEventListener('visibilitychange', away);
      fit.disconnect();
      guide?.dispose();
      stage?.dispose();
      audio.dispose();
      ring.removeFromParent();
      ring.geometry.dispose();
      ring.material.dispose();
      root.remove();
    },
  };
}
