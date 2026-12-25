import type { GameProject } from 'fresnel-engine/experimental';
import { installedExtensions, installExtension, readExtension, removeExtension, type Extension } from './extensions';
import { choose, make, pickFile, sheet } from './sheet';

export async function extensionPanel(project: GameProject) {
  const { usable: list, unusable } = installedExtensions();
  const action = await choose(
    'Extensions',
    'Installed in this browser. Removing an extension keeps its project data.',
    [
      { label: 'Install extension', note: 'Choose a .studio.json file', value: 'add' },
      ...list.flatMap((e) => [
        { label: e.command, note: e.title + ' · ' + e.version, value: e.id + '/command' },
        { label: 'Remove ' + e.title, value: e.id + '/remove' },
      ]),
      ...unusable.map((e, i) => ({ label: 'Remove ' + e.name, note: 'Not in use. ' + e.why, value: '/' + i })),
    ],
  );
  if (!action) return;
  if (action === 'add') {
    const file = await pickFile('.json,application/json');
    if (!file) return;
    if (file.size > 32768) throw Error('Choose an extension file under 32 KB.');
    const next = readExtension(await file.text());
    if (list.some((e) => e.id === next.id)) throw Error('Remove the installed version of ' + next.id + ' first.');
    if (
      !(await choose(
        'Install ' + next.title + '?',
        next.version +
          ' · Adds an inspector component, ' +
          next.command +
          ' and the ' +
          next.output.label +
          ' preset.',
        [{ label: 'Install', value: true }],
      ))
    )
      return;
    installExtension(next);
    location.reload();
    return;
  }
  const [id, what] = action.split('/');
  const item = list.find((e) => e.id === id);
  if (!item || what === 'remove') {
    removeExtension(item ? item.text : unusable[Number(what)].text);
    location.reload();
  } else {
    const existing = Object.keys(project.manifest.documents).find(
      (key) => project.manifest.documents[key].kind === item.document.kind,
    );
    return settings(project, item, existing);
  }
}

export async function settings(project: GameProject, item: Extension, id?: string) {
  let values = item.defaults,
    text = 'Used by ' + item.output.label + '.';
  if (id) {
    const saved = await project.read(id);
    try {
      values = item.read(saved);
    } catch (e) {
      text += ' The saved settings don’t fit version ' + item.version + ', so these are its own. ' + (e as Error).message;
    }
  }
  const data = await sheet<Record<string, unknown>>(
    item.title,
    text,
    (box, done) => {
      const form = make('form');
      for (const [name, f] of Object.entries(item.type.fields)) {
        const label = make('label', f.label);
        const input = f.kind === 'choice' ? make('select') : make('input');
        if (input instanceof HTMLSelectElement) {
          for (const option of f.options!) input.add(new Option(option, option));
        } else {
          input.type = f.kind === 'boolean' ? 'checkbox' : f.kind;
          input.checked = !!values[name];
          if (f.kind === 'number') {
            input.min = String(f.min);
            input.max = String(f.max);
            input.step = f.whole ? '1' : 'any';
            input.required = true;
          } else if (f.kind === 'text') input.maxLength = 64;
        }
        input.name = 'setting-' + name;
        input.value = String(values[name]);
        label.append(input);
        form.append(label);
      }
      form.append(make('button', 'Save settings', 'primary'));
      form.onsubmit = (event) => {
        event.preventDefault();
        const fields: Record<string, unknown> = {};
        for (const [key, field] of Object.entries(item.type.fields)) {
          const input = form.elements.namedItem('setting-' + key) as HTMLInputElement;
          fields[key] =
            field.kind === 'boolean' ? input.checked : field.kind === 'number' ? input.valueAsNumber : input.value;
        }
        done(fields);
      };
      box.append(form);
    },
  );
  if (!data) return;
  const doc = { version: 1, values: data };
  item.read(doc);
  await project.commit('Set ' + item.title, async (draft) => {
    if (id) await draft.write(id, doc);
    else await draft.add(item.document.kind, item.title, doc);
  });
  return 'Saved ' + item.title + '.';
}
