import type { GameProject } from 'fresnel-engine/experimental';
import { ask, button, make } from '../project/sheet';
import { choice, numberField, textField } from '../shell/fields';
import {
  checkMotion,
  isolated,
  isPlane,
  motions,
  skeleton,
  walkingGraph,
  type MotionFile,
  type Layer,
  type Link,
} from './document';
import { preview } from './preview';
import { borrow } from './borrow';
import { blendPad } from './plane';
import './motion.css';

function row(...parts: HTMLElement[]) {
  const r = make('div', '', 'motionRow');
  r.append(...parts);
  return r;
}
function select(name: string, values: string[], value: string, change: (s: string) => void) {
  return choice(
    name,
    values.map((v) => [v, v || 'None']),
    value,
    change,
  );
}
function toggle(label: string, value: boolean, change: (v: boolean) => void) {
  const b = button(label + (value ? ' · On' : ' · Off'), () => change(!value), label);
  b.setAttribute('aria-pressed', String(value));
  return b;
}
function spare(names: string[], stem: string) {
  let name = stem;
  for (let i = 2; names.includes(name); i++) name = stem + ' ' + i;
  return name;
}
function rename(l: Layer, key: string, name: string) {
  if (!name || name in l.states || name === '*') throw Error('Choose a distinct state name.');
  l.states = Object.fromEntries(Object.entries(l.states).map(([id, s]) => [id === key ? name : id, s]));
  if (l.start === key) l.start = name;
  for (const s of Object.values(l.states)) if (s.next === key) s.next = name;
  for (const t of l.transitions) {
    if (t.from === key) t.from = name;
    if (t.to === key) t.to = name;
  }
}

export async function editMotion(project: GameProject, id?: string) {
  const doc = id ? project.manifest.documents[id] : null;
  const name = doc?.name ?? (await ask('New motion graph', 'Name', 'Walk and sit', 'Create'));
  if (!name) return;
  let file = id ? await project.read<MotionFile>(id) : walkingGraph();
  const saved = JSON.stringify(file);
  const dialog = make('dialog', '', 'motionDesk'),
    top = make('header'),
    stage = make('section', '', 'motionView'),
    side = make('section', '', 'motionSide');
  dialog.setAttribute('aria-label', 'Motion graph');
  let layer = 0,
    selected = file.layers[0].start,
    tab = 'States',
    accepted = false;
  const error = make('div', '', 'motionError');
  error.setAttribute('role', 'alert');
  const body = make('div', '', 'motionFields'),
    tabs = make('nav');
  const save = button(
    'Save',
    () => {
      accepted = true;
      dialog.close();
    },
    'Save graph',
    'primary',
  );
  let showLink: Link | undefined;
  const history: { file: MotionFile; layer: number; selected: string }[] = [];
  const undo = button(
    'Undo',
    () => {
      const prior = history.pop();
      if (prior) {
        ({ file, layer, selected } = prior);
        draw();
      }
    },
    'Undo graph edit',
  );
  const cancel = button('Close', () => dialog.close(), 'Close graph');
  const heading = make('strong', name);
  top.append(heading, undo, cancel, save);
  side.append(tabs, error, body);
  dialog.append(top, stage, side);
  document.body.append(dialog);
  dialog.showModal();
  let live: ReturnType<typeof preview>;
  try {
    live = preview(stage);
  } catch (e) {
    dialog.remove();
    throw e;
  }
  function fault(e: unknown) {
    error.textContent = e instanceof Error ? e.message : String(e);
  }
  function update(fn: () => void) {
    const prior = { file: structuredClone(file), layer, selected };
    try {
      fn();
      history.push(prior);
      if (history.length > 30) history.shift();
      draw();
    } catch (e) {
      ({ file, layer, selected } = prior);
      draw();
      fault(e);
    }
  }
  function draw(reset = false) {
    const focus = dialog.contains(document.activeElement)
      ? document.activeElement?.getAttribute('aria-label')
      : null;
    const scroll = reset ? 0 : body.scrollTop;
    const l = file.layers[layer];
    if (!l.states[selected]) selected = l.start;
    const path = new Set([l.start]);
    for (const here of path) {
      const next = l.states[here]?.next;
      if (next && l.states[next]) path.add(next);
      for (const edge of l.transitions) if (edge.from === here && l.states[edge.to]) path.add(edge.to);
    }
    const keys = [...new Set([...path, ...Object.keys(l.states)])],
      s = l.states[selected],
      params = Object.keys(file.params);
    const numbers = params.filter((k) => typeof file.params[k] === 'number');
    const clips = motions(file).names;
    undo.disabled = !history.length;
    tabs.replaceChildren(
      ...['States', 'Transitions', 'Layers', 'Parameters'].map((key) => {
        const b = button(
          key,
          () => {
            tab = key;
            draw(true);
          },
          key,
        );
        b.setAttribute('aria-pressed', String(tab === key));
        return b;
      }),
    );
    try {
      checkMotion(file);
      const outgoing = l.transitions.filter((t) => t.from === selected || t.from === '*');
      if (!showLink || !outgoing.includes(showLink)) showLink = outgoing[0];
      const audition = tab === 'States' && s.motion && typeof s.motion === 'object' && isPlane(s.motion);
      live.load(file, l, selected, audition ? undefined : showLink);
      error.textContent = isolated(file).join(' ');
      save.disabled = false;
    } catch (e) {
      fault(e);
      save.disabled = true;
    }
    const strip = make('div', '', 'motionStrip');
    for (const key of keys) {
      const state = l.states[key],
        next = [
          state.next,
          ...l.transitions.filter((t) => t.from === key || t.from === '*').map((t) => t.to),
        ].filter(Boolean);
      const b = button(
        '',
        () => {
          selected = key;
          draw(true);
        },
        'State ' + key,
      );
      b.setAttribute('aria-pressed', String(selected === key));
      b.append(
        make('small', key === l.start ? 'START' : l.name),
        make('strong', key),
        make('small', next.length ? '→ ' + next.join(', ') : 'End'),
      );
      strip.append(b);
    }
    const pick = select(
      'Layer',
      file.layers.map((x) => x.name),
      l.name,
      (v) => {
        layer = file.layers.findIndex((x) => x.name === v);
        selected = file.layers[layer].start;
        draw(true);
      },
    );
    const addState = button(
      '+ State',
      () =>
        update(() => {
          selected = spare(keys, 'New state');
          l.states[selected] = { motion: 'Idle' };
          tab = 'States';
        }),
      'Add state',
    );
    body.replaceChildren(row(pick, addState), strip);
    if (tab === 'States') {
      const blend = typeof s.motion === 'object' ? s.motion : null;
      const clip = typeof s.motion === 'string' ? s.motion : '';
      body.append(
        row(
          textField('State name', selected, (next) => {
            if (next !== selected)
              update(() => {
                rename(l, selected, next);
                selected = next;
              });
          }),
          button(l.start === selected ? 'Start state' : 'Make start', () =>
            update(() => {
              l.start = selected;
            }),
          ),
        ),
      );
      const modes = [
        'Clip',
        ...(numbers.length ? ['Blend'] : []),
        'Blend 2D',
        ...(layer ? ['Pass through'] : []),
      ];
      body.append(
        select(
          'Motion',
          modes,
          blend ? (isPlane(blend) ? 'Blend 2D' : 'Blend') : clip ? 'Clip' : 'Pass through',
          (mode) =>
            update(() => {
              if (mode === 'Blend 2D') {
                while (numbers.length < 2) {
                  const key = spare(Object.keys(file.params), numbers.length ? 'energy' : 'speed');
                  numbers.push(key);
                  file.params[key] = 0;
                }
                s.motion = {
                  by: [numbers[0], numbers[1]],
                  at: [
                    [0, 0, 'Idle'],
                    [1.6, 0, 'Walk'],
                    [0, 1, 'Cheer'],
                    [1.6, 1, 'Run'],
                  ],
                };
              } else
                s.motion =
                  mode === 'Blend'
                    ? {
                        by: numbers[0],
                        at: [
                          [0, 'Idle'],
                          [1.6, 'Walk'],
                        ],
                      }
                    : mode === 'Clip'
                      ? 'Idle'
                      : null;
              delete s.next;
            }),
        ),
      );
      if (blend && isPlane(blend)) {
        const axis = (n: 0 | 1) =>
          select(
            n ? 'Y axis' : 'X axis',
            numbers.filter((k) => k !== blend.by[1 - n]),
            blend.by[n],
            (v) => update(() => (blend.by[n] = v)),
          );
        body.append(row(axis(0), axis(1)));
        if (!save.disabled) body.append(blendPad(blend, file.params, live.sample));
        body.append(make('small', 'Drag the ring to preview. Set starting values in Parameters.'));
        blend.at.forEach(([x, y, key], i) => {
          const id = String(i + 1);
          const remove = button('−', () => update(() => blend.at.splice(i, 1)), 'Remove clip ' + id);
          remove.disabled = blend.at.length === 1;
          body.append(
            row(
              numberField('X ' + id, x, (v) => update(() => (blend.at[i][0] = v))),
              numberField('Y ' + id, y, (v) => update(() => (blend.at[i][1] = v))),
              select('Clip ' + id, clips, key, (v) => update(() => (blend.at[i][2] = v))),
              remove,
            ),
          );
        });
        const add = button('+ Clip', () =>
          update(() => blend.at.push([Math.max(...blend.at.map((p) => p[0])) + 1, 0, 'Run'])),
        );
        add.disabled = blend.at.length >= 32;
        body.append(add);
      } else if (blend) {
        body.append(select('Blend by', numbers, blend.by, (v) => update(() => (blend.by = v))));
        blend.at.forEach(([point, key], i) => {
          const remove = button('−', () => update(() => blend.at.splice(i, 1)), 'Remove clip ' + (i + 1));
          remove.disabled = blend.at.length === 1;
          body.append(
            row(
              numberField('At ' + (i + 1), point, (v) =>
                update(() => {
                  blend.at[i][0] = v;
                }),
              ),
              select('Clip ' + (i + 1), clips, key, (v) => update(() => (blend.at[i][1] = v))),
              remove,
            ),
          );
        });
        const add = button('+ Clip', () => update(() => blend.at.push([blend.at.at(-1)![0] + 1, 'Run'])));
        add.disabled = blend.at.length >= 32;
        body.append(add);
      } else if (clip)
        body.append(
          select('Clip', clips, clip, (v) =>
            update(() => {
              s.motion = v;
              delete s.next;
            }),
          ),
        );
      if (s.next || (clip && !motions(file).get(clip).loop)) {
        body.append(
          row(
            select('At end', ['', ...keys], s.next ?? '', (v) =>
              update(() => {
                if (v) s.next = v;
                else delete s.next;
              }),
            ),
            numberField('Fade at end (s)', s.fade ?? 0.2, (v) => update(() => (s.fade = v)), 0.05, 0, 10),
          ),
        );
      }
      const joints = button(
        'Joint motion',
        async () => {
          try {
            const { editTake } = await import('./takeEditor');
            const resume = live.suspend();
            const data = await editTake(clips, file.clips).finally(resume);
            if (!data || !dialog.open) return;
            update(() => {
              file.clips.push(data);
              s.motion = data.name;
              delete s.next;
              checkMotion(file);
            });
          } catch (e) {
            fault(e);
          }
        },
        '',
        'primary',
      );
      const take = button('Import clip', async () => {
        try {
          const data = await borrow(clips);
          if (data && dialog.open)
            update(() => {
              file.clips.push(data);
              s.motion = data.name;
              delete s.next;
            });
        } catch (e) {
          fault(e);
        }
      });
      const remove = button('Delete state', () =>
        update(() => {
          delete l.states[selected];
          l.transitions = l.transitions.filter((t) => t.from !== selected && t.to !== selected);
          for (const state of Object.values(l.states)) if (state.next === selected) delete state.next;
          if (l.start === selected) l.start = Object.keys(l.states)[0];
          selected = l.start;
        }),
      );
      remove.disabled = keys.length < 2;
      body.append(
        row(joints, take, remove),
        make('small', 'Joint motion edits local JSON. Import clip takes GLB or BVH.'),
      );
    } else if (tab === 'Transitions') {
      body.append(
        make('p', 'From ' + selected + ' · Preview tests one link at 0.50 s. Play tests all links in order.'),
      );
      const condition = (t: Link, key: string) => {
        t.when = { [key]: typeof file.params[key] === 'boolean' ? true : { above: 0 } };
      };
      l.transitions.forEach((t, i) => {
        if (t.from !== selected && t.from !== '*') return;
        const panel = make('div', '', 'motionLink');
        const key = Object.keys(t.when)[0],
          test = t.when[key],
          index = String(i + 1);
        panel.append(
          row(
            select('To ' + index, keys, t.to, (v) => update(() => (t.to = v))),
            numberField('Fade ' + index + ' (s)', t.fade, (v) => update(() => (t.fade = v)), 0.05, 0, 10),
          ),
        );
        const pick = select('When ' + index, params, key, (v) => update(() => condition(t, v)));
        if (typeof test === 'boolean')
          panel.append(
            row(
              pick,
              toggle('Is on', test, (v) => update(() => (t.when[key] = v))),
            ),
          );
        else {
          const op = test.above !== undefined ? 'above' : test.below !== undefined ? 'below' : 'is';
          panel.append(
            row(
              pick,
              select('Test ' + index, ['above', 'below', 'is'], op, (v) =>
                update(() => (t.when[key] = { [v]: test[op] })),
              ),
              numberField('Value ' + index, test[op]!, (v) => update(() => (t.when[key] = { [op]: v }))),
            ),
          );
        }
        const first = button('Test first', () =>
          update(() => {
            l.transitions.splice(i, 1);
            l.transitions.unshift(t);
          }),
        );
        first.disabled = l.transitions.find((x) => x.from === selected || x.from === '*') === t;
        const testLink = button(
          'Preview → ' + t.to,
          () => {
            showLink = t;
            draw();
          },
          'Preview link ' + index,
        );
        testLink.setAttribute('aria-pressed', String(showLink === t));
        panel.append(
          testLink,
          row(
            first,
            button('Delete link', () => update(() => l.transitions.splice(i, 1))),
          ),
        );
        body.append(panel);
      });
      const add = button(
        '+ Transition',
        () =>
          update(() => {
            const t: Link = { from: selected, to: keys.find((k) => k !== selected)!, when: {}, fade: 0.2 };
            condition(t, params[0]);
            l.transitions.push(t);
            showLink = t;
          }),
        'Add transition',
      );
      add.disabled = keys.length < 2 || !params.length;
      body.append(add);
    } else if (tab === 'Layers') {
      const input = textField('Layer name', l.name, (v) =>
        update(() => {
          if (file.layers.some((a) => a !== l && a.name === v)) throw Error('That name is in use.');
          l.name = v;
        }),
      );
      body.append(input);
      if (layer) {
        body.append(
          row(
            select('Root bone', ['', ...skeleton.names], l.bones?.[0] ?? '', (v) =>
              update(() => {
                if (v) l.bones = [v];
                else delete l.bones;
              }),
            ),
            numberField('Weight', l.weight ?? 1, (v) => update(() => (l.weight = v)), 0.05, 0, 1),
          ),
          toggle('Additive', !!l.add, (v) => update(() => (l.add = v))),
          button('Delete layer', () =>
            update(() => {
              file.layers.splice(layer, 1);
              layer = 0;
              selected = file.layers[0].start;
            }),
          ),
        );
      } else
        body.append(
          make('p', 'The body layer moves the whole character. Add a layer for a branch of the skeleton.'),
        );
      body.append(
        button(
          '+ Layer',
          () =>
            update(() => {
              file.layers.push({
                name: spare(
                  file.layers.map((v) => v.name),
                  'Upper body',
                ),
                bones: ['chest'],
                states: { Relax: { motion: 'IdleFold' } },
                start: 'Relax',
                transitions: [],
                weight: 1,
              });
              layer = file.layers.length - 1;
              selected = 'Relax';
            }),
          'Add layer',
        ),
      );
    } else {
      body.append(
        make('p', 'Set the starting values. In Play, movement controls speed and the seat controls seated.'),
      );
      for (const k of params) {
        const v = file.params[k],
          remove = button(
            '−',
            () =>
              update(() => {
                if (
                  file.layers.some(
                    (x) =>
                      x.transitions.some((t) => k in t.when) ||
                      Object.values(x.states).some(
                        (s) =>
                          s.motion &&
                          typeof s.motion === 'object' &&
                          (isPlane(s.motion) ? s.motion.by.includes(k) : s.motion.by === k),
                      ),
                  )
                )
                  throw Error('Change links and blends that use ' + k + ' first.');
                delete file.params[k];
              }),
            'Remove ' + k,
          );
        body.append(
          row(
            typeof v === 'number'
              ? numberField(k, v, (n) => update(() => (file.params[k] = n)))
              : toggle(k, v, (n) => update(() => (file.params[k] = n))),
            remove,
          ),
        );
      }
      const add = (label: string, start: number | boolean) =>
        button('+ ' + label, async () => {
          const k = await ask('Add ' + label, 'Parameter name', '', 'Add');
          if (k)
            update(() => {
              if (k in file.params) throw Error('That name is in use.');
              file.params[k] = start;
            });
        });
      body.append(row(add('Number', 0), add('Switch', false)));
    }
    body.scrollTop = scroll;
    strip.querySelector('button[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (focus)
      dialog
        .querySelector<HTMLElement>('[aria-label="' + CSS.escape(focus) + '"]')
        ?.focus({ preventScroll: true });
  }
  try {
    draw();
    await new Promise<void>((done) => {
      dialog.onclose = () => done();
    });
  } finally {
    live.dispose();
    dialog.remove();
  }
  if (!accepted || (id && JSON.stringify(file) === saved)) return;
  await project.commit('Save ' + name, async (d) => {
    if (id) {
      if (d.manifest.documents[id]?.hash !== doc?.hash)
        throw Error('This graph was edited elsewhere. Reopen it before saving.');
      await d.write(id, file);
    } else await d.add('motion', name, file);
  });
}
