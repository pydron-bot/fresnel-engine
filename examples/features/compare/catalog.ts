import { choices, comparison, el, index } from './ui';
import {
  levels,
  metrics,
  columns,
  hasPictures,
  similarSteps,
  valueFor,
  type Basis,
  captions,
  label,
  sortCost,
  type Metric,
  type Tier,
} from './data';
import { FEATURES } from '../catalog';
export async function showCosts(root: HTMLElement) {
  const data = await index('../quality/').catch(() => ({}) as Awaited<ReturnType<typeof index>>);
  const gallery = el('div');
  gallery.className = 'quality-controls quality-gallery';
  for (const f of FEATURES) {
    const entries = data[f.slug];
    if (!hasPictures(entries)) continue;
    const b = el('button', f.title);
    if (Object.values(entries).some((p) => p.on?.software)) b.append(el('small', 'Software preview'));
    if (similarSteps(entries)) b.append(el('small', 'Little change between levels'));
    b.onclick = () => comparison(f.slug, f.title, '../quality/');
    gallery.append(b);
  }
  const features = FEATURES.filter((f) => columns(data[f.slug] ?? {}, 'whole page').length);
  if (!features.length) {
    if (!gallery.children.length) root.append(el('p', 'Open a feature to test it on this device.'));
    root.append(gallery);
    return;
  }
  const menu = el('div');
  menu.className = 'quality-controls';
  const options = (b: Basis) =>
    metrics.filter((k) => features.some((f) => columns(data[f.slug], b).includes(k)));
  const bases = (['feature share', 'whole page'] as const).filter((b) => options(b).length);
  const view = choices(bases, 'Cost basis', bases[0]);
  view.hidden = bases.length === 1;
  const metric = choices([], 'Cost metric', '');
  function offer() {
    const old = metric.value;
    const keys = options(view.value as Basis);
    metric.replaceChildren(...keys.map((k) => new Option(captions[k], k)));
    if (keys.includes(old as Metric)) metric.value = old;
  }
  offer();
  menu.append(metric, view);
  const scroll = el('div'),
    table = el('table');
  scroll.className = 'quality-scroll';
  scroll.append(table);
  root.append(
    menu,
    el(
      'small',
      'Click a tier to sort or a feature to compare. The share is on minus off. Blank cells are unmeasured. Reference tests use a desktop, including the Phone setting.',
    ),
    scroll,
  );
  root.append(gallery);
  let sort: Tier | undefined,
    ascending = false;
  function render() {
    table.replaceChildren();
    const head = table.createTHead().insertRow(),
      body = table.createTBody();
    const get = (slug: string, tier: Tier) =>
      valueFor(data[slug]?.[tier], metric.value as Metric, view.value as Basis);
    const tiers = levels.filter((t) => features.some((f) => get(f.slug, t) !== undefined));
    if (sort && !tiers.includes(sort)) sort = undefined;
    for (const t of [undefined, ...tiers]) {
      const h = el('th'),
        b = el('button', (t ?? 'Feature') + (sort === t ? (ascending ? ' ↑' : ' ↓') : ''));
      if (sort === t) h.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
      b.onclick = () => {
        ascending = sort === t ? !ascending : false;
        sort = t;
        render();
      };
      h.append(b);
      head.append(h);
    }
    const list = features
      .filter((f) => tiers.some((t) => get(f.slug, t) !== undefined))
      .sort((a, b) =>
        sort
          ? sortCost(get(a.slug, sort), get(b.slug, sort), ascending)
          : (ascending ? 1 : -1) * a.title.localeCompare(b.title),
      );
    for (const f of list) {
      const row = body.insertRow(),
        h = el('th'),
        b = el('button', f.title);
      b.onclick = () => comparison(f.slug, f.title, '../quality/');
      h.append(b);
      if (Object.values(data[f.slug] ?? {}).some((pair) => pair?.on?.software))
        h.append(el('small', 'Software preview'));
      row.append(h);
      for (const t of tiers) row.insertCell().textContent = label(get(f.slug, t));
    }
  }
  view.onchange = () => {
    offer();
    render();
  };
  metric.onchange = render;
  render();
}
