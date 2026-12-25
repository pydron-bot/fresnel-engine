import type { GameProject } from '../../../src/experimental/projectStore';
import { hashText } from '../../../src/experimental/canonicalJson';
import { projectRef } from '../../../src/experimental/projectManifest';
import { make, button, ask } from '../project/sheet';
import { api, gateSource, type BehaviorFile, type Program } from './document';
import { compile } from './compiler';
import { permit } from './permission';
import './style.css';

export async function editBehavior(
  project: GameProject,
  id?: string,
  live?: (ref: string, program: Program) => string,
  objects: string[] = [],
) {
  const record = id ? project.manifest.documents[id] : undefined;
  const name = record?.name ?? (await ask('New behavior', 'Name', 'Gate', 'Create')) ?? '';
  if (!name) return;
  const original = id ? (await project.read<BehaviorFile>(id)).source : gateSource;
  const draft = 'studio:draft:' + project.id + ':' + (id ?? name) + ':' + (record?.hash ?? 'new');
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
  input.value = original;
  try {
    input.value = sessionStorage.getItem(draft) ?? original;
  } catch {}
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
    button('Reset draft', () => {
      input.value = original;
      edited();
    }),
  );
  dialog.append(head, panel, toolbar, tips, note);
  let line = 0,
    current: Program | undefined,
    wait = 0,
    saving = false,
    previous = '',
    saved = false;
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
    try {
      sessionStorage.setItem(draft, input.value);
    } catch {}
    clearTimeout(wait);
    wait = window.setTimeout(() => check(), 300);
  }
  async function store() {
    if (saving) return;
    const program = check(true);
    if (!program) return;
    saving = true;
    save.disabled = true;
    input.readOnly = true;
    try {
      const source = input.value;
      const data: BehaviorFile = { format: 'fresnel-behavior-v1', source };
      if (!id || source !== original) {
        const result = await project.commit('Save ' + name, async (d) => {
          if (id) {
            if (d.manifest.documents[id]?.hash !== record?.hash)
              throw Error('Changed in another tab. This draft is kept.');
            await d.write(id, data);
          } else id = await d.add('behavior', name, data);
        });
        if (result.conflicts.length) throw Error('Two copies saved. Review them in Project files.');
      }
      if (live && id) {
        const ref = projectRef('behavior', id);
        const revision = await hashText(source);
        const accepted = await permit(project.id, [{ behavior: { name, revision, ref } }]);
        previous = accepted ? live(ref, program) : 'Saved. Play kept the old version.';
      }
      try {
        sessionStorage.removeItem(draft);
      } catch {}
      saved = true;
      dialog.close();
    } catch (e) {
      status(String(e), true);
    } finally {
      saving = false;
      save.disabled = false;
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
  if (input.value !== original) status('Restored an unsaved draft. Reset draft returns to the project copy.');
  await new Promise<void>((resolve) => {
    dialog.onclose = () => resolve();
  });
  clearTimeout(wait);
  dialog.remove();
  return saved ? previous : undefined;
}
