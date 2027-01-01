import { projectRef, type GameProject } from 'fresnel-engine/experimental';
import type { ModelCatalog } from '../../../tools/editor/models';
import { button, make, pickFile } from '../project/sheet';
import { choice, line, numberField } from '../shell/fields';
import { checkOutfit, fresh, places, poses, side, type Accessory, type Place } from './outfit';
import type { Item } from '../shell/document';

export function setPart(person: Item, key: Place, next?: Accessory) {
  const outfit = { ...person.outfit };
  if (next) outfit[key] = next;
  else delete outfit[key];
  checkOutfit(outfit);
  if (Object.keys(outfit).length) person.outfit = outfit;
  else delete person.outfit;
}

export class DressPanel {
  private selected: Place = 'crown';
  private expanded = false;

  show(fields: HTMLElement, p: GameProject, person: Item, models: ModelCatalog,
       change: (key: Place, part?: Accessory) => void, put: (key: Place, file: File) => void) {
    const panel = make('details', '', 'dress');
    const title = make('summary', 'Dress');
    panel.open = this.expanded;
    panel.ontoggle = () => { if (panel.isConnected) this.expanded = panel.open; };
    const tabs = make('div', '', 'places');
    const controls = make('div', '', 'fitting');
    const links: [string, string][] = [['', 'Nothing']];
    for (const [id, asset] of Object.entries(p.manifest.assets)) {
      const ref = projectRef('model', id);
      if (asset.kind === 'model' && ref !== (person.figure?.model ?? person.model)) links.push([ref, asset.name]);
    }
    const buttons = new Map<Place, HTMLButtonElement>();
    const pick = (key: Place) => {
      this.selected = key;
      for (const [k, b] of buttons) b.setAttribute('aria-pressed', String(k === key));
      const item = person.outfit?.[key];
      const ref = item?.model;
      const options = [...links];
      if (ref && !links.some(([id]) => id === ref)) options.push([ref, 'Missing model']);
      controls.replaceChildren(
        choice('Accessory', options, ref ?? '', value => change(key, value ? fresh(value) : undefined)),
        button('Import GLB…', async () => {
          const file = await pickFile('.glb,model/gltf-binary');
          if (file) put(key, file);
        }),
      );
      if (side(key)) controls.append(choice('Hand pose', poses.map(v => [v, v[0].toUpperCase() + v.slice(1)]),
        item?.pose ?? (ref ? 'hold' : 'relaxed'), value => {
          const pose = poses.find(v => v === value)!;
          change(key, !ref && pose === 'relaxed' ? undefined : { ...(item ?? fresh()), pose });
        }));
      if (!item || !ref) return;
      if (!models.has(ref)) controls.append(make('small', 'Missing model. Replace it or take it off.'));
      const axes = (property: 'offset' | 'degrees', name: string, step: number, limit: number) =>
        line(...['X', 'Y', 'Z'].map((axis, i) =>
          numberField(name + ' ' + axis, item[property][i], value => {
            const next = structuredClone(item);
            next[property][i] = value;
            change(key, next);
          }, step, -limit, limit, axis)));
      controls.append(
        make('small', 'Move (m)'), axes('offset', 'Move accessory', .01, 5),
        make('small', 'Turn (°)'), axes('degrees', 'Turn accessory', 5, 360),
        numberField('Accessory scale', item.scale, scale => change(key, { ...item, scale }), .05, .001, 100),
        line(button('Reset fit', () => change(key, { ...item, ...fresh(ref) })),
          button('Take off', () => change(key))),
      );
    };
    for (const key of Object.keys(places) as Place[]) {
      const b = button(places[key], () => pick(key));
      buttons.set(key, b);
      b.classList.toggle('occupied', !!person.outfit?.[key]);
      b.ondragover = e => {
        e.preventDefault();
        b.classList.add('dropModel');
      };
      b.ondragleave = () => b.classList.remove('dropModel');
      b.ondrop = e => {
        e.preventDefault();
        e.stopPropagation();
        b.classList.remove('dropModel');
        const file = e.dataTransfer?.files[0];
        if (file) { pick(key); put(key, file); }
      };
      tabs.append(b);
    }
    pick(this.selected);
    panel.append(title, make('small', 'Choose a place or drop a GLB on it.'), tabs, controls);
    fields.append(panel);
  }
}
