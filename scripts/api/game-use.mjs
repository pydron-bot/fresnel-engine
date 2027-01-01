// Print a review inventory without changing api.json or making support promises.
// Run at the repository root. Resolve aliases so source imports and package
// imports of the same declaration count together.
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { entryPoints, readApi, readChanges } from './surface.mjs';

const games = ['examples/curbside-city', 'examples/tethered', 'examples/night-drive', 'external/storm-rescue/src'];
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const entries = entryPoints(pkg);
const config = ts.readConfigFile('tsconfig.examples.json', ts.sys.readFile);
const options = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd()).options;
const input = games.flatMap((folder) =>
  ts.sys.readDirectory(
    resolve(folder),
    ['.ts', '.js', '.mts', '.mjs'],
    ['**/node_modules/**', '**/dist/**', '**/public/**'],
  ),
);
const program = ts.createProgram([...Object.values(entries).map((f) => resolve(f)), ...input], options);
const checker = program.getTypeChecker();
const api = readApi();
const names = new Map();
const deprecated = [];
function unalias(s) {
  return s?.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s;
}
function add(s, entry, name, kind) {
  const target = unalias(s);
  if (!target || !target.declarations?.length) throw Error('Unresolved ' + entry + ' ' + name);
  const rows = names.get(target) ?? [];
  rows.push({ entry, name, kind, uses: new Map() });
  names.set(target, rows);
}
function kind(s) {
  const x = unalias(s);
  if (!(x.flags & ts.SymbolFlags.Value)) return;
  if (x.flags & ts.SymbolFlags.Class) return 'class';
  return checker.getTypeOfSymbol(x).getCallSignatures().length ? 'function' : 'value';
}
for (const [entry, file] of Object.entries(entries)) {
  const root = checker.getSymbolAtLocation(program.getSourceFile(resolve(file)));
  for (const sym of checker.getExportsOfModule(root)) {
    const target = unalias(sym);
    if (target.getJsDocTags(checker).some((t) => t.name === 'deprecated')) deprecated.push(entry + '#' + sym.name);
    const k = api.entries[entry].experimental[sym.name];
    if (!k || k === 'type') continue;
    add(sym, entry, sym.name, k);
    if (k === 'namespace') {
      for (const member of checker.getExportsOfModule(target)) {
        const mk = kind(member);
        if (mk) add(member, entry, sym.name + '.' + member.name, mk);
      }
    }
  }
}
const slash = (f) => relative(process.cwd(), f).replaceAll('\\', '/');
for (const path of input) {
  const file = program.getSourceFile(path);
  if (!file || file.isDeclarationFile) continue;
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
    if (ts.isIdentifier(node)) {
      const s = ts.isShorthandPropertyAssignment(node.parent)
        ? checker.getShorthandAssignmentValueSymbol(node.parent)
        : checker.getSymbolAtLocation(node);
      for (const row of names.get(unalias(s)) ?? []) {
        const loc = slash(path);
        if (!row.uses.has(loc)) row.uses.set(loc, file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
}
const rows = Array.from(names.values())
  .flat()
  .filter((x) => x.uses.size);
const sort = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
console.log('# Experimental API used in games\n');
console.log(
  'Snapshot at ' +
    pkg.version +
    '. Regenerate from the root with `node scripts/api/game-use.mjs`. See [the release decisions](nine-final.md).\n',
);
console.log(
  'The TypeScript checker matched value references against the experimental names in [the API list](../../scripts/api/api.json), including calls through renamed imports, direct source imports and members one level into an exported namespace. Links give the first reference in each file. The scan includes tools and optional paths inside the four game trees. It excludes type-only references, internal engine calls and computed names. This is a source inventory, not runtime coverage.\n',
);
for (const folder of games) {
  const found = rows.filter((r) => Array.from(r.uses.keys()).some((f) => f.startsWith(folder + '/')));
  console.log('## `' + folder + '`\n');
  console.log(
    found.filter((r) => r.kind.includes('function')).length +
      ' functions and ' +
      found.filter((r) => !r.kind.includes('function')).length +
      ' other exported values, counting each public spelling once.\n',
  );
  if (!found.length) continue;
  console.log('| Entry | Export | Kind | Source |\n| --- | --- | --- | --- |');
  for (const r of found.sort((a, b) => sort(a.entry + '#' + a.name, b.entry + '#' + b.name))) {
    const refs = Array.from(r.uses)
      .filter(([f]) => f.startsWith(folder + '/'))
      .sort(([a], [b]) => sort(a, b));
    console.log(
      '| `' +
        r.entry +
        '` | `' +
        r.name +
        '` | ' +
        r.kind +
        ' | ' +
        refs
          .map(([f, line]) => '[' + f.slice(folder.length + 1) + ':' + line + '](../../' + f + '#L' + line + ')')
          .join(', ') +
        ' |',
    );
  }
  console.log('');
}
console.log('## Deprecations\n');
console.log(
  'Declarations tagged `@deprecated` in the public entries — ' + (deprecated.sort().join(', ') || 'none') + '.\n',
);
const records = readChanges();
if (!records.length) console.log('No removal dates in [the change register](../../scripts/api/changes.json).');
for (const r of records)
  console.log(
    '- `' + r.entry + '#' + r.name + '` from ' + r.deprecated + ', removal ' + r.removal + ', use `' + r.use + '`.',
  );
