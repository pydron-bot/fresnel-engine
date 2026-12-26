import {
  directorCostumes,
  directorGestures,
  sampleDirectorActor,
  sampleDirectorCamera,
  validateSequence,
  type DirectorActor,
  type DirectorActorKey,
  type DirectorCameraKey,
  type DirectorEase,
  type DirectorSequence,
} from '../../../src/experimental/directorSequence';
import { button, input, pick, row, tag } from './ui';
import './sequence.css';

type Key = DirectorActorKey | DirectorCameraKey;
const round = (value: number) => Math.round(value * 100) / 100;
const selections = new WeakMap<HTMLElement, { track: number; selected: number; clock: number }>();

/** The host calls the returned function each playback frame. Selection stays put while the playhead moves. */
export function sequencePanel(
  root: HTMLElement,
  sequence: DirectorSequence,
  change: (next: DirectorSequence) => void,
  seek: (sec: number) => void,
  origin: { x: number; z: number },
  currentSeconds?: number,
  objectives: readonly { label: string; x: number; z: number }[] = [],
) {
  const panel = tag('section', '', 'seq-panel');
  root.append(panel);
  const state = selections.get(root) ?? { track: 0, selected: 0, clock: 0 };
  selections.set(root, state);
  let { track, selected } = state;
  let clock = currentSeconds ?? state.clock;
  let update = render();
  return (seconds: number) => update(seconds);

  function render() {
    panel.replaceChildren();
    const error = tag('div', '', 'seq-error');
    error.setAttribute('role', 'alert');
    const { duration, actors } = sequence;
    track = Math.min(actors.length, track);
    const actor = actors[track - 1] as DirectorActor | undefined;
    const keys = actor?.keys ?? sequence.camera;
    selected = Math.min(keys.length - 1, selected);
    const key = keys[selected];
    function present(seconds: number) {
      clock = seconds;
      update = render();
      seek(seconds);
    }
    function edit(mutate: (s: DirectorSequence) => void, nextTrack = track, nextTime = clock) {
      const next = structuredClone(sequence);
      try {
        mutate(next);
        validateSequence(next);
      } catch (reason) {
        error.textContent = String(reason instanceof Error ? reason.message : reason);
        error.scrollIntoView({ block: 'nearest' });
        return;
      }
      track = nextTrack;
      const times = next.actors[track - 1]?.keys ?? next.camera;
      selected = times.reduce(
        (best, k, i) => (Math.abs(k.time - nextTime) < Math.abs(times[best].time - nextTime) ? i : best),
        0,
      );
      clock = Math.min(next.duration, nextTime);
      Object.assign(state, { track, selected, clock });
      change(next);
      seek(clock);
    }
    function mutateKey(fn: (k: Key) => void, time = key.time) {
      edit(
        (s) => {
          const list = s.actors[track - 1]?.keys ?? s.camera;
          fn(list[selected]);
          list.sort((a, b) => a.time - b.time);
        },
        track,
        time,
      );
    }
    function addActor(kind: DirectorActor['kind']) {
      // Start near the origin, clear of existing first poses. The director can then block the route.
      const z = round(origin.z);
      const positions = Array.from({ length: 25 }, (_, i) =>
        round(origin.x + Math.ceil(i / 2) * (i % 2 ? 3 : -3)),
      );
      const x =
        positions.find((candidate) =>
          actors.every((other) => {
            const margin = kind === 'vehicle' || other.kind === 'vehicle' ? 2.5 : 0.85;
            return Math.abs(other.keys[0].x - candidate) >= margin || Math.abs(other.keys[0].z - z) >= 5;
          }),
        ) ?? round(origin.x);
      edit(
        (s) =>
          s.actors.push({
            kind,
            name: (kind === 'person' ? 'Performer ' : 'Coupe ') + (actors.length + 1),
            color: kind === 'person' ? '#f5aa53' : '#32ccbd',
            keys: [{ time: 0, x, z, yaw: 0, action: kind === 'person' ? 'Idle' : 'Drive', ease: 'linear' }],
          }),
        actors.length + 1,
        0,
      );
    }
    const nameList = [['0', 'Camera'], ...actors.map((a, i) => [String(i + 1), i + 1 + ' · ' + a.name])];
    const output = tag('output');
    const slider = tag('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = String(duration);
    slider.step = '0.01';
    slider.setAttribute('aria-label', 'Sequence playhead');
    const rail = tag('div', '', 'seq-rail');
    const scrub = tag('div', '', 'seq-scrub');
    const strip = tag('div', '', 'seq-strip');
    const mark = tag('div', '', 'seq-position');
    rail.append(mark);
    keys.forEach((k, i) => {
      const tick = tag('i');
      tick.style.left = (k.time / duration) * 100 + '%';
      tick.classList.toggle('active', i === selected);
      rail.append(tick);
      const b = button(k.time + 's', () => {
        selected = i;
        present(k.time);
      });
      b.setAttribute('aria-label', 'Key ' + (i + 1) + ' at ' + k.time + ' seconds');
      b.setAttribute('aria-pressed', String(selected === i));
      strip.append(b);
    });
    function insert() {
      const time = round(clock);
      const ease: DirectorEase = keys.filter((k) => k.time <= time).pop()?.ease ?? 'linear';
      edit(
        (s) => {
          if (actor) {
            const { x, z, yaw, action } = sampleDirectorActor(actor, time);
            s.actors[track - 1].keys.push({ time, ease, x, z, yaw: ((yaw + 540) % 360) - 180, action });
          } else {
            s.camera.push({ time, ease, ...sampleDirectorCamera(sequence, time) });
          }
          (s.actors[track - 1]?.keys ?? s.camera).sort((a, b) => a.time - b.time);
        },
        track,
        time,
      );
    }
    const add = button('+ Key here', insert);
    function sync(seconds: number) {
      clock = Math.min(duration, Math.max(0, seconds));
      state.clock = clock;
      output.textContent = clock.toFixed(2) + ' / ' + duration.toFixed(2) + ' s';
      slider.value = String(clock);
      mark.style.width = (clock / duration) * 100 + '%';
      add.disabled = keys.length >= 128 || keys.some((k) => Math.abs(k.time - round(clock)) < 0.00001);
    }
    slider.oninput = () => {
      sync(+slider.value);
      seek(clock);
    };
    scrub.append(rail, slider);
    const transport = tag('div', '', 'seq-transport');
    transport.append(row(output, add), scrub, strip);
    panel.append(
      row(
        pick('Track', String(track), nameList, (v) => {
          track = Number(v);
          selected = 0;
          present(clock);
        }),
        input('Duration · s', duration, (value) =>
          edit(
            (s) => {
              // Shortening a take scales all tracks together. Extending it leaves room to add closing keys.
              if (value < duration)
                for (const list of [s.camera, ...s.actors.map((a) => a.keys)])
                  for (const k of list) k.time = Math.min(value, round((k.time * value) / duration));
              s.duration = value;
            },
            track,
            value < duration ? (clock * value) / duration : clock,
          ),
        ),
      ),
      row(
        button('+ Person', () => addActor('person'), '', actors.length >= 12),
        button('+ Vehicle', () => addActor('vehicle'), '', actors.length >= 12),
      ),
      transport,
      error,
    );
    Object.assign(state, { track, selected });
    sync(clock);
    // Keep the selected key visible without moving the containing inspector.
    requestAnimationFrame(() => {
      const item = strip.children[selected] as HTMLElement;
      if (item && strip.isConnected)
        strip.scrollLeft = item.offsetLeft - strip.clientWidth / 2 + item.offsetWidth / 2;
    });
    if (actor) {
      const paint = tag('input');
      paint.type = 'color';
      paint.value = actor.color;
      paint.setAttribute('aria-label', 'Cast color');
      paint.onchange = () => edit((s) => (s.actors[track - 1].color = paint.value));
      panel.append(
        row(
          input('Name', actor.name, (v) => edit((s) => (s.actors[track - 1].name = v))),
          paint,
        ),
      );
    }
    panel.append(
      tag('h3', 'Key ' + (selected + 1) + ' of ' + keys.length + ' · ' + key.time + 's'),
      row(
        input('Time · s', key.time, (v) => mutateKey((k) => (k.time = v), v)),
        pick(
          'To next key',
          key.ease,
          [
            ['linear', 'Linear'],
            ['smooth', 'Ease in / out'],
            ['cut', 'Hold & cut'],
          ],
          (v) => mutateKey((k) => (k.ease = v as DirectorEase)),
        ),
      ),
      row(
        input('X · m', round(key.x), (v) => mutateKey((k) => (k.x = v))),
        input('Z · m', round(key.z), (v) => mutateKey((k) => (k.z = v))),
      ),
    );
    if ('fov' in key) {
      const camera = (fn: (k: DirectorCameraKey) => void) => mutateKey((k) => fn(k as DirectorCameraKey));
      panel.append(
        row(
          input('Height · m', round(key.y), (v) => camera((k) => (k.y = v))),
          input('FOV · °', round(key.fov), (v) => camera((k) => (k.fov = v))),
        ),
        row(
          input('Aim X', round(key.targetX), (v) => camera((k) => (k.targetX = v))),
          input('Aim Z', round(key.targetZ), (v) => camera((k) => (k.targetZ = v))),
        ),
        row(
          input('Aim height', round(key.targetY), (v) => camera((k) => (k.targetY = v))),
          pick('Frame at key', '', [['', 'Aim at…'], ['0', 'Origin'], ...nameList.slice(1)], (v) => {
            if (!v) return;
            const target = actors[Number(v) - 1];
            const p = target ? sampleDirectorActor(target, key.time) : origin;
            camera((k) => {
              k.targetX = p.x;
              k.targetZ = p.z;
              k.targetY = target?.kind === 'person' ? 1.4 : 0.9;
            });
          }),
        ),
      );
    } else if (actor) {
      if (objectives.length) panel.append(
        pick('End track at objective', '', [['', 'Move the whole path…'],
          ...objectives.map((a, i) => [String(i), (i + 1) + ' · ' + a.label])], v => {
          if (!v) return;
          const goal = objectives[Number(v)], last = actor.keys.at(-1)!;
          edit(s => {
            for (const pose of s.actors[track - 1].keys) {
              pose.x = round(pose.x + goal.x - last.x);
              pose.z = round(pose.z + goal.z - last.z);
            }
          });
        }),
      );
      const next = actor.keys[selected + 1];
      const pose = (fn: (k: DirectorActorKey) => void) => mutateKey((k) => fn(k as DirectorActorKey));
      panel.append(
        row(
          input('Yaw · °', round(key.yaw), (v) => pose((k) => (k.yaw = v))),
          button(
            'Face next',
            () => pose((k) => (k.yaw = round((Math.atan2(next.x - key.x, next.z - key.z) * 180) / Math.PI))),
            '',
            !next || (next.x === key.x && next.z === key.z),
          ),
        ),
      );
      if (actor.kind === 'person') {
        panel.append(
          row(
            pick(
              'Animation',
              key.action,
              directorGestures.map((g) => [g, g]),
              (v) => pose((k) => (k.action = v as DirectorActorKey['action'])),
            ),
            pick(
              'Costume',
              actor.costume ?? 'Courier',
              directorCostumes.map((c) => [c, c]),
              (v) => edit((s) => (s.actors[track - 1].costume = v as DirectorActor['costume'])),
            ),
          ),
        );
      }
    }
    const remove = row(
      button(
        'Delete key',
        () => edit((s) => (s.actors[track - 1]?.keys ?? s.camera).splice(selected, 1)),
        '',
        keys.length <= 1,
      ),
    );
    if (actor) remove.append(button('Remove actor', () => edit((s) => s.actors.splice(track - 1, 1), 0)));
    panel.append(
      remove,
      tag(
        'small',
        'Select a key to edit it or scrub to insert one. Shortening a take retimes all tracks. Heights follow terrain. Headings start at +Z and turn toward +X.',
      ),
    );
    panel.querySelectorAll('input[type=number]').forEach((n) => n.setAttribute('step', 'any'));
    return sync;
  }
}
