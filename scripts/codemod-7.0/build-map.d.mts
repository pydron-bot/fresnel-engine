export interface SymbolMap {
  /** Per 6.x entry point (`fresnel-engine`, `fresnel-engine/webgpu`): exported name → 7.0 subpath. */
  entries: Record<string, Record<string, string>>;
}
export declare const MAP_PATH: string;
export declare function buildSymbolMap(repoRoot: string): SymbolMap;
export declare function serializeSymbolMap(map: SymbolMap): string;
export declare function mergeSymbolMaps(committed: SymbolMap | null, fresh: SymbolMap): SymbolMap;
export declare function readCommittedSymbolMap(): SymbolMap | null;
export declare function createExportReader(
  repoRoot: string,
  files: readonly string[],
): {
  checker: import('typescript').TypeChecker;
  /** Every export of `file`, with the symbol it resolves to, and whether only its type is exported. */
  exportsOf(file: string): { name: string; target: import('typescript').Symbol; typeOnly: boolean }[];
};
