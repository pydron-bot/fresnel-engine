import type { GameProject } from 'fresnel-engine/experimental';
import { buildAnimalMesh, type AnimalSkinMesh } from '../../../src/experimental/animals';
import type { Commit } from '../shell/assets';
import { download, pickFile } from '../project/sheet';
import {
  ages,
  breeds,
  moves,
  patterns,
  sizes,
  start,
  parameters,
  scaleOf,
  readAnimal,
  type Design,
  type Species,
} from './design';
import { animalGlb } from './asset';
import { animalView } from './view';
import './editor.css';

export async function editAnimal(project: GameProject, id: string | undefined, commit: Commit) {
  const initial = id ? readAnimal(await project.asset(id)) : start();
  const dialog = document.createElement('dialog');
  dialog.className = 'animalStudio';
  dialog.setAttribute('aria-label', 'Animal designer');
  dialog.innerHTML = `<header><strong>Animals</strong><button data-undo>Undo</button><button data-redo>Redo</button><button data-close>Close</button></header>
 <section class="animalStage"><div class="animalAngles"><button value="0">Front</button><button value="-1.57">Side</button><button value="-0.78">¾</button><button value="3.14">Back</button></div></section>
 <div class="animalPlayback"><button data-pause>Pause</button><select aria-label="Motion"></select><select aria-label="Detail"></select></div>
 <aside>
 <label>Name<input aria-label="Name" type=text maxlength=58></label>
 <div class="animalPair"><label>Species<select name=species aria-label="Species"></select></label><label>Breed<select name=breed aria-label="Breed"></select></label></div>
 <div class="animalPair"><label>Age<select name=age aria-label="Age"></select></label><label>Markings<select name=pattern aria-label="Markings"></select></label></div>
 <label>Size <output></output><input type=range min=.5 max=1.8 step=.05 aria-label="Size"></label>
 <div class="animalPair"><label>Coat<input type=color name=color aria-label="Coat"></label><label>Accent<input type=color name=accent aria-label="Accent"></label></div>
 <p>Drag to turn, pinch to zoom. Save the selected detail with all six motions. The selected motion plays first.</p>
 <div class="animalPair"><button data-open>Open GLB</button><button data-export>Export GLB</button></div>
 </aside>
 <footer><span role=status>Preparing model…</span><button data-save>Save animal</button></footer>`;
  const find = <E extends HTMLElement = HTMLButtonElement>(s: string) => dialog.querySelector<E>(s)!;
  const name = find<HTMLInputElement>('[type=text]'),
    status = find('[role=status]'),
    slider = find<HTMLInputElement>('[type=range]');
  const options = (el: HTMLSelectElement, names: readonly string[]) => {
    el.replaceChildren(...names.map((n) => new Option(n, n)));
  };
  const species = find<HTMLSelectElement>('[name=species]'),
    breed = find<HTMLSelectElement>('[name=breed]'),
    age = find<HTMLSelectElement>('[name=age]'),
    pattern = find<HTMLSelectElement>('[name=pattern]'),
    motion = find<HTMLSelectElement>('[aria-label=Motion]'),
    detail = find<HTMLSelectElement>('[aria-label=Detail]');
  options(species, Object.keys(breeds));
  options(age, ages);
  options(pattern, patterns);
  options(motion, moves);
  options(detail, Object.keys(sizes));
  const undo = find('[data-undo]'),
    redo = find('[data-redo]'),
    pause = find('[data-pause]');
  name.value = id ? project.manifest.assets[id].name : initial.breed;
  const oldName = name.value;
  let current = initial,
    saved: string | undefined,
    paused = matchMedia('(prefers-reduced-motion: reduce)').matches,
    view: Awaited<ReturnType<typeof animalView>> | undefined;
  const history: Design[] = [],
    future: Design[] = [];
  let source: AnimalSkinMesh | undefined,
    shape = '',
    series = 0;
  function bytes() {
    const key = [current.species, current.breed, current.age, current.detail === 'Near'].join('/');
    if (!source || key !== shape) {
      source = buildAnimalMesh(parameters(current), current.detail === 'Near' ? 'full' : 'low');
      shape = key;
    }
    return animalGlb(current, source);
  }
  let framed = '';
  function refresh(next: Design) {
    const before = current;
    current = next;
    if (!id && name.value === before.breed) name.value = next.breed;
    species.value = current.species;
    options(breed, Object.keys(breeds[current.species]));
    breed.value = current.breed;
    age.value = current.age;
    pattern.value = current.pattern;
    motion.value = current.motion;
    detail.value = current.detail;
    slider.value = String(current.size);
    find('output').textContent = Math.round(current.size * 100) + '%';
    for (const k of ['color', 'accent'] as const)
      find<HTMLInputElement>('[name=' + k + ']').value = '#' + current[k].toString(16).padStart(6, '0');
    undo.disabled = !history.length;
    redo.disabled = !future.length;
    const ticket = ++series;
    status.textContent = 'Fitting ' + next.breed + '…';
    const frame = [next.breed, next.age, next.size].join('/');
    requestAnimationFrame(async () => {
      if (ticket !== series) return;
      try {
        const result = bytes();
        await view!.load(result.bytes, framed !== frame);
        if (ticket === series) framed = frame;
        if (ticket === series)
          status.textContent =
            Math.round(parameters(next).shoulderHeight * scaleOf(next) * 100) +
            ' cm · ' +
            result.triangles.toLocaleString('en-US') +
            ' / ' +
            sizes[next.detail].toLocaleString('en-US') +
            ' triangles';
      } catch (err) {
        if (ticket === series) status.textContent = String(err);
      }
    });
  }
  function change(next: Design) {
    if (JSON.stringify(current) === JSON.stringify(next)) return;
    history.push(current);
    if (history.length > 60) history.shift();
    future.length = 0;
    refresh(next);
  }
  undo.onclick = () => {
    if (history.length) {
      future.push(current);
      refresh(history.pop()!);
    }
  };
  redo.onclick = () => {
    if (future.length) {
      history.push(current);
      refresh(future.pop()!);
    }
  };
  const changeBreed = (s: Species, b?: string) =>
    change({
      ...start(s, b),
      age: current.age,
      detail: current.detail,
      motion: current.motion,
      size: current.size,
    });
  species.onchange = () => changeBreed(species.value as Species);
  breed.onchange = () => changeBreed(current.species, breed.value);
  age.onchange = () => change({ ...current, age: age.value as Design['age'] });
  pattern.onchange = () => change({ ...current, pattern: pattern.value as Design['pattern'] });
  motion.onchange = () => change({ ...current, motion: motion.value as Design['motion'] });
  detail.onchange = () => change({ ...current, detail: detail.value as Design['detail'] });
  slider.oninput = () => {
    find('output').textContent = Math.round(+slider.value * 100) + '%';
  };
  slider.onchange = () => change({ ...current, size: +slider.value });
  for (const k of ['color', 'accent'] as const) {
    const input = find<HTMLInputElement>('[name=' + k + ']');
    input.onchange = () => change({ ...current, [k]: parseInt(input.value.slice(1), 16) });
  }
  pause.onclick = () => {
    paused = !paused;
    view!.pause(paused);
    pause.textContent = paused ? 'Play' : 'Pause';
  };
  for (const btn of dialog.querySelectorAll<HTMLButtonElement>('.animalAngles button'))
    btn.onclick = () => view!.aim(+btn.value);
  find('[data-open]').onclick = async () => {
    try {
      const file = await pickFile('.glb');
      if (file) change(readAnimal(await file.arrayBuffer()));
    } catch (e) {
      status.textContent = String(e);
    }
  };
  find('[data-export]').onclick = () => {
    try {
      download(
        new Blob([bytes().bytes], { type: 'model/gltf-binary' }),
        (name.value.trim() || current.breed) + '.glb',
      );
    } catch (e) {
      status.textContent = String(e);
    }
  };
  dialog.inert = true;
  document.body.append(dialog);
  dialog.showModal();
  try {
    view = await animalView(find('.animalStage'));
    view.pause(paused);
    if (paused) pause.textContent = 'Play';
    dialog.inert = false;
    refresh(initial);
    await new Promise<void>((finish) => {
      function close() {
        if (
          (name.value === oldName && JSON.stringify(initial) === JSON.stringify(current)) ||
          confirm('Discard changes to this animal?')
        )
          finish();
      }
      dialog.oncancel = (e) => {
        e.preventDefault();
        if (!dialog.inert) close();
      };
      find('[data-close]').onclick = close;
      find('[data-save]').onclick = async () => {
        const label = name.value.trim();
        if (!label) {
          status.textContent = 'Name the animal first.';
          name.focus();
          return;
        }
        dialog.inert = true;
        try {
          const data = bytes().bytes;
          await commit(id ? 'Edit animal' : 'Design animal', async (draft) => {
            if (id) {
              await draft.replaceAsset(id, data, 'glb', { name: label, kind: 'model' });
              saved = id;
            } else saved = await draft.addAsset('model', label, data, 'glb');
          });
          finish();
        } catch (e) {
          status.textContent = String(e);
          dialog.inert = false;
        }
      };
    });
    return saved;
  } finally {
    series++;
    view?.dispose();
    dialog.close();
    dialog.remove();
  }
}
