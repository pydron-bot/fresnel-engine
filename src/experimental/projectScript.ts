import { ENGINE_VERSION } from '../version';
import { compareEngineVersions, ProjectError, type ProjectDocumentEntry } from './projectManifest';
import type { ProjectContents } from './projectStore';

// Keep the canonical source record (and its hash) inside the store. Only the
// transport changes. Older .behavior.json files still take the JSON path.
const FOLDER = 'Scripts';
const isCode = (entry: ProjectDocumentEntry) => entry.kind === 'behavior' && /\.ts$/i.test(entry.path);
export const isScriptFile = (entry: ProjectDocumentEntry) => isCode(entry) && entry.path.startsWith(FOLDER + '/');
/** Code at a path of somebody's choosing could be one that other tools run, such as `vite.config.ts`. */
export const isStrayScript = (entry: ProjectDocumentEntry) => isCode(entry) && !isScriptFile(entry);
export const SCRIPT_FOLDER = FOLDER;
export const keepScripts = (entry: ProjectDocumentEntry) => {
  if (isStrayScript(entry)) throw new ProjectError(`Scripts stay in the folder “${FOLDER}”. Move “${entry.name}” there.`);
};

/** The first version that reads scripts as TypeScript files. An older one takes them for damaged JSON. */
const RAW_SCRIPTS = '9.0.0-rc.77';
/** What a project with scripts needs. Never more than the version that writes it. */
export const scriptEngine = (here = ENGINE_VERSION) => (compareEngineVersions(here, RAW_SCRIPTS)! < 0 ? here : RAW_SCRIPTS);

/** Git on Windows may write other line ends into a script. That is no change to it. */
export const plainLines = (source: string) => source.replace(/\r\n?/g, '\n');

export function decodeDocument(entry: ProjectDocumentEntry, text: string): unknown {
  return isCode(entry) ? { format: 'fresnel-behavior-v1', source: plainLines(text) } : JSON.parse(text);
}

export async function documentText(contents: ProjectContents, id: string): Promise<string> {
  const entry = contents.manifest.documents[id];
  keepScripts(entry);
  const text = await contents.text(id);
  if (!isScriptFile(entry)) return text;
  const data = JSON.parse(text);
  if (data?.format !== 'fresnel-behavior-v1' || typeof data.source !== 'string' || Object.keys(data).length !== 2)
    throw Error('Cannot write ' + entry.path + ' as TypeScript without losing data.');
  return data.source;
}
