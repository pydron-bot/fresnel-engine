import { choices, comparison, el, index } from './ui';
import { levels, metrics, cost, captions, label, sortCost, type Metric, type Tier } from './data';
import { FEATURES } from '../catalog';
export async function showCosts(root: HTMLElement) {
  const menu = el('div');
  menu.className = 'quality-controls';
  const metric = choices(metrics, 'Cost metric', 'gpu');
  for (const o of metric.options) o.textContent = captions[o.value as Metric];
  const view = choices(['feature share', 'whole page'], 'Cost basis', 'feature share');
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
  const data = await index('../quality/').catch(() => ({}) as Awaited<ReturnType<typeof index>>);
  let sort: Tier | undefined,
    ascending = false;
  function render() {
    table.replaceChildren();
    const head = table.createTHead().insertRow(),
      body = table.createTBody();
    for (const t of [undefined, ...levels]) {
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
    const get = (slug: string, tier: Tier) =>
      cost(data[slug]?.[tier], metric.value as Metric, view.value === 'feature share');
    const list = FEATURES.slice().sort((a, b) =>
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
      for (const t of levels) row.insertCell().textContent = label(get(f.slug, t));
    }
  }
  view.onchange = metric.onchange = render;
  render();
}
