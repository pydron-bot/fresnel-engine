import { sha256Hex } from './worldAssets';

/** Nested deeper than this is refused, before it can overflow the stack of whatever reads it next. */
const DEPTH = 256;
/** A list or object that fits in this many characters stays on one line, so one moved prop is one changed line. */
const LINE = 100;
/** Long lists of plain values wrap after a fixed count, not a width: changing one number never reflows the rest. */
const PER_LINE = 16;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
const plain = (v: unknown) => v === null || typeof v !== 'object';

/** `v` on one line, or null when that takes more than `room` characters. */
function inline(v: unknown, room: number): string | null {
  if (plain(v)) {
    const text = JSON.stringify(v) ?? 'null';
    return text.length <= room ? text : null;
  }
  let out = '';
  if (Array.isArray(v)) {
    if (v.length * 2 > room) return null;
    for (const item of v) {
      const text = inline(item, room - out.length - 2);
      if (text === null) return null;
      out += (out && ', ') + text;
    }
    return out.length + 2 <= room ? `[${out}]` : null;
  }
  const keys = Object.keys(v as object);
  if (!keys.length) return '{}';
  if (keys.length * 4 > room) return null;
  for (const key of keys.sort()) {
    const value = (v as Record<string, unknown>)[key];
    if (value === undefined) continue;
    const name = JSON.stringify(key);
    const text = inline(value, room - out.length - name.length - 6);
    if (text === null) return null;
    out += (out && ', ') + name + ': ' + text;
  }
  return out ? `{ ${out} }` : '{}';
}

/**
 * JSON text that is the same for the same data, whatever order its fields were set in, and that reads well in a diff:
 * sorted keys, two-space indents, small records on one line, one line break at the end.
 */
export function canonicalJson(value: unknown): string {
  const parts: string[] = [];
  const write = (v: unknown, indent: string, room: number) => {
    if (indent.length > DEPTH * 2) throw Error('Nested too deeply');
    const short = inline(v, room);
    if (short !== null || plain(v)) {
      parts.push(short ?? JSON.stringify(v));
      return;
    }
    const inner = indent + '  ';
    if (Array.isArray(v)) {
      if (v.every(plain)) {
        const lines: string[] = [];
        for (let i = 0; i < v.length; i += PER_LINE)
          lines.push(inner + v.slice(i, i + PER_LINE).map((x) => JSON.stringify(x) ?? 'null').join(', '));
        parts.push('[\n', lines.join(',\n'), '\n', indent, ']');
        return;
      }
      parts.push('[\n');
      v.forEach((item, i) => {
        parts.push(i ? ',\n' : '', inner);
        write(item, inner, LINE);
      });
      parts.push('\n', indent, ']');
      return;
    }
    parts.push('{\n');
    let first = true;
    for (const key of Object.keys(v as object).sort()) {
      const item = (v as Record<string, unknown>)[key];
      if (item === undefined) continue;
      const name = JSON.stringify(key);
      parts.push(first ? '' : ',\n', inner, name, ': ');
      first = false;
      write(item, inner, LINE - name.length);
    }
    parts.push('\n', indent, '}');
  };
  write(value, '', LINE);
  parts.push('\n');
  return parts.join('');
}

/** The SHA-256 of a text's UTF-8 bytes, in hex. */
export const hashText = (text: string) => sha256Hex(new TextEncoder().encode(text).buffer as ArrayBuffer);

/** Whether two pieces of JSON data say the same thing. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (plain(a) || plain(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Json[] & Record<string, Json>,
    y = b as Json[] & Record<string, Json>;
  if (Array.isArray(a)) return a.length === y.length && a.every((v, i) => sameJson(v, y[i]));
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  return [...keys].every((k) => sameJson(x[k], y[k]));
}
