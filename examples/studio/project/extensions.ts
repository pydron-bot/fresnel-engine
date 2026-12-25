/** Studio extension API 1. Read data only. Packages cannot run code in the editor or its games. */
import { component, field, type Field, type ProjectDocumentKind } from 'fresnel-engine/experimental';
import { readGroup, fillGroup } from '../../../src/experimental/components/fields';
import { refuseNewer } from '../../../src/experimental/formatVersion';
import type { Preset } from '../publish/site';

const storageKey = 'studio:extensions:1';
const MOST = 24;
const REFUSED = 'Cannot install this extension. ';
const invalid = (why: string): never => {
  throw Error(REFUSED + why);
};
function label(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 64)
    return invalid('Use short, non-empty names.');
  return value;
}
function number(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return invalid('Use finite numbers.');
  return value;
}
function record(v: unknown): Record<string, unknown> {
  if (typeof v !== 'object' || !v || Array.isArray(v)) return invalid('Expected a settings record.');
  return v as Record<string, unknown>;
}
function checkedField(value: unknown): Field {
  const d = record(value);
  const info = { label: label(d.label), ...(d.hint ? { hint: label(d.hint) } : {}) };
  switch (d.kind) {
    case 'number': {
      const min = number(d.min),
        max = number(d.max);
      const make = d.whole === true ? field.integer : field.number;
      return make(number(d.default), { ...info, min, max });
    }
    case 'color':
      return field.color(label(d.default), info);
    case 'text':
      return field.text(label(d.default), { ...info, max: 64 });
    case 'boolean':
      if (typeof d.default === 'boolean') return field.boolean(d.default, info);
      break;
    case 'choice':
      if (Array.isArray(d.options) && d.options.length > 0 && d.options.length <= 20)
        return field.choice(d.options.map(label) as [string, ...string[]], label(d.default), info);
  }
  return invalid('Choose a supported field type and default.');
}

export function readExtension(text: string) {
  if (text.length > 32768) return invalid('Choose a file under 32 KB.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return invalid('This is not an extension file.');
  }
  const spec = record(data);
  if (spec.api !== 1 || spec.engine !== 9) return invalid('This Studio supports API 1 for engine 9.');
  const version = label(spec.version);
  if (!/^\d+\.\d+\.\d+$/.test(version)) return invalid('Use a three-part version.');
  const id = label(spec.id);
  if (!/^[a-z][a-z0-9-]{1,20}$/.test(id)) return invalid('Use a lowercase package ID.');
  const title = label(spec.label),
    command = label(spec.command);
  const props = Object.entries(record(spec.fields));
  if (!props.length || props.length > 16) return invalid('Use one to sixteen fields.');
  const fields: Record<string, Field> = Object.create(null);
  for (const [key, d] of props) {
    if (!/^[a-z][a-zA-Z0-9]{0,29}$/.test(key) || key in Object.prototype)
      return invalid('Choose simple field names.');
    fields[key] = checkedField(d);
  }
  const type = component(id + '/settings', { label: title, fields });
  const preset = record(spec.preset);
  const base = preset.base;
  if (base !== 'web' && base !== 'pwa' && base !== 'single') return invalid('Choose web, pwa or single.');
  const kind = 'extension-' + id;
  const output: Preset = { id: kind, label: label(preset.label), base };
  const bindings = record(preset.bind);
  const expected = { accent: 'color', subtitle: 'text', seconds: 'number' };
  for (const [name, key] of Object.entries(bindings)) {
    if (
      !Object.hasOwn(expected, name) ||
      typeof key !== 'string' ||
      fields[key]?.kind !== expected[name as keyof typeof expected]
    )
      return invalid('Check preset field ' + name + '.');
    if (name === 'seconds' && (!(fields[key].min! >= 1) || !(fields[key].max! <= 3600)))
      return invalid('Choose a timer between 1 and 3600 seconds.');
  }
  if (!Object.keys(bindings).length) return invalid('Bind at least one setting.');
  const values = (data: unknown) => fillGroup(fields, readGroup(fields, data, title));
  function read(data: unknown) {
    const doc = record(data);
    refuseNewer('settings file', doc.version, 1);
    if (doc.version !== 1) throw Error('Check the version of ' + title + '.');
    return values(doc.values);
  }
  const document: ProjectDocumentKind = {
    kind,
    label: title,
    folder: 'Settings',
    extension: kind + '.json',
    check: (data) => {
      read(data);
    },
    describe: () => title + ' · ' + version,
  };
  function apply(data: unknown): Preset {
    const result = { ...output };
    const v = values(data);
    for (const [key, name] of Object.entries(bindings)) Object.assign(result, { [key]: v[name as string] });
    return result;
  }
  return { id, title, version, text, type, command, document, read, apply, output, defaults: values({}) };
}
export type Extension = ReturnType<typeof readExtension>;
export function loadExtensions(texts: readonly string[]) {
  const found = new Map<string, Extension>();
  if (texts.length > MOST) throw Error('Studio takes up to ' + MOST + ' extensions.');
  for (const text of texts) {
    const item = readExtension(text);
    if (found.has(item.id)) throw Error('Already installed: ' + item.title);
    found.set(item.id, item);
  }
  return [...found.values()];
}

/** What this browser keeps: the packages this Studio can use, and the ones it can't, such as one for another engine. */
export interface Installed {
  usable: Extension[];
  unusable: { name: string; why: string; text: string }[];
}
export function sortExtensions(texts: readonly string[]): Installed {
  const list: Installed = { usable: [], unusable: [] };
  for (const text of texts) {
    try {
      list.usable = loadExtensions([...list.usable.map((e) => e.text), text]);
    } catch (e) {
      let name = 'Unreadable extension';
      try {
        name = label(JSON.parse(text).label);
      } catch {
        /* Not even a name. */
      }
      list.unusable.push({ name, why: (e as Error).message.replace(REFUSED, ''), text });
    }
  }
  return list;
}
function kept(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(list) ? list.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}
export const installedExtensions = () => sortExtensions(kept());
/** Another tab may have installed one since this page was opened, so the list is read again for every change. */
export function installExtension(item: Extension) {
  const list = kept();
  const { usable } = sortExtensions(list);
  loadExtensions([...usable.map((e) => e.text), item.text]);
  localStorage.setItem(storageKey, JSON.stringify([...list, item.text]));
}
export function removeExtension(text: string) {
  localStorage.setItem(storageKey, JSON.stringify(kept().filter((t) => t !== text)));
}
