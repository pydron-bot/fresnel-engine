import {
  levels,
  shots,
  columns,
  bases,
  valueFor,
  hasPictures,
  similarSteps,
  detailRect,
  rightTier,
  type Basis,
  burden,
  captions,
  offSwitch,
  label,
  type Index,
  type Report,
  type Tier,
} from './data';
import { localReport, runLocal } from './device';
import './view.css';

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') => {
  const e = document.createElement(tag);
  e.textContent = text;
  return e;
};
export function choices(items: readonly string[], name: string, value: string) {
  const s = el('select');
  s.setAttribute('aria-label', name);
  for (const v of items) s.add(new Option(v[0].toUpperCase() + v.slice(1), v));
  s.value = value;
  return s;
}
export async function index(relative: string): Promise<Index> {
  const r = await fetch(relative + 'index.json');
  if (!r.ok) throw Error('Comparison index unavailable');
  return r.json();
}
function rows(root: HTMLElement, report: Report) {
  const preview = Object.values(report.rows).some((p) => p.on?.software);
  const caption = el(
    'h3',
    preview
      ? 'Software preview · timings pending'
      : report.device.startsWith('This browser')
        ? 'Your device'
        : 'Reference machine',
  );
  const supported = bases.filter((b) => columns(report.rows, b).length);
  const view = choices(supported, 'Measurement', supported[0] ?? '');
  view.hidden = supported.length < 2;
  const scroll = el('div'),
    legend = el('small');
  scroll.className = 'quality-scroll';
  const table = el('table');
  scroll.append(table);
  const meta = el('small', [report.device, report.size, report.date, report.version].join(' · '));
  const rebuild = () => {
    table.replaceChildren();
    const basis = view.value as Basis;
    const keys = columns(report.rows, basis);
    const weight = basis === 'feature share' && (keys.includes('cpu') || keys.includes('gpu'));
    const head = table.createTHead().insertRow();
    head.append(
      ...['Tier', ...(weight ? ['Cost'] : []), ...keys.map((k) => captions[k])].map((t) => el('th', t)),
    );
    const body = table.createTBody();
    const notes: string[] = [];
    for (const tier of levels) {
      const p = report.rows[tier];
      const tr = body.insertRow();
      tr.append(el('th', tier));
      if (weight) tr.insertCell().textContent = burden(p);
      for (const k of keys) tr.insertCell().textContent = label(valueFor(p, k, basis));
      for (const side of ['on', 'off'] as const) {
        const r = p?.[side];
        if (!r) continue;
        const info = [r.error, ...(r.notes ?? [])].filter(Boolean);
        if (r.resolution && side === 'on') info.unshift([r.backend, r.resolution].filter(Boolean).join(' '));
        if (info.length) notes.push(tier + ' ' + side + ' · ' + info.join(', '));
      }
    }
    if (!similarSteps(report.rows))
      for (const tier of levels) {
        const same = report.rows[tier]?.on?.same;
        if (same) notes.push(tier + ' looks like ' + same + ' in this view');
      }
    legend.textContent = notes.join(' / ');
  };
  rebuild();
  view.onchange = rebuild;
  if (supported.length) root.replaceChildren(caption, view, scroll, legend, meta);
  else if (report.device.startsWith('This browser')) root.replaceChildren(legend);
  else root.replaceChildren(el('p', 'Hardware timing · Not measured yet.'), legend, meta);
}

function pictureCounts(root: HTMLElement, report: Report) {
  const sides = (['on', 'off'] as const).filter((side) => report.rows.phone?.[side]?.frame);
  if (!sides.length) return;
  const heading = el('h3', 'Software preview · one frame');
  const view = choices(sides, 'Picture counts', 'on');
  view.hidden = sides.length < 2;
  const scroll = el('div');
  scroll.className = 'quality-scroll';
  const table = el('table');
  table.setAttribute('aria-label', 'Software frame counts');
  scroll.append(table);
  const rebuild = () => {
    const side = view.value === 'off' ? 'off' : 'on';
    const available = (['draws', 'triangles', 'memory', 'shaders'] as const).filter((k) =>
      levels.some((tier) => report.rows[tier]?.[side]?.frame?.[k] !== undefined),
    );
    table.replaceChildren();
    const head = table.createTHead().insertRow();
    for (const text of ['Tier', ...available.map((k) => captions[k]), 'Pixels', 'Renderer'])
      head.append(el('th', text));
    const body = table.createTBody();
    for (const tier of levels) {
      const frame = report.rows[tier]?.[side]?.frame;
      const tr = body.insertRow();
      tr.append(el('th', tier));
      for (const k of available) tr.insertCell().textContent = label(frame?.[k]);
      tr.insertCell().textContent = frame?.resolution ?? '';
      tr.insertCell().textContent = frame?.backend ?? '';
    }
  };
  view.onchange = rebuild;
  rebuild();
  root.append(
    heading,
    view,
    scroll,
    el('small', 'Counts describe the pictured frame. Use the test below to measure speed on your device.'),
  );
}

export function comparison(slug: string, title: string, base = '../../quality/') {
  const d = el('dialog');
  d.className = 'quality-view';
  d.setAttribute('aria-label', 'Compare ' + title);
  d.innerHTML = `<header><div><small>QUALITY COMPARISON</small><h2></h2></div><button data-close>Close</button></header>
 <section class="quality-controls" data-images hidden><label>Left </label><label>Right </label><button data-zoom>Zoom 1×</button><button data-full>Full screen</button></section>
 <div class="quality-pair"><div><img alt=""></div><div><img alt=""></div><i></i><input type="range" aria-label="Image divider" min="0" max="100" value="50"></div>
 <button data-more hidden>Compare side by side</button>
 <p role="status">Loading pictures…</p>
 <div data-counts></div>
 <div data-reference></div>
 <p data-reading hidden>No reference numbers come from a phone. Feature share subtracts the off pass at the same tier. Empty cells mean unmeasured. Light is under 1 ms, Medium under 4 ms, Heavy 4 ms or more, using the larger measured time.</p>
 <section class="quality-controls"><button data-test>Test on this device</button><button data-copy disabled>Copy result</button></section>
 <p data-progress aria-live="polite">About five seconds per pass after warm-up, one tier at a time. Results stay in this browser.</p>
 <div data-device></div>`;
  const get = (s: string) => d.querySelector<HTMLElement>(s)!;
  get('h2').textContent = title;
  const cue = el('p', shots[slug]?.[2]);
  cue.hidden = true;
  get('.quality-pair').before(cue);
  const pair = get('.quality-pair'),
    range = pair.querySelector('input')!,
    images = pair.querySelectorAll('img'),
    message = get('[role=status]');
  const options = offSwitch[slug] ? [...levels, 'off'] : levels;
  const left = choices(options, 'Left quality', 'phone'),
    right = choices(options, 'Right quality', 'high');
  const labels = d.querySelectorAll('label');
  labels[0].append(left);
  labels[1].append(right);
  const split = () => pair.style.setProperty('--split', range.value + '%');
  range.oninput = split;
  let zoom = 1;
  const magnify = (factor: number, x = 50, y = 50) => {
    zoom = factor;
    for (const image of images) {
      image.style.transformOrigin = x + '% ' + y + '%';
      image.style.transform = 'scale(' + factor + ')';
    }
    get('[data-zoom]').textContent = 'Zoom ' + zoom + '×';
  };
  get('[data-zoom]').onclick = () => magnify(zoom === 4 ? 1 : zoom * 2, range.valueAsNumber);
  function full() {
    const active = d.classList.toggle('wide');
    get('[data-full]').textContent = active ? 'Exit full screen' : 'Full screen';
    if (active) void d.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement === d) void document.exitFullscreen().catch(() => {});
  }
  get('[data-full]').onclick = full;
  let lastTap = 0,
    origin = 0;
  range.onpointerdown = (e) => {
    origin = e.clientX;
  };
  range.onpointerup = (e) => {
    if (Math.abs(e.clientX - origin) > 6) return;
    const now = performance.now();
    if (lastTap && now - lastTap < 330) {
      full();
      lastTap = 0;
      return;
    }
    lastTap = now;
    if (zoom !== 1) {
      const r = pair.getBoundingClientRect();
      magnify(zoom, (100 * (e.clientX - r.left)) / r.width, (100 * (e.clientY - r.top)) / r.height);
    }
  };
  let report: Report | undefined;
  const more = get('[data-more]');
  let expanded = false;
  more.onclick = () => {
    expanded = true;
    refresh();
    left.focus();
  };
  function refresh() {
    const pictures = hasPictures(report?.rows);
    const single = !expanded && report && similarSteps(report.rows);
    get('[data-images]').hidden = !pictures || !!single;
    more.hidden = !single;
    pair.classList.toggle('single', !!single);
    cue.hidden = !pictures;
    cue.textContent = (single ? 'Phone shown. All five levels look similar here. ' : '') + (shots[slug]?.[2] ?? '');
    if (!pictures) {
      pair.hidden = true;
      get('header small').textContent = 'LOCAL TEST';
      d.setAttribute('aria-label', 'Test ' + title);
      message.textContent = report ? '' : 'Not measured yet. Test it on this device.';
      return;
    }
    const notes = new Set<string>();
    const choices = single ? ['phone'] : [left.value, right.value];
    const slots = choices.map((value, i) => {
      const tier = (value === 'off' ? (choices[1 - i] === 'off' ? 'high' : choices[1 - i]) : value) as Tier;
      const r = report?.rows[tier]?.[value === 'off' ? 'off' : 'on'];
      const img = images[i];
      img.alt = title + ' · ' + tier + (value === 'off' ? ' off' : '');
      if (r?.software && report?.device !== 'Software preview') notes.add('Software preview');
      if (r?.picture) img.src = base + slug + '/' + encodeURIComponent(r.picture);
      else img.removeAttribute('src');
      if (r?.same && value !== 'off') notes.add(tier + ' looks like ' + r.same);
      if (value === 'off') notes.add((slug === 'open-water' ? 'Plain water' : 'Off') + ' at ' + tier);
      return !!r?.picture;
    });
    pair.hidden = !slots.every(Boolean);
    message.textContent = pair.hidden
      ? 'No reference pictures for this pair yet. Try the local test below.'
      : Array.from(notes).join(' · ') ||
        (single ? '' : 'Drag the divider or use the arrow keys. Double tap to fill the screen.');
  }
  for (const img of images)
    img.onerror = () => {
      pair.hidden = true;
      message.textContent = 'This picture is unavailable.';
    };
  left.onchange = right.onchange = refresh;
  pair.hidden = true;
  let current: AbortController | undefined, local: Report;
  const test = get('[data-test]'),
    copy = get('[data-copy]') as HTMLButtonElement,
    progress = get('[data-progress]');
  test.onclick = async () => {
    if (current) {
      current.abort();
      return;
    }
    current = new AbortController();
    local = localReport();
    test.textContent = 'Stop test';
    copy.disabled = true;
    const show = (s: string) => {
      progress.textContent = s;
      rows(get('[data-device]'), local);
    };
    try {
      await runLocal(slug, local, current.signal, show);
      show(current.signal.aborted ? 'Stopped.' : 'Test complete.');
    } finally {
      current = undefined;
      test.textContent = 'Test on this device';
      copy.disabled = false;
    }
  };
  copy.onclick = async () => {
    const text = JSON.stringify({ feature: slug, ...local }, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      progress.textContent = 'Result copied.';
    } catch {
      const t = el('textarea');
      t.value = text;
      progress.replaceChildren(t);
      t.select();
    }
  };
  get('[data-close]').onclick = () => d.close();
  d.onkeydown = (e) => e.stopPropagation();
  d.onclose = () => {
    current?.abort();
    d.remove();
  };
  document.body.append(d);
  d.showModal();
  void index(base)
    .then(async (entries) => {
      if (!Object.hasOwn(entries, slug)) return;
      const r = await fetch(base + slug + '/report.json');
      if (r.ok) {
        report = (await r.json()) as Report;
        right.value = rightTier(report.rows);
        const detail = detailRect(slug, 1, 1);
        if (detail && !similarSteps(report.rows)) {
          magnify(1 / detail.w, (100 * detail.x) / (1 - detail.w), (100 * detail.y) / (1 - detail.h));
        }
        pictureCounts(get('[data-counts]'), report);
        rows(get('[data-reference]'), report);
        get('[data-reading]').hidden = !columns(report.rows, 'whole page').length;
      }
    })
    .catch(() => {})
    .finally(refresh);
  return d;
}
