import { buildSite } from '../../examples/studio/publish/site';
import { townFile, readTown } from '../../src/experimental/townFile';
import type { RoadProject } from './roadProject';
import script from 'virtual:studio-town';

export async function exportTown(project: RoadProject, hour: number, name: string) {
  const file = readTown(JSON.stringify(townFile(project.source, project.document)));
  const json = JSON.stringify({ file, hour }).replaceAll('<', '\\u003c');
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
