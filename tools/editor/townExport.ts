/// <reference path="./townVirtual.d.ts" />
import { buildSite } from '../../examples/studio/publish/site';
import type { TownFile } from '../../src/experimental/townFile';
import { packTown, type TownSite } from './townSite';
import script from 'virtual:studio-town';

export async function exportTown(file: TownFile, site: TownSite, hour: number, name: string) {
  const json = packTown(file, site, hour);
  const { blob } = await buildSite(
    { id: 'town', name },
    json,
    { id: 'web', label: 'Web page', base: 'web' },
    { script, icons: {} },
  );
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'town.zip';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
