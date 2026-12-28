/**
 * The code blocks of the published pages. What stands behind the language says how a block is checked:
 *
 *   ts                                         compiles by itself
 *   ts file=examples/first-game/2-walk.ts#walk the text of that file, or of its `// #region walk`; `npm run docs:sync` copies it in,
 *                                              and `npm run typecheck` checks the file. A part also compiles here, inside its whole file
 *   ts with=scene                              compiles behind `scripts/docs/setup/scene.ts`; its first line stands under the block
 *   ts in=examples/curbside-city               compiles as a file of that folder, for pages about a game in this repository
 *   ts nocheck: why                            not compiled. Counted in tests/docsSite.test.ts
 *
 * `npm run docs:sync` also writes each page's status into docs/site.json, worked out from what its blocks import.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { pagesOf } from './links.mjs';

export const SITE = 'docs/site.json';
const setupFile = (name) => `scripts/docs/setup/${name}.ts`;

/** What `ts with=scene` means, from the line after the backticks. */
export function readMarks(info) {
  const [, language, rest] = /^(\S*)\s*(.*)$/.exec(info.trim());
  /** @type {{ language: string, file?: string, with?: string, in?: string, nocheck?: string }} */
  const marks = { language };
  const nocheck = /(?:^|\s)nocheck:?\s*(.*)$/.exec(rest);
  if (nocheck) marks.nocheck = nocheck[1];
  for (const mark of rest.slice(0, nocheck?.index).split(/\s+/).filter(Boolean)) {
    const [key, value] = mark.split('=');
    if (!['file', 'with', 'in'].includes(key) || !value) throw new Error(`unknown mark "${mark}"`);
    marks[key] = value;
  }
  return marks;
}

/** Every fenced block of a Markdown file, with the line its code starts on. */
export function blocksOf(source, file) {
  const blocks = [];
  let open;
  source.split(/\r?\n/).forEach((line, i) => {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (open) {
      if (fence && fence[1][0] === open.fence[0] && fence[1].length >= open.fence.length && !fence[2].trim()) {
        blocks.push({ file, info: open.info, line: open.line, code: open.lines.join('\n') });
        open = undefined;
      } else open.lines.push(line);
    } else if (fence) open = { fence: fence[1], info: fence[2].trim(), line: i + 2, lines: [] };
  });
  return blocks;
}

/** The text a `file=` mark names: a whole file, or one `// #region name` of it, moved to the left edge. */
export function excerpt(address, read = (path) => readFileSync(path, 'utf8')) {
  const [path, region] = address.split('#');
  let lines = read(path).trimEnd().split(/\r?\n/);
  const marker = (line, kind, name = '') => new RegExp(`^\\s*// #${kind}${name && ' ' + name}\\s*$`).test(line);
  if (region) {
    const from = lines.findIndex((line) => marker(line, 'region', region));
    const to = lines.findIndex((line) => marker(line, 'endregion', region));
    if (from < 0 || to < from) throw new Error(`${path} has no "// #region ${region}" with its "// #endregion ${region}"`);
    lines = lines.slice(from + 1, to);
  }
  lines = lines.filter((line) => !/^\s*\/\/ #(end)?region\b/.test(line));
  const indent = Math.min(...lines.filter((line) => line.trim()).map((line) => /^ */.exec(line)[0].length));
  return lines.map((line) => line.slice(indent)).join('\n').trim();
}

/** Puts the text of the named files into a Markdown file's `file=` blocks. */
export function syncBlocks(source, file, read) {
  const lines = source.split('\n');
  for (const block of blocksOf(source, file).reverse()) {
    const { file: from } = readMarks(block.info);
    // A block that is still empty has no line between its fences.
    const had = block.code || lines[block.line - 1] === '' ? block.code.split('\n').length : 0;
    if (from) lines.splice(block.line - 1, had, ...excerpt(from, read).split('\n'));
  }
  return lines.join('\n');
}

/** The names a page's TypeScript and JavaScript take from the engine: name → import path. */
export function importsOf(blocks) {
  const found = new Map();
  for (const { info, code } of blocks) {
    if (!/^(ts|js)\b/.test(info) || /\bnocheck\b/.test(info)) continue;
    for (const [, names, entry] of code.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"](fresnel-engine[^'"]*)['"]/g))
      for (const part of names.split(',')) {
        const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0];
        if (name) found.set(name, entry);
      }
  }
  return found;
}

/** `experimental` when one name is, `supported` when all are, nothing when a page imports nothing. */
export function statusOf(imports, api) {
  if (!imports.size) return undefined;
  return [...imports].some(([name, entry]) => name in (api.entries[entry]?.experimental ?? {})) ? 'experimental' : 'supported';
}

/**
 * Type checks the blocks marked `ts` against the published names, in one program. A `file=` block that copies a whole
 * file is left to `npm run typecheck`; one that copies a part (`#region`) is checked here inside its whole file.
 * @returns {string[]} what is wrong, with the page and the line
 */
export function compile(blocks) {
  const root = process.cwd();
  const config = ts.readConfigFile(resolve(root, 'tsconfig.examples.json'), ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  const problems = [];
  const sources = new Map();
  const parts = new Map(); // a file with parts in the pages, and where each part stands
  for (const block of blocks) {
    const marks = readMarks(block.info);
    if (marks.language !== 'ts' || marks.nocheck !== undefined) continue;
    const at = (line) => `${block.file}:${block.line + line}`;
    if (!marks.in)
      for (const [i, line] of block.code.split('\n').entries()) {
        const path = /(?:from|import)\s*\(?\s*['"](\.[^'"]*)['"]/.exec(line)?.[1];
        if (path) problems.push(`${at(i)} imports ${path}: use a published path, or mark the block in=<folder>`);
      }
    const [path, region] = marks.file?.split('#') ?? [];
    if (path && !/^(examples|tests|src)\/.*\.ts$/.test(path)) problems.push(`${at(0)} copies ${marks.file}, which npm run typecheck does not read`);
    if (path) {
      if (!region) continue;
      const all = readFileSync(path, 'utf8').split(/\r?\n/);
      const from = all.findIndex((line) => new RegExp(`^\\s*// #region ${region}\\s*$`).test(line)) + 1;
      const name = resolve(root, path);
      parts.set(name, [...(parts.get(name) ?? []), { from, to: from + block.code.split('\n').length, at }]);
      continue;
    }
    const setup = marks.with ? readFileSync(setupFile(marks.with), 'utf8').trimEnd() + '\n' : '';
    const name = marks.in ? posix.join(marks.in, `docs-block-${sources.size}.ts`) : `${block.file}.${sources.size}.ts`;
    sources.set(resolve(root, name), { text: setup + block.code + '\nexport {};\n', skip: setup.split('\n').length - 1, at });
  }
  const host = ts.createCompilerHost(options);
  const { readFile, fileExists } = host;
  host.readFile = (file) => sources.get(resolve(file))?.text ?? readFile(file);
  host.fileExists = (file) => sources.has(resolve(file)) || fileExists(file);
  const program = ts.createProgram([...sources.keys(), ...parts.keys()], options, host);
  for (const [name, places] of parts) {
    const file = program.getSourceFile(name);
    for (const found of ts.getPreEmitDiagnostics(program, file)) {
      if (found.file !== file) continue;
      const { line } = file.getLineAndCharacterOfPosition(found.start ?? 0);
      const place = places.find(({ from, to }) => line >= from && line < to);
      problems.push(`${place ? place.at(line - place.from) : `${name}:${line + 1}`} ${ts.flattenDiagnosticMessageText(found.messageText, ' ')}`);
    }
  }
  for (const [name, { skip, at }] of sources) {
    const file = program.getSourceFile(name);
    for (const found of ts.getPreEmitDiagnostics(program, file)) {
      if (found.file !== file) continue;
      const { line } = file.getLineAndCharacterOfPosition(found.start ?? 0);
      problems.push(`${at(line - skip)} ${ts.flattenDiagnosticMessageText(found.messageText, ' ')}`);
    }
  }
  return problems;
}

/** What the page says under a `with=` block: the setup file's first line. */
export const setupNote = (name) => readFileSync(setupFile(name), 'utf8').split('\n')[0].replace(/^\/\/ /, '');

function sync() {
  const text = readFileSync(SITE, 'utf8');
  const site = JSON.parse(text);
  const api = JSON.parse(readFileSync('scripts/api/api.json', 'utf8'));
  const write = (file, before, after) => {
    if (after === before) return;
    writeFileSync(file, after);
    console.log('Wrote ' + file);
  };
  const states = new Map();
  for (const { file } of pagesOf(site)) {
    const before = readFileSync(file, 'utf8');
    const after = syncBlocks(before, file);
    write(file, before, after);
    states.set(file, statusOf(importsOf(blocksOf(after, file)), api));
  }
  for (const page of site.sections.flatMap((section) => section.groups.flatMap((group) => group.pages)))
    if (page.status !== 'waiting') page.status = states.get(page.file);
  write(SITE, text, JSON.stringify(site, null, 2) + '\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!existsSync(SITE)) throw new Error('Run this in the repository');
  sync();
}
