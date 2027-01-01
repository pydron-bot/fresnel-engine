/** The feature catalog page: filter chips and search over `FEATURES`, then the labs, Studio and the games. */
import './catalog.css';
import { DEEP_DIVES, FEATURES, type FeatureArea, type FeatureInfo } from './catalog';

const filtersEl = document.getElementById('filters')!;
const listEl = document.getElementById('list')!;
const deepEl = document.getElementById('deep')!;

const LISTED = FEATURES.filter((f) => !f.unlisted);
const areas = [...new Set(LISTED.map((f) => f.area))] as FeatureArea[];
let area: FeatureArea | 'All' = 'All';
let query = '';

function card(href: string, icon: string, tint: string, title: string, summary: string, badges: string[]): HTMLAnchorElement {
  const a = document.createElement('a');
  a.className = 'fcard';
  a.href = href;
  a.innerHTML = `<div class="art" style="background:${tint}">${icon}</div>
    <div class="txt"><h2></h2><p></p><div class="meta"></div></div>`;
  a.querySelector('h2')!.textContent = title;
  a.querySelector('p')!.textContent = summary;
  const meta = a.querySelector('.meta')!;
  badges.forEach((b, i) => {
    const s = document.createElement('span');
    s.className = `badge${i === 0 ? ' layer' : ''}`;
    s.textContent = b;
    meta.append(s);
  });
  return a;
}

function matches(f: FeatureInfo): boolean {
  if (area !== 'All' && f.area !== area) return false;
  if (!query) return true;
  const hay = `${f.title} ${f.summary} ${f.area} ${f.keywords.join(' ')}`.toLowerCase();
  return query.split(/\s+/).every((w) => hay.includes(w));
}

function render(): void {
  listEl.replaceChildren();
  const shown = LISTED.filter(matches);
  if (!shown.length) {
    const p = document.createElement('p');
    p.className = 'cat-empty';
    p.textContent = 'No feature matches that search.';
    listEl.append(p);
    return;
  }
  const grid = document.createElement('div');
  grid.className = 'cat-grid';
  for (const f of shown) grid.append(card(`./${f.slug}/index.html`, f.icon, f.tint, f.title, f.summary, [f.layer, f.area]));
  listEl.append(grid);
}

function renderFilters(): void {
  filtersEl.replaceChildren();
  for (const a of ['All', ...areas] as const) {
    const b = document.createElement('button');
    b.className = `pill${a === area ? ' on' : ''}`;
    b.textContent = a;
    b.setAttribute('aria-pressed', String(a === area));
    b.onclick = () => { area = a; renderFilters(); render(); };
    filtersEl.append(b);
  }
  const input = document.createElement('input');
  input.type = 'search';
  input.setAttribute('aria-label', 'Search features');
  input.placeholder = 'Search features…';
  input.value = query;
  input.oninput = () => { query = input.value.trim().toLowerCase(); render(); };
  filtersEl.append(input);
}

renderFilters();
render();
for (const d of DEEP_DIVES) deepEl.append(card(d.href, d.icon, d.tint, d.title, d.summary, [d.href.startsWith('http') ? 'read' : 'open']));

const measurements = !!document.querySelector('meta[name="quality-costs"]');
const previews = !!document.querySelector('meta[name="quality-pictures"]');
const sub = document.querySelector('.cat-sub')!;
if (!measurements) {
  const tip = document.createElement('p');
  tip.textContent = 'Not measured yet. Open a feature to test it on this device.';
  sub.after(tip);
}
if (previews || measurements) {
  const costs = document.createElement('details');
  costs.className = 'quality-list';
  const summary = document.createElement('summary');
  summary.textContent = measurements ? 'Compare costs by quality level' : 'Compare pictures by quality level';
  costs.append(summary);
  sub.after(costs);
  costs.addEventListener('toggle', async () => {
    if (costs.open) await (await import('./compare/catalog')).showCosts(costs);
  }, { once: true });
}
