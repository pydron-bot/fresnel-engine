import type { GameProject } from '../../../src/experimental/projectStore';
import { Session, renderWave } from './audio';
import { choices, curves, knobs, slot, preset, presets, type SoundRef } from './document';
import { spectrum, hasGain } from './spectrum';
import { DeskProject } from './session';
import './desk.css';

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const e = document.createElement(tag);
  e.textContent = text;
  e.className = className;
  return e;
}
function button(text: string, run: () => void, title = text) {
  const b = node('button', text);
  b.setAttribute('aria-label', title);
  b.onclick = run;
  // Chromium can suppress the synthetic click immediately after moving a
  // point on the scope. Claim only a stationary, completed single tap.
  let start: Touch | undefined;
  b.ontouchstart = (e) => {
    start = e.touches.length === 1 ? e.touches[0] : undefined;
  };
  b.ontouchcancel = () => {
    start = undefined;
  };
  b.ontouchmove = (e) => {
    const p = e.touches[0];
    if (start && (e.touches.length !== 1 || Math.hypot(p.clientX - start.clientX, p.clientY - start.clientY) > 9))
      start = undefined;
  };
  b.addEventListener(
    'touchend',
    (e) => {
      const from = start,
        p = e.changedTouches[0];
      start = undefined;
      if (
        !from ||
        !p ||
        !e.cancelable ||
        e.touches.length ||
        p.identifier !== from.identifier ||
        Math.hypot(p.clientX - from.clientX, p.clientY - from.clientY) > 9
      )
        return;
      if (!b.contains(document.elementFromPoint(p.clientX, p.clientY))) return;
      e.preventDefault();
      b.click();
    },
    { passive: false },
  );
  return b;
}
function toggle(text: string, on: boolean, run: () => void) {
  const b = button(text, run);
  b.setAttribute('aria-pressed', String(on));
  return b;
}
function row(...items: HTMLElement[]) {
  const r = node('div', '', 'mix-row');
  r.append(...items);
  return r;
}
function choose(label: string, options: string[], value: string, run: (v: string) => void) {
  const select = node('select');
  select.setAttribute('aria-label', label);
  for (const v of options) select.add(new Option(v, v));
  select.value = value;
  select.onchange = () => run(select.value);
  return select;
}

export async function soundDesk(project: GameProject, id?: string) {
  const desk = new DeskProject(project, id);
  const c = new AudioContext();
  const dialog = node('dialog', '', 'mix-desk');
  dialog.setAttribute('aria-label', 'Sound desk');
  const body = node('div', '', 'mix-body'),
    notice = node('div', '', 'mix-note');
  notice.setAttribute('role', 'status');
  let track = 0,
    band = 1,
    dry = false,
    pending = false,
    master = false;
  let until = Infinity;
  let active: Session | undefined,
    frame = 0,
    scope: ReturnType<typeof spectrum> | undefined;
  const report = (s: string) => {
    notice.textContent = s;
  };
  const current = () => desk.file.tracks[track];
  const title = () => desk.names.get(current()?.source) ?? 'Missing audio';
  const serial = () => JSON.stringify(desk.file);
  const undo = button('↶', () => step(false), 'Undo');
  const redo = button('↷', () => step(true), 'Redo');
  const save = button('Save', () =>
    run('Saving…', async () => {
      await desk.save();
      report('Saved in project');
    }),
  );
  const play = button('▶ Play', () => (active ? stop() : run('Starting…', start)), 'Play or stop');
  play.className = 'primary';
  const done = button('Done', () => closeDesk());
  const headings = node('div', '', 'mix-top');
  headings.append(row(node('h2', 'Sound desk'), undo, redo, save, done));
  const transport = row(
    play,
    button('Before', compare),
    button('Mix WAV', () => bounce(-1)),
    button('Channel WAV', () => bounce(track)),
  );
  const before = transport.children[1] as HTMLButtonElement;
  const meter = node('meter');
  meter.min = -60;
  meter.max = 0;
  meter.value = -60;
  meter.setAttribute('aria-label', 'Level in dB');
  const readout = node('small', '— dB');
  const target = button(
    'Channel',
    () => {
      master = !master;
      target.textContent = master ? 'Master' : 'Channel';
    },
    'Toggle channel or master meter',
  );
  headings.append(transport, row(target, meter, readout), notice);
  const upload = node('input');
  upload.type = 'file';
  upload.accept = 'audio/*';
  upload.multiple = true;
  upload.hidden = true;
  upload.onchange = () => {
    const files = Array.from(upload.files ?? []);
    upload.value = '';
    if (files.length) add(files);
  };
  dialog.append(headings, upload, body);
  function refresh() {
    play.textContent = active ? '■ Stop' : '▶ Play';
    before.setAttribute('aria-pressed', String(dry));
    before.textContent = dry ? 'After' : 'Before';
    before.setAttribute('aria-label', before.textContent);
    before.title = dry ? 'Hear the effects again' : 'Bypass all effects';
    undo.disabled = !desk.undoable;
    redo.disabled = !desk.redoable;
    save.disabled = !desk.dirty;
    for (const b of transport.querySelectorAll('button')) b.disabled = !current();
  }
  async function run(label: string, action: () => Promise<void>) {
    if (pending) return;
    pending = true;
    dialog.inert = true;
    report(label);
    try {
      await action();
    } catch (e) {
      report(e instanceof Error ? e.message : String(e));
    } finally {
      pending = false;
      dialog.inert = false;
      refresh();
    }
  }
  function stop() {
    active?.dispose();
    active = undefined;
    meter.value = -60;
    readout.textContent = '— dB';
    refresh();
  }
  async function start() {
    stop();
    await c.resume();
    const session = new Session(c, desk.file, desk.buffers, -1, report);
    active = session;
    try {
      await session.ready;
      if (dry) session.rack(true);
      until = session.play() ?? Infinity;
      report(dry ? 'Before · effects bypassed' : 'Playing the mix');
    } catch (e) {
      stop();
      throw e;
    }
  }
  function compare() {
    dry = !dry;
    active?.rack(dry);
    report(dry ? 'Before · effects bypassed' : 'After · effects on');
    refresh();
  }
  function add(inputs: (File | SoundRef)[]) {
    void run('Loading audio…', async () => {
      await c.resume();
      stop();
      try {
        for (const input of inputs) {
          await desk.add(c, input);
          track = desk.file.tracks.length - 1;
          band = 1;
        }
      } finally {
        draw();
      }
      await start();
    });
  }
  function bounce(i: number) {
    void run('Rendering WAV…', async () => {
      stop();
      const wav = await renderWave(desk.file, desk.buffers, i, report);
      const link = node('a');
      link.download = i < 0 ? 'Mix.wav' : 'Channel-' + (i + 1) + '.wav';
      link.href = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
      dialog.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      report(i < 0 ? 'Mix WAV · effects included' : 'Channel WAV · isolated with effects');
    });
  }
  function step(forward: boolean) {
    stop();
    desk.step(forward);
    draw();
    report(forward ? 'Redone' : 'Undone');
  }
  function change(edit: () => void) {
    const prev = serial();
    edit();
    desk.record(prev);
    draw();
  }
  function slider(
    label: string,
    v: number,
    min: number,
    max: number,
    step: number,
    set: (v: number) => void,
    format = (v: number) => String(v),
  ) {
    const line = node('label', '', 'mix-fader'),
      f = node('input'),
      value = node('output', format(v));
    f.type = 'range';
    f.setAttribute('aria-label', label);
    f.min = String(min);
    f.max = String(max);
    f.step = String(step);
    f.value = String(v);
    let initial = '';
    f.oninput = () => {
      initial ||= serial();
      set(f.valueAsNumber);
      value.textContent = format(f.valueAsNumber);
    };
    f.onchange = () => {
      if (initial) desk.record(initial);
      initial = '';
      refresh();
    };
    line.append(node('span', label), f, value);
    return line;
  }
  function draw() {
    scope = undefined;
    const tracks = desk.file.tracks;
    track = Math.max(0, Math.min(tracks.length - 1, track));
    const t = current();
    band = Math.min(band, (t?.bands.length ?? 1) - 1);
    const sources = choose('Project sound', ['Project sound', ...desk.names.keys()], 'Project sound', (v) => {
      if (v !== 'Project sound') add([v as SoundRef]);
    });
    for (const option of [...sources.options].slice(1)) {
      const ref = option.value as SoundRef;
      option.textContent = (ref.startsWith('ref:music:') ? 'Song · ' : 'Audio · ') + desk.names.get(ref);
    }
    sources.disabled = !desk.names.size;
    const addFile = button('+ Audio', () => upload.click());
    const input = row(addFile, sources);
    body.replaceChildren(input);
    refresh();
    if (!t) {
      const drop = node('button', '', 'mix-drop');
      drop.append(
        node('b', 'Drop a sound here'),
        node('span', 'Choose audio from your device or add a song from this project.'),
      );
      drop.onclick = () => upload.click();
      body.append(drop);
      return;
    }
    const tabs = node('div', '', 'mix-tabs');
    tracks.forEach((s, i) => {
      const b = toggle(i + 1 + '  ' + (desk.names.get(s.source) ?? 'Missing'), i === track, () => {
        track = i;
        band = 0;
        draw();
      });
      tabs.append(b);
    });
    body.append(tabs);
    tabs.scrollLeft = Math.max(0, (tabs.children[track] as HTMLElement).offsetLeft - tabs.clientWidth / 4);
    const channel = node('section', '', 'mix-ch');
    const lev = () => active?.levels(track);
    const remove = button(
      '×',
      () =>
        change(() => {
          stop();
          tracks.splice(track, 1);
        }),
      'Remove channel',
    );
    channel.append(
      row(
        node('b', title()),
        toggle('Mute', t.mute, () =>
          change(() => {
            t.mute = !t.mute;
            lev();
          }),
        ),
        toggle('Solo', t.solo, () =>
          change(() => {
            t.solo = !t.solo;
            lev();
          }),
        ),
        remove,
      ),
      slider(
        'Volume',
        t.volume,
        0,
        2,
        0.01,
        (v) => {
          t.volume = v;
          lev();
        },
        (v) => (v ? (20 * Math.log10(v)).toFixed(1) + ' dB' : '−∞'),
      ),
      slider(
        'Pan',
        t.side,
        -1,
        1,
        0.01,
        (v) => {
          t.side = v;
          lev();
        },
        (v) => (v ? (v < 0 ? 'L ' : 'R ') + Math.round(Math.abs(v) * 100) : 'Center'),
      ),
    );
    const eq = t.rack.find((s) => s.name === 'Equalizer')!;
    const tune = () => active?.rack();
    const sync = () => active?.rack(dry);
    const section = node('section', '', 'mix-eq');
    const presetPicker = choose('Channel preset', ['Preset', ...presets], 'Preset', (name) => {
      if (name === 'Preset') return;
      change(() => {
        Object.assign(t, preset(name));
        band = 1;
        sync();
      });
    });
    const canvas = node('canvas');
    canvas.setAttribute('aria-label', 'Drag equalizer points to change frequency and gain');
    const summary = node('output');
    let gesture = '';
    const stamp = () => {
      const b = t.bands[band];
      summary.textContent = b.hz + ' Hz' + (hasGain(b) ? ' · ' + b.gain + ' dB' : '');
    };
    stamp();
    scope = spectrum(
      canvas,
      t.bands,
      band,
      () => {
        gesture = serial();
      },
      (i) => {
        band = i;
        tune();
        stamp();
      },
      (cancel) => {
        if (cancel) {
          t.bands = JSON.parse(gesture).tracks[track].bands;
          tune();
        } else desk.record(gesture);
        // Keep the capture target until the browser delivers touchend.
        requestAnimationFrame(() => {
          if (dialog.open) draw();
        });
      },
    );
    const selected = t.bands[band];
    const strip = row(
      choose(
        'Band',
        t.bands.map((_, i) => 'Band ' + (i + 1)),
        'Band ' + (band + 1),
        (v) => {
          band = Number(v.split(' ')[1]) - 1;
          draw();
        },
      ),
      choose('Filter', curves, selected.kind, (v) =>
        change(() => {
          selected.kind = v as typeof selected.kind;
          tune();
        }),
      ),
      toggle(selected.on ? 'On' : 'Off', selected.on, () =>
        change(() => {
          selected.on = !selected.on;
          tune();
        }),
      ),
    );
    const plus = button(
      '+',
      () =>
        change(() => {
          t.bands.push({ kind: 'bell', hz: 500, gain: 2, q: 1, on: true });
          band = t.bands.length - 1;
          tune();
        }),
      'Add band',
    );
    const minus = button(
      '−',
      () =>
        change(() => {
          t.bands.splice(band, 1);
          tune();
        }),
      'Delete band',
    );
    plus.disabled = t.bands.length === 8;
    minus.disabled = t.bands.length === 1;
    strip.append(plus, minus);
    section.append(row(node('h3', 'Equalizer'), summary, presetPicker), canvas, strip);
    const details = node('details');
    details.append(
      node('summary', 'Fine tune'),
      slider('Hertz', selected.hz, 20, 20000, 1, (v) => {
        selected.hz = v;
        tune();
        stamp();
      }),
    );
    if (hasGain(selected))
      details.append(
        slider('Gain', selected.gain, -18, 18, 0.1, (v) => {
          selected.gain = v;
          tune();
          stamp();
        }),
      );
    if (['bell', 'notch'].includes(selected.kind))
      details.append(
        slider('Q', selected.q, 0.1, 16, 0.1, (v) => {
          selected.q = v;
          tune();
        }),
      );
    section.append(details);
    const stack = node('section', '', 'mix-stack');
    const addEffect = choose('Add effect', ['+ Effect', ...Object.keys(knobs).slice(1)], '+ Effect', (v) => {
      if (v !== '+ Effect')
        change(() => {
          t.rack.push(slot(v));
          sync();
        });
    });
    addEffect.disabled = t.rack.length >= 12;
    stack.append(row(node('h3', 'Effect order'), addEffect));
    t.rack.forEach((s, i) => {
      const fx = node('div', '', 'mix-effect');
      const move = (d: number) =>
        change(() => {
          t.rack.splice(i, 1);
          t.rack.splice(i + d, 0, s);
          sync();
        });
      const up = button('↑', () => move(-1), 'Move ' + s.name + ' up'),
        down = button('↓', () => move(1), 'Move ' + s.name + ' down');
      up.disabled = !i;
      down.disabled = i === t.rack.length - 1;
      const controls = row(
        node('b', s.name),
        toggle(s.on ? 'On' : 'Off', s.on, () =>
          change(() => {
            s.on = !s.on;
            sync();
          }),
        ),
        up,
        down,
      );
      if (s !== eq)
        controls.append(
          button(
            '×',
            () =>
              change(() => {
                t.rack.splice(i, 1);
                sync();
              }),
            'Remove ' + s.name,
          ),
        );
      fx.append(controls);
      if (choices[s.name])
        fx.append(
          row(
            node('b', 'Mode'),
            choose('Mode', [...choices[s.name]], s.mode ?? choices[s.name][0], (v) =>
              change(() => {
                s.mode = v;
                sync();
              }),
            ),
          ),
        );
      for (const [key, [a, b, d]] of Object.entries(knobs[s.name]))
        fx.append(
          slider(key, s.values[key] ?? knobs[s.name][key][3], a, b, d, (v) => {
            s.values[key] = v;
            active?.rack();
          }),
        );
      stack.append(fx);
    });
    body.append(channel, section, stack);
  }
  dialog.ondragover = (e) => {
    e.preventDefault();
  };
  dialog.ondrop = (e) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length) add(files);
  };
  function closeDesk() {
    if (!pending && (!desk.dirty || confirm('Discard unsaved mix changes?'))) dialog.close();
  }
  dialog.oncancel = (e) => {
    e.preventDefault();
    closeDesk();
  };
  dialog.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      step(e.shiftKey);
    }
  };
  let last = -100;
  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    if (pending || now - last < 40) return;
    last = now;
    if (active && c.currentTime >= until) stop();
    const m = active?.listen(master ? -1 : track);
    if (m) {
      const r = m.read();
      meter.value = r.level;
      readout.textContent = r.truePeak.toFixed(1) + ' dBTP · ' + r.momentary.toFixed(1) + ' LUFS';
    }
    scope?.(c.sampleRate, m?.readSpectrum());
  }
  document.body.append(dialog);
  dialog.showModal();
  await run('Opening mix…', async () => {
    await desk.open(c);
    report(id ? 'Project mix' : 'New mix');
  });
  draw();
  tick(0);
  await new Promise<void>((resolve) => (dialog.onclose = () => resolve()));
  cancelAnimationFrame(frame);
  stop();
  dialog.remove();
  await c.close();
}
