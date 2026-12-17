/**
 * The 7.0 import rewrite for one source file: splits `import { … } from 'fresnel-engine'` (and `/webgpu`, and the
 * matching `export { … } from` re-exports) so names that moved to a kit come from `fresnel-engine/<kit>`.
 *
 * Text based, no parser dependency: it matches import/export statements that start a line, keeps the quote style,
 * semicolons, `type` modifiers, `as` renames and single- or multi-line layout, and leaves everything else in the
 * file byte for byte. What it cannot rewrite safely it reports as a warning instead (namespace imports, dynamic
 * imports, names missing from the map, comments inside a list it splits).
 */
import { KIT_ORDER, SOURCE_SPECIFIERS, kitSubpath } from './layers.mjs';

// Named, namespace and default imports match any specifier; `resolveSource` decides which ones are the engine's.
const NAMED_RE = /^([ \t]*)(import|export)(\s+type)?\s*\{([^}]*)\}\s*from\s*(['"])([^'"\n]+)\5([ \t]*;)?/gm;
const NAMESPACE_RE = /^[ \t]*import\s+(?:type\s+)?\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s*['"]([^'"\n]+)['"]/gm;
const DEFAULT_RE = /^[ \t]*import\s+(?!type\s*\{)[A-Za-z_$][\w$]*\s*,\s*\{[^}]*\}\s*from\s*['"]([^'"\n]+)['"]/gm;
const GPU_NAMED_RE = /^[ \t]*import\s*\{([^}]*)\}\s*from\s*['"]([^'"\n]+)['"]/gm;
const SOURCES = SOURCE_SPECIFIERS.map((s) => s.replace('/', '\\/')).join('|');
const DYNAMIC_RE = new RegExp(String.raw`\bimport\(\s*['"](${SOURCES})['"]\s*\)`, 'g');

/** Order for the statements a split writes: the original entry point first, then the kits. */
const TARGET_ORDER = [...SOURCE_SPECIFIERS, ...KIT_ORDER.map(kitSubpath)];

/**
 * @param {string} code
 * @param {number} index
 */
function lineOf(code, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (code.charCodeAt(i) === 10) line++;
  return line;
}

/**
 * @param {string} list the text between the braces
 * @returns {{ specs: { text: string, name: string }[], hadComments: boolean }}
 */
function parseSpecifiers(list) {
  const stripped = list.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const hadComments = stripped !== list;
  const specs = [];
  for (const raw of stripped.split(',')) {
    const text = raw.trim().replace(/\s+/g, ' ');
    if (!text) continue;
    // `type Foo as Bar` → imported name Foo. (`type` alone is a valid name; `type as …` is not worth supporting.)
    const m = /^(?:type\s+)?([A-Za-z_$][\w$]*|"[^"]*"|'[^']*')(?:\s+as\s+[A-Za-z_$][\w$]*)?$/.exec(text);
    specs.push({ text, name: m ? m[1] : text });
  }
  return { specs, hadComments };
}

/**
 * @param {string} code
 * @param {import('./build-map.mjs').SymbolMap} map
 * @param {import('./transform.mjs').TransformOptions} [opts]
 * @returns {import('./transform.mjs').TransformResult}
 */
export function transformSource(code, map, opts = {}) {
  const file = opts.file ?? '<input>';
  /** @param {string} spec */
  const resolveSource = (spec) =>
    opts.resolveSource ? opts.resolveSource(spec) : SOURCE_SPECIFIERS.includes(spec) ? spec : null;
  /** @param {string} target @param {string} spec */
  const formatTarget = (target, spec) => (opts.formatTarget ? opts.formatTarget(target, spec) : target);
  /** @type {import('./transform.mjs').TransformResult['changes']} */
  const changes = [];
  /** @type {string[]} */
  const warnings = [];
  const eol = code.includes('\r\n') ? '\r\n' : '\n';

  const out = code.replace(NAMED_RE, (whole, indent, keyword, typeKw, list, quote, spec, semi, offset) => {
    const source = resolveSource(spec);
    if (!source) return whole;
    const names = map.entries[source] ?? {};
    const { specs, hadComments } = parseSpecifiers(list);
    /** @type {Map<string, string[]>} */
    const groups = new Map();
    /** @type {Record<string, string>} */
    const moved = {};
    const line = lineOf(code, offset);
    for (const spec of specs) {
      let target = names[spec.name];
      if (target === undefined) {
        warnings.push(`${file}:${line}: '${spec.name}' is not exported by '${source}' in 6.x; left in place`);
        target = source;
      }
      if (target !== source) moved[spec.name] = target;
      if (!groups.has(target)) groups.set(target, []);
      groups.get(target).push(spec.text);
    }
    if (Object.keys(moved).length === 0) return whole;
    if (hadComments) warnings.push(`${file}:${line}: comments inside the split '${source}' list were dropped`);
    changes.push({ line, source, moved });

    const multiline = list.includes('\n');
    const itemIndent = multiline ? (/\n([ \t]*)\S/.exec(list)?.[1] ?? `${indent}  `) : '';
    const head = `${keyword}${typeKw ? ' type' : ''}`;
    const tail = semi ? ';' : '';
    const statements = [];
    for (const target of TARGET_ORDER) {
      const items = groups.get(target);
      if (!items) continue;
      const body = multiline
        ? `{${eol}${items.map((t) => `${itemIndent}${t},`).join(eol)}${eol}${indent}}`
        : `{ ${items.join(', ')} }`;
      const written = target === source ? spec : formatTarget(target, spec);
      statements.push(`${indent}${head} ${body} from ${quote}${written}${quote}${tail}`);
    }
    return statements.join(eol);
  });

  /**
   * @param {string} ns local namespace name
   * @param {string} source the entry point the namespace stands for
   * @param {number} line
   * @param {string} what how to describe the import in the warning
   */
  const warnNamespace = (ns, source, line, what) => {
    const names = map.entries[source] ?? {};
    const used = new Set();
    for (const u of code.matchAll(new RegExp(String.raw`(?<![\w$.])${ns.replace(/\$/g, '\\$')}\.([A-Za-z_$][\w$]*)`, 'g'))) {
      const target = names[u[1]];
      if (target && target !== source) used.add(`${u[1]} → ${target}`);
    }
    if (used.size) warnings.push(`${file}:${line}: namespace import ${what} uses names that moved: ${[...used].sort().join(', ')}`);
  };
  for (const m of code.matchAll(NAMESPACE_RE)) {
    const [, ns, spec] = m;
    const source = resolveSource(spec);
    if (!source) continue;
    warnNamespace(ns, source, lineOf(code, m.index), `'${ns}' from '${source}'`);
  }
  // `import { gpu } from 'fresnel-engine'` is the whole `fresnel-engine/webgpu` barrel as a namespace.
  for (const m of code.matchAll(GPU_NAMED_RE)) {
    if (resolveSource(m[2]) !== 'fresnel-engine') continue;
    const local = /(?:^|,)\s*gpu(?:\s+as\s+([A-Za-z_$][\w$]*))?\s*(?:,|$)/.exec(m[1].replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ''));
    if (!local) continue;
    warnNamespace(local[1] ?? 'gpu', 'fresnel-engine/webgpu', lineOf(code, m.index), `'gpu' from '${m[2]}'`);
  }
  for (const m of code.matchAll(DEFAULT_RE)) {
    if (!resolveSource(m[1])) continue;
    warnings.push(`${file}:${lineOf(code, m.index)}: default + named import from '${m[1]}' is not rewritten; split it by hand`);
  }
  for (const m of code.matchAll(DYNAMIC_RE)) {
    warnings.push(`${file}:${lineOf(code, m.index)}: dynamic import('${m[1]}'): check which names it uses`);
  }

  return { code: out, changed: out !== code, changes, warnings };
}
