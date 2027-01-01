import type { Coat } from '../../../src/experimental/materialsShelf/coats';
import { MATERIAL_RECIPES } from '../../../src/experimental/materialsShelf/recipes';
import {
  brushSize,
  masks,
  stackExamples,
  stroke,
  visibleStack,
  type Stratum,
} from '../../../src/experimental/materialsShelf/stack';
import { phonePictures } from '../../../tools/editor/finishMaps';
import { make, button } from '../project/sheet';
import { editFinish } from './editFinish';

function slider(name: string, value: number, min: number, max: number, step: number, commit: (n: number) => void) {
  const label = make('label', name),
    out = make('output'),
    input = make('input');
  input.setAttribute('aria-label', name);
  Object.assign(input, { type: 'range', min, max, step, value });
  input.oninput = () => {
    out.value = input.value;
  };
  out.value = input.value;
  input.onchange = () => commit(input.valueAsNumber);
  label.append(out, input);
  return label;
}
type BrushCursor = { x: number; y: number; erase: boolean };
function painter(layer: Stratum, cursor: BrushCursor, commit: (paint: string) => void) {
  const canvas = make('canvas'),
    ctx = canvas.getContext('2d')!;
  canvas.width = canvas.height = brushSize;
  canvas.setAttribute('aria-label', 'Paint layer mask');
  const draw = (map = '') => {
    ctx.fillStyle = '#142234';
    ctx.fillRect(0, 0, brushSize, brushSize);
    for (let i = 0; i < map.length; i++) {
      ctx.fillStyle = 'rgba(97,225,212,' + parseInt(map[i], 16) / 15 + ')';
      ctx.fillRect(i % brushSize, Math.floor(i / brushSize), 1, 1);
    }
  };
  draw(layer.paint);
  const tool = button(cursor.erase ? 'Brush' : 'Erase', () => {
    cursor.erase = !cursor.erase;
    tool.textContent = cursor.erase ? 'Brush' : 'Erase';
  });
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-description', 'Move with arrows. Space paints, Backspace erases.');
  const aim = () => {
    draw(layer.paint);
    ctx.fillStyle = '#ffbe57';
    ctx.fillRect(cursor.x, cursor.y, 1, 1);
  };
  canvas.onfocus = aim;
  canvas.onblur = () => draw(layer.paint);
  canvas.onkeydown = (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
    const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
    if (!(dx || dy || [' ', 'Enter', 'Backspace'].includes(e.key))) return;
    e.preventDefault();
    cursor.x = Math.max(0, Math.min(brushSize - 1, cursor.x + dx));
    cursor.y = Math.max(0, Math.min(brushSize - 1, cursor.y + dy));
    if (dx || dy) aim();
    else commit(stroke(layer.paint, cursor.x + 0.5, cursor.y + 0.5, 2, e.key === 'Backspace' || cursor.erase));
  };
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    const rect = canvas.getBoundingClientRect();
    let map = layer.paint;
    let x: number, y: number;
    function mark(v: PointerEvent) {
      if (v.pointerId !== e.pointerId) return;
      const endX = ((v.clientX - rect.left) * brushSize) / rect.width,
        endY = ((v.clientY - rect.top) * brushSize) / rect.height;
      x ??= endX;
      y ??= endY;
      const steps = Math.max(1, Math.ceil(Math.hypot(endX - x, endY - y)));
      for (let i = 1; i <= steps; i++)
        map = stroke(map, x + ((endX - x) * i) / steps, y + ((endY - y) * i) / steps, 2, cursor.erase);
      x = endX;
      y = endY;
      draw(map);
    }
    mark(e);
    canvas.onpointermove = mark;
    canvas.onpointerup = (v) => {
      if (v.pointerId === e.pointerId) {
        mark(v);
        canvas.onpointermove = null;
        commit(map!);
      }
    };
    canvas.onpointercancel = (v) => {
      if (v.pointerId === e.pointerId) {
        canvas.onpointermove = null;
        draw(layer.paint);
      }
    };
  };
  return [canvas, tool];
}

/** Stack edits are local until Apply. A drag or brush stroke is one undo step. */
export function editStack(
  panel: HTMLElement,
  start: Coat,
  preview: (c: Coat) => void,
  bake: (c: Coat) => Promise<Coat>,
) {
  const phone = phonePictures();
  const undo: Coat[] = [],
    redo: Coat[] = [];
  const cursors = new Map<number, BrushCursor>();
  let coat = start;
  function change(next: Coat) {
    if (!next.stack) delete next.stack;
    if (!next.finish) delete next.finish;
    if (!next.baked) delete next.baked;
    undo.push(coat);
    if (undo.length > 24) undo.shift();
    redo.length = 0;
    coat = next;
    render();
  }
  function render() {
    panel.replaceChildren();
    panel.ondrop = panel.ondragover = null;
    preview(coat);
    const stack = coat.stack ?? [];
    const update = (stack: Stratum[]) => change({ ...coat, stack: stack.length ? stack : undefined });
    const top = make('section');
    const back = button('Undo', () => {
      redo.push(coat);
      coat = undo.pop()!;
      render();
    });
    const forward = button('Redo', () => {
      undo.push(coat);
      coat = redo.pop()!;
      render();
    });
    back.disabled = !undo.length;
    forward.disabled = !redo.length;
    const add = button('Add layer', () => update([...stack, { recipe: 'rust', amount: 1, scale: 1, mask: 'edges' }]));
    add.disabled = stack.length >= 3;
    top.append(back, forward, add);
    const examples = make('select');
    examples.setAttribute('aria-label', 'Layer example');
    examples.add(new Option('Load example…', ''));
    stackExamples.forEach((s, i) => examples.add(new Option(s.name, String(i))));
    examples.onchange = () => {
      if (!examples.value) return;
      const { recipe, stack, years } = stackExamples[Number(examples.value)];
      change({ part: coat.part, recipe, stack, years, layers: coat.layers });
    };
    const time = make('div', '', 'setControls');
    time.append(
      slider('Years', coat.years ?? 0, 0, 80, 1, (years) => change({ ...coat, years })),
      examples,
    );
    panel.append(
      top,
      time,
      make(
        'small',
        phone
          ? 'Phone shows the base and first visible layer. High shows all four.'
          : 'High shows four materials. Put the most important layer first for phones.',
      ),
    );
    const active = visibleStack(stack, phone);
    const choose = (name: string, id: string, onChange: (s: string) => void) => {
      const select = make('select');
      select.setAttribute('aria-label', name);
      for (const r of MATERIAL_RECIPES) select.add(new Option(r.name, r.id));
      select.value = id;
      select.onchange = () => onChange(select.value);
      return select;
    };
    const base = make('section');
    base.append(
      make('strong', coat.baked ? 'Baked' : coat.finish ? 'Custom' : 'Base'),
      choose('Base material', coat.recipe, (recipe) =>
        change({ ...coat, recipe, finish: undefined, baked: undefined }),
      ),
    );
    panel.append(base);
    stack.forEach((s, i) => {
      const row = make('div', '', 'stackLayer');
      const actions = make('section'),
        num = i + 1;
      function patch(changes: Partial<Stratum>) {
        const next = stack.slice();
        next[i] = { ...s, ...changes };
        update(next);
      }
      function move(d: number) {
        const next = stack.slice();
        next.splice(i, 1);
        next.splice(i + d, 0, s);
        update(next);
      }
      const up = button('↑', () => move(-1)),
        down = button('↓', () => move(1));
      up.setAttribute('aria-label', 'Move layer ' + num + ' up');
      down.setAttribute('aria-label', 'Move layer ' + num + ' down');
      up.disabled = !i;
      down.disabled = i === stack.length - 1;
      actions.append(
        make('strong', String(num)),
        up,
        down,
        button(s.hidden ? 'Show' : 'Hide', () => patch({ hidden: !s.hidden })),
        button('Remove', () => update(stack.filter((x) => x !== s))),
      );
      const mask = make('select');
      mask.setAttribute('aria-label', 'Mask ' + num);
      for (const k of masks)
        mask.add(
          new Option(
            k === 'above' ? 'From above' : k === 'paint' ? 'Paint by hand' : k[0].toUpperCase() + k.slice(1),
            k,
          ),
        );
      mask.value = s.mask;
      mask.onchange = () => patch({ mask: mask.value as Stratum['mask'] });
      const pair = make('section');
      pair.append(
        choose('Material ' + num, s.recipe, (recipe) => patch({ recipe, finish: undefined })),
        mask,
      );
      const ranges = make('div', '', 'setControls');
      ranges.append(
        slider('Amount ' + num, s.amount, 0, 1, 0.01, (amount) => patch({ amount })),
        slider('Scale ' + num, s.scale, 0.1, 10, 0.1, (scale) => patch({ scale })),
      );
      row.append(actions, pair, ranges);
      if (!active.includes(s)) row.append(make('small', s.hidden || !s.amount ? 'Hidden' : 'Visible on High'));
      if (s.mask === 'paint') {
        const cursor = cursors.get(i) ?? { x: brushSize >> 1, y: brushSize >> 1, erase: false };
        cursors.set(i, cursor);
        row.append(
          ...painter(s, cursor, (paint) => {
            const focused = document.activeElement?.matches('canvas:focus-visible');
            patch({ paint });
            if (focused) panel.querySelectorAll<HTMLElement>('.stackLayer')[i]?.querySelector('canvas')?.focus();
          }),
        );
      }
      row.append(
        button(s.finish ? 'Edit pictures' : 'Add pictures', () => {
          const copy: Coat = {
            recipe: s.recipe,
            part: '',
            layers: coat.layers,
            finish: structuredClone(s.finish ?? { plain: true, color: '#ffffff', tileMeters: 1, relief: 0.22 }),
          };
          editFinish(panel, copy, () => {});
          const accept = button('Use on layer ' + num, () => {
            if (!panel.hasAttribute('aria-busy')) patch({ finish: copy.finish });
          });
          panel.prepend(accept);
        }),
      );
      panel.append(row);
    });
    const message = make(
      'small',
      coat.baked
        ? 'Baked on this mesh. Undo to recover the sources before applying.'
        : 'For static boxes or meshes with unique UVs. Bakes visible color, surface response and height. Weather stays editable.',
    );
    const flatten = button('Bake visible layers', async () => {
      panel.setAttribute('aria-busy', 'true');
      panel.inert = true;
      const dialog = panel.closest('dialog')!;
      const actions = Array.from(
        dialog.querySelectorAll<HTMLButtonElement | HTMLSelectElement>(
          '[data-save],[data-apply],[data-shelf],[data-reset],select[aria-label="Apply to"]',
        ),
      );
      const disabled = actions.map((a) => a.disabled);
      actions.forEach((a) => (a.disabled = true));
      message.textContent = 'Baking textures…';
      let result: Coat | undefined;
      try {
        result = await bake(coat);
      } catch (e) {
        message.textContent = String(e);
      } finally {
        panel.inert = false;
        panel.removeAttribute('aria-busy');
        actions.forEach((a, i) => (a.disabled = disabled[i]));
      }
      if (result && panel.contains(flatten) && dialog.open) change(result);
    });
    flatten.disabled = !active.length;
    panel.append(flatten, message);
  }
  render();
}
