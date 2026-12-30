import {
  canonicalFinish,
  maps,
  ranges,
  textureBytes,
  type Finish,
  type MapName,
  type Parameter,
} from '../../../src/experimental/materialsShelf/pictures';
import { type Coat } from '../../../src/experimental/materialsShelf/coats';
import { getMaterialRecipe } from '../../../src/experimental/materialsShelf/recipes';
import { phonePictures } from '../../../tools/editor/finishMaps';
import { button, make } from '../project/sheet';
import { readSet } from './pictureImport';

const labels: Record<Parameter, string> = {
  tileMeters: 'Repeat (m)',
  rotation: 'Rotation (°)',
  roughness: 'Roughness',
  metalness: 'Metalness',
  clearcoat: 'Clear coat',
  clearcoatRoughness: 'Coat roughness',
  sheen: 'Sheen',
  transmission: 'Transmission',
  thickness: 'Thickness (m)',
  ior: 'Index of refraction',
  iridescence: 'Iridescence',
  anisotropy: 'Anisotropy',
  glow: 'Glow',
  normalStrength: 'Normal strength',
  occlusionStrength: 'Occlusion strength',
  relief: 'Relief',
  sssMm: 'Light depth (mm)',
};
const title = (k: MapName) => (k === 'orm' ? 'ORM' : k[0].toUpperCase() + k.slice(1));
const builtin = async (key: string) =>
  Promise.all(
    ['Color.webp', 'NormalGL.png', 'ORM.png', 'Height.png'].map(async (map) => {
      const name = key + '_' + map;
      const response = await fetch(new URL(`./sets/${name}`, import.meta.url));
      if (!response.ok) throw Error('Starter set unavailable. Try again online.');
      return new File([await response.blob()], name);
    }),
  );

export function editFinish(panel: HTMLElement, copy: Coat, preview: (c: Coat) => void) {
  panel.replaceChildren();
  panel.removeAttribute('aria-busy');
  const f: Finish = (copy.finish ??= {});
  const recipe = getMaterialRecipe(copy.recipe);
  let rows: Awaited<ReturnType<typeof readSet>> = [];
  for (const slot of maps) {
    const image = f.images?.[slot];
    if (image) rows.push({ name: title(slot), slot, image, directX: slot === 'normal' && !!f.directX });
  }
  const message = make('div', '', 'setMessage');
  message.setAttribute('role', 'status');
  const picker = make('input');
  picker.type = 'file';
  picker.multiple = true;
  picker.hidden = true;
  picker.accept = '.png,.webp,.jpg,.jpeg,.zip';
  const pick = button('Pick pictures or ZIP', () => picker.click());
  const choices = make('section');
  choices.append(
    button('Brick wall', () => load(builtin('brick'))),
    button('Deck boards', () => load(builtin('deck'))),
  );
  const hint = make('small');
  hint.innerHTML =
    'Drop files here · 1024 px max after import. Free sets at <a target="_blank" rel="noopener" href="https://polyhaven.com/textures">Poly Haven</a>.';
  const list = make('div', '', 'setList'),
    memory = make('small', '', 'setMemory'),
    basic = make('div', '', 'setControls'),
    advanced = make('details');
  const more = make('summary', 'More');
  advanced.append(more);
  const extra = make('div', '', 'setControls');
  advanced.append(extra);
  const tint = make('input');
  tint.type = 'color';
  tint.setAttribute('aria-label', 'Tint');
  tint.value = f.color ?? (f.images?.color ? '#ffffff' : '#' + recipe.baseColor.toString(16).padStart(6, '0'));
  const tintRow = make('section');
  const pattern = button('', () => {
    f.plain = !f.plain;
    refresh();
  });
  tintRow.append(tint, pattern);
  tint.oninput = () => {
    f.color = tint.value;
    refresh();
  };
  panel.append(pick, picker, choices, hint, message, list, memory, tintRow, basic, advanced);
  const sliders = new Map<Parameter, HTMLInputElement>();
  const value = (k: Parameter): number => {
    if (f[k] !== undefined) return f[k]!;
    switch (k) {
      case 'roughness':
        return f.images?.roughness || f.images?.orm ? 1 : recipe.roughness;
      case 'metalness':
        return f.images?.metalness || f.images?.orm ? 1 : recipe.metalness;
      case 'normalStrength':
      case 'occlusionStrength':
        return 1;
      case 'rotation':
      case 'anisotropy':
        return 0;
      case 'glow':
        return f.images?.glow ? 1 : 0;
      case 'thickness':
        return 0.16;
      case 'sssMm':
        return Math.max(...recipe.sssMm);
      default:
        return recipe[k];
    }
  };
  for (const k of Object.keys(labels) as Parameter[]) {
    const label = make('label', labels[k]);
    const input = make('input');
    input.type = 'range';
    input.setAttribute('aria-label', labels[k]);
    input.min = String(ranges[k][0]);
    input.max = String(ranges[k][1]);
    input.step = k === 'rotation' ? '1' : '0.01';
    label.append(make('output'), input);
    input.oninput = () => {
      f[k] = input.valueAsNumber;
      refresh();
    };
    (['tileMeters', 'rotation', 'roughness', 'metalness'].includes(k) ? basic : extra).append(label);
    sliders.set(k, input);
  }
  function refresh() {
    pattern.textContent = f.plain ? 'Plain surface' : 'Shelf pattern';
    pattern.setAttribute('aria-pressed', String(!f.plain));
    for (const [k, input] of sliders) {
      input.value = String(value(k));
      input.previousElementSibling!.textContent = input.value;
    }
    const phone = phonePictures();
    memory.textContent =
      (textureBytes(f, phone) / 1048576).toFixed(1) +
      ' MiB of texture memory' +
      (phone && f.images?.height ? ' · Height off on phone' : '');
    preview(copy);
  }
  function assign() {
    const images: Finish['images'] = {};
    for (const { image, slot } of rows) if (slot) images[slot] = image;
    const directX = rows.find((row) => row.slot === 'normal')?.directX ?? false;
    canonicalFinish({ ...f, images, directX });
    f.images = images;
    f.directX = directX;
    list.replaceChildren();
    for (const row of rows) {
      const line = make('div');
      const img = make('img');
      img.src = row.image.data;
      img.alt = '';
      const name = make('span', row.name);
      name.title = row.name;
      name.append(make('small', row.image.width + ' × ' + row.image.height));
      const slot = make('select');
      slot.setAttribute('aria-label', 'Use ' + row.name + ' as');
      slot.add(new Option('Off', ''));
      for (const k of maps) slot.add(new Option(title(k), k));
      slot.value = row.slot ?? '';
      slot.onchange = () => {
        const old = rows.map((row) => ({ ...row }));
        const selected = slot.value as MapName;
        const other = rows.find((r) => r.slot === selected);
        if (other) other.slot = row.slot;
        row.slot = selected || undefined;
        try {
          assign();
          message.textContent = '';
        } catch (e) {
          rows = old;
          assign();
          message.textContent = (e as Error).message;
        }
      };
      line.append(img, name, slot);
      list.append(line);
      if (row.slot === 'normal') {
        const dx = make('input');
        dx.type = 'checkbox';
        dx.checked = row.directX;
        const label = make('label', 'DirectX normal · invert green');
        label.prepend(dx);
        dx.onchange = () => {
          f.directX = row.directX = dx.checked;
          refresh();
        };
        list.append(label);
      }
    }
    refresh();
  }
  let busy = false;
  async function load(pending: Promise<File[]>) {
    if (busy) {
      void pending.catch(() => {});
      return;
    }
    busy = true;
    panel.setAttribute('aria-busy', 'true');
    pick.disabled = true;
    choices.inert = list.inert = true;
    const actions = panel
      .closest('dialog')!
      .querySelectorAll<HTMLButtonElement>('[data-save],[data-apply],[data-shelf]');
    const disabled = Array.from(actions, (el) => el.disabled);
    actions.forEach((el) => (el.disabled = true));
    message.textContent = 'Reading pictures…';
    const previous = rows;
    try {
      const incoming = await readSet(await pending);
      if (!panel.contains(pick)) return;
      const used = new Set<MapName>();
      for (const row of incoming) {
        if (row.slot && used.has(row.slot)) row.slot = undefined;
        if (row.slot) used.add(row.slot);
      }
      rows = [...incoming, ...previous.filter((r) => r.slot && !used.has(r.slot))];
      assign();
      message.textContent = rows.some((r) => !r.slot)
        ? 'Choose a use for unassigned pictures, or leave them off.'
        : '';
      if (!f.color && f.images?.color) tint.value = '#ffffff';
    } catch (e) {
      rows = previous;
      message.textContent = (e as Error).message;
    } finally {
      busy = false;
      if (panel.contains(pick)) {
        panel.removeAttribute('aria-busy');
        pick.disabled = false;
        choices.inert = list.inert = false;
        actions.forEach((el, i) => (el.disabled = disabled[i]));
      }
    }
  }
  picker.onchange = () => {
    const files = Array.from(picker.files ?? []);
    picker.value = '';
    if (files.length) void load(Promise.resolve(files));
  };
  panel.ondragover = (e) => e.preventDefault();
  panel.ondrop = (e) => {
    e.preventDefault();
    void load(Promise.resolve(Array.from(e.dataTransfer?.files ?? [])));
  };
  assign();
}
