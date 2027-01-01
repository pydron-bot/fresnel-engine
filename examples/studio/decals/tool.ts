import { button, make } from '../project/sheet';
import type { Edit } from '../shell/fields';
import { brush, type View } from './brush';
import { keys, readMarks, sizes, titles, type Mark, type Marks } from './document';
import colorUrl from './marks.webp?url';
import roughUrl from './roughness.webp?url';
import normalUrl from './normal.webp?url';
import './tool.css';

// Embed only in worlds that use the tool. Single-file games never fetch
// textures from an editor install, and a clean browser can open the project.
async function embedded(src: string) {
  const response = await fetch(src);
  if (!response.ok) throw Error('Could not open the starter pictures.');
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function starter(): Promise<Marks> {
  const [albedo, roughness, normal] = await Promise.all([colorUrl, roughUrl, normalUrl].map(embedded));
  return {
    version: 1,
    atlas: {
      id: 'studio-marks', albedo, normal, roughness, rows: 4, cols: 6,
      entries: keys.map((id, i) => ({
        id, col: i % 6, row: Math.floor(i / 6), defaultSize: [sizes[i], sizes[i], 0.22],
      })),
    },
    decals: [],
  };
}

async function importImage(file: File) {
  if (file.size > 8 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw Error('Choose a PNG, JPEG or WebP up to 8 MiB.');
  const image = await createImageBitmap(file);
  try {
    const canvas = make('canvas');
    canvas.width = canvas.height = 512;
    const scale = 496 / Math.max(image.width, image.height);
    const w = image.width * scale, h = image.height * scale;
    canvas.getContext('2d')!.drawImage(image, (512 - w) / 2, (512 - h) / 2, w, h);
    return { id: crypto.randomUUID(), albedo: canvas.toDataURL('image/webp', 0.9) };
  } finally {
    image.close();
  }
}

export function decalTool(view: View, initial: Marks, current: () => Marks | undefined, edit: Edit, ended: () => void) {
  let last: Marks | undefined;
  let checked = initial;
  function fileNow() {
    const file = current();
    if (!file) return initial;
    if (last !== file) {
      checked = readMarks(file);
      last = file;
    }
    return checked;
  }
  fileNow();
  const controller = new AbortController();
  const { signal } = controller;
  const host = view.canvas.parentElement!;
  const panel = make('section', '', 'decalTool');
  panel.setAttribute('aria-label', 'Decal brush');
  const trigger = document.getElementById('decals')!;
  const status = make('output');
  const say = (text: string) => { status.textContent = text; };
  const placed = make('select');
  placed.setAttribute('aria-label', 'Placed decals');
  const settings = make('div', '', 'decalFields');
  const shelf = make('dialog', '', 'decalShelf');
  shelf.setAttribute('aria-label', 'Choose a decal');
  const all = make('div', '', 'decalGrid');
  const file = make('input');
  file.type = 'file';
  file.accept = 'image/png,image/jpeg,image/webp';
  file.hidden = true;
  const problem = make('output');
  const upload = button('Import picture…', () => file.click());
  const close = button('Close', () => shelf.close());
  const bar = make('header');
  bar.append(make('strong', 'Decals'), upload, close);
  shelf.append(bar, file, problem, all);
  document.body.append(shelf);
  const pick = button('', () => { fill(); shelf.showModal(); }, 'Choose decal picture');
  const shrink = button('Hide', () => {
    settings.hidden = !settings.hidden;
    shrink.textContent = settings.hidden ? 'Edit' : 'Hide';
  });
  const done = button('Done', off);
  const top = make('header');
  top.append(pick, shrink, done);
  let selected = '', kind = keys[0];
  let pending: NonNullable<Marks['images']>[number] | undefined;
  const name = (id: string) => titles[keys.indexOf(id)] ?? 'My picture';
  const single = button('Stamp', () => mode(false));
  const spray = button('Scatter', () => mode(true));
  const modes = make('div');
  modes.append(single, spray);
  const number = (label: string, min: number, max: number, step: number, value: number) => {
    const row = make('label', label);
    const field = make('input');
    field.type = 'range';
    field.setAttribute('aria-label', label);
    field.min = String(min);
    field.max = String(max);
    field.step = String(step);
    field.value = String(value);
    const out = make('span');
    const show = () => { out.textContent = field.value + (label === 'Turn' ? '°' : label === 'Size' ? ' m' : '%'); };
    field.oninput = show;
    field.onchange = update;
    row.append(field, out);
    show();
    return { row, get: () => field.valueAsNumber, set(n: number) { field.value = String(n); show(); } };
  };
  const size = number('Size', 0.1, 6, 0.01, sizes[0]);
  const turn = number('Turn', -180, 180, 1, 0);
  const wear = number('Wear', 0, 100, 1, 0);
  const tint = make('input'), seed = make('input');
  tint.type = 'color';
  tint.value = '#ffffff';
  tint.onchange = update;
  seed.type = 'number';
  seed.min = '0';
  seed.max = '2147483647';
  seed.value = '17';
  const colors = make('div');
  const tone = make('label', 'Tint'), random = make('label', 'Seed');
  tone.append(tint);
  random.append(seed);
  colors.append(tone, random);
  const back = button('Back', () => layer(-1), 'Send decal back');
  const front = button('Front', () => layer(1), 'Bring decal forward');
  const copy = button('Copy', () => { mode(false); say('Tap to place a copy.'); });
  const remove = button('Delete', () => {
    const id = selected;
    pending = fileNow().images?.find(i => i.id === kind);
    edit('Remove decal', (doc) => {
      if (!doc.marks) return;
      const decals = doc.marks.decals.filter((d) => d.id !== id);
      const images = doc.marks.images?.filter((image) => decals.some((d) => image.id === d.kind));
      if (decals.length) doc.marks = { ...doc.marks, decals, ...(images && { images }) };
      else delete doc.marks;
    });
    mode(false);
  });
  const actions = make('div');
  remove.setAttribute('aria-label', 'Delete decal');
  actions.append(back, front, copy, remove);
  let scattering = false;
  function thumb(id: string) {
    const image = make('span', '', 'decalThumb');
    const { atlas, images } = fileNow();
    const entry = atlas.entries.find(e => e.id === id);
    if (entry) {
      image.style.backgroundImage = 'var(--decal-sheet)';
      image.style.backgroundSize = atlas.cols * 100 + '% ' + atlas.rows * 100 + '%';
      image.style.backgroundPosition = (entry.col * 100 / Math.max(1, atlas.cols - 1)) + '% ' +
        (entry.row * 100 / Math.max(1, atlas.rows - 1)) + '%';
    } else {
      const custom = pending?.id === id ? pending : images?.find(i => i.id === id);
      if (custom) image.style.backgroundImage = 'url("' + custom.albedo + '")';
    }
    return image;
  }
  function title() {
    panel.style.setProperty('--decal-sheet', 'url("' + fileNow().atlas.albedo + '")');
    pick.replaceChildren(thumb(kind), make('span', name(kind)));
  }
  function choose(id: string) {
    kind = id;
    if (pending?.id !== id) pending = fileNow().images?.find(i => i.id === id);
    title();
    mode(false);
    size.set(sizes[keys.indexOf(kind)] ?? 1);
    turn.set(0);
    tint.value = '#ffffff';
    wear.set(0);
    shelf.close();
  }
  function fill() {
    all.replaceChildren();
    problem.textContent = '';
    const { atlas, images = [] } = fileNow();
    all.style.setProperty('--decal-sheet', 'url("' + atlas.albedo + '")');
    for (const { id } of [...atlas.entries, ...images]) {
      const b = button(name(id), () => choose(id));
      b.prepend(thumb(id));
      b.setAttribute('aria-pressed', String(kind === id));
      all.append(b);
    }
  }
  file.onchange = async () => {
    const item = file.files?.[0];
    file.value = '';
    if (!item) return;
    try {
      const picture = await importImage(item);
      if (signal.aborted || !shelf.open) return;
      pending = picture;
      choose(picture.id);
    } catch (error) {
      problem.textContent = String(error);
    }
  };
  function mode(scatter: boolean) {
    scattering = scatter;
    selected = '';
    placed.value = '';
    random.hidden = !scatter;
    actions.hidden = true;
    single.setAttribute('aria-pressed', String(!scatter));
    spray.setAttribute('aria-pressed', String(scatter));
    say(scatter ? 'Tap or drag to scatter. Two fingers orbit.' : 'Tap a surface or press Enter at center.');
  }
  function style(): Pick<Mark, 'kind' | 'angle' | 'tint' | 'wear' | 'size'> {
    return { kind, angle: turn.get() * Math.PI / 180, tint: tint.value, wear: wear.get() / 100,
      size: [size.get(), size.get(), Math.min(0.5, size.get() * 0.32)] };
  }
  function update() {
    if (!selected) return;
    const id = selected, values = style();
    edit('Adjust decal', (doc) => {
      if (doc.marks) doc.marks = { ...doc.marks, decals: doc.marks.decals.map(d => d.id === id ? { ...d, ...values } : d) };
    });
  }
  function layer(step: number) {
    const id = selected;
    edit('Order decals', (doc) => {
      if (!doc.marks) return;
      const list = [...doc.marks.decals].sort((a,b) => (a.layer ?? 0) - (b.layer ?? 0));
      const at = list.findIndex(d => d.id === id);
      if (at < 0 || !list[at + step]) return;
      [list[at], list[at + step]] = [list[at + step], list[at]];
      doc.marks = { ...doc.marks, decals: list.map((d,i) => ({ ...d, layer: Math.round(i * Math.min(1, 15 / Math.max(1, list.length - 1))) })) };
    });
  }
  function refresh() {
    const list = fileNow().decals;
    const mark = list.find(d => d.id === selected);
    placed.replaceChildren(new Option('New decal · ' + list.length + ' placed', ''),
      ...list.map((d,i) => new Option((i + 1) + ' · ' + name(d.kind), d.id)));
    if (!mark) {
      if (selected) mode(false);
      return;
    }
    placed.value = selected;
    actions.hidden = false;
    kind = mark.kind;
    pending = fileNow().images?.find(i => i.id === kind);
    title();
    turn.set((mark.angle ?? 0) * 180 / Math.PI);
    size.set(mark.size[0]);
    tint.value = mark.tint ?? '#ffffff';
    wear.set((mark.wear ?? 0) * 100);
    say('Adjust here, or tap to place another.');
  }
  function select(id: string) {
    mode(false);
    selected = id;
    refresh();
  }
  placed.onchange = () => select(placed.value);
  function off() {
    if (signal.aborted) return;
    controller.abort();
    view.brush(false);
    trigger.setAttribute('aria-pressed', 'false');
    panel.remove();
    shelf.remove();
    ended();
  }
  settings.append(placed, modes, size.row, turn.row, wear.row, colors, actions, status);
  panel.append(top, settings);
  host.append(panel);
  title();
  mode(false);
  refresh();
  trigger.setAttribute('aria-pressed', 'true');
  view.brush(true);
  document.addEventListener('keydown', e => {
    if (!shelf.open && e.key === 'Escape') off();
  }, { signal });
  brush(view, signal, () => ({
    mark: { ...style(), id: crypto.randomUUID(), seed: Math.trunc(seed.valueAsNumber || 0), position: [0,0,0], normal: [0,1,0] },
    scatter: scattering,
  }), (marks) => {
    const picture = pending?.id === kind ? pending : fileNow().images?.find(i => i.id === kind);
    selected = scattering ? '' : marks[0].id;
    edit(scattering ? 'Scatter decals' : 'Place decal', doc => {
      const old = doc.marks ?? initial;
      const images = [...(old.images ?? [])];
      if (picture && marks[0].kind === picture.id && !images.some(i => i.id === picture.id)) {
        images.push(picture);
      }
      doc.marks = readMarks({ ...old, images, decals: [...old.decals, ...marks.map(m => ({ ...m, layer: old.decals.at(-1)?.layer ?? 0 }))] });
    });
  }, say);
  return { off, refresh, select: (id: string) => {
    select(id);
    settings.hidden = true;
    shrink.textContent = 'Edit';
    panel.scrollTop = 0;
  } };
}
