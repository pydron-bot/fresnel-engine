import type { SymbolMap } from './build-map.mjs';

export interface TransformOptions {
  /** Path shown in warnings. */
  file?: string;
  /**
   * Maps an import specifier to the 6.x entry point it stands for (`'fresnel-engine'` or `'fresnel-engine/webgpu'`),
   * or `null` to leave it alone. Default: only the two package specifiers themselves.
   */
  resolveSource?: (spec: string) => string | null;
  /** How to write a kit subpath (`'fresnel-engine/urban'`) for an import whose original specifier was `spec`. */
  formatTarget?: (target: string, spec: string) => string;
}

export interface TransformResult {
  code: string;
  changed: boolean;
  /** One per rewritten statement: its 1-based line, its 6.x source and each moved name → its new subpath. */
  changes: { line: number; source: string; moved: Record<string, string> }[];
  warnings: string[];
}

export declare function transformSource(code: string, map: SymbolMap, opts?: TransformOptions): TransformResult;
