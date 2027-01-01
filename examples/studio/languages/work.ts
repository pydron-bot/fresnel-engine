import { keyboardAccess } from '../keyboard';
keyboardAccess();
import {
  checkTextTable,
  language,
  languageFont,
  exportTextCsv,
  importTextCsv,
  fitTranslation,
  textIssues,
  type TextTable,
  type PluralLine,
} from '../../../src/ui/localization';
import { sampleText, moTextTable, protectVietnamese } from './mo';
import { make, button, pickFile } from '../project/sheet';
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const locale = el<HTMLSelectElement>('locale'),
  count = el<HTMLInputElement>('count'),
  find = el<HTMLInputElement>('find'),
  undo = el<HTMLButtonElement>('undo');
let savedTable = '';
let data = sampleText(),
  key = 'line.grandma_loves_ella',
  locked: TextTable | undefined,
  onlyIssues = false;
const history: Array<{ key: string; locale: string; previous: string | PluralLine | undefined }> = [];
function preview() {
  const errors = textIssues(data);
  const issueButton = el('issues');
  issueButton.textContent = errors.length ? errors.length + ' issues' : '✓ All lines';
  if (!errors.length) onlyIssues = false;
  issueButton.toggleAttribute('data-warn', !!errors.length);
  issueButton.setAttribute('aria-pressed', String(onlyIssues));
  el('errors').textContent = errors
    .filter((e) => e.key === key)
    .map((e) => e.locale + ' · ' + e.problem)
    .join(' / ');
  const bad = new Set(errors.map((e) => e.key));
  const q = find.value.toLocaleLowerCase();
  const list = el('keys');
  list.replaceChildren();
  for (const [id, line] of Object.entries(data.lines)) {
    if ((onlyIssues && !bad.has(id)) || !(id + ' ' + JSON.stringify(line)).toLocaleLowerCase().includes(q))
      continue;
    if (list.childElementCount >= 200) {
      list.append(make('p', 'First 200 matches shown. Search to narrow the list.'));
      break;
    }
    const b = button(
      (bad.has(id) ? '!  ' : '') + id,
      () => {
        key = id;
        draw();
        el('keys').querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll: true });
      },
      id,
    );
    b.setAttribute('aria-pressed', String(key === id));
    list.append(b);
  }
  if (!list.childElementCount) list.append(make('p', 'No matching lines.'));
  undo.disabled = !history.length;
  try {
    const t = language(data, locale.value);
    fitTranslation(
      el('sentence'),
      locale.value,
      t.text(key, { count: count.valueAsNumber, day: new Date() }),
    );
  } catch (e) {
    el('sentence').textContent = String(e);
  }
}
function draw() {
  el('key').textContent = key;
  const fields = el('fields');
  fields.replaceChildren();
  const line = data.lines[key];
  const plural = Object.values(line).some((s) => typeof s === 'object');
  for (const lang of data.locales) {
    const value = line[lang];
    const forms = plural
      ? new Set([
          ...new Intl.PluralRules(lang).resolvedOptions().pluralCategories,
          ...Object.keys(value ?? {}),
        ])
      : [''];
    for (const form of forms) {
      const title = lang + (form ? ' · ' + form : '');
      const field = make('textarea');
      field.setAttribute('aria-label', title);
      field.lang = lang;
      field.style.fontFamily = languageFont(lang);
      field.dir = 'auto';
      field.readOnly = !!locked && lang === 'vi';
      field.value = typeof value === 'string' ? value : (value?.[form as Intl.LDMLPluralRule] ?? '');
      let started = false;
      field.onblur = () => (started = false);
      field.oninput = () => {
        if (field.readOnly) return;
        if (!started) {
          started = true;
          history.push({ key, locale: lang, previous: line[lang] });
          if (history.length > 40) history.shift();
        }
        const prior = line[lang];
        line[lang] = form
          ? { ...(typeof prior === 'object' ? prior : {}), [form]: field.value }
          : field.value;
        preview();
        el('notice').textContent = 'Edited here. Export to keep a copy.';
      };
      const label = make('label', title + (field.readOnly ? ' · Original locked' : ''));
      label.append(field);
      fields.append(label);
    }
  }
  preview();
}
function start() {
  savedTable = JSON.stringify(data);
  find.value = '';
  onlyIssues = false;
  history.length = 0;
  locale.replaceChildren(...data.locales.map((s) => new Option(s, s)));
  el('notice').textContent =
    Object.keys(data.lines).length +
    ' keys · ' +
    data.locales.join(' / ') +
    (locked ? ' · Draft for review' : ' · Local preview');
  draw();
}
undo.onclick = () => {
  const last = history.pop();
  if (!last) return;
  key = last.key;
  if (last.previous === undefined) delete data.lines[key][last.locale];
  else data.lines[key][last.locale] = last.previous;
  draw();
};
locale.onchange = count.oninput = find.oninput = preview;
el('issues').onclick = () => {
  onlyIssues = !onlyIssues;
  find.value = '';
  const first = textIssues(data)[0];
  if (onlyIssues && first) key = first.key;
  draw();
};
el('open').onclick = async () => {
  const file = await pickFile('.csv,.json');
  if (!file) return;
  try {
    if (file.size > 8 * 1024 * 1024) throw Error('Open a file up to 8 MiB.');
    const text = await file.text();
    const csv = /\.csv$/i.test(file.name);
    const raw = csv ? importTextCsv(text) : JSON.parse(text);
    const mo = !csv && Array.isArray(raw?.learnWords);
    const next: unknown = mo ? moTextTable(raw) : raw;
    checkTextTable(next);
    const first = Object.keys(next.lines)[0];
    if (!first) throw Error('The file has no lines.');
    if (locked) protectVietnamese(locked, next);
    if (
      JSON.stringify(data) !== savedTable &&
      !confirm('Replace your unsaved changes? Cancel to export a copy first.')
    )
      return;
    if (!locked && mo) locked = structuredClone(next);
    data = next;
    key = first;
    el('source').textContent = locked ? 'Mơ · Draft' : 'File';
    start();
  } catch (e) {
    el('errors').textContent = e instanceof Error ? e.message : String(e);
  }
};
function save(csv: boolean) {
  const text = csv ? exportTextCsv(data) : JSON.stringify(data, null, 2);
  const a = make('a');
  a.href = URL.createObjectURL(
    new Blob([text], { type: csv ? 'text/csv;charset=utf-8' : 'application/json' }),
  );
  a.download = 'languages.' + (csv ? 'csv' : 'json');
  a.click();
  savedTable = JSON.stringify(data);
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
el('export').onclick = () => save(true);
el('json').onclick = () => save(false);
start();
