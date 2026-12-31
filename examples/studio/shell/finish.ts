import { rimPanel } from './rimPanel';
import { editStack } from './editStack';
import { bakeSurface } from './bakeSurface';
import * as T from 'three/webgpu';
import {
  MATERIAL_FAMILIES,
  MATERIAL_RECIPES,
  DEFAULT_LAYER_SETTINGS,
  getMaterialRecipe,
} from '../../../src/experimental/materialsShelf/recipes';
import { coatChange, type Coat } from '../../../src/experimental/materialsShelf/coats';
import type { MaterialPresetDocument } from '../../../src/experimental/materials';
import type { GameProject } from 'fresnel-engine/experimental';
import { materialSlots, applyCoats } from '../../../tools/editor/coats';
import { button, make } from '../project/sheet';
import type { viewport } from './viewport';
import { editFinish } from './editFinish';
import './finish.css';

const atlas = new URL('./finishes.webp', import.meta.url).href;
type Card = { name: string; coat: Coat; saved?: boolean };
export async function finishShelf(p: GameProject, view: Awaited<ReturnType<typeof viewport>>, id: string) {
  const items = view.surface
    .items()
    .filter((i) => !i.node.light && !i.node.group && !i.object.userData.standIn);
  const item = items.find((i) => i.node.id === id);
  if (!item) throw Error('Load this object before editing its materials.');
  const cards: Card[] = MATERIAL_RECIPES.map((r) => ({
    name: r.name,
    coat: { recipe: r.id, part: '', layers: DEFAULT_LAYER_SETTINGS },
  }));
  for (const [key, entry] of Object.entries(p.manifest.documents))
    if (entry.kind === 'material') {
      const preset = await p.read<MaterialPresetDocument>(key);
      const coat = preset.surface?.coats?.find((c) => !c.part);
      if (coat) cards.unshift({ name: entry.name, coat, saved: true });
    }
  const sheet = make('dialog', '', 'finishes');
  sheet.setAttribute('aria-label', 'Material shelf');
  sheet.innerHTML = `<header><strong>Material shelf</strong><button data-close>Cancel</button></header>
 <section><select aria-label="Apply to"></select><select aria-label="Family"></select></section>
 <div class="samples"></div>
 <div class="recipe"><b></b><span></span></div>
 <section class="startEdit"><button data-edit>Edit a copy</button><button data-own>My pictures</button><button data-stack>Layers</button></section>
 <button data-shelf hidden>‹ Back to shelf</button>
 <div class="textureEditor" hidden></div>
 <div class="weather"></div>
 <section><input aria-label="Preset name" placeholder="Name to save a copy" maxlength="48"><button data-save>Save & apply</button></section>
 <footer><button data-reset>Original</button><button data-apply>Apply</button></footer>`;
  const [part, family] = sheet.querySelectorAll('select');
  const name = sheet.querySelector('input')!;
  const samples = sheet.querySelector<HTMLElement>('.samples')!;
  const get = (key: string) => sheet.querySelector<HTMLButtonElement>('[data-' + key + ']')!;
  const hint = sheet.querySelector('.recipe span')!;
  let current = item;
  const canvas = view.surface.canvas;
  const chooseTarget = () => {
    part.replaceChildren(new Option('Whole object', ''));
    for (const slot of materialSlots(current.object)) part.add(new Option(slot.label, slot.part));
    part.add(new Option('Pick on drop', 'pick'));
  };
  chooseTarget();
  family.add(new Option('All materials', ''));
  family.add(new Option('Saved in project', 'saved'));
  for (const f of MATERIAL_FAMILIES) family.add(new Option(f[0].toUpperCase() + f.slice(1), f));
  let selected: Coat | undefined, outputs: ReturnType<typeof applyCoats>;
  const existing = () => current.node.surface.coats;
  const revert = () => {
    applyCoats(current.object, existing());
    view.invalidate();
  };
  const controls = new Map<keyof Coat['layers'], HTMLInputElement>();
  for (const k of Object.keys(DEFAULT_LAYER_SETTINGS) as (keyof Coat['layers'])[]) {
    const label = make('label', k[0].toUpperCase() + k.slice(1)),
      value = make('output'),
      input = make('input');
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.setAttribute('aria-label', label.textContent!);
    input.oninput = () => {
      if (!selected) return;
      selected.layers[k] = input.valueAsNumber / 100;
      value.value = input.value + '%';
      outputs?.(part.value, selected.layers);
      view.invalidate();
    };
    controls.set(k, input);
    label.append(value, input);
    sheet.querySelector('.weather')!.append(label);
  }
  const panel = sheet.querySelector<HTMLElement>('.textureEditor')!;
  const compareLight = view.surface.compareLight();
  let timer: number | undefined;
  function editMode(open: boolean) {
    get('shelf').hidden = panel.hidden = !open;
    family.hidden = samples.hidden = sheet.querySelector<HTMLElement>('.startEdit')!.hidden = open;
    const weather = sheet.querySelector<HTMLElement>('.weather')!;
    weather.hidden = false;
    panel.ondrop = panel.ondragover = null;
    if (!open) {
      compareLight('Scene');
      panel.removeAttribute('aria-busy');
      panel.replaceChildren();
      get('shelf').disabled = false;
    }
    sheet.scrollTop = 0;
  }
  const show = (coat?: Coat) => {
    clearTimeout(timer);
    get('edit').disabled = !coat;
    selected = coat
      ? { ...coat, layers: { ...coat.layers }, ...(coat.finish ? { finish: { ...coat.finish } } : {}) }
      : undefined;
    sheet.querySelector('b')!.textContent = selected
      ? getMaterialRecipe(selected.recipe).name
      : 'Choose a finish';
    if (selected?.finish)
      sheet.querySelector('b')!.textContent = selected.finish.plain
        ? 'Custom finish'
        : getMaterialRecipe(selected.recipe).name + ' copy';
    hint.textContent =
      part.value === 'pick' ? 'Drag onto a part' : panel.hidden ? 'Tap or drag to the view' : 'Live preview';
    get('apply').disabled = get('save').disabled =
      !selected || part.value === 'pick' || panel.hasAttribute('aria-busy');
    get('reset').disabled = part.value === 'pick';
    for (const [key, input] of controls) {
      input.disabled = !selected;
      input.value = String(Math.round((selected?.layers[key] ?? 0) * 100));
      input.previousElementSibling!.textContent = input.value + '%';
    }
    for (const b of samples.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.recipe === selected?.recipe));
    if (selected && part.value !== 'pick') {
      outputs = applyCoats(current.object, coatChange(existing(), part.value, selected));
      view.invalidate();
    } else {
      outputs = undefined;
      revert();
    }
  };
  const pick = () =>
    existing()?.find((c) => c.part === part.value) ??
    existing()?.find((c) => !c.part && !c.original?.includes(part.value));
  part.onchange = () => {
    editMode(false);
    show(
      pick() ??
        (existing()
          ?.find((c) => !c.part)
          ?.original?.includes(part.value)
          ? undefined
          : selected),
    );
  };
  const modify = (coat: Coat) => {
    editMode(true);
    show(coat);
    const draft = selected!;
    editFinish(panel, draft, (copy) => {
      // Keep the final values even if Apply beats the next debounced preview.
      copy.layers = selected!.layers;
      selected = copy;
      clearTimeout(timer);
      timer = window.setTimeout(() => show(copy), 120);
    });
    panel.prepend(rimPanel(draft.rim, (rim) => {
      const toggle = !!draft.rim !== !!rim;
      draft.layers = selected!.layers;
      if (rim) draft.rim = rim;
      else delete draft.rim;
      selected = draft;
      if (toggle) {
        show(draft);
      } else {
        outputs?.(part.value, draft.layers, rim);
        view.invalidate();
      }
    }, compareLight));
  };
  get('stack').onclick = () => {
    editMode(true);
    sheet.querySelector<HTMLElement>('.weather')!.hidden = true;
    editStack(
      panel,
      selected ?? { recipe: 'paint_plain', part: '', layers: { ...DEFAULT_LAYER_SETTINGS } },
      show,
      async (coat) => {
        const meshes = new Set(
          materialSlots(current.object)
            .filter((slot) => !part.value || slot.part === part.value)
            .map((slot) => slot.mesh),
        );
        if (meshes.size !== 1) throw Error('Select one mesh to bake.');
        return bakeSurface(view.surface.renderer, [...meshes][0], coat);
      },
    );
  };
  get('edit').onclick = () => {
    if (selected) modify(selected);
  };
  get('own').onclick = () =>
    modify({
      recipe: 'brick',
      part: '',
      layers: { ...DEFAULT_LAYER_SETTINGS },
      finish: { plain: true, color: '#ffffff', tileMeters: 1, relief: 0.22 },
    });
  get('shelf').onclick = () => editMode(false);
  let result: { id: string; coats?: Coat[]; preset?: MaterialPresetDocument } | undefined;
  function done(coat?: Coat, save = false) {
    if (part.value === 'pick') return;
    const title = name.value.trim();
    if (save && !title) {
      name.focus();
      hint.textContent = 'Give this copy a name';
      return;
    }
    const preset: MaterialPresetDocument | undefined =
      save && coat
        ? {
            format: 'fresnel-material-v1',
            id: title,
            surface: { color: '#ffffff', roughness: 0.5, metalness: 0, coats: coatChange([], '', coat) },
          }
        : undefined;
    result = { id: current.node.id, coats: coatChange(existing(), part.value, coat), preset };
    sheet.close();
  }
  get('apply').onclick = () => done(selected);
  get('save').onclick = () => done(selected, true);
  get('reset').onclick = () => done();
  get('close').onclick = () => sheet.close();
  function drop(event: PointerEvent, coat: Coat) {
    const rect = canvas.getBoundingClientRect(),
      ray = new T.Raycaster();
    const x = (event.clientX - rect.left) / rect.width,
      y = (event.clientY - rect.top) / rect.height;
    if (x < 0 || y < 0 || x > 1 || y > 1) return;
    ray.setFromCamera(new T.Vector2(2 * x - 1, 1 - 2 * y), view.surface.camera);
    const slots = items.flatMap((i) => materialSlots(i.object).map((slot) => ({ ...slot, item: i })));
    const hit = ray.intersectObjects([...new Set(slots.map((s) => s.mesh))], false)[0];
    const slot =
      hit &&
      slots.find(
        (s) =>
          s.mesh === hit.object &&
          s.index ===
            ((hit.object as T.Mesh).geometry instanceof T.BoxGeometry
              ? Math.floor((hit.faceIndex ?? 0) / 2)
              : (hit.face?.materialIndex ?? 0)),
      );
    if (!slot) {
      hint.textContent = 'Drop on a visible surface';
      return;
    }
    const detail = part.value !== '';
    revert();
    current = slot.item;
    chooseTarget();
    if (detail) part.value = slot.part;
    done(coat);
  }
  for (const card of cards) {
    const { coat } = card;
    const recipe = getMaterialRecipe(coat.recipe);
    let moved = false;
    const b = button(
      card.name,
      () => {
        if (!moved) show(coat);
        moved = false;
      },
      card.name,
    );
    b.dataset.hold = '';
    b.dataset.recipe = recipe.id;
    b.dataset.family = card.saved ? 'saved' : recipe.family;
    const img = make('i');
    const index = MATERIAL_RECIPES.indexOf(recipe);
    img.style.backgroundImage = 'url(' + atlas + ')';
    img.style.backgroundPosition = -64 * (index % 8) + 'px ' + -64 * Math.floor(index / 8) + 'px';
    const image = coat.finish?.images?.color;
    if (image) {
      img.style.backgroundImage = 'url(' + image.data + ')';
      img.style.backgroundSize = 'cover';
      img.style.backgroundPosition = 'center';
    }
    b.prepend(img);
    b.onpointerdown = (e) => {
      if (!e.isPrimary) return;
      b.setPointerCapture(e.pointerId);
      moved = false;
      b.onpointermove = (v) => {
        if (Math.hypot(v.clientX - e.clientX, v.clientY - e.clientY) > 9) moved = true;
      };
      b.onpointercancel = b.onlostpointercapture = () => {
        b.onpointermove = b.onpointerup = null;
      };
      b.onpointerup = (v) => {
        b.onpointermove = null;
        if (moved) drop(v, coat);
      };
    };
    samples.append(b);
  }
  family.onchange = () => {
    for (const b of samples.querySelectorAll('button'))
      b.hidden = !!family.value && family.value !== b.dataset.family;
    hint.textContent = samples.querySelector('button:not([hidden])')
      ? 'Tap or drag to the view'
      : 'No saved finishes yet';
    samples.scrollLeft = 0;
  };
  document.body.append(sheet);
  sheet.showModal();
  view.focus(false, true);
  show(pick());
  await new Promise<void>((resolve) => (sheet.onclose = () => resolve()));
  clearTimeout(timer);
  compareLight('Scene');
  panel.replaceChildren();
  revert();
  sheet.remove();
  view.focus();
  return result;
}
