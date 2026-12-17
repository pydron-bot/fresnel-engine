#!/usr/bin/env node
/**
 * Fresnel Engine 6.x → 7.0 import codemod.
 *
 *   node scripts/codemod-7.0/cli.mjs [--write] [--ext=.ts,.tsx,.md] [--map=path/to/symbol-map.json] <paths…>
 *   node scripts/codemod-7.0/cli.mjs --src=src [--kit-imports=package] examples tests   # inside this repo
 *
 * By default it rewrites imports of the package names `fresnel-engine` and `fresnel-engine/webgpu`. With --src=<dir>
 * it also rewrites relative imports of that source tree's barrels (`../src/index`, `../src`, `../src/webgpu`), and
 * writes the kit imports relative too (`../src/kits/urban/index`), unless --kit-imports=package.
 *
 * Without --write it only reports what it would change (exit code 0). With --write it rewrites the files in place.
 * Directories are walked recursively, skipping node_modules, dist and dot-directories.
 * See docs/MIGRATION_7_0.md.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSource } from './transform.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-demo', 'build', 'coverage']);

function usage(code) {
  console.log('usage: node scripts/codemod-7.0/cli.mjs [--write] [--ext=.ts,.md] [--map=symbol-map.json] <paths…>');
  process.exit(code);
}

const args = process.argv.slice(2);
let write = false;
let exts = DEFAULT_EXTS;
let mapPath = resolve(HERE, 'symbol-map.json');
/** @type {string | null} */
let srcDir = null;
let kitImports = 'relative';
const paths = [];
for (const a of args) {
  if (a === '--write') write = true;
  else if (a === '--help' || a === '-h') usage(0);
  else if (a.startsWith('--ext=')) exts = a.slice(6).split(',').map((e) => (e.startsWith('.') ? e : `.${e}`));
  else if (a.startsWith('--map=')) mapPath = resolve(a.slice(6));
  else if (a.startsWith('--src=')) srcDir = resolve(a.slice(6));
  else if (a === '--kit-imports=package' || a === '--kit-imports=relative') kitImports = a.slice(14);
  else if (a.startsWith('-')) usage(1);
  else paths.push(a);
}
if (paths.length === 0) usage(1);

const map = JSON.parse(readFileSync(mapPath, 'utf8'));
const PACKAGE_SOURCES = ['fresnel-engine', 'fresnel-engine/webgpu'];

/** Options for one file: in --src mode, relative imports of the source barrels count as the package entry points. */
function optionsFor(abs, rel) {
  if (!srcDir) return { file: rel };
  const dir = dirname(abs);
  const barrels = new Map([
    [srcDir, 'fresnel-engine'],
    [resolve(srcDir, 'webgpu'), 'fresnel-engine/webgpu'],
  ]);
  return {
    file: rel,
    resolveSource(spec) {
      if (PACKAGE_SOURCES.includes(spec)) return spec;
      if (!spec.startsWith('.')) return null;
      const target = resolve(dir, spec).replace(/(\/index)?(\.[cm]?[jt]s)?$/, '');
      return barrels.get(target) ?? null;
    },
    formatTarget(target, spec) {
      if (kitImports === 'package' || !spec.startsWith('.')) return target;
      const kit = target.slice('fresnel-engine/'.length);
      let out = relative(dir, resolve(srcDir, 'kits', kit)).split('\\').join('/');
      if (!out.startsWith('.')) out = `./${out}`;
      const suffix = /\/index(\.[cm]?[jt]s)?$/.exec(spec);
      return suffix ? `${out}${suffix[0]}` : out;
    },
  };
}

/** @param {string} p @param {string[]} out */
function collect(p, out) {
  const st = statSync(p);
  if (st.isDirectory()) {
    for (const name of readdirSync(p).sort()) {
      if (name.startsWith('.') || SKIP_DIRS.has(name)) continue;
      collect(resolve(p, name), out);
    }
  } else if (exts.includes(extname(p))) out.push(p);
  return out;
}

const files = paths.flatMap((p) => collect(resolve(p), []));
let changedFiles = 0;
let changedStatements = 0;
const warnings = [];
for (const abs of files) {
  const rel = relative(process.cwd(), abs) || abs;
  const code = readFileSync(abs, 'utf8');
  const result = transformSource(code, map, optionsFor(abs, rel));
  warnings.push(...result.warnings);
  if (!result.changed) continue;
  changedFiles++;
  changedStatements += result.changes.length;
  for (const c of result.changes) {
    const byTarget = {};
    for (const [name, target] of Object.entries(c.moved)) (byTarget[target] ??= []).push(name);
    for (const [target, names] of Object.entries(byTarget)) {
      console.log(`${rel}:${c.line}  ${c.source} → ${target}: ${names.join(', ')}`);
    }
  }
  if (write) writeFileSync(abs, result.code);
}
for (const w of warnings) console.warn(`warning: ${w}`);
console.log(
  `${write ? 'rewrote' : 'would rewrite'} ${changedStatements} import(s) in ${changedFiles} of ${files.length} file(s)` +
    (warnings.length ? `, ${warnings.length} warning(s)` : '') +
    (write ? '' : ' (dry run: pass --write to apply)'),
);
