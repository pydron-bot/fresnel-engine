import { phrase, type Spot } from './placeSound';
import * as T from 'three/webgpu';
import { HANDLING_GRIP_RANGE } from '../../../src/physics/handlingTuning';
import { VEHICLE_ARCHETYPE_SPECS } from '../../curbside-city/vehicles';
import { projectRef, type GameProject } from 'fresnel-engine/experimental';
import { button, make } from '../project/sheet';
import { label, nodes, spec, subtree, type Drive, type Item, type Layout } from './document';

let stopPreview: (() => void) | undefined;
let preview: { id: string; button: HTMLButtonElement; spot: Spot; gain?: GainNode } | undefined;
export function stopSoundPreview(keep?: string) {
  if (keep && keep === preview?.id) return;
  stopPreview?.();
  preview = undefined;
}
function audition(id: string, spot: Spot) {
  if (preview?.id === id) {
    if (preview.spot.voice !== spot.voice) stopPreview?.();
    if (preview.gain) preview.gain.gain.value = spot.volume;
    preview.spot = spot;
    return preview.button;
  }
  stopSoundPreview();
  const listen = button('Listen', toggle);
  preview = { id, spot, button: listen };
  async function toggle() {
    if (!preview || preview.id !== id) return;
    const spot = preview.spot;
    if (stopPreview) { stopPreview(); return; }
    let audio: AudioContext | undefined;
    const close = () => {
      if (stopPreview !== close) return;
      stopPreview = undefined;
      if (preview?.id === id) preview.gain = undefined;
      listen.textContent = 'Listen';
      void audio?.close().catch(() => {});
    };
    stopPreview = close;
    try {
      audio = new AudioContext();
      const samples = phrase(spot.voice, audio.sampleRate);
      const source = audio.createBufferSource(), gain = audio.createGain();
      source.buffer = audio.createBuffer(1, samples.length, audio.sampleRate);
      source.buffer.getChannelData(0).set(samples);
      preview.gain = gain;
      gain.gain.value = spot.volume;
      source.connect(gain).connect(audio.destination);
      source.onended = close;
      source.start();
      listen.textContent = 'Stop preview';
      await audio.resume();
    } catch {
      close();
      listen.textContent = 'Sound unavailable · Retry';
    }
  }
  return listen;
}

export function line(...items: HTMLElement[]) {
  const row = make('div', '', 'line');
  row.append(...items);
  return row;
}
export function field(title: string, input: HTMLElement) {
  const l = make('label', title);
  l.append(input);
  return l;
}
export function textField(title: string, value: string, write: (v: string) => void, limit?: number) {
  const input = make('input');
  input.setAttribute('aria-label', title);
  input.value = value;
  if (limit) input.maxLength = limit;
  input.onchange = () => {
    const next = input.value.trim();
    if (limit && !next) input.value = value;
    else write(next);
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter') input.blur();
  };
  return field(title, input);
}
export function choice(title: string, options: [string, string][], value: string, write: (v: string) => void) {
  const input = make('select');
  input.setAttribute('aria-label', title);
  for (const [id, name] of options) input.add(new Option(name, id));
  input.value = value;
  input.onchange = () => write(input.value);
  return field(title, input);
}
export function numberField(
  title: string,
  value: number,
  write: (v: number) => void,
  step = 0.1,
  min = -100000,
  max = 100000,
  short = title,
  preview?: (v: number) => void,
) {
  const wrap = make('label', '', 'number'),
    handle = make('span', short);
  const input = make('input');
  input.type = 'number';
  input.setAttribute('aria-label', title);
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(+value.toFixed(4));
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const apply = () => {
    if (!Number.isFinite(input.valueAsNumber)) {
      input.value = String(value);
      return;
    }
    const next = clamp(input.valueAsNumber);
    input.value = String(next);
    if (next !== value) write(next);
  };
  input.onchange = apply;
  input.onkeydown = (e) => {
    if (e.key === 'Enter') input.blur();
  };
  handle.title = 'Drag to adjust ' + title;
  let drag: { id: number; x: number; start: number; moved: boolean } | undefined;
  wrap.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    if (e.target !== input) e.preventDefault();
    drag = { id: e.pointerId, x: e.clientX, start: Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : value, moved: false };
    (e.target as Element).setPointerCapture(e.pointerId);
  };
  wrap.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 6) return;
    drag.moved = true;
    const next = +clamp(drag.start + Math.round(dx / 3) * step).toFixed(4);
    input.value = String(next);
    preview?.(next);
  };
  wrap.onpointerup = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const moved = drag.moved;
    drag = undefined;
    if (moved) {
      e.preventDefault();
      apply();
    }
  };
  wrap.onpointercancel = wrap.onlostpointercapture = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    if (drag.moved) {
      input.value = String(drag.start);
      preview?.(value);
    }
    drag = undefined;
  };
  wrap.append(handle, input);
  return wrap;
}
export type Edit = (title: string, change: (d: Layout) => void, committed?: () => void) => void;
export function properties(panel: HTMLElement, project: GameProject, doc: Layout, n: Item, edit: Edit, preview: (node: Item) => void) {
  function change(title: string, update: (target: Item, d: Layout) => void) {
    edit(title, (d) =>
      update(
        nodes(d).find((m) => m.id === n.id)!,
        d,
      ),
    );
  }
  if (n.prize && n.prize !== 'model') {
    const options: [string, string][] = [['gold', 'Gold coin'], ['apple', 'Apple'], ['key', 'Key']];
    panel.append(choice('Collectible', options, n.prize, v => change('Change collectible', m => {
      if (['Gold', 'Apple', 'Key'].includes(m.name ?? '')) m.name = v === 'gold' ? 'Gold' : v === 'apple' ? 'Apple' : 'Key';
      m.prize = v as Item['prize'];
    })), make('small', 'Walk close to pick it up. Each one counts once.'));
  }
  if (n.model && !('tiles' in doc) && !n.parent && !n.drive && !n.rule && !n.effect && !n.falling &&
      !nodes(doc).some(child => child.parent === n.id)) {
    panel.append(choice('Collectible', [['', 'Scenery'], ['model', 'Pick up in Play']], n.prize ?? '',
      v => change('Change model pickup', m => {
        if (v) m.prize = 'model';
        else delete m.prize;
      })));
    if (n.collider) panel.append(make('small', 'Remove the collider before making this a pickup.'));
  }
  if (n.opensAt) {
    const count = nodes(doc).filter(m => m.prize).length;
    panel.append(numberField('Open after', n.opensAt, v => change('Set gate count', m => m.opensAt = v), 1, 1, 999),
      make('small', count < n.opensAt ? !count ? 'Nothing to find. The gate starts open.' :
        count === 1 ? 'There is only 1 to find.' : 'There are only ' + count + ' to find.' :
        'There are ' + count + ' to find. The goal waits for this gate too.'));
  }
  if (n.winText) panel.append(textField('Finish message', n.winText, v => change('Set finish message', m => m.winText = v), 64),
    make('small', 'Up to 64 characters. Reach the gold marker to finish.'));
  if (n.soundPoint) {
    panel.append(audition(n.id, n.soundPoint));
    const set = (changeTo: Partial<Spot>) =>
      change('Edit sound point', m => Object.assign(m.soundPoint!, changeTo));
    panel.append(
      make('h3', 'Sound point'),
      choice('Sound', [['chime', 'Wind chimes'], ['bell', 'Harbor bell'], ['birds', 'Bird calls']],
        n.soundPoint.voice, voice => set({voice: voice as Spot['voice']})),
      numberField('Range (m)', n.soundPoint.radius, radius => set({radius}), 1, 1, 60),
      numberField('Volume (%)', 100 * n.soundPoint.volume, level => set({volume: level / 100}), 1, 0, 100),
      make('small', 'Drag the amber marker or enter its position. In Play, walk closer to hear it.'),
    );
  }
  if (n.effect) {
    const rule = n.effectRule;
    const set = (value?: Item['effectRule']) => change('Set effect rule', (o) => {
      if (value) o.effectRule = value;
      else delete o.effectRule;
    });
    panel.append(choice('Start effect', [
      ['always', 'Always'], ['near', 'When near'], ['hit', 'When hit'],
    ], rule?.when ?? 'always', (v) =>
      set(v === 'near' ? { when: 'near', radius: 4 } : v === 'hit' ? { when: 'hit', seconds: 3 } : undefined),
    ));
    if (rule?.when === 'near') {
      panel.append(numberField('Radius (m)', Number.isFinite(rule.radius) ? rule.radius : 4,
        (radius) => set({ when: 'near', radius }), 0.5, 0.5, 100),
        make('p', 'Plays while the player is inside this radius.'));
    } else if (rule?.when === 'hit') {
      panel.append(numberField('Duration (s)', Number.isFinite(rule.seconds) ? rule.seconds : 3,
        (seconds) => set({ when: 'hit', seconds }), 0.5, 0.5, 30),
        make('p', 'Tap the object in Play or walk into its solid collider. Each hit restarts the effect.'));
    }
  }
  const count = subtree(doc, new Set([n.id])).length - 1;
  panel.append(
    textField('Name', label(n), (v) => change('Rename object', (m) => (m.name = v))),
    make('h3', 'Transform'),
    make(
      'small',
      count
        ? 'Also moves ' + count + ' nested objects.'
        : n.parent
          ? 'Relative to its parent.'
          : 'World coordinates in meters.',
    ),
  );
  for (const key of ['position', 'rotation', 'scale'] as const) {
    if (n.soundPoint && key !== 'position') continue;
    const angle = key === 'rotation';
    const values = angle
      ? (new T.Euler().setFromQuaternion(new T.Quaternion().fromArray(n.rotation)).toArray().slice(0, 3) as number[])
      : n[key];
    const name = key[0].toUpperCase() + key.slice(1);
    function adjust(m: Item, i: number, next: number) {
      if (angle) {
        const e = new T.Euler().setFromQuaternion(new T.Quaternion().fromArray(m.rotation));
        e[(['x', 'y', 'z'] as const)[i]] = T.MathUtils.degToRad(next);
        m.rotation = new T.Quaternion().setFromEuler(e).toArray();
      } else {
        m[key] = [...m[key]];
        m[key][i] = next;
      }
    }
    panel.append(
      make('p', name + (angle ? ' · degrees' : '')),
      line(
        ...values.map((v, i) =>
          numberField(
            name + ' ' + 'XYZ'[i],
            angle ? T.MathUtils.radToDeg(v) : v,
            (next) => change('Change ' + key, (m) => adjust(m, i, next)),
            angle ? 1 : 0.1,
            key === 'scale' ? 0.01 : undefined,
            undefined,
            'XYZ'[i],
            (next) => {
              const draft = { ...n };
              adjust(draft, i, next);
              preview(draft);
            },
          ),
        ),
      ),
    );
  }
  if (n.soundPoint || n.patrolPath || n.prize || n.opensAt || n.winText) return;
  if (n.parent === null && !n.light) {
    panel.append(
      make('h3', 'Handling'),
      choice(
        'Vehicle preset',
        [['', 'No driver'], ...Object.values(VEHICLE_ARCHETYPE_SPECS).map((v) => [v.id, v.label] as [string, string])],
        n.drive?.preset ?? '',
        (v) =>
          change('Change vehicle', (m) => {
            if (v) m.drive = { preset: v as Drive['preset'], grip: m.drive?.grip ?? 1 };
            else delete m.drive;
          }),
      ),
    );
    if (n.drive) {
      const tuning = spec(n.drive);
      panel.append(
        numberField(
          'Grip',
          n.drive.grip,
          (v) => change('Tune grip', (m) => (m.drive!.grip = v)),
          0.01,
          ...HANDLING_GRIP_RANGE,
        ),
        make(
          'p',
          'Grip changes cornering and drift for this vehicle. Limit ' +
            tuning.latAccel.toFixed(1) +
            ' m/s² · top speed ' +
            Math.round(tuning.maxSpeed * 3.6) +
            ' km/h.',
        ),
      );
    }
  }
  if (!n.group && !n.model) {
    const input = make('input');
    input.type = 'color';
    input.value = (n.light ?? n.surface).color;
    const shared = nodes(doc).filter((m) => n.preset && n.preset === m.preset).length;
    input.onchange = () =>
      change('Change color', (m, d) => {
        if (m.light) m.light.color = input.value;
        else
          for (const other of nodes(d))
            if (m === other || (m.preset && m.preset === other.preset)) other.surface.color = input.value;
      });
    panel.append(make('h3', n.light ? 'Light' : 'Surface'), field('Color', input));
    if (shared) panel.append(make('p', 'Shared by ' + shared + ' objects using ' + n.preset + '.'));
    if (n.light)
      panel.append(
        numberField(
          'Intensity',
          n.light.intensity,
          (v) => change('Change intensity', (m) => (m.light!.intensity = v)),
          0.1,
          0,
        ),
      );
    else
      for (const key of ['roughness', 'metalness'] as const)
        panel.append(
          numberField(
            key,
            n.surface[key],
            (v) =>
              change('Change ' + key, (m, d) => {
                for (const other of nodes(d))
                  if (m === other || (m.preset && m.preset === other.preset)) other.surface[key] = v;
              }),
            0.01,
            0,
            1,
          ),
        );
  }
  if (n.model) {
    const options = Object.entries(project.manifest.assets)
      .filter(([, a]) => a.kind === 'model')
      .map(([id, a]) => [projectRef(a.kind, id), a.name] as [string, string]);
    if (!options.some(([id]) => id === n.model)) options.unshift([n.model, 'Missing model']);
    panel.append(choice('Model', options, n.model, (v) => change('Replace model', (m) => (m.model = v))));
  }
  if (!n.light && !n.prop && !n.group)
    panel.append(
      button(
        n.collider ? 'Remove collider' : 'Add collider',
        () =>
          change('Change collision', (m) => {
            if (m.collider) delete m.collider;
            else m.collider = { size: [1, 1, 1], offset: [0, 0, 0] };
          }),
        '',
        'subtle',
      ),
    );
}
