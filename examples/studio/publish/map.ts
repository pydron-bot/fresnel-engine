import { publishedArena } from '../arenas/publish';
import { CurbsideDocument } from '../curbsideDocument';
import { readMap } from '../../curbside-city/workshop/roads';

/** Keep export independent of the author's browser storage. Only the selected game reads the file. */
export function playableMap(game: string, source: string) {
  if (game === 'tether') {
    const arena = publishedArena(source);
    return { id: arena.id, name: arena.name, define: '__STUDIO_ARENA__', text: source };
  }
  if (game !== 'curbside') throw Error('Choose curbside or tether.');
  const text = new CurbsideDocument(source).exportForGame();
  const map = readMap(text);
  if (!map.content?.jobs?.length && !map.content?.races?.length)
    throw Error('Add a job or race before building a playable town.');
  return { id: map.id, name: map.name, define: '__STUDIO_TOWN__', text };
}
