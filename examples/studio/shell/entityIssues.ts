import { parseProjectRef, type EntitiesDocument, type EntityEditor, type EntityIssue, type GameProject, type ResolvedEntities } from 'fresnel-engine/experimental';
import { studioTypes } from '../project/components';

/** Something that has no effect in a document, and where to look at it. */
export interface IssueLine {
  text: string;
  document: string;
  entity: string;
}
const componentLabel = (at: string) => {
  const [name, ...field] = at.slice(at.indexOf(': ') + 2).split('.');
  const type = studioTypes.get(name);
  return [type?.label ?? name, ...(field[0] ? [type?.fields[field[0]]?.label ?? field.join('.')] : [])].join(' · ');
};

/** One sentence for each thing, with the names a person gave them. The same thing in many places is said once. */
export async function issueLines(project: GameProject, editor: EntityEditor, resolved: ResolvedEntities, id: string): Promise<IssueLine[]> {
  const lines = new Map<string, IssueLine>();
  const names = new Map(resolved.entities.map((e) => [e.path, e.name]));
  const documents = new Map<string, EntitiesDocument>();
  for (const issue of resolved.issues) {
    if (!documents.has(issue.document)) documents.set(issue.document, await editor.read(issue.document));
    const e = documents.get(issue.document)!.entities[issue.entity];
    const mine = issue.document === id;
    const known = e?.name ?? (issue.kind === 'missing-prefab' ? undefined : (mine && names.get(issue.entity)) || prefabName(project, e));
    const name = known ? `“${known}”` : 'an instance of it';
    const where = mine ? '' : ` (in ${project.manifest.documents[issue.document].name})`;
    const text = say(issue, name, e && 'prefab' in e ? prefabName(project, e) : undefined) + where;
    lines.set(text, { text, document: issue.document, entity: issue.entity });
  }
  return [...lines.values()];
}
function say({ kind, at }: EntityIssue, name: string, prefab = ''): string {
  switch (kind) {
    case 'missing-prefab':
      return `${prefab ? `The prefab “${prefab}”` : 'A prefab'} is missing, so ${name} is empty here.`;
    case 'prefab-loop':
      return `The prefab of ${name} is inside itself. Take one of the two out.`;
    case 'no-single-root':
      return `The prefab of ${name} needs one entity at the top, and has none or several.`;
    case 'too-many':
      return `${name} brings more than a game can hold.`;
    case 'gone-entity':
      return `${name} changes a part its prefab no longer has. The change is kept.`;
    case 'gone-component':
      return `${name} changes ${componentLabel(at)}, which its prefab no longer has. The change is kept.`;
    case 'gone-entry':
      return `${name} changes an entry of ${componentLabel(at)} its prefab no longer has. The change is kept.`;
    case 'gone-parent':
      return `What ${name} belonged to is gone. It is one level higher now.`;
    case 'gone-link':
      return `${componentLabel(at)} of ${name} leads to an entity that is gone.`;
    case 'unknown-component':
      return `${name} has the component “${componentLabel(at)}”, which this Studio doesn’t know. It is kept as it is.`;
    case 'bad-component':
      return `The fields of ${componentLabel(at)} in ${name} don’t go together. The defaults are used.`;
  }
}
export const prefabName = (project: GameProject, e: object | undefined) => {
  const id = (e && 'prefab' in e && parseProjectRef(e.prefab)?.id) || '';
  return project.manifest.documents[id]?.name ?? project.manifest.missing[id]?.name;
};
