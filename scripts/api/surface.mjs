/**
 * What the package exports: every name of every entry point in package.json, its kind and whether it is supported.
 * `api.json` is the committed copy; `build.mjs` writes it and tests/apiSurface.test.ts keeps it true.
 */
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createExportReader } from '../codemod-7.0/build-map.mjs';
import { EXPERIMENTAL_FILES } from './standing.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const API_PATH = resolve(HERE, 'api.json');
export const CHANGES_PATH = resolve(HERE, 'changes.json');
export const EXPERIMENTAL_ENTRY = 'fresnel-engine/experimental';

/** Import path → source file, for every entry point that holds code. */
export function entryPoints(manifest) {
  const out = {};
  for (const [path, target] of Object.entries(manifest.exports)) {
    if (typeof target === 'string') continue;
    out[manifest.name + path.slice(1)] = target.import.replace(/^\.\/dist\//, 'src/').replace(/\.js$/, '.ts');
  }
  return out;
}

const sorted = (names) => Object.fromEntries(Object.entries(names).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/**
 * A name's kind: `class`, `function`, `enum`, `namespace`, `value` or `type`, joined by `+` when it is several
 * (`value+type`: a const and an interface of one name). A const that can be called is a `function`, and an interface
 * and an alias are both a `type`: swapping those changes nothing for whoever imports them. So is a class that is only
 * exported as a type: nobody can construct it.
 */
function kindOf(checker, symbol, typeOnly) {
  if (typeOnly) return 'type';
  const kinds = [];
  const f = symbol.flags;
  if (f & ts.SymbolFlags.Class) kinds.push('class');
  else if (f & ts.SymbolFlags.Enum) kinds.push('enum');
  else if (f & ts.SymbolFlags.Function) kinds.push('function');
  else if (f & ts.SymbolFlags.Variable)
    kinds.push(checker.getTypeOfSymbol(symbol).getCallSignatures().length ? 'function' : 'value');
  else if (f & ts.SymbolFlags.ValueModule) kinds.push('namespace');
  if (f & (ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias) && !(f & ts.SymbolFlags.Class)) kinds.push('type');
  return kinds.join('+');
}

/** @param {string} repoRoot */
export function readSurface(repoRoot) {
  const files = entryPoints(JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')));
  const reader = createExportReader(repoRoot, Object.values(files));
  const srcDir = resolve(repoRoot, 'src');
  const entries = {};
  /** Names whose declaration carries `@deprecated`, as `entry#name`. */
  const deprecated = [];
  for (const [entry, file] of Object.entries(files)) {
    const supported = {};
    const experimental = {};
    for (const { name, target, typeOnly } of reader.exportsOf(file)) {
      const kind = kindOf(reader.checker, target, typeOnly);
      if (!kind) throw new Error(`${entry}: cannot tell what ${name} is`);
      const early =
        entry === EXPERIMENTAL_ENTRY ||
        (target.declarations ?? []).some(
          (d) => !ts.isSourceFile(d) && relative(srcDir, d.getSourceFile().fileName).split('\\').join('/') in EXPERIMENTAL_FILES,
        );
      (early ? experimental : supported)[name] = kind;
      if (target.getJsDocTags(reader.checker).some((t) => t.name === 'deprecated')) deprecated.push(`${entry}#${name}`);
    }
    entries[entry] = { supported: sorted(supported), experimental: sorted(experimental) };
  }
  return { api: { entries }, deprecated };
}

export const readApi = () => JSON.parse(readFileSync(API_PATH, 'utf8'));
export const readChanges = () => JSON.parse(readFileSync(CHANGES_PATH, 'utf8'));
export const serializeApi = (api) => `${JSON.stringify(api, null, 1)}\n`;

/** -1, 0 or 1. A release candidate comes before its release. */
export function compareVersions(a, b) {
  const parse = (v) => {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?$/.exec(v);
    if (!m) throw new Error(`Not a version: ${v}`);
    return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? Infinity : Number(m[4])];
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

/** Still there and still usable the same way. Gaining a kind (a const that gets a type of its name) is fine. */
const holds = (was, now) => now !== undefined && was.split('+').every((k) => now.split('+').includes(k));

/** The changelog's section for one version, or null. */
function section(changelog, version) {
  const at = changelog.search(new RegExp(`^## ${version.replace(/\./g, '\\.')}\\s*$`, 'm'));
  if (at < 0) return null;
  const next = changelog.indexOf('\n## ', at + 3);
  return changelog.slice(at, next < 0 ? undefined : next);
}

/** The earliest release that may drop something deprecated in `since`. Until 9.0.0 any later candidate may. */
const mayGo = (since, version) =>
  compareVersions(since, '9.0.0') < 0 ? compareVersions(version, since) > 0 : Number(version.split('.')[0]) > Number(since.split('.')[0]);

/**
 * Every broken promise between the committed surface and the one in `src/`, in words. A supported name may leave,
 * change kind or become experimental only when `changes.json` has it, the changelog said so in the release that
 * deprecated it, and the release that drops it is late enough.
 */
export function brokenPromises({ committed, fresh, deprecated, changes, changelog, version }) {
  const problems = [];
  const recordOf = new Map();
  for (const c of changes) {
    const id = `${c.entry}#${c.name}`;
    if (recordOf.has(id)) problems.push(`${id}: two records in changes.json`);
    recordOf.set(id, c);
    const said = section(changelog, c.deprecated);
    if (!said) problems.push(`${id}: CHANGELOG.md has no ${c.deprecated} section`);
    else if (!said.split('\n').some((l) => l.includes('`' + c.name + '`') && /deprecat/i.test(l)))
      problems.push(`${id}: the ${c.deprecated} changelog doesn't say \`${c.name}\` is deprecated`);
    if (!mayGo(c.deprecated, c.removal)) problems.push(`${id}: ${c.removal} is too soon to drop what ${c.deprecated} deprecated`);
    if (!c.use) problems.push(`${id}: say what to use instead`);
  }
  for (const [entry, was] of Object.entries(committed.entries)) {
    const now = fresh.entries[entry];
    for (const [name, kind] of Object.entries(was.supported)) {
      const id = `${entry}#${name}`;
      const record = recordOf.get(id);
      if (holds(kind, now?.supported[name])) continue;
      const how = now?.supported[name] ? `is now a ${now.supported[name]}, was a ${kind}` : now?.experimental[name] ? 'became experimental' : 'is gone';
      if (!record) problems.push(`${id} ${how} without a deprecation in changes.json`);
      else if (compareVersions(version, record.removal) < 0) problems.push(`${id} ${how} before ${record.removal}`);
    }
  }
  for (const id of deprecated) if (!recordOf.has(id) && !id.startsWith(EXPERIMENTAL_ENTRY)) problems.push(`${id} is marked @deprecated without a record in changes.json`);
  for (const [id, c] of recordOf)
    if (compareVersions(version, c.removal) < 0 && !deprecated.includes(id)) problems.push(`${id} is deprecated but its declaration has no @deprecated`);
  return problems;
}
