import ts from 'typescript';

export const escape = (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const mark = (style, text) => (style ? `<span class="${style}">${escape(text)}</span>` : escape(text));
const C = ts.ClassificationType;
const STYLES = { [C.comment]: 'c', [C.keyword]: 'k', [C.numericLiteral]: 'n', [C.bigintLiteral]: 'n', [C.stringLiteral]: 's', [C.regularExpressionLiteral]: 's' };
const VALUES = new Set(['true', 'false', 'null', 'undefined', 'this']);

/** TypeScript's own scanner colours TypeScript, JavaScript and JSON. */
function script(text) {
  const { spans } = ts.createClassifier().getEncodedLexicalClassifications(text, ts.EndOfLineState.None, false);
  let out = '',
    at = 0;
  for (let i = 0; i < spans.length; i += 3) {
    const [start, length, kind] = [spans[i], spans[i + 1], spans[i + 2]];
    const word = text.slice(start, start + length);
    let style = STYLES[kind];
    if (VALUES.has(word)) style = 'n';
    else if (kind === C.identifier) style = /^[A-Z]/.test(word) ? 't' : /^\s*\(/.test(text.slice(start + length)) ? 'f' : undefined;
    out += escape(text.slice(at, start)) + mark(style, word);
    at = start + length;
  }
  return out + escape(text.slice(at));
}

/** Comments, strings, options and the first word of each command. */
function shell(text) {
  return text
    .split('\n')
    .map((line) => {
      let command = true;
      return line.replace(/(^|\s)#.*$|'[^']*'|"[^"]*"|&&|\|\|?|;|[^\s;|&]+|[\s\S]/g, (part) => {
        if (/^\s*#/.test(part)) return mark('c', part);
        if (/^['"]/.test(part)) return mark('s', part);
        if (/^(&&|\|\|?|;)$/.test(part)) command = true;
        else if (/\S/.test(part)) {
          const style = part.startsWith('-') ? 'n' : command && !/=/.test(part) ? 'f' : undefined;
          command &&= /=/.test(part);
          return mark(style, part);
        }
        return escape(part);
      });
    })
    .join('\n');
}

const LANGUAGES = {
  ts: ['TypeScript', script],
  js: ['JavaScript', script],
  json: ['JSON', script],
  jsonc: ['JSON', script],
  sh: ['Terminal', shell],
  bash: ['Terminal', shell],
  cs: ['C#', escape],
  html: ['HTML', escape],
  css: ['CSS', escape],
  text: ['Text', escape],
  caddyfile: ['Caddyfile', escape],
};

/** The name and the coloured HTML of a code block. */
export function highlight(language, text) {
  const [name, colour] = LANGUAGES[language || 'text'] ?? [undefined, escape];
  if (!name) throw new Error(`no name for the code language "${language}"`);
  return { name, html: colour(text) };
}
