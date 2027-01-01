// Run at the root of the checkout. Read only tracked files outside this report.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { relative } from 'node:path';
import ts from 'typescript';
import { table, save, size } from './table.mjs';
const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 8e6 })
  .split('\0')
  .filter((p) => p && !p.startsWith('docs/roadmap/spare-parts'));
const read = (p) => readFileSync(p, 'utf8');
const code = /\.[cm]?[jt]sx?$/;
const seen = new Set(),
  owners = new Map();
const names = (s) => new Set(s.match(/[A-Za-z_$][\w$]*/g) || []);
let consumers = 0;
for (const file of files) {
  if (!code.test(file) && !/\.(?:mdx?|html?|json|py|sh|yml|txt|css|glsl|wgsl|vue|svelte)$/.test(file)) continue;
  if (['scripts/api/api.json', 'scripts/codemod-7.0/symbol-map.json'].includes(file)) continue;
  const inside = file.startsWith('src/');
  if (!inside) consumers++;
  for (const name of names(read(file))) {
    if (!inside) seen.add(name);
    else if (!file.endsWith('/index.ts')) {
      if (!owners.has(name)) owners.set(name, []);
      owners.get(name).push(file);
    }
  }
}
const entry = Object.entries(JSON.parse(read('package.json')).exports)
  .filter(([, info]) => info.types)
  .map(([path, info]) => [path, info.types.replace('./dist/', 'src/').replace('.d.ts', '.ts')]);
const prog = ts.createProgram(
  entry.map((e) => e[1]),
  {
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ESNext,
    skipLibCheck: true,
    noEmit: true,
    types: [],
  },
);
const checker = prog.getTypeChecker();
const loc = (node, f = node.getSourceFile()) =>
  relative(process.cwd(), f.fileName) + ':' + (f.getLineAndCharacterOfPosition(node.getStart()).line + 1);
const exports = [],
  counts = [];
for (const [entrypoint, path] of entry) {
  const surface = checker.getExportsOfModule(checker.getSymbolAtLocation(prog.getSourceFile(path)));
  const before = exports.length;
  for (const symbol of surface) {
    const name = symbol.getName();
    const impl = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    const decls = impl.declarations ?? [];
    if (!decls.length) throw new Error(entrypoint + ' unresolved ' + name);
    if (seen.has(name) || seen.has(impl.name)) continue;
    const elsewhere = (owners.get(impl.name) ?? []).filter((f) => !decls.some((d) => loc(d).startsWith(f + ':')));
    for (const f of new Set(decls.map((d) => d.getSourceFile()))) {
      let hit;
      const visit = (n) => {
        if (hit || decls.includes(n)) return;
        if (ts.isIdentifier(n) && n.text === impl.name && checker.getSymbolAtLocation(n) === impl) hit = loc(n);
        else ts.forEachChild(n, visit);
      };
      visit(f);
      if (hit) elsewhere.unshift(hit);
    }
    const kind = impl.flags & ts.SymbolFlags.Value ? 'value' : 'type';
    const sizeBytes = decls.reduce((n, d) => n + size(d.getText()), 0);
    exports.push([
      entrypoint,
      name,
      kind,
      decls.map((d) => loc(d)).join(', '),
      sizeBytes,
      elsewhere.length
        ? elsewhere[0] + (elsewhere.length > 1 ? ' + ' + (elsewhere.length - 1) : '')
        : 'External ' + entrypoint + ' clients',
      'High for spelling',
    ]);
  }
  counts.push([entrypoint, path, surface.length, exports.length - before]);
}
save(
  'exports',
  '# Public names without an outside mention\n\nChecked ' +
    consumers +
    ' tracked text files outside src, including games, guides, tests, tools, archive and comments. Two inventories are excluded (scripts/api/api.json and scripts/codemod-7.0/symbol-map.json). The API snapshot test still protects public names. The package table counts name and entry-point pairs. Byte counts measure UTF-8 declarations, including overloads and bodies. Types erase. Rows may overlap.\n',
  table('Entry points', ['Path', 'Barrel', 'Names', 'No mention'], counts),
  'An internal path with a line is a TypeScript symbol reference elsewhere in the declaring file. Other internal matches are non-index files in src with the same spelling. All public names could have external clients. A match can be a comment or an unrelated identifier. Dynamic lookups, uses within a declaration and projects outside the repository are unknown.\n',
  table(
    'No outside mention',
    ['Path', 'Name', 'Kind', 'Declaration', 'Bytes', 'Possible internal readers or clients', 'Confidence'],
    exports.sort((a, b) => b[4] - a[4]),
  ),
);
const groups = new Map();
for (const file of files.filter((f) => code.test(f) && /^(src|examples|tools|external)\//.test(f))) {
  const f = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
  function visit(n) {
    if (ts.isFunctionLike(n) && n.body && ts.isBlock(n.body) && n.body.statements.length >= 3) {
      const body = n.body.getText();
      if (size(body) >= 180) {
        if (!groups.has(body)) groups.set(body, []);
        groups.get(body).push([file, loc(n), n.name?.getText() ?? n.parent.name?.getText() ?? '(callback)']);
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(f);
}
const repeats = [];
for (const [body, list] of groups) {
  if (new Set(list.map((a) => a[0])).size < 2) continue;
  repeats.push([
    list.map((a) => a[1] + ' ' + a[2]).join(' / '),
    size(body),
    [...new Set(list.map((a) => a[0].split('/').slice(0, 2).join('/')))].join(', '),
    'Exact text',
  ]);
}
save(
  'repeats',
  '# Identical function bodies\n\nFunctions and methods in src, tools, external and examples. Each block has three or more top-level statements, at least 180 UTF-8 bytes, identical comments and spacing, and a match in another file. The size is for one body. Nested blocks can overlap. Captures, types, defaults, dependencies and environment may differ.\n',
  table(
    'Cross-file matches',
    ['Files and functions', 'Bytes each', 'Affected areas', 'Confidence'],
    repeats.sort((a, b) => b[1] - a[1]),
  ),
);
const why = JSON.parse(read('docs/roadmap/spare-parts/reasons.json'));
const ranked = files.map((f) => [f, statSync(f).size]).sort((a, b) => b[1] - a[1]);
const top = (label, all) =>
  table(
    label,
    ['Tracked path', 'Bytes', 'What accounts for the size', 'Who uses it', 'Confidence'],
    all.slice(0, 20).map(([f, n]) => {
      const [reason, who] = why[f] ?? [];
      if (!reason || !who) throw new Error('Review new top entry ' + f);
      return [f, n, reason, who, 'Measured size, reviewed purpose'];
    }),
  );
save(
  'largest',
  '# Largest tracked files\n\nSorted by checkout bytes, before packing or compression. Reasons and audiences are reviewed annotations in reasons.json. This report is excluded from its own input.\n',
  top('All files', ranked),
  top(
    'TypeScript and JavaScript',
    ranked.filter((a) => code.test(a[0])),
  ),
);
