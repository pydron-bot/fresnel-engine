import {uses,useKeys,type Use} from '../../../src/experimental/buildings/uses';
/** What the pages of this feature share: where you can go, the buttons at the bottom and the room the panel leaves. */
import type { PerspectiveCamera } from 'three/webgpu';

export const ui = <E extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as E;
export const query = new URLSearchParams(location.search);
export const phone = query.has('tier')
  ? query.get('tier') === 'phone' || query.get('tier') === 'low'
  : matchMedia('(pointer:coarse)').matches;

export const places = {
  town: 'Harbour town',
  cottage: 'Timber cottage',
  village: 'Village of forty',
  keys: 'Key West house',
  shop: 'Corner shop',
  brick: 'Brick walk-up',
  apartments: 'Balcony block',
  factory: 'Factory yard',
  motel: 'Motel',
  fuel: 'Gas station',
  diner: 'Diner',
  hotel: 'Small hotel',
  row: 'Row house',
  church: 'Church',
  cabin: 'Mountain cabin',
  garage: 'Parking garage',
  stone: 'Stone tower',
  tower: 'Glass tower',
  ...Object.fromEntries(useKeys.map(k=>[k,uses[k][0]])) as Record<Use,string>,
  mixed: 'Shop street',
  city: 'City street',
  skyline: 'Skyline',
} as const;
export type Place = keyof typeof places;
const short: Partial<Record<Place, string>> = {
  town: 'Town',
  cottage: 'Cottage',
  village: 'Village',
  keys: 'Key West',
  shop: 'Shop',
  brick: 'Brick',
  apartments: 'Balconies',
  factory: 'Factory',
  garage: 'Garage',
  stone: 'Stone tower',
  tower: 'Glass tower',
};
/** The place in the address. Older links to the cottage carry no `style`, but one of its own settings. */
export function kindOf(): Place {
  const style = query.get('style');
  if (style && Object.hasOwn(places, style)) return style as Place;
  if (query.get('village') === '40') return 'village';
  return query.has('compare') || (query.has('seed') && !style) ? 'cottage' : 'town';
}

/** A row of links to every kind, the one shown among them. */
export function setPlaces() {
  const here = kindOf(),
    row = ui('kinds');
  for (const id of Object.keys(places) as Place[]) {
    const a = document.createElement('a'),
      q = new URLSearchParams();
    for (const keep of ['tier', 'backend'])
      if (query.has(keep)) q.set(keep, query.get(keep)!);
    if (id !== 'town') q.set('style', id);
    a.href = q.size ? '?' + q : location.pathname;
    a.textContent = short[id] ?? places[id];
    if (id === here) a.setAttribute('aria-current', 'page');
    row.append(a);
  }
  const current = row.querySelector<HTMLElement>('[aria-current]')!;
  // Again when the row changes its width: on a low screen it shares the line with the other buttons.
  new ResizeObserver(() => {
    const a = current.getBoundingClientRect(),
      b = row.getBoundingClientRect();
    row.scrollLeft += a.left + a.width / 2 - b.left - b.width / 2;
  }).observe(row);
}

export interface Action {
  id: string;
  label: string;
  run: () => void;
  on?: boolean;
  title?: string;
}
/** The buttons at the bottom. A button that was there keeps its element, and with it the focus. */
export function setNav(actions: (Action | false | undefined)[]) {
  const nav = ui('actions'),
    old = new Map([...nav.children].map((b) => [b.id, b as HTMLButtonElement]));
  const row = actions
    .filter((a): a is Action => !!a)
    .map(({ id, label, run, on, title }) => {
      const b = old.get(id) ?? document.createElement('button');
      b.id = id;
      b.textContent = label;
      b.onclick = run;
      if (title) {
        b.title = title;
        b.setAttribute('aria-label', title);
      }
      if (on !== undefined) b.setAttribute('aria-pressed', String(on));
      return b;
    });
  const extra = nav.querySelector('#shape');
  nav.replaceChildren(...row.slice(0, -1), ...(extra ? [extra] : []), row.at(-1)!);
}

/** The part of the screen's height a sheet at the bottom takes. */
export function roomBelow() {
  const r = ui('panel').getBoundingClientRect();
  return r.height && r.top > innerHeight * 0.3 && r.width > innerWidth * 0.7 ? innerHeight - r.top : 0;
}
/** Keep what is looked at in the middle of what the panel leaves free. */
export function viewShift(camera: PerspectiveCamera, sideways = true) {
  const r = ui('panel').getBoundingClientRect(),
    low = roomBelow(),
    side = sideways && r.height && !low ? innerWidth - r.left : 0;
  if (low || side) camera.setViewOffset(innerWidth, innerHeight, side / 2, low / 2, innerWidth, innerHeight);
  else camera.clearViewOffset();
}
