export interface EntrySurface {
  supported: Record<string, string>;
  experimental: Record<string, string>;
}
export interface Api {
  entries: Record<string, EntrySurface>;
}
/** One supported name on its way out, or gone. */
export interface ApiChange {
  entry: string;
  name: string;
  /** The release whose changelog says it is deprecated. */
  deprecated: string;
  /** The first release that may drop it. */
  removal: string;
  use: string;
}
export declare const API_PATH: string;
export declare const CHANGES_PATH: string;
export declare const EXPERIMENTAL_ENTRY: string;
export declare function entryPoints(manifest: { name: string; exports: Record<string, unknown> }): Record<string, string>;
export declare function readSurface(repoRoot: string): { api: Api; deprecated: string[] };
export declare function readApi(): Api;
export declare function readChanges(): ApiChange[];
export declare function serializeApi(api: Api): string;
export declare function compareVersions(a: string, b: string): number;
export declare function brokenPromises(input: {
  committed: Api;
  fresh: Api;
  deprecated: readonly string[];
  changes: readonly ApiChange[];
  changelog: string;
  version: string;
}): string[];
