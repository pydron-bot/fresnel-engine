import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import ts from 'typescript';
import { entryPoints, readApi } from '../api/surface.mjs';

// Follow renames and kit re-exports. A mention in a comment, a similar spelling in a game
// or an import on its own is not an example.
export function catalog() {
  const config = ts.readConfigFile('tsconfig.examples.json', ts.sys.readFile).config;
  const { options, fileNames } = ts.parseJsonConfigFileContent(
    { ...config, include: ['tests/**/*.test.ts', 'examples/learn/recipes/**/*.ts', 'examples/learn/offline.ts'] },
    ts.sys,
    process.cwd(),
  );
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const paths = entryPoints(pkg);
  const program = ts.createProgram([...fileNames, ...Object.values(paths).map((p) => resolve(p))], options);
  const checker = program.getTypeChecker();
  const original = (s) => (s?.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s);
  const entries = readApi().entries;
  const uses = new Map();
  const records = [];
  for (const [entry, path] of Object.entries(paths)) {
    const module = checker.getSymbolAtLocation(program.getSourceFile(resolve(path)));
    const exports = new Map(checker.getExportsOfModule(module).map((s) => [s.name, original(s)]));
    for (const [standing, names] of Object.entries(entries[entry]))
      for (const [name, kind] of Object.entries(names)) {
        const symbol = exports.get(name);
        const declaration = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
        if (!declaration) throw Error('Missing ' + entry + '#' + name);
        const source = relative(resolve('src'), declaration.getSourceFile().fileName).replaceAll('\\', '/');
        records.push({ entry, name, kind, standing, source, symbol, declaration });
        uses.set(symbol, null);
      }
  }
  for (const path of fileNames) {
    const file = program.getSourceFile(path);
    const visit = (node) => {
      if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return;
      if (ts.isCallExpression(node) && /^(?:it|test|describe)\.(?:skip|todo)/.test(node.expression.getText()))
        return;
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        const ref = node.expression;
        let symbol = original(checker.getSymbolAtLocation(ts.isPropertyAccessExpression(ref) ? ref.name : ref));
        if (
          ts.isPropertyAccessExpression(ref) &&
          symbol?.declarations?.some(
            (d) => ts.isMethodDeclaration(d) && d.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword),
          )
        ) {
          const owner = original(checker.getSymbolAtLocation(ref.expression));
          if (uses.has(owner)) symbol = owner;
        }
        if (uses.has(symbol)) {
          const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
          const code = node.getText();
          const name = relative(process.cwd(), path).replaceAll('\\', '/');
          const cost = (name.startsWith('tests/') ? 10000 : 0) + code.length;
          if (!uses.get(symbol) || uses.get(symbol).cost > cost)
            uses.set(symbol, { file: name, line, node, cost });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return { checker, records, uses, version: pkg.version };
}
