/** Serializable language tables. The first locale is the fallback and defines the placeholders. */
export interface TextTable {
  locales: string[];
  lines: Record<string, Record<string, string | PluralLine>>;
}
export type PluralLine = Partial<Record<Intl.LDMLPluralRule, string>>;
export type TextValues = Record<string, string | number | Date>;
const forms = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;
const token = /\{([A-Za-z_][\w.]*)(?::(number|date))?\}/g;
const object = (x: unknown) => x !== null && typeof x === 'object' && !Array.isArray(x);
const keyPattern = /^[\w][\w./-]{0,159}$/;
function assertKey(k: string) {
  if (!keyPattern.test(k) || Object.hasOwn(Object.prototype, k)) throw Error('Invalid text key ' + k);
}
export function checkTextTable(raw: unknown): asserts raw is TextTable {
  const t = raw as TextTable;
  if (
    !t ||
    !Array.isArray(t.locales) ||
    !t.locales.length ||
    t.locales.length > 48 ||
    !object(t.lines) ||
    Object.keys(t.lines).length > 20000
  )
    throw Error('Choose a table of up to 48 languages and 20,000 keys.');
  const seen = new Set<string>();
  for (const lang of t.locales) {
    if (typeof lang !== 'string' || !lang) throw Error('Expected a language code.');
    const tag = Intl.getCanonicalLocales(lang)[0];
    if (seen.has(tag)) throw Error('Repeated language ' + lang);
    seen.add(tag);
  }
  for (const [key, row] of Object.entries(t.lines)) {
    assertKey(key);
    if (!object(row)) throw Error('Invalid row ' + key);
    let plural: boolean | undefined;
    for (const [lang, value] of Object.entries(row)) {
      if (!t.locales.includes(lang)) throw Error('Unlisted language ' + lang);
      const isPlural = object(value);
      if (plural !== undefined && plural !== isPlural) throw Error('Mixed plural and plain text for ' + key);
      plural = isPlural;
      if (
        typeof value !== 'string' &&
        (!isPlural ||
          !Object.keys(value).length ||
          Object.entries(value).some(([k, v]) => !forms.some((x) => x === k) || typeof v !== 'string'))
      )
        throw Error('Invalid message for ' + key + ' / ' + lang);
    }
  }
}
export function textIssues(table: TextTable, required: string[] = []) {
  checkTextTable(table);
  const issues: { key: string; locale: string; problem: string }[] = [];
  const categories = table.locales.map((l) => new Intl.PluralRules(l).resolvedOptions().pluralCategories);
  for (const key of new Set([...Object.keys(table.lines), ...required])) {
    const row = Object.hasOwn(table.lines, key) ? table.lines[key] : {};
    const sample = row[table.locales[0]];
    const signature = (text: string) =>
      [...new Set(Array.from(text.matchAll(token), (match) => match[0]))].sort().join(' ');
    const source = typeof sample === 'string' ? sample : sample?.other;
    const expected = source?.trim() ? signature(source) : undefined;
    table.locales.forEach((locale, i) => {
      const value = row[locale];
      const issue = (problem: string) => issues.push({ key, locale, problem });
      if (value === undefined) issue('Missing line');
      else
        for (const form of typeof value === 'string' ? ([''] as const) : categories[i]) {
          const s = typeof value === 'string' ? value : value[form as Intl.LDMLPluralRule];
          if (!s?.trim()) issue(form ? 'Missing ' + form : 'Missing line');
          else if (expected !== undefined && signature(s) !== expected)
            issue('Check placeholders ' + (form || '') + ' ' + expected);
        }
    });
  }
  return issues;
}
export function languageFont(locale: string) {
  const lang = new Intl.Locale(locale).language;
  const face =
    lang === 'vi'
      ? '"Be Vietnam Pro", "Noto Sans", "Liberation Sans", Arial'
      : lang === 'ja'
        ? '"Noto Sans JP"'
        : lang === 'ar'
          ? '"Noto Sans Arabic"'
          : 'system-ui';
  return face + ', system-ui, "Segoe UI", sans-serif';
}
/** Use an auto-height text box so translations can wrap without truncating combining marks. */
export function fitTranslation(el: HTMLElement, locale: string, text: string) {
  el.lang = locale;
  el.dir = 'auto';
  el.textContent = text;
  Object.assign(el.style, {
    fontFamily: languageFont(locale),
    height: 'auto',
    minWidth: '0',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    lineHeight: '1.5',
  });
}
export function language(table: TextTable, requested: string) {
  checkTextTable(table);
  const tag = new Intl.Locale(requested);
  const selected =
    table.locales.find((s) => Intl.getCanonicalLocales(s)[0] === tag.toString()) ??
    table.locales.find((s) => new Intl.Locale(s).language === tag.language) ??
    table.locales[0];
  const format = new Intl.Locale(selected).language === tag.language ? tag.toString() : selected;
  const numbers = new Intl.NumberFormat(format),
    dates = new Intl.DateTimeFormat(format, { dateStyle: 'medium', timeZone: 'UTC' });
  const rules = new Map(table.locales.map((l) => [l, new Intl.PluralRules(l)]));
  function text(key: string, values: TextValues = {}) {
    if (!Object.hasOwn(table.lines, key)) return '[' + key + ']';
    for (const locale of new Set([selected, table.locales[0]])) {
      const line = table.lines[key][locale];
      if (!line) continue;
      let raw: string | undefined;
      if (typeof line === 'string') raw = line;
      else {
        const n = values.count;
        if (typeof n !== 'number' || !Number.isFinite(n)) throw Error(key + ' needs a numeric count.');
        const variant = line[rules.get(locale)!.select(n)];
        raw = variant?.trim() ? variant : line.other;
      }
      if (!raw?.trim()) continue;
      return raw.replace(token, (literal, name: string, kind?: string) => {
        if (!Object.hasOwn(values, name)) return literal;
        const v = values[name];
        if (kind === 'date') {
          if (!(v instanceof Date) || !Number.isFinite(v.getTime())) throw Error(name + ' needs a date.');
          return dates.format(v);
        }
        if (kind === 'number' || typeof v === 'number') {
          if (typeof v !== 'number' || !Number.isFinite(v)) throw Error(name + ' needs a number.');
          return numbers.format(v);
        }
        return String(v);
      });
    }
    return '[' + key + ']';
  }
  return { locale: selected, text, number: numbers.format, date: dates.format, font: languageFont(selected) };
}

// Quote every cell. Escape leading spreadsheet formulas and literal leading apostrophes reversibly.
const risky = /^(?:'|\s*[=+@-]|[\t\r\n])/;
export function exportTextCsv(table: TextTable) {
  checkTextTable(table);
  const lines: string[] = [];
  function add(cells: string[]) {
    lines.push(cells.map((s) => '"' + (risky.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"').join(','));
  }
  add(['key', 'form', ...table.locales]);
  for (const [key, row] of Object.entries(table.lines)) {
    const messages = Object.values(row);
    if (!messages.length || typeof messages[0] === 'string')
      add([key, '', ...table.locales.map((l) => String(row[l] ?? ''))]);
    else
      for (const form of forms)
        if (messages.some((m) => typeof m === 'object' && Object.hasOwn(m, form)))
          add([key, form, ...table.locales.map((l) => (row[l] as PluralLine | undefined)?.[form] ?? '')]);
  }
  return lines.join('\r\n') + '\r\n';
}
function csvRows(input: string) {
  if (input.length > 8 * 1024 * 1024) throw Error('CSV exceeds 8 Mi characters.');
  const data = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false;
  function push() {
    if (row.length >= 50) throw Error('Too many columns.');
    row.push(cell.startsWith("'") && risky.test(cell.slice(1)) ? cell.slice(1) : cell);
    cell = '';
    closed = false;
  }
  for (let i = 0; i < data.length; i++) {
    const c = data[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (data[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === ',') push();
    else if (c === '\r' || c === '\n') {
      if (c === '\r' && data[i + 1] === '\n') i++;
      if (row.length || closed || cell) {
        push();
        rows.push(row);
        row = [];
      }
    } else if (closed) throw Error('Unexpected text after quote.');
    else if (c === '"') {
      if (cell) throw Error('Unexpected quote.');
      quoted = true;
    } else cell += c;
  }
  if (quoted) throw Error('Missing closing quote.');
  if (row.length || closed || cell) {
    push();
    rows.push(row);
  }
  return rows;
}
export function importTextCsv(input: string): TextTable {
  const [header, ...rows] = csvRows(input);
  if (header?.[0] !== 'key' || header[1] !== 'form')
    throw Error('Use columns key, form, then language codes.');
  const table: TextTable = { locales: header.slice(2), lines: Object.create(null) };
  checkTextTable(table);
  const seen = new Set<string>();
  for (const [key, form, ...cells] of rows) {
    assertKey(key);
    if (cells.length !== table.locales.length || form === undefined) throw Error('Column count for ' + key);
    if (form && !forms.some((f) => f === form)) throw Error('Unknown plural form for ' + key);
    if (seen.has(key + ':' + form)) throw Error('Repeated line ' + key);
    seen.add(key + ':' + form);
    const row = (table.lines[key] ??= Object.create(null));
    table.locales.forEach((locale, i) => {
      if (form) {
        if (typeof row[locale] === 'string') throw Error('Mixed forms for ' + key);
        row[locale] = { ...(row[locale] as PluralLine), [form]: cells[i] };
      } else {
        if (row[locale] !== undefined) throw Error('Mixed forms for ' + key);
        row[locale] = cells[i];
      }
    });
  }
  checkTextTable(table);
  return table;
}
