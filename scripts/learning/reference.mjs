import ts from 'typescript';
import { catalog } from './catalog.mjs';
import { limitation } from './limits.mjs';
import { example } from './examples.mjs';

const clip = (text, n) => (text.length > n ? text.slice(0, n) + '…' : text);
const flags = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;

function describe({ symbol, declaration, name, kind }, checker) {
  const docs = (target) => ts.displayPartsToString(target.getDocumentationComment(checker)).trim();
  const tags = symbol
    .getJsDocTags(checker)
    .filter((tag) => tag.text)
    .map((tag) => '@' + tag.name + ' ' + ts.displayPartsToString(tag.text));
  const description = [docs(symbol), ...tags].filter(Boolean).join('\n');
  const isType = kind === 'type';
  const type = isType
    ? checker.getDeclaredTypeOfSymbol(symbol)
    : checker.getTypeOfSymbolAtLocation(symbol, declaration);
  const text = (t) => clip(checker.typeToString(t, undefined, flags), 500);
  const signatures = (list, lead) =>
    list.map((s) => lead + clip(checker.signatureToString(s, undefined, flags), 1200)).join('\n');
  let signature;
  const fields = [];
  if (kind === 'function') signature = signatures(type.getCallSignatures(), name);
  else if (kind === 'class') {
    const constructors = type.getConstructSignatures().filter((s) => !hidden(s.declaration));
    inspect(type, true);
    const factory = fields.find(([line]) => /^static (create|attach|start|open)\(/.test(line));
    signature =
      signatures(constructors, 'new ' + name) || factory?.[0].replace(/^static /, name + '.') || 'class ' + name;
    inspect(checker.getDeclaredTypeOfSymbol(symbol), false);
  } else if (isType) {
    signature = ts.isTypeAliasDeclaration(declaration)
      ? clip(declaration.getText().replace(/^export /, ''), 1500)
      : 'interface ' +
        name +
        (declaration.typeParameters
          ? '<' + declaration.typeParameters.map((t) => t.getText()).join(', ') + '>'
          : '');
    if (!type.isUnionOrIntersection() || type.isIntersection()) inspect(type, false);
  } else signature = kind === 'namespace' ? 'namespace ' + name : 'const ' + name + ': ' + text(type);
  function hidden(node) {
    return (
      node &&
      (node.modifiers?.some((m) =>
        [ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ProtectedKeyword].includes(m.kind),
      ) ||
        ts.isPrivateIdentifier(node.name ?? node) ||
        ts.getJSDocTags(node).some((tag) => tag.tagName.text === 'internal'))
    );
  }
  function inspect(t, stat) {
    for (const field of t.getProperties()) {
      const d = field.valueDeclaration ?? field.declarations?.[0];
      if (
        !d ||
        hidden(d) ||
        !d.getSourceFile().fileName.replaceAll('\\', '/').includes('/src/') ||
        field.name.startsWith('__@') ||
        field.name === 'prototype'
      )
        continue;
      if (kind === 'class' && d.getSourceFile() !== declaration.getSourceFile()) continue;
      const shape = checker.getTypeOfSymbolAtLocation(field, d);
      const key = (stat ? 'static ' : '') + field.name + (field.flags & ts.SymbolFlags.Optional ? '?' : '');
      const line =
        ts.isMethodDeclaration(d) || ts.isMethodSignature(d)
          ? signatures(shape.getCallSignatures(), key)
          : key + ': ' + text(shape);
      fields.push([line, docs(field)]);
    }
  }
  return { signature, description, fields };
}

// One short index for search, one detail sheet per entry point. No compiler or engine
// code enters the reading page.
export function reference() {
  const { records, uses, checker, version } = catalog();
  const rows = [],
    pages = {},
    files = {},
    topics = {},
    gaps = [];
  for (const record of records) {
    const { entry, name, standing, kind, source, symbol } = record;
    const id = (pages[entry] ??= entry.split('/')[1] ?? 'core');
    const page = (files[id] ??= {});
    if (!Object.hasOwn(topics, source)) {
      const header = record.declaration.getSourceFile().text.match(/^\s*\/\*\*([\s\S]*?)\*\//)?.[1] ?? '';
      const paragraph = header
        .replace(/^\s*\* ?/gm, '')
        .trim()
        .split(/\n\s*\n/)[0]
        .replace(/\s+/g, ' ');
      topics[source] = paragraph.length < 600 && !/copyright|©|@license|https?:/i.test(paragraph) ? paragraph : '';
    }
    let sample, limit;
    try {
      sample = example(record, checker, uses.get(symbol));
      limit = limitation(record);
    } catch (error) {
      gaps.push(error.message);
      continue;
    }
    const detail = describe(record, checker);
    rows.push([name, entry, standing, kind, clip(detail.description.replace(/\s+/g, ' '), 135), source]);
    page[name] = { ...detail, standing, limit, example: sample };
  }
  // All of them at once, so one release does not take one build for each.
  if (gaps.length) throw Error(gaps.join('\n') + '\nSee “Add an export” in docs/roadmap/learning.md.');
  return { ...files, topics, index: { rows, pages, version } };
}
