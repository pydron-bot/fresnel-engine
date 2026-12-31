import {
  hudLayout,
  hudPages,
  hudText,
  mountHud,
  type HudBox,
  type HudDocument,
  type HudFrame,
  type HudPage,
  type HudProfile,
  type HudState,
  type HudWidget,
} from 'fresnel-engine/experimental';
import { ask, button, choose, make } from '../project/sheet';
import { uid } from './document';
import { choice, field, line, numberField, textField } from './fields';
import { previewState, widget } from './hudSample';
import './designer.css';

const devices: Record<HudProfile, Required<HudFrame>> = {
  portrait: { width: 393, height: 700, safe: { top: 47, bottom: 34 } },
  landscape: { width: 700, height: 393, safe: { left: 47, right: 47, bottom: 21 } },
  tablet: { width: 1024, height: 768, safe: { top: 24, bottom: 20 } },
};
function picker(label: string, list: [string, string][], value: string, change: (v: string) => void) {
  const el = make('select');
  el.setAttribute('aria-label', label);
  for (const [key, text] of list) el.add(new Option(text, key));
  el.value = value;
  el.onchange = () => change(el.value);
  return el;
}
type EditHud = (label: string, change: (doc: HudDocument) => void) => void;
export class Designer {
  private doc?: HudDocument;
  private id = '';
  private page: HudPage = 'hud';
  private profile: HudProfile = 'landscape';
  private safe = true;
  private locale = 'en';
  private state: HudState = { ...previewState };
  private player?: ReturnType<typeof mountHud>;
  private scale = 1;
  private board = make('div', '', 'hudBoard');
  private stage = make('div', '', 'hudStage');
  private controls = make('div', '', 'hudControls');
  private labels = new Map<string, string>();
  private outline = make('div', '', 'safeOutline');
  private info = make('div', '', 'hudInfo');
  private runtimeHost = make('div', '', 'hudRuntime');
  private preview = make('div', '', 'hudDesigner');
  private resizing = new ResizeObserver(() => this.fit());
  constructor(
    host: HTMLElement,
    private rows: HTMLElement,
    private fields: HTMLElement,
    private search: HTMLInputElement,
    private edit: EditHud,
    private drawer: (id?: string) => void,
    private log: (message: string, id?: string, level?: string) => void,
    private panel: () => void,
  ) {
    host.prepend(this.preview);
    this.preview.hidden = true;
    this.preview.append(this.controls, this.stage, this.info);
    this.stage.append(this.board);
    this.board.append(this.runtimeHost, this.outline);
    this.resizing.observe(this.stage);
  }
  get active() {
    return !!this.doc;
  }
  get current() {
    return this.id;
  }
  private get frame() {
    const f = devices[this.profile];
    return { ...f, safe: this.safe ? f.safe : {} };
  }
  private get currentWidget() {
    return this.doc?.widgets.find((w) => w.id === this.id);
  }
  private fit() {
    if (!this.doc || this.preview.classList.contains('running')) return;
    const { width, height } = this.frame;
    this.scale = Math.max(
      0.01,
      Math.min((this.stage.clientWidth - 28) / width, (this.stage.clientHeight - 28) / height, 1.3),
    );
    this.board.style.transform = 'translate(-50%,-50%) scale(' + this.scale + ')';
  }
  show(doc: HudDocument | undefined, changed: boolean, jump: string) {
    this.player?.dispose();
    this.player = undefined;
    this.doc = doc;
    this.preview.hidden = !doc;
    if (!doc) return;
    if (changed) {
      this.search.value = '';
      this.id = '';
      this.page = 'hud';
      this.state = { ...previewState };
    }
    if (!hudPages(doc).some(([id]) => id === this.page)) this.page = 'hud';
    if (jump) this.id = jump;
    if (this.currentWidget) this.page = this.currentWidget.page;
    else this.id = doc.widgets.find((w) => w.page === this.page)?.id ?? '';
    this.render();
  }
  private async newScreen() {
    const name = (await ask('New screen', 'Screen name', 'Chapters', 'Create'))?.trim();
    if (!name || !this.doc) return;
    if (
      name.length > 48 ||
      (this.doc.screens?.length ?? 0) >= 32 ||
      hudPages(this.doc).some(([, label]) => label.toLowerCase() === name.toLowerCase())
    ) {
      this.log(
        'Use a unique screen name up to 48 characters. A HUD can have 32 extra screens.',
        undefined,
        'error',
      );
      return;
    }
    const page: HudPage = `screen:${name}`;
    const back = widget(uid(), 'button', page, 'Back');
    back.action = 'back';
    back.box = { horizontal: 'left', vertical: 'top', x: 12, y: 12, width: 96, height: 44 };
    this.page = page;
    this.id = back.id;
    this.search.value = '';
    this.edit('Create screen', (d) => {
      (d.screens ??= []).push(name);
      d.widgets.push(back);
    });
  }
  private screen(page: HudPage) {
    this.page = page;
    this.id = this.doc!.widgets.find((w) => w.page === page)?.id ?? '';
    this.render();
  }
  private render() {
    const doc = this.doc!;
    const languages = new Set(doc.widgets.flatMap((w) => Object.keys(w.text)));
    if (!languages.size) languages.add('en');
    if (this.locale !== 'longest' && !languages.has(this.locale)) this.locale = [...languages][0];
    const safe = button(
      'Safe',
      () => {
        this.safe = !this.safe;
        this.render();
      },
      'Safe areas',
    );
    safe.setAttribute('aria-pressed', String(this.safe));
    const active = this.controls.contains(document.activeElement)
      ? document.activeElement?.getAttribute('aria-label')
      : null;
    this.controls.replaceChildren(
      picker('Screen', [...hudPages(doc), ['add', '＋ New screen…']], this.page, (v) => {
        if (v === 'add') {
          this.controls.querySelector('select')!.value = this.page;
          void this.newScreen();
        } else this.screen(v as HudPage);
      }),
      picker(
        'Preview device',
        [
          ['portrait', 'Portrait'],
          ['landscape', 'Landscape'],
          ['tablet', 'Tablet'],
        ],
        this.profile,
        (v) => {
          this.profile = v as HudProfile;
          this.render();
        },
      ),
      safe,
      picker(
        'Preview language',
        [...[...languages].map((k) => [k, k.toUpperCase()] as [string, string]), ['longest', 'Longest']],
        this.locale,
        (v) => {
          this.locale = v;
          this.render();
        },
      ),
    );
    if (active) this.controls.querySelector<HTMLElement>('[aria-label="' + active + '"]')?.focus();
    const { width, height, safe: edges } = this.frame;
    Object.assign(this.board.style, { width: width + 'px', height: height + 'px' });
    this.outline.hidden = !this.safe;
    this.outline.style.inset = [edges.top, edges.right, edges.bottom, edges.left]
      .map((n) => (n ?? 0) + 'px')
      .join(' ');
    this.fit();
    this.player?.dispose();
    this.player = mountHud(this.runtimeHost, doc, {
      page: this.page,
      locale: this.locale,
      longest: this.locale === 'longest',
      state: this.state,
      frame: this.frame,
      design: (w, el) => this.bind(w, el),
    });
    const { issues } = hudLayout(doc, this.page, this.frame);
    this.labels.clear();
    const flagged = new Set(issues.flatMap((i) => i.ids));
    for (const el of this.board.querySelectorAll<HTMLElement>('[data-widget]')) {
      this.labels.set(el.dataset.widget!, el.getAttribute('aria-label')!);
      el.classList.toggle('flag', flagged.has(el.dataset.widget!));
    }
    this.info.replaceChildren(
      make('span', width + ' × ' + height + '   ·   ' + (this.safe ? 'Safe insets' : 'Edge to edge')),
    );
    if (issues.length) {
      const issue = issues[0];
      this.info.append(
        button(
          issues.length + ' · ' + issue.message,
          () => {
            this.select(issue.ids[0]);
            this.drawer('inspector');
          },
          'Inspect layout issues',
          'warning',
        ),
      );
    } else this.info.append(make('span', '✓ Targets clear'));
    this.tree();
    this.panel();
  }
  tree() {
    const query = this.search.value.trim().toLowerCase();
    const list = this.doc!.widgets.filter(
      (w) => w.page === this.page && [w.id, ...Object.values(w.text)].join(' ').toLowerCase().includes(query),
    );
    this.rows.replaceChildren(
      ...list.map((w) => {
        const label = this.labels.get(w.id)!;
        const b = button(label, () => {
          this.select(w.id);
          this.drawer('inspector');
        });
        b.dataset.widget = w.id;
        b.setAttribute('aria-pressed', String(w.id === this.id));
        const mark = make(
          'span',
          w.type === 'button' ? '▣' : w.type === 'meter' ? '▰' : w.type === 'list' ? '☷' : 'T',
        );
        mark.ariaHidden = 'true';
        b.prepend(mark);
        return b;
      }),
    );
    if (!list.length)
      this.rows.append(make('p', query ? 'No matching widgets.' : 'Add a widget to this screen.', 'inset'));
  }
  private select(id: string) {
    this.id = id;
    for (const el of this.rows.querySelectorAll<HTMLElement>('[data-widget]'))
      el.setAttribute('aria-pressed', String(el.dataset.widget === id));
    for (const el of this.board.querySelectorAll<HTMLElement>('[data-widget]'))
      el.classList.toggle('picked', el.dataset.widget === id);
    this.panel();
    this.fields.parentElement!.scrollTop = 0;
  }
  private change(w: HudWidget, label: string, fn: (item: HudWidget) => void) {
    this.edit(label, (d) => {
      const item = d.widgets.find((a) => a.id === w.id);
      if (item) fn(item);
    });
  }
  private move(w: HudWidget, dx: number, dy: number) {
    const profile = this.profile;
    this.change(w, 'Move widget', (item) => {
      const b = item.overrides?.[profile] ?? item.box;
      b.x += dx;
      b.y += dy;
    });
  }
  private bind(w: HudWidget, el: HTMLElement) {
    el.classList.toggle('picked', this.id === w.id);
    el.style.pointerEvents = 'auto';
    el.style.touchAction = 'none';
    el.style.cursor = 'move';
    // Keyboard users can select even a meter via the hierarchy.
    el.tabIndex = 0;
    el.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.select(w.id);
        this.drawer('inspector');
        return;
      }
      if (!e.key.startsWith('Arrow')) return;
      e.preventDefault();
      this.select(w.id);
      const step = e.shiftKey ? 10 : 1;
      this.move(
        w,
        e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
        e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0,
      );
    };
    el.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      this.select(w.id);
      let dx = 0,
        dy = 0;
      el.onpointermove = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        dx = Math.round((ev.clientX - e.clientX) / this.scale);
        dy = Math.round((ev.clientY - e.clientY) / this.scale);
        el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      };
      el.onpointerup = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        if (dx || dy) this.move(w, dx, dy);
        else this.drawer('inspector');
      };
      el.onlostpointercapture = () => {
        el.onpointermove = el.onpointerup = null;
        el.style.transform = '';
      };
    };
  }
  async add() {
    const type = await choose<HudWidget['type']>(
      'Add widget',
      'On ' + hudPages(this.doc!).find(([id]) => id === this.page)![1],
      [
        { label: 'Text', value: 'text' },
        { label: 'Meter', value: 'meter' },
        { label: 'Button', value: 'button' },
        { label: 'List', value: 'list' },
      ],
    );
    if (!type) return;
    const next = widget(
      uid(),
      type,
      this.page,
      type === 'button' ? 'Action' : type === 'meter' ? 'Energy' : 'Label',
    );
    if (type === 'list') {
      next.text.en = 'Chapters';
      next.rows = ['Harbour', 'Lighthouse', 'Cliff path'];
      next.align = 'start';
      next.box = { ...next.box, width: 256, height: 154 };
    }
    this.id = next.id;
    this.search.value = '';
    this.fields.replaceChildren(make('p', 'Adding widget…'));
    this.edit('Add ' + type, (d) => d.widgets.push(next));
    this.drawer('inspector');
  }
  /** Fill the inspector. The workspace calls it, when nobody is typing in it. */
  inspect() {
    const f = this.fields;
    f.replaceChildren();
    const issues = hudLayout(this.doc!, this.page, this.frame).issues;
    for (const issue of issues.slice(0, 12)) {
      if (!issue.ids.length) {
        f.append(make('p', issue.message, 'warning'));
        continue;
      }
      const names = issue.ids.map((id) => this.labels.get(id));
      f.append(
        button(
          issue.message + ' · ' + names.join(' / '),
          () => this.select(issue.ids.find((id) => id !== this.id) ?? issue.ids[0]),
          '',
          'warning',
        ),
      );
    }
    if (issues.length > 12)
      f.append(make('p', 'Showing 12 of ' + issues.length + ' warnings. Fix these to reveal more.'));
    const w = this.currentWidget;
    if (!w) {
      const page = this.page;
      if (page.startsWith('screen:')) {
        const remove = button('Delete empty screen', () =>
          this.edit('Remove screen', (d) => {
            d.screens = d.screens?.filter((s) => 'screen:' + s !== page);
          }),
        );
        remove.disabled = this.doc!.widgets.some((w) => w.target === page);
        f.append(remove);
        if (remove.disabled)
          f.append(make('p', 'Change the buttons that open this screen before deleting it.'));
      }
      f.append(button('Add widget', () => this.add(), '', 'primary'));
      return;
    }
    const profile = this.profile;
    const local = w.overrides?.[profile];
    const box = local ?? w.box;
    const set = (label: string, fn: (w: HudWidget) => void) => this.change(w, label, fn);
    const setBox = (patch: Partial<HudBox>) =>
      set('Adjust layout', (item) => Object.assign(item.overrides?.[profile] ?? item.box, patch));
    const dimension = (name: string, key: 'x' | 'y' | 'width' | 'height') =>
      numberField(
        name,
        box[key],
        (v) => setBox({ [key]: v }),
        1,
        key === 'x' || key === 'y' ? -10000 : 1,
        10000,
      );
    f.append(
      make('strong', { meter: 'Meter', text: 'Text', button: 'Button', list: 'List' }[w.type]),
      make(
        'p',
        local
          ? 'Editing only ' + profile + '.'
          : 'Shared layout · applies to every device without an override.',
      ),
      button(
        local ? 'Reset ' + profile + ' layout' : 'Customize ' + profile,
        () =>
          set('Change layout scope', (item) => {
            if (local) delete item.overrides![profile];
            else (item.overrides ??= {})[profile] = { ...item.box };
          }),
        '',
        'subtle',
      ),
      line(
        choice(
          'Horizontal',
          [
            ['left', 'Left'],
            ['center', 'Center'],
            ['right', 'Right'],
          ],
          box.horizontal,
          (v) => setBox({ horizontal: v as HudBox['horizontal'] }),
        ),
        choice(
          'Vertical',
          [
            ['top', 'Top'],
            ['center', 'Center'],
            ['bottom', 'Bottom'],
          ],
          box.vertical,
          (v) => setBox({ vertical: v as HudBox['vertical'] }),
        ),
      ),
      line(dimension('X', 'x'), dimension('Y', 'y')),
      line(dimension('Width', 'width'), dimension('Height', 'height')),
      make('h3', 'Label & accessible name'),
    );
    for (const [lang, s] of Object.entries(w.text)) {
      const row = line(
        textField('Text · ' + lang, s, (v) =>
          set('Edit translation', (item) => {
            item.text[lang] = v;
          }),
        ),
      );
      if (Object.keys(w.text).length > 1)
        row.append(
          button(
            '×',
            () =>
              set('Remove translation', (item) => {
                delete item.text[lang];
              }),
            'Remove ' + lang,
            'removeLanguage',
          ),
        );
      f.append(row);
    }
    f.append(
      button(
        '＋ Language',
        async () => {
          const lang = (await ask('Add language', 'Language code', 'fr', 'Add'))?.toLowerCase();
          if (lang && !Object.hasOwn(w.text, lang))
            set('Add translation', (item) => {
              item.text[lang] = Object.values(item.text)[0];
            });
        },
        '',
        'subtle',
      ),
    );
    f.append(
      line(
        choice(
          'Text style',
          [
            ['body', 'Body'],
            ['title', 'Title'],
            ['caption', 'Caption'],
            ['number', 'Number'],
          ],
          w.style ?? 'body',
          (v) => set('Style text', (item) => (item.style = v as HudWidget['style'])),
        ),
        choice(
          'Align',
          [
            ['start', 'Start'],
            ['center', 'Center'],
            ['end', 'End'],
          ],
          w.align ?? 'center',
          (v) => set('Align text', (item) => (item.align = v as HudWidget['align'])),
        ),
      ),
    );
    if (w.type === 'list') {
      const rows = make('textarea');
      rows.setAttribute('aria-label', 'List rows');
      rows.value = w.rows!.join('\n');
      rows.rows = 5;
      rows.onchange = () =>
        set(
          'Edit list',
          (item) =>
            (item.rows = rows.value
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean)),
        );
      f.append(
        field('List rows', rows),
        make(
          'p',
          'One choice per line. The selected label is available as ' +
            w.id +
            '.label and the zero-based index as ' +
            w.id +
            '.index.',
        ),
      );
    }
    f.append(make('h3', 'Game state'));
    if (w.type === 'button')
      f.append(
        choice(
          'On press',
          [
            ['open', 'Open screen'],
            ['back', 'Go back'],
            ['toggle', 'Toggle value'],
            ['emit', 'Send action'],
          ],
          w.action!,
          (v) =>
            set('Set button action', (item) => {
              item.action = v as HudWidget['action'];
              if (v !== 'open') delete item.target;
              if (v === 'toggle' && !item.binding) item.binding = item.id;
            }),
        ),
        make('p', 'Action ID · ' + w.id),
      );
    if (w.type === 'button' && w.action === 'open')
      f.append(
        choice('Destination', hudPages(this.doc!).slice(1), w.target ?? 'menu', (v) =>
          set('Link screen', (item) => (item.target = v as HudWidget['target'])),
        ),
      );
    f.append(
      textField('Binding', w.binding ?? '', (v) =>
        set('Bind value', (item) => {
          if (v) item.binding = v;
          else delete item.binding;
        }),
      ),
      make(
        'p',
        w.type === 'list'
          ? 'A game value with one choice per line replaces the list.'
          : 'Use {value} in a label to show a bound value.',
      ),
    );
    const key = w.binding;
    if (key) {
      const sample = this.state[key] ?? (w.action === 'toggle' ? false : 0);
      if (w.type === 'list') {
        const live = make('textarea');
        live.setAttribute('aria-label', 'Preview rows');
        live.value = String(this.state[key] ?? w.rows!.join('\n'));
        live.onchange = () => {
          this.state[key] = live.value;
          this.render();
        };
        f.append(field('Preview rows', live));
      } else if (w.action === 'toggle')
        f.append(
          choice(
            'Preview value',
            [
              ['true', 'On'],
              ['false', 'Off'],
            ],
            String(!!sample),
            (v) => {
              this.state[key] = v === 'true';
              this.render();
            },
          ),
        );
      else
        f.append(
          textField('Preview value', String(sample), (v) => {
            this.state[key] = v;
            this.render();
          }),
        );
    }
    if (w.type === 'meter')
      f.append(
        numberField('Maximum', w.max ?? 100, (v) => set('Set maximum', (item) => (item.max = v)), 1, 1),
      );
    const color = make('input');
    color.type = 'color';
    color.value = w.color;
    color.onchange = () => set('Change accent', (item) => (item.color = color.value));
    f.append(
      line(
        field('Accent', color),
        choice(
          'Animation',
          [
            ['none', 'None'],
            ['fade', 'Fade'],
            ['slide', 'Slide'],
          ],
          w.animation,
          (v) => set('Animate widget', (item) => (item.animation = v as HudWidget['animation'])),
        ),
      ),
    );
    const order = this.doc!.widgets.filter((n) => n.page === this.page);
    const reorder = (dir: number) =>
      button(dir === 1 ? 'Later' : 'Earlier', () => {
        const neighbour = order[order.indexOf(w) + dir];
        if (!neighbour) return;
        this.edit('Reorder widget', (d) => {
          const i = d.widgets.findIndex((n) => n.id === w.id),
            j = d.widgets.findIndex((n) => n.id === neighbour.id);
          [d.widgets[i], d.widgets[j]] = [d.widgets[j], d.widgets[i]];
        });
      });
    f.append(
      make('h3', 'Draw & tab order'),
      line(reorder(-1), reorder(1)),
      line(
        button('Duplicate', () => {
          const copy = structuredClone(w);
          copy.id = uid();
          this.id = copy.id;
          const b = copy.overrides?.[profile] ?? copy.box;
          b.y += b.height + 8;
          this.edit('Duplicate widget', (d) => d.widgets.push(copy));
        }),
        button(
          'Delete',
          () =>
            this.edit('Delete widget', (d) => {
              d.widgets = d.widgets.filter((a) => a.id !== w.id);
            }),
          '',
          'danger',
        ),
      ),
    );
  }
  play() {
    this.player?.dispose();
    this.preview.classList.add('running');
    document.body.classList.add('playingHud');
    this.player = mountHud(this.runtimeHost, this.doc!, {
      page: this.page,
      state: this.state,
      locale: this.locale,
      longest: this.locale === 'longest',
      onAction: (w, state) =>
        this.log(
          w.type === 'list'
            ? String(state[w.id + '.label'])
            : w.action === 'toggle'
              ? w.binding + ' · ' + state[w.binding!]
              : hudText(w, this.locale, state).label,
          w.id,
        ),
    });
    this.player.focus();
  }
  stop() {
    this.preview.classList.remove('running');
    document.body.classList.remove('playingHud');
    this.render();
  }
}
