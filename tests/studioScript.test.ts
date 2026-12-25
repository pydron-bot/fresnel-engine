import { expect, it } from 'vitest';
import {
  MemoryProjectBackend,
  readProjectArchive,
  readProjectFolder,
  writeProjectArchive,
  writeProjectFolder,
} from 'fresnel-engine/experimental';
import { fakeFolder, unzip } from './helpers/projects';
import { addFile } from '../examples/studio/project/files';
import { workspaceStore } from '../examples/studio/project/kinds';
import { gateSource } from '../examples/studio/behavior/document';
import { compile } from '../examples/studio/behavior/compiler';

const project = () => workspaceStore(new MemoryProjectBackend()).create('Lift');
it('round-trips one raw TypeScript file through a ZIP and a folder and sees an external edit', async () => {
  const p = await project();
  const source = '// Étage\r\n' + gateSource;
  await addFile(p, new File([source], 'Lift.ts'));
  const [id] = Object.keys(p.manifest.documents);
  const path = p.manifest.documents[id].path;
  expect(path).toBe('Scripts/Lift.ts');
  const { blob } = await writeProjectArchive(p.contents());
  expect(unzip(Buffer.from(await blob.arrayBuffer()))[path]).toBe(source);
  const copy = await readProjectArchive(blob);
  expect(await copy.text(id)).toEqual(await p.text(id));
  const folder = fakeFolder('Game');
  await writeProjectFolder(folder.handle, copy);
  expect(folder.at('')()[path]).toBe(source);
  folder.write(path, gateSource);
  const changed = await readProjectFolder(folder.handle);
  expect(JSON.parse(await changed.text(id)).source).toBe(gateSource);
  expect(changed.manifest.documents[id].hash).not.toBe(copy.manifest.documents[id].hash);
});

it('preserves old JSON documents and does not treat their names as scripts', async () => {
  const p = await project();
  await addFile(p, new File([gateSource], 'Gate.ts'));
  const projectFiles = p.contents();
  const [id] = Object.keys(p.manifest.documents);
  const path = 'Behaviors/Key gate.behavior.json';
  projectFiles.manifest.documents[id].path = path;
  const { blob } = await writeProjectArchive(projectFiles);
  expect(unzip(Buffer.from(await blob.arrayBuffer()))[path]).toBe(await p.text(id));
  expect(await (await readProjectArchive(blob)).text(id)).toBe(await p.text(id));
});

it('stores untrusted drafts without executing them and refuses malformed UTF-8', async () => {
  const p = await project();
  await expect(addFile(p, new File([new Uint8Array([0xff])], 'Bad.ts'))).rejects.toThrow(/UTF-8/);
  expect(Object.keys(p.manifest.documents)).toHaveLength(0);
  const source = 'throw new Error("Do not run this");';
  await addFile(p, new File([source], 'Draft.ts'));
  const [id] = Object.keys(p.manifest.documents);
  expect(JSON.parse(await p.text(id)).source).toBe(source);
  expect(() => compile(source)).toThrow(/Line/);
});
