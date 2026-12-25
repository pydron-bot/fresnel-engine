import type { ProjectDocumentEntry } from './projectManifest';
import type { ProjectContents } from './projectStore';

// Keep the canonical source record (and its hash) inside the store. Only the
// transport changes. Older .behavior.json files still take the JSON path.
export const isScriptFile = (entry: ProjectDocumentEntry) => entry.kind === 'behavior' && /\.ts$/i.test(entry.path);

export function decodeDocument(entry: ProjectDocumentEntry, text: string): unknown {
  return isScriptFile(entry) ? { format: 'fresnel-behavior-v1', source: text } : JSON.parse(text);
}

export async function documentText(contents: ProjectContents, id: string): Promise<string> {
  const entry = contents.manifest.documents[id];
  const text = await contents.text(id);
  if (!isScriptFile(entry)) return text;
  const data = JSON.parse(text);
  if (data?.format !== 'fresnel-behavior-v1' || typeof data.source !== 'string' || Object.keys(data).length !== 2)
    throw Error('Cannot write ' + entry.path + ' as TypeScript without losing data.');
  return data.source;
}
