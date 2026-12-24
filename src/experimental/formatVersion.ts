/** The number in a `fresnel-thing-v3` format string, when it is a version of `name`. */
export function formatVersion(format: unknown, name: string): number | undefined {
  const tail = typeof format === 'string' && format.startsWith(name + '-v') ? format.slice(name.length + 2) : '';
  return /^\d+$/.test(tail) ? Number(tail) : undefined;
}

/**
 * Say that a file is from a newer release, so nobody takes it for damaged. Nothing is read from it.
 * `problem` is the reader's own first sentence, when it has one.
 */
export function refuseNewer(what: string, version: unknown, known: number, problem = '') {
  if (typeof version === 'number' && version > known)
    throw Error(`${problem && problem + '. '}This ${what} was saved by a newer Fresnel (version ${version}). Update Fresnel to open it.`);
}
