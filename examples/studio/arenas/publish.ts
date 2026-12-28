import { validateMap } from '../../tethered/src/editor/validate.ts';
import { roomArena } from './file.ts';

/** Authoring drafts may be incomplete. A portable, playable arena must pass navigation too. */
export function publishedArena(text: string) {
  const arena = roomArena(text);
  const failure = validateMap(arena, null).issues.find((i) => i.sev === 'error');
  if (failure) throw Error(failure.msg);
  return arena;
}
