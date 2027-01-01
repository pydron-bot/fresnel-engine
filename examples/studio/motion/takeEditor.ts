import type { AnimationClipJSON } from 'three';
import type { HumanoidLimb } from '../../../src/assets/humanoid';
import { button, make } from '../project/sheet';
import { readJoints } from './readJoints';
import { bakeTake, cutTake, whole, type Cut, type Take } from './take';
import { takeView } from './takeView';
import './take.css';

const limbs: Record<HumanoidLimb, string> = {
  legL: 'Left foot',
  legR: 'Right foot',
  armL: 'Left hand',
  armR: 'Right hand',
};

export async function editTake(names: string[], existing: AnimationClipJSON[]) {
  const desk = make('dialog', '', 'takeDesk');
  desk.setAttribute('aria-label', 'Edit joint motion');
  const head = make('header'),
    pane = make('section', '', 'takePane'),
    view = make('div', '', 'takeView'),
    rail = make('div', '', 'takeRail'),
    tools = make('section', '', 'takeTools');
  const open = make('input');
  open.type = 'file';
  open.accept = '.json,application/json';
  open.hidden = true;
  const title = make('strong', 'Joint motion'),
    status = make('p', '', 'takeFault');
  status.setAttribute('role', 'alert');
  const close = button('Cancel', () => desk.close());
  const keep = button(
    'Use clip',
    () => {
      try {
        const key = name.value.trim();
        if (!key || names.includes(key)) throw Error('Give the new clip a distinct name.');
        result = bakeTake(cut, key);
        desk.close();
      } catch (e) {
        fault(e);
      }
    },
    '',
    'primary',
  );
  keep.disabled = true;
  head.append(title, close, keep);
  const intro = make('div', '', 'takeIntro');
  intro.append(
    make('strong', 'Open a joint file'),
    make('p', 'Choose a JSON file from video motion, a car path or a saved motion graph.'),
    make(
      'p',
      'Processing stays on this device. No video or joint file is uploaded. Only the edited motion goes in the project.',
    ),
  );
  const play = button('Play', () => run(!playing));
  const scrub = make('input');
  scrub.type = 'range';
  scrub.step = '1';
  scrub.setAttribute('aria-label', 'Source frame');
  const timer = make('output'),
    warning = make('output', '', 'takeWarning'),
    scan = make('div', '', 'takeScan');
  const next = button(
    'Next red',
    () => {
      run(false);
      seek(hits.find((i) => i > at) ?? hits[0]);
    },
    'Next hand overlap',
  );
  const track = make('div', '', 'takeTrack');
  track.append(scan, scrub);
  rail.append(play, track, timer);
  const home = button('Frame', () => viewer?.frame(currentPose()), 'Frame this pose');
  pane.append(view, intro, warning, rail);
  const select = make('select'),
    name = make('input');
  name.maxLength = 64;
  const source = button('Open joints…', () => open.click());
  const work = make('div', '', 'takeWork');
  work.hidden = rail.hidden = warning.hidden = true;
  const fields = (...nodes: HTMLElement[]) => {
    const row = make('div', '', 'takeFields');
    row.append(...nodes);
    return row;
  };
  function label(text: string, input: HTMLInputElement | HTMLSelectElement) {
    const item = make('label', text);
    input.setAttribute('aria-label', text);
    item.append(input);
    return item;
  }
  const graph = button('Project clips', () => load({ format: 'fresnel-motion-v1', clips: existing }));
  tools.append(fields(source, ...(existing.length ? [graph] : [])), open, status, work);
  const length = make('output');
  const values = new Map<string, HTMLInputElement>();
  type Setting = Exclude<keyof Cut, 'pins'>;
  function field(text: string, key: Setting, min: number, step: number, max?: number) {
    const input = make('input');
    input.type = 'number';
    input.step = String(step);
    input.min = String(min);
    if (max !== undefined) input.max = String(max);
    input.onchange = () => change({ ...edit, [key]: input.valueAsNumber });
    values.set(key, input);
    return label(text, input);
  }
  const mark = (key: 'first' | 'last') =>
    button(key === 'first' ? 'Start here' : 'End here', () => change({ ...edit, [key]: at }));
  const limb = make('select');
  for (const [id, text] of Object.entries(limbs)) limb.add(new Option(text, id));
  const pin = button('Start pin', () => {
    run(false);
    if (start === undefined) {
      start = at;
      syncPin();
      return;
    }
    const from = Math.min(start, at),
      to = Math.max(start, at);
    if (change({ ...edit, pins: [...edit.pins, { from, to, limb: limb.value as HumanoidLimb }] })) {
      start = undefined;
      syncPin();
    }
  });
  const cancel = button('Cancel pin', () => {
    start = undefined;
    syncPin();
  });
  const pins = make('div', '', 'takePins');
  const undo = button('Undo cut', () => {
    const previous = history.pop();
    if (previous) change(previous, false);
  });
  const reset = button('Reset', () => change(whole(take)));
  const meta = make('small');
  work.append(
    label('Source clip', select),
    label('New clip name', name),
    length,
    fields(
      field('First frame', 'first', 0, 1),
      field('Last frame', 'last', 1, 1),
      field('Speed ×', 'speed', 0.25, 0.25, 4),
    ),
    fields(mark('first'), mark('last'), home),
    make('h3', 'Blend with standing pose'),
    fields(field('In · seconds', 'fadeIn', 0, 0.05), field('Out · seconds', 'fadeOut', 0, 0.05)),
    make('h3', 'Hold a contact'),
    make('small', 'Scrub to contact and start a pin. Move to release and finish it. The earlier pose sets the anchor.'),
    fields(label('Joint', limb), pin),
    cancel,
    pins,
    make('h3', 'Hand check'),
    meta,
    next,
    fields(undo, reset),
    make('small', 'Use clip replaces the motion of the selected state. Save the graph to keep it in this project.'),
  );
  desk.append(head, pane, tools);
  document.body.append(desk);
  let result: AnimationClipJSON | undefined,
    takes: Take[] = [],
    take: Take,
    edit: Cut,
    cut: ReturnType<typeof cutTake>,
    viewer: ReturnType<typeof takeView> | undefined,
    at = 0,
    start: number | undefined,
    playing = false,
    clock = 0,
    animation = 0,
    scanId = 0,
    hits: number[] = [];
  const history: Cut[] = [];
  function fault(e: unknown) {
    status.textContent = e instanceof Error ? e.message : String(e);
  }
  function syncPin() {
    cancel.hidden = start === undefined;
    limb.disabled = start !== undefined;
    keep.disabled = start !== undefined;
    pin.textContent = start === undefined ? 'Start pin' : 'Finish from ' + start;
  }
  const currentPose = () => cut.poses[at - edit.first];
  function seek(frame: number) {
    at = Math.max(edit.first, Math.min(edit.last, frame));
    const sides = viewer!.show(currentPose());
    const gap = cut.misses[at - edit.first];
    const words = [];
    if (sides.length) words.push(sides.join(' + ') + ' hand overlap');
    if (gap > 0.002) words.push('Pin short by ' + Math.round(gap * 1000) + ' mm');
    warning.textContent = words.join(' · ');
    warning.hidden = !words.length;
    timer.textContent = at + ' · ' + ((at - edit.first) / cut.fps).toFixed(2) + ' s';
    scrub.value = String(at);
  }
  function tick(now: number) {
    if (!playing) return;
    const frame = edit.first + Math.floor(((now - clock) * cut.fps) / 1000);
    if (frame >= edit.last) {
      seek(edit.last);
      run(false);
      return;
    }
    if (frame !== at) seek(frame);
    animation = requestAnimationFrame(tick);
  }
  function run(on: boolean) {
    cancelAnimationFrame(animation);
    playing = on;
    play.textContent = on ? 'Pause' : 'Play';
    if (on) {
      if (at === edit.last) seek(edit.first);
      clock = performance.now() - ((at - edit.first) * 1000) / cut.fps;
      animation = requestAnimationFrame(tick);
    }
  }
  scrub.oninput = () => {
    run(false);
    seek(scrub.valueAsNumber);
  };
  function check() {
    window.clearTimeout(scanId);
    hits = [];
    next.disabled = true;
    scan.replaceChildren();
    let i = 0;
    const stripe = make('canvas');
    stripe.width = cut.poses.length;
    stripe.height = 1;
    scan.append(stripe);
    const ink = stripe.getContext('2d')!;
    ink.fillStyle = '#ff3349';
    function batch() {
      if (!desk.open || !viewer) return;
      const end = performance.now() + 7;
      do {
        if (viewer.check(cut.poses[i])) {
          hits.push(edit.first + i);
          ink.fillRect(i, 0, 1, 1);
          next.disabled = false;
        }
        i++;
      } while (i < cut.poses.length && performance.now() < end);
      meta.textContent =
        i < cut.poses.length
          ? 'Checking ' + i + ' / ' + cut.poses.length
          : hits.length + ' of ' + i + ' frames in red · hands over 15 mm inside clothing';
      if (i < cut.poses.length) scanId = window.setTimeout(batch, 20);
    }
    batch();
  }
  function change(proposed: Cut, remember = true) {
    run(false);
    status.textContent = '';
    try {
      const updated = cutTake(take, proposed);
      if (remember) {
        history.push(edit);
        if (history.length > 30) history.shift();
      }
      cut = updated;
      edit = proposed;
      refreshCut();
      return true;
    } catch (e) {
      for (const [key, node] of values) node.value = String(edit[key as Setting]);
      fault(e);
      return false;
    }
  }
  function refreshCut() {
    undo.disabled = !history.length;
    for (const [key, node] of values) node.value = String(edit[key as Setting]);
    pins.replaceChildren(
      ...edit.pins.map(({ limb, from, to }, i) => {
        const text = limbs[limb] + ' · ' + from + '–' + to;
        const line = fields(
          button(text, () => {
            run(false);
            seek(from);
          }),
          button('Remove', () => change({ ...edit, pins: edit.pins.filter((_, j) => i !== j) }), 'Remove ' + text),
        );
        return line;
      }),
    );
    const gap = Math.max(...cut.misses);
    length.textContent =
      cut.duration.toFixed(2) +
      ' s · ' +
      cut.poses.length +
      ' frames' +
      (gap > 0.002 ? ' · pin short by up to ' + Math.round(gap * 1000) + ' mm' : '');
    scrub.min = String(edit.first);
    scrub.max = String(edit.last);
    seek(at);
    syncPin();
    check();
  }
  function choose(index: number) {
    take = takes[index];
    history.length = 0;
    start = undefined;
    at = 0;
    let text = take.name.slice(0, 56) || 'Take';
    for (let n = 2; names.includes(text); n++) text = take.name.slice(0, 56) + ' ' + n;
    name.value = text;
    if (!viewer) viewer = takeView(view);
    work.hidden = rail.hidden = false;
    select.parentElement!.hidden = takes.length < 2;
    intro.hidden = true;
    change(whole(take), false);
    viewer.frame(currentPose());
    tools.scrollTop = 0;
  }
  function load(raw: unknown) {
    try {
      takes = readJoints(raw);
      select.replaceChildren(...takes.map((t, i) => new Option(t.name, String(i))));
      choose(0);
    } catch (e) {
      fault(e);
    }
  }
  select.onchange = () => choose(select.selectedIndex);
  open.onchange = async () => {
    const file = open.files?.[0];
    open.value = '';
    if (!file) return;
    desk.setAttribute('aria-busy', 'true');
    source.disabled = graph.disabled = work.inert = keep.disabled = true;
    run(false);
    try {
      if (file.size > 16 * 1024 * 1024) throw Error('Choose joint JSON up to 16 MiB.');
      const text = await file.text();
      if (desk.open) load(JSON.parse(text));
    } catch (e) {
      fault(e instanceof SyntaxError ? 'Choose JSON with joint positions.' : e);
    } finally {
      desk.removeAttribute('aria-busy');
      source.disabled = graph.disabled = work.inert = false;
      keep.disabled = !cut || start !== undefined;
    }
  };
  try {
    desk.showModal();
    await new Promise<void>((done) => (desk.onclose = () => done()));
    return result;
  } finally {
    run(false);
    window.clearTimeout(scanId);
    viewer?.dispose();
    desk.remove();
  }
}
