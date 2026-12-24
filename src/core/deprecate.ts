/** What a deprecated export says to whoever still uses it. The rules are in docs/roadmap/compatibility.md. */
export interface Deprecation {
  /** The release that deprecated it, as in the changelog: `'9.1.0'`. */
  since: string;
  /** The first release that may drop it: `'10.0.0'`. */
  removal: string;
  /** What to use instead, as a phrase after "use": `'`GameBenchmark`'`. */
  use: string;
}

const told = new Set<string>();

/**
 * Bundlers replace `process.env.NODE_ENV` whole, so it is read bare: behind a `typeof process` guard a production
 * bundle would look like development. Without a bundler there is no `process`, and nobody has said it is production.
 */
function inProduction(): boolean {
  try {
    return process.env.NODE_ENV === 'production';
  } catch {
    return false;
  }
}

/**
 * Say once, in development, that `what` is deprecated. Call it from the deprecated function or constructor, not at
 * module level, so only a game that uses it hears about it. Silent in production.
 */
export function deprecate(what: string, { since, removal, use }: Deprecation): void {
  if (told.has(what) || inProduction()) return;
  told.add(what);
  console.warn(`[Fresnel] ${what} is deprecated since ${since} and may be removed in ${removal}. Use ${use}.`);
}
