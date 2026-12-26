import type { GameProject } from '../../../src/experimental/projectStore';
import { hashText } from '../../../src/experimental/canonicalJson';
import { projectRef } from '../../../src/experimental/projectManifest';
import { plainLines } from '../../../src/experimental/projectScript';
import { make, button, ask, choose } from '../project/sheet';
import { drafts } from './draft';
import { api, gateSource, type BehaviorFile, type Program } from './document';
import { compile } from './compiler';
import { permit } from './permission';
import './style.css';

export async function editBehavior(
  project: GameProject,
  id?: string,
  live?: (ref: string, program: Program) => string,
  objects: string[] = [],
): Promise<string | undefined> {
  const record = id ? project.manifest.documents[id] : undefined;
  const name = record?.name ?? (await ask('New behavior', 'Name', 'Gate', 'Create')) ?? '';
  if (!name) return;
  // As the text field gives it back.
  const original = id ? plainLines((await project.read<BehaviorFile>(id)).source) : gateSource;
  const kept = drafts(project.id, id ?? 'new ' + name);
  const draft = kept.read();
  const base = record?.hash ?? '';
  /** The file is not the one the draft was started from. Until somebody says which to keep, nothing is saved. */
  let undecided = !!draft && draft.base !== base && draft.text !== original;
  const dialog = make('dialog', '', 'behaviorDesk');
  const head = make('div', '', 'behaviorHead');
  const input = make('textarea'),
    lines = make('pre'),
    note = make('output'),
    panel = make('div', '', 'behaviorCode'),
    tips = make('div', '', 'behaviorTips');
  dialog.setAttribute('aria-label', 'Behavior editor');
  input.setAttribute('aria-label', 'TypeScript source');
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('autocorrect', 'off');
  input.spellcheck = false;
  input.wrap = 'off';
  input.autocapitalize = 'off';
  input.maxLength = 16000;
  input.value = draft?.text ?? original;
  lines.setAttribute('aria-hidden', 'true');
  panel.append(lines, input);
  note.setAttribute('role', 'status');
  const save = button(live ? 'Save & test' : 'Save', () => void store(), 'Save behavior', 'primary');
  head.append(
    make('strong', name),
    button('Close', () => dialog.close()),
    save,
  );
  const toolbar = make('div', '', 'behaviorHead');
  const here = make('small');
  toolbar.append(
    here,
    button('Complete', () => complete(true)),
    button('Check', () => check(true)),
    button('Reset draft', () => decide(original)),
  );
  const question = make('div', '', 'behaviorHead behaviorChoice');
  question.append(
    make('span', 'This file changed since you started this draft.'),
    button('Use my draft', () => decide(input.value)),
    button('Use the saved file', () => decide(original)),
  );
  function decide(text: string) {
    undecided = false;
    question.hidden = true;
    save.disabled = false;
    input.value = text;
    edited();
    input.focus();
  }
  question.hidden = !undecided;
  save.disabled = undecided;
  dialog.append(head, panel, toolbar, question, tips, note);
  let line = 0,
    current: Program | undefined,
    wait = 0,
    saving = false,
    previous = '',
    saved = false,
    next: (() => Promise<string | undefined>) | undefined;
  function status(text: string, fail = false) {
    note.textContent = text;
    note.classList.toggle('bad', fail);
  }
  function locate() {
    const before = input.value.slice(0, input.selectionStart);
    here.textContent = 'Ln ' + before.split('\n').length + ' · ' + (before.length - before.lastIndexOf('\n'));
  }
  function selectLine() {
    if (!line) return;
    const offset =
      input.value
        .split('\n')
        .slice(0, line - 1)
        .join('\n').length + (line > 1 ? 1 : 0);
    input.focus();
    input.setSelectionRange(offset, offset + input.value.split('\n')[line - 1]?.length);
    input.scrollTop = Math.max(0, 24 * (line - 3));
    input.scrollLeft = 0;
  }
  note.onclick = selectLine;
  function check(jump = false) {
    clearTimeout(wait);
    line = 0;
    try {
      current = compile(input.value);
      status(
        (input.value === original ? 'Checked' : 'Draft checked') +
          ' · ' +
          Object.keys(current.defaults).length +
          ' fields · ' +
          current.code.length +
          ' instructions',
      );
      return current;
    } catch (e) {
      const text = (e as Error).message;
      line = Number(/Line (\d+)/.exec(text)?.[1]);
      status((objects.length ? name + ' · ' + objects.join(', ') + ' · ' : '') + text, true);
      if (jump) selectLine();
    }
  }
  function complete(all = false) {
    const prefix = /(?:game|fields)\.\w*$/.exec(input.value.slice(0, input.selectionStart))?.[0] ?? '';
    if (!prefix && !all) {
      tips.replaceChildren();
      return;
    }
    const entries = [
      ...api.map(([k, h]) => ['game.' + k, h]),
      ...Object.keys(current?.defaults ?? {}).map((k) => ['fields.' + k, 'Inspector field']),
    ];
    const nodes = entries
      .filter(([text]) => text.startsWith(prefix))
      .map(([text, hint]) => {
        const b = button(text, () => {
          input.setRangeText(text, input.selectionStart - prefix.length, input.selectionEnd, 'end');
          input.focus();
          edited();
        });
        b.title = hint;
        return b;
      });
    tips.replaceChildren(...nodes);
  }
  function edited() {
    lines.textContent = input.value
      .split('\n')
      .map((_, i) => String(i + 1))
      .join('\n');
    lines.scrollTop = input.scrollTop;
    locate();
    complete();
    if (input.value !== original) kept.write({ base: undecided ? draft!.base : base, text: input.value });
    else if (!undecided) kept.clear();
    clearTimeout(wait);
    wait = window.setTimeout(() => check(), 300);
  }
  async function store() {
    if (saving || undecided) return;
    const program = check(true);
    if (!program) return;
    saving = true;
    save.disabled = true;
    input.readOnly = true;
    try {
      const source = input.value;
      const data: BehaviorFile = { format: 'fresnel-behavior-v1', source };
      if (!id || source !== original) {
        let changed = false,
          file = id;
        // Studio takes over what other tabs saved between two edits, and this one is still going on.
        await project.refresh();
        const result = await project.commit('Save ' + name, async (d) => {
          if (file) {
            changed = d.manifest.documents[file]?.hash !== record?.hash;
            if (!changed) await d.write(file, data);
          } else file = await d.add('behavior', name, data);
        });
        id = file;
        if (changed) {
          if (!project.manifest.documents[id!]) throw Error('This file was deleted in another tab. Copy your text before you close.');
          // Open it again with both: what is saved now, and this draft.
          kept.write({ base, text: source });
          next = () => editBehavior(project, id, live, objects);
          dialog.close();
          return;
        }
        const twin = result.conflicts.find((c) => c.id === id);
        if (twin) {
          kept.clear();
          next = () => two(project, id!, twin.copy, live, objects);
          dialog.close();
          return;
        }
      }
      if (live && id) {
        const ref = projectRef('behavior', id);
        const revision = await hashText(source);
        const accepted = await permit(project.id, [{ behavior: { name, revision, ref } }]);
        previous = accepted ? live(ref, program) : 'Saved. Play kept the old version.';
      }
      kept.clear();
      saved = true;
      dialog.close();
    } catch (e) {
      status((e as Error).message, true);
    } finally {
      saving = false;
      save.disabled = undecided;
      input.readOnly = false;
    }
  }
  input.onscroll = () => {
    lines.scrollTop = input.scrollTop;
  };
  input.oninput = edited;
  input.onselect = locate;
  input.onkeyup = locate;
  input.onclick = () => {
    locate();
    complete();
  };
  dialog.onkeydown = (e) => {
    e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
      e.preventDefault();
      void store();
    }
    if (e.ctrlKey && e.code === 'Space') {
      e.preventDefault();
      complete(true);
      tips.querySelector('button')?.focus();
    }
    if (e.code === 'Escape' && saving) e.preventDefault();
  };
  document.body.append(dialog);
  dialog.showModal();
  edited();
  check();
  if (undecided) status('Your draft is shown. The saved file has other changes.', true);
  else if (input.value !== original) status('Restored an unsaved draft. Reset draft returns to the project copy.');
  await new Promise<void>((resolve) => {
    dialog.onclose = () => resolve();
  });
  clearTimeout(wait);
  dialog.remove();
  return next ? next() : saved ? previous : undefined;
}
/** Another tab saved first. Nothing went wrong and nothing is lost: there are two files now. */
async function two(
  project: GameProject,
  id: string,
  copy: string,
  live?: (ref: string, program: Program) => string,
  objects?: string[],
): Promise<string | undefined> {
  const name = (key: string) => '“' + project.manifest.documents[key]?.name + '”';
  const open = await choose(
    'Saved as a second file',
    'Another tab saved ' + name(id) + ' first. Your version is in ' + name(copy) + '. Compare the two and delete the one you don’t need.',
    [
      { label: 'Open my version', value: copy, note: name(copy) },
      { label: 'Open the other version', value: id, note: name(id) },
    ],
  );
  if (open === undefined) return;
  return editBehavior(project, open, open === id ? live : undefined, open === id ? objects : undefined);
}
