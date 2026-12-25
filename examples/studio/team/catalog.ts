import type { ProjectDocumentKind } from '../../../src/experimental/projectKinds';
import { checkProjectName } from '../../../src/experimental/projectManifest';
export interface Catalog {
  format: 1;
  source: string;
  name: string;
  version: string;
  members: Record<string, string>;
}
export function checkCatalog(v: unknown): asserts v is Catalog {
  const c = v as Catalog;
  if (
    c?.format !== 1 ||
    typeof c.source !== 'string' ||
    !/^p-[a-z0-9]{16}$/.test(c.source) ||
    typeof c.version !== 'string' ||
    !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(c.version)
  )
    throw Error('Use a library version such as 1.0.0.');
  checkProjectName(c.name);
  if (
    !c.members ||
    typeof c.members !== 'object' ||
    !Object.keys(c.members).length ||
    Object.entries(c.members).some(
      ([id, hash]) => !/^[ad]-[a-z0-9]{16}$/.test(id) || typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash),
    )
  )
    throw Error('Choose at least one library item with its original checksum.');
}
export const libraryKind: ProjectDocumentKind = {
  kind: 'studio-library',
  label: 'shared library',
  folder: 'Libraries',
  extension: 'library.json',
  check: checkCatalog,
  describe: (c: Catalog) => c.name + ' · ' + c.version + ' · ' + Object.keys(c.members).length + ' files',
};
