import type { GameProject } from '../../../src/experimental/projectStore';
import { projectRef } from '../../../src/experimental/projectManifest';
import { make, button, ask, choose } from '../project/sheet';
import {
  type Block,
  type BlockKind,
  type LogicFile,
  type Pulse,
  type Wire,
  source,
  exit,
  cues,
  labels,
  portOf,
} from './graph';
import { graphHistory } from './history';
import './style.css';

export class SignalMonitor {
  private last = new Map<string, Pulse[]>();
  listen?: (ref: string, p: Pulse) => void;
  send = (ref: string, p: Pulse) => {
    const queue = this.last.get(ref) ?? [];
    queue.push(p);
    if (queue.length > 12) queue.shift();
    this.last.set(ref, queue);
    this.listen?.(ref, p);
  };
  recent(ref: string) {
    return this.last.get(ref) ?? [];
  }
}
const terms: Record<string, string> = {
  radius: 'Radius (m)',
  seconds: 'Seconds',
  add: 'Add to count',
  atLeast: 'Count ≥',
  height: 'Height (m)',
  degrees: 'Turn (°)',
  cue: 'Cue',
  target: 'Destination',
};
const describe = (b: Block) => {
  switch (b.kind) {
    case 'start':
      return 'Once on entry';
    case 'touch':
      return 'Enter ' + b.radius + ' m';
    case 'timer':
      return 'After ' + b.seconds + ' s';
    case 'counter':
      return (b.add >= 0 ? '+' : '') + b.add + ' to count';
    case 'condition':
      return 'Count ≥ ' + b.atLeast;
    case 'move':
      return b.height + ' m · ' + b.degrees + '°';
    case 'sound':
      return b.cue;
    default:
      return b.target;
  }
};
export async function editLogic(
  p: GameProject,
  id?: string,
  live?: { monitor: SignalMonitor; file: LogicFile },
) {
  const record = id ? p.manifest.documents[id] : undefined;
  const name = record?.name ?? (await ask('New graph', 'Name', 'Door', 'Create'));
  if (!name) return;
  const initial: LogicFile =
    live?.file ??
    (id
      ? await p.read<LogicFile>(id)
      : { format: 'fresnel-logic-v1', blocks: [{ id: 'start', kind: 'start', x: 24, y: 24 }], wires: [] });
  const h = graphHistory(initial),
    ref = projectRef('logic', id ?? 'new');
  const modal = make('dialog', '', 'logicDesk');
  modal.setAttribute('aria-label', 'Logic graph');
  const top = make('div', '', 'logicTop'),
    scroll = make('div', '', 'logicScroll'),
    board = make('div', '', 'logicBoard'),
    details = make('div', '', 'logicDetails');
  const message = make('output', '', 'logicMessage');
  scroll.append(board);
  modal.append(top, scroll, details, message);
  const stages = Object.entries(p.manifest.documents)
    .filter(([, d]) => d.kind === 'entities')
    .map(([key, d]) => [projectRef('entities', key), d.name] as const);
  let selected = h.file.blocks[0]?.id,
    armed: Omit<Wire, 'to'> | undefined,
    saving = false;
  const note = (s: string) => {
    message.textContent = s;
  };
  const current = () => h.file.blocks.find((b) => b.id === selected);
  const dirty = () => JSON.stringify(initial) !== JSON.stringify(h.file);
  const change = (edit: () => void) => {
    if (live || saving) return;
    try {
      edit();
      armed = undefined;
      draw();
      note('Select a block to edit. Tap an output, then a destination.');
    } catch (e) {
      draw();
      note((e as Error).message);
    }
  };
  const back = button('Undo', () => change(h.undo)),
    forward = button('Redo', () => change(h.redo));
  async function close() {
    if (saving) return;
    if (
      dirty() &&
      !(await choose('Discard edits?', 'The saved graph stays as it was.', [
        { label: 'Discard', value: true, danger: true },
      ]))
    )
      return;
    modal.close();
  }
  const save = button(
    'Save',
    async () => {
      if (saving) return;
      saving = true;
      save.disabled = true;
      try {
        await p.refresh();
        const result = await p.commit('Save ' + name, async (d) => {
          if (id) {
            if (d.manifest.documents[id]?.hash !== record?.hash)
              throw Error('This graph changed elsewhere. Reopen it to see the changes.');
            await d.write(id, h.file);
          } else await d.add('logic', name, h.file);
        });
        if (result.conflicts.length) throw Error('Another tab saved first. A copy holds your edits.');
        modal.close();
      } catch (e) {
        note((e as Error).message);
      } finally {
        saving = false;
        save.disabled = false;
      }
    },
    'Save logic',
    'primary',
  );
  const kinds = make('select');
  kinds.setAttribute('aria-label', 'Block type');
  for (const [k, v] of Object.entries(labels)) kinds.add(new Option(v, k));
  kinds.value = 'timer';
  function add() {
    const kind = kinds.value as BlockKind;
    if ((kind === 'level' || kind === 'scene') && !stages.length) {
      note('Create a component scene first.');
      return;
    }
    let n = 1;
    while (h.file.blocks.some((b) => b.id === 'b' + n)) n++;
    let x = 24,
      y = 24;
    while (h.file.blocks.some((b) => Math.abs(b.x - x) < 186 && Math.abs(b.y - y) < 133)) {
      x += 214;
      if (x > (scroll.clientWidth < 600 ? 400 : 740)) {
        x = 24;
        y += 158;
      }
    }
    const params = {
      start: {},
      touch: { radius: 2 },
      timer: { seconds: 1 },
      counter: { add: 1 },
      condition: { atLeast: 2 },
      move: { height: 3, degrees: 0 },
      sound: { cue: 'bell' },
      scene: { target: stages[0]?.[0] },
      level: { target: stages[0]?.[0] },
    };
    const block = { id: 'b' + n, kind, x, y, ...params[kind] } as Block;
    change(() => {
      h.add(block);
      selected = block.id;
    });
    board
      .querySelector('[data-node="' + block.id + '"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  top.append(make('strong', name), button('Close', close));
  if (live) top.append(make('strong', '● Live'));
  else top.append(save, back, forward, kinds, button('＋ Block', add, 'Add block'));
  const svg = (name: string) => document.createElementNS('http://www.w3.org/2000/svg', name);
  const wireNodes = new Map<string, SVGElement>();
  function drawLines() {
    board.querySelector('svg')?.remove();
    wireNodes.clear();
    const lines = svg('svg');
    board.prepend(lines);
    const blocks = new Map(h.file.blocks.map((b) => [b.id, b]));
    for (const w of h.file.wires) {
      const a = blocks.get(w.from)!,
        b = blocks.get(w.to)!;
      const x = a.x + 165,
        y = a.y + (w.port === 'no' ? 118 : 74),
        u = b.x,
        v = b.y + 32;
      const path = svg('path');
      // Route same-column drops into the top. Return wires stay in the
      // gap below the row rather than lying on the outward arrow.
      const drop = b.y > a.y + 142 && Math.abs(b.x - a.x) < 48;
      const short = u > x && Math.abs(v - y) < 110;
      const dx = Math.min(42, Math.abs(u - x) * 0.42);
      const from = 'M' + x + ' ' + y;
      const d = drop
        ? from + ' h12 V' + (b.y - 10) + ' H' + (u + 96) + ' V' + b.y + ' m-5 -7 l5 7 5 -7'
        : (short
            ? from + ' C' + (x + dx) + ' ' + y + ' ' + (u - dx) + ' ' + v + ' ' + u + ' ' + v
            : from +
              ' h' +
              (w.port === 'no' ? 22 : 10) +
              ' V' +
              (a.y + (w.port === 'no' ? 155 : a.kind === 'condition' ? 146 : 122)) +
              ' H' +
              (u - 10) +
              ' V' +
              v +
              ' H' +
              u) + ' m-7 -5 l7 5 -7 5';
      path.setAttribute('d', d);
      path.setAttribute('class', 'lead ' + w.port);
      path.setAttribute('data-wire', portOf(w));
      lines.append(path);
      wireNodes.set(portOf(w), path);
    }
  }
  function pick(b: Block) {
    if (armed) {
      const w = { ...armed, to: b.id };
      change(() => h.wire(w));
      return;
    }
    selected = b.id;
    draw();
  }
  function draw() {
    board.replaceChildren();
    details.replaceChildren();
    back.disabled = !h.canUndo;
    forward.disabled = !h.canRedo;
    board.style.width = Math.max(320, ...h.file.blocks.map((b) => b.x + 202)) + 'px';
    board.style.height = Math.max(280, ...h.file.blocks.map((b) => b.y + 172)) + 'px';
    if (!current()) selected = h.file.blocks[0]?.id;
    for (const [i, b] of h.file.blocks.entries()) {
      const tile = make('div', '', 'logicTile');
      tile.dataset.node = b.id;
      tile.dataset.family = source(b)
        ? 'event'
        : b.kind === 'condition' || b.kind === 'counter'
          ? 'test'
          : 'action';
      tile.dataset.active = String(b.id === selected);
      tile.style.left = b.x + 'px';
      tile.style.top = b.y + 'px';
      const key = i + 1 + ' · ' + labels[b.kind];
      const handle = button(key, () => pick(b), key, 'logicName');
      const text = describe(b);
      handle.append(make('small', stages.find(([k]) => k === text)?.[1] ?? text));
      tile.append(handle);
      if (!live) {
        const grip = make('span', '⠿', 'logicGrip');
        handle.setAttribute('aria-description', 'Use arrows to move this block. Hold Shift for a one pixel step.');
        handle.onkeydown = (e) => {
          if (e.altKey || e.metaKey || e.ctrlKey) return;
          const step = e.shiftKey ? 1 : 16;
          const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
          const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
          if (!dx && !dy) return;
          e.preventDefault();
          change(() => {
            h.move(b.id, Math.max(16, Math.min(6000, b.x + dx * step)), Math.max(12, Math.min(6000, b.y + dy * step)));
            selected = b.id;
          });
          board.querySelector<HTMLElement>('[data-node="' + CSS.escape(b.id) + '"] .logicName')?.focus();
        };
        grip.title = 'Drag block';
        grip.onpointerdown = (e) => {
          if (!e.isPrimary || e.button !== 0) return;
          grip.setPointerCapture(e.pointerId);
          let x = b.x,
            y = b.y;
          grip.onpointermove = (m) => {
            x = Math.min(6000, Math.max(16, Math.round(b.x + m.clientX - e.clientX)));
            y = Math.min(6000, Math.max(12, Math.round(b.y + m.clientY - e.clientY)));
            tile.style.left = x + 'px';
            tile.style.top = y + 'px';
          };
          grip.onpointercancel = () => draw();
          grip.onpointerup = () =>
            change(() => {
              h.move(b.id, x, y);
              selected = b.id;
            });
        };
        tile.append(grip);
      }
      if (!exit(b)) {
        const ports: Wire['port'][] = b.kind === 'condition' ? ['next', 'no'] : ['next'];
        for (const port of ports) {
          const text = port === 'no' ? 'No' : b.kind === 'condition' ? 'Yes' : 'Next';
          const portButton = button(
            text + ' →',
            () => {
              if (live) return;
              selected = b.id;
              armed = { from: b.id, port };
              draw();
              note('Tap a destination block or choose one below.');
            },
            key + ' ' + text,
            'logicPort',
          );
          portButton.disabled = !!live;
          portButton.dataset.armed = String(armed?.from === b.id && armed.port === port);
          tile.append(portButton);
        }
      }
      board.append(tile);
    }
    drawLines();
    const b = current();
    if (!b || live) return;
    details.append(make('strong', labels[b.kind]));
    for (const [key, value] of Object.entries(b)) {
      if (!Object.hasOwn(terms, key)) continue;
      const title = terms[key],
        label = make('label', title);
      const input = key === 'cue' || key === 'target' ? make('select') : make('input');
      if (input instanceof HTMLSelectElement) {
        for (const [id, text] of key === 'cue' ? Object.keys(cues).map((c) => [c, c]) : stages)
          input.add(new Option(text, id));
      } else {
        input.type = 'number';
        input.step = 'any';
      }
      input.value = String(value);
      input.setAttribute('aria-label', title);
      input.onchange = () =>
        change(() =>
          h.edit(b.id, key, input instanceof HTMLSelectElement ? input.value : input.valueAsNumber),
        );
      label.append(input);
      details.append(label);
    }
    if (!exit(b)) {
      for (const port of (b.kind === 'condition' ? ['next', 'no'] : ['next']) as Wire['port'][]) {
        const title = port === 'no' ? 'If no' : b.kind === 'condition' ? 'If yes' : 'Next';
        const label = make('label', title),
          input = make('select');
        input.setAttribute('aria-label', title);
        input.add(new Option('Unwired', ''));
        for (const [i, to] of h.file.blocks.entries())
          if (!source(to)) input.add(new Option(i + 1 + ' · ' + labels[to.kind], to.id));
        input.value = h.file.wires.find((w) => w.from === b.id && w.port === port)?.to ?? '';
        input.onchange = () => change(() => h.wire({ from: b.id, port, to: input.value }));
        label.append(input);
        details.append(label);
      }
    }
    details.append(button('Delete', () => change(() => h.remove(b.id)), 'Delete block'));
    if (armed)
      details.append(
        button('Cancel wire', () => {
          armed = undefined;
          draw();
          note('Wire cancelled.');
        }),
      );
  }
  modal.oncancel = (e) => {
    e.preventDefault();
    void close();
  };
  modal.onkeydown = (e) => {
    e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      change(e.shiftKey ? h.redo : h.undo);
    }
  };
  document.body.append(modal);
  modal.showModal();
  draw();
  note(live ? 'Waiting for a wire…' : 'Drag by ⠿. Tap an output, then a destination.');
  if (live) {
    const signal = (p: Pulse) => {
      const path = wireNodes.get(portOf(p.wire));
      if (!path) return;
      path.dataset.fired = 'yes';
      for (const a of path.getAnimations()) a.cancel();
      path.animate(
        [
          { stroke: '#ffcf78', strokeWidth: 6 },
          { stroke: '#71e7c1', strokeWidth: 3 },
        ],
        { duration: 800 },
      );
      const title = (id: string) => labels[h.file.blocks.find((b) => b.id === id)!.kind];
      note(title(p.wire.from) + ' → ' + title(p.wire.to) + ' · Count ' + p.count);
    };
    for (const p of live.monitor.recent(ref)) signal(p);
    live.monitor.listen = (key, p) => {
      if (ref === key) signal(p);
    };
  }
  await new Promise<void>((done) => {
    modal.onclose = () => {
      if (live) live.monitor.listen = undefined;
      modal.remove();
      done();
    };
  });
}
