#!/usr/bin/env node
/**
 * Builds `symbol-map.json`: for every name exported by `fresnel-engine` and `fresnel-engine/webgpu` (6.x), the 7.0
 * subpath it is imported from. Names declared in a kit file move to `fresnel-engine/<kit>`; every other name keeps
 * its 6.x entry point.
 *
 *   node scripts/codemod-7.0/build-map.mjs          # rewrite symbol-map.json
 *   node scripts/codemod-7.0/build-map.mjs --check  # exit 1 if symbol-map.json is stale
 *
 * Uses the TypeScript checker, so `export *` chains resolve to the file that declares each name.
 *
 * The map only grows: a name in the committed map that `src/` no longer exports from these entry points (once 7.0
 * drops the deprecated kit re-exports from `src/index.ts`) keeps its entry, so the map stays a record of 6.x.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { kitOf, kitSubpath } from './layers.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const MAP_PATH = resolve(HERE, 'symbol-map.json');

const ENTRY_POINTS = {
  'fresnel-engine': 'src/index.ts',
  'fresnel-engine/webgpu': 'src/webgpu/index.ts',
};

/**
 * The exports of source files, by file, through one TypeScript program.
 * @param {string} repoRoot
 * @param {readonly string[]} files paths relative to the repo root
 */
export function createExportReader(repoRoot, files) {
  const program = ts.createProgram(
    files.map((p) => resolve(repoRoot, p)),
    {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      skipLibCheck: true,
      noEmit: true,
      types: [],
    },
  );
  const checker = program.getTypeChecker();
  return {
    checker,
    /**
     * Every export of `file`, with the symbol it resolves to (`export *` chains and renames followed). `typeOnly` when
     * an `export type` or `import type` on the way leaves nothing of it in the JavaScript.
     * @param {string} file
     */
    exportsOf(file) {
      const sf = program.getSourceFile(resolve(repoRoot, file));
      if (!sf) throw new Error(`cannot load ${file}`);
      const moduleSymbol = checker.getSymbolAtLocation(sf);
      if (!moduleSymbol) throw new Error(`${file} is not a module`);
      return checker.getExportsOfModule(moduleSymbol).map((exported) => ({
        name: exported.getName(),
        target: exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported,
        typeOnly: !!checker.getTypeOnlyAliasDeclaration(exported),
      }));
    },
  };
}

/**
 * @param {string} repoRoot
 * @returns {{ entries: Record<string, Record<string, string>> }}
 */
export function buildSymbolMap(repoRoot) {
  const srcDir = resolve(repoRoot, 'src');
  const reader = createExportReader(repoRoot, Object.values(ENTRY_POINTS));

  /** @type {Record<string, Record<string, string>>} */
  const entries = {};
  for (const [specifier, entryRel] of Object.entries(ENTRY_POINTS)) {
    /** @type {Record<string, string>} */
    const names = {};
    for (const { name, target } of reader.exportsOf(entryRel)) {
      let kit = null;
      for (const decl of target.declarations ?? []) {
        const file = decl.getSourceFile().fileName;
        const rel = relative(srcDir, file).split('\\').join('/');
        if (rel.startsWith('..')) continue; // declared outside src/ (e.g. three)
        // A namespace re-export (`export * as gpu from './webgpu'`) points at the module itself: core.
        if (ts.isSourceFile(decl)) continue;
        kit ??= kitOf(rel);
      }
      names[name] = kit ? kitSubpath(kit) : specifier;
    }
    entries[specifier] = Object.fromEntries(Object.entries(names).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  }
  return { entries };
}

/**
 * The committed map updated with a fresh build: fresh entries win, entries the fresh build lacks are kept.
 * @param {{ entries: Record<string, Record<string, string>> } | null} committed
 * @param {{ entries: Record<string, Record<string, string>> }} fresh
 */
export function mergeSymbolMaps(committed, fresh) {
  /** @type {Record<string, Record<string, string>>} */
  const entries = {};
  const sources = new Set([...Object.keys(committed?.entries ?? {}), ...Object.keys(fresh.entries)]);
  for (const source of sources) {
    const merged = { ...(committed?.entries[source] ?? {}), ...(fresh.entries[source] ?? {}) };
    entries[source] = Object.fromEntries(Object.entries(merged).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  }
  return { entries };
}

/** @returns {{ entries: Record<string, Record<string, string>> } | null} */
export function readCommittedSymbolMap() {
  try {
    return JSON.parse(readFileSync(MAP_PATH, 'utf8'));
  } catch {
    return null;
  }
}

/** @param {{ entries: Record<string, Record<string, string>> }} map */
export function serializeSymbolMap(map) {
  return `${JSON.stringify(map, null, 2)}\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repoRoot = resolve(HERE, '../..');
  const committed = readCommittedSymbolMap();
  const text = serializeSymbolMap(mergeSymbolMaps(committed, buildSymbolMap(repoRoot)));
  if (process.argv.includes('--check')) {
    if (!committed || serializeSymbolMap(committed) !== text) {
      console.error('scripts/codemod-7.0/symbol-map.json is stale: run node scripts/codemod-7.0/build-map.mjs');
      process.exit(1);
    }
    console.log('symbol-map.json is up to date');
  } else {
    writeFileSync(MAP_PATH, text);
    const all = Object.values(JSON.parse(text).entries).flatMap((m) => Object.values(m));
    const moved = all.filter((s) => !['fresnel-engine', 'fresnel-engine/webgpu'].includes(s)).length;
    console.log(`wrote ${relative(process.cwd(), MAP_PATH)}: ${all.length} names, ${moved} move to a kit`);
  }
}
