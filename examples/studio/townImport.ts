import { modelLimit, townModel, type TownModel } from './townModels';

export async function readTownModel(file: File): Promise<TownModel | undefined> {
  if (!file.name.toLowerCase().endsWith('.fworld')) {
    if (file.size > modelLimit) throw Error('This model is too large. Use a GLB under 1.49 MB.');
    return townModel(file.name, await file.arrayBuffer());
  }
  const [{ importWorld }, { loadAsset, MemoryWorldStore, openWorld }] = await Promise.all([
    import('../../src/experimental/worldArchive'),
    import('../../src/experimental/worldTiles'),
  ]);
  const store = new MemoryWorldStore();
  await importWorld(file, store);
  const { doc } = (await openWorld(store))!;
  const choices = doc.manifest.assets ?? [];
  if (!choices.length) throw Error('This world has no GLB models.');
  const dialog = document.createElement('dialog');
  const title = document.createElement('h2');
  title.textContent = 'Choose a world model';
  dialog.append(title);
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'World model');
  for (const a of choices) select.add(new Option(a.name + ' · ' + Math.ceil(a.bytes / 1024) + ' KB', a.id));
  dialog.className = 'model-picker';
  dialog.append(select);
  for (const name of ['Cancel', 'Place']) {
    const button = document.createElement('button');
    if (name === 'Place') button.className = 'accent';
    button.textContent = name;
    button.onclick = () => dialog.close(name);
    dialog.append(button);
  }
  document.body.append(dialog);
  const closed = new Promise<void>((done) => (dialog.onclose = () => done()));
  dialog.showModal();
  await closed;
  dialog.remove();
  if (dialog.returnValue !== 'Place') return;
  const entry = choices[select.selectedIndex];
  if (entry.bytes > modelLimit) throw Error('This model is too large. Use a GLB under 1.49 MB.');
  return townModel(entry.name, await loadAsset(store, doc, entry.id));
}
