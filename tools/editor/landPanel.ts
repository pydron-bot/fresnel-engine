import {
  landTools,
  newLandShape,
  type LandTool,
  type LandPoint,
  type LandShape,
  type TownLand,
} from '../../src/experimental/townLand';
import type { roadView } from './roadView';
import type { RoadProject } from './roadProject';
import './land.css';

const title = (t: string) => t[0].toUpperCase() + t.slice(1);
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
const hints: Record<LandTool, string> = {
  hill: 'Tap the summit. Radius sets the footprint.',
  ridge: 'Draw the crest. Terrain rises towards the line.',
  valley: 'Draw the valley floor. The cut follows the existing ground.',
  terrace: 'Tap or draw a flat bench with soft edges. Height is absolute.',
  river: 'Draw the channel. Its bed is below the water level.',
  coast: 'Draw the shoreline. The sea is on your right as you draw. Reverse swaps banks.',
  ramp: 'Draw from start to finish. Height follows distance along the path.',
  noise: 'Paint rough ground. The same seed always gives the same pattern.',
  erode: 'Brush across a steep slope. Loose soil moves downhill inside the brush.',
  paint: 'Hand colour always wins over the rules.',
  erase: 'Brush away hand colour to reveal the current rules or original paint.',
};

export function landPanel(
  project: RoadProject,
  view: Awaited<ReturnType<typeof roadView>>,
  update: (fn: () => void) => boolean,
  map: () => void,
  notify: (s: string) => void,
) {
  const bar = document.createElement('nav');
  bar.id = 'landActions';
  bar.innerHTML = '<strong></strong><button>Cancel</button>';
  document.getElementById('actions')!.after(bar);
  const canvas = view.canvas,
    overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  overlay.id = 'landPreview';
  canvas.after(overlay);
  let selected = '',
    tool: LandTool = 'hill';
  let cancelDraw: (() => void) | undefined;
  function commit(change: (l: TownLand) => void) {
    return update(() =>
      project.edit((_, town) => {
        const land = (town.land ??= { shapes: [], rules: [] });
        change(land);
        if (!land.shapes.length && !land.rules.length) delete town.land;
        if (town.water === null && land.shapes.some((s) => s.tool === 'river' || s.tool === 'coast'))
          town.water = -1;
      }),
    );
  }
  function save(shape: LandShape) {
    const ok = commit((l) => {
      const index = l.shapes.findIndex((s) => s.id === shape.id);
      l.shapes[index < 0 ? l.shapes.length : index] = shape;
    });
    if (ok) selected = shape.id;
    return ok;
  }
  function draw(shape: LandShape, move: boolean) {
    const previous = shape.points;
    if (!move) shape.points = [];
    document.body.dataset.land = '';
    bar.querySelector('strong')!.textContent = title(shape.tool) + ' · ' + (move ? 'Drag to move' : 'Draw');
    const message = () =>
      notify(move ? 'Drag a dot to reshape, or drag elsewhere to move the whole shape.' : hints[shape.tool]);
    const controller = new AbortController();
    const signal = controller.signal;
    function preview() {
      overlay.replaceChildren();
      const pts = shape.points.map((p) => view.screen({ ...p, y: 0 }));
      if (!pts.length) return;
      const mark = (tag: string, attrs: Record<string, string | number>) => {
        const node = document.createElementNS(overlay.namespaceURI, tag);
        for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
        overlay.append(node);
      };
      const path = pts.map((a) => a.join(',')).join(' ');
      const tint = ['river', 'coast'].includes(shape.tool)
        ? '#66dfff'
        : shape.tool === 'paint'
          ? hex(shape.colour)
          : '#ffd172';
      const radius = Math.abs(
        view.screen({ x: shape.radius, z: 0, y: 0 })[0] - view.screen({ x: 0, z: 0, y: 0 })[0],
      );
      if (pts.length === 1) mark('circle', { cx: pts[0][0], cy: pts[0][1], r: radius, fill: tint, opacity: 0.4 });
      else
        mark('polyline', {
          points: path,
          fill: 'none',
          stroke: tint,
          'stroke-width': radius * 2,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          opacity: 0.4,
        });
      mark('polyline', { points: path, fill: 'none', stroke: '#16384d', 'stroke-width': 3 });
      pts.forEach(([cx, cy], i) =>
        mark('circle', { cx, cy, r: !i ? 7 : move ? 5 : 3, stroke: '#152c36', fill: i ? tint : '#fff' }),
      );
    }
    const resizer = new ResizeObserver(preview);
    resizer.observe(canvas);
    let stroke: { id: number; start: LandPoint; handle: number } | undefined;
    function stop() {
      controller.abort();
      resizer.disconnect();
      overlay.replaceChildren();
      delete document.body.dataset.land;
      cancelDraw = undefined;
      if (stroke && canvas.hasPointerCapture(stroke.id)) canvas.releasePointerCapture(stroke.id);
      stroke = undefined;
    }
    cancelDraw = () => {
      stop();
      map();
    };
    bar.querySelector('button')!.onclick = cancelDraw;
    window.addEventListener('blur', cancelDraw, { signal });
    const pick = (e: PointerEvent) => {
      const p = view.pick(e.clientX, e.clientY);
      const coord = (n: number) => Math.min(60, Math.max(-60, Math.round(n * 4) / 4));
      return { x: coord(p.x), z: coord(p.z) };
    };
    function drag(e: PointerEvent, final = false) {
      if (!stroke || e.pointerId !== stroke.id) return;
      const p = pick(e),
        pts = shape.points;
      if (move) {
        const { start, handle } = stroke;
        shape.points = previous.map((q, i) =>
          handle < 0 || handle === i ? { x: q.x + p.x - start.x, z: q.z + p.z - start.z } : q,
        );
      } else if (shape.tool === 'hill') shape.points = [p];
      else {
        const last = pts.at(-1)!;
        if (
          pts.length < 128 &&
          Math.hypot(last.x - p.x, last.z - p.z) >= (final ? 0.5 : Math.max(1.25, shape.radius * 0.35))
        )
          pts.push(p);
      }
      preview();
    }
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (stroke || !e.isPrimary) {
          cancelDraw?.();
          return;
        }
        const start = pick(e);
        const [cx, cy] = view.screen({ ...start, y: 0 });
        let handle = -1,
          dist = 19;
        if (move)
          previous.forEach((p, i) => {
            const [x, y] = view.screen({ ...p, y: 0 }),
              d = Math.hypot(x - cx, y - cy);
            if (d < dist) {
              dist = d;
              handle = i;
            }
          });
        else shape.points = [start];
        stroke = { id: e.pointerId, start, handle };
        canvas.setPointerCapture(e.pointerId);
        preview();
      },
      { signal },
    );
    canvas.addEventListener('pointermove', (e) => drag(e), { signal });
    canvas.addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerId !== stroke?.id) return;
        drag(e, true);
        stop();
        if (save(shape)) notify(shape.id + ' · ' + title(shape.tool) + ' saved. Open Land to edit it.');
      },
      { signal },
    );
    canvas.addEventListener('pointercancel', cancelDraw, { signal });
    canvas.addEventListener(
      'lostpointercapture',
      () => {
        if (stroke) cancelDraw?.();
      },
      { signal },
    );
    preview();
    message();
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (!cancelDraw) return;
      if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')) {
        e.stopImmediatePropagation();
        e.preventDefault();
        cancelDraw();
      }
    },
    true,
  );
  return () => {
    map();
    const dialog = document.createElement('dialog');
    dialog.className = 'town-sheet land-sheet';
    const land = project.town.land ?? { shapes: [], rules: [] };
    let n = 1;
    while (land.shapes.some((s) => s.id === 'L' + n)) n++;
    dialog.innerHTML = `
      <header><h2>Land</h2><button id="leaveLand">Close</button><button id="saveLand">Draw</button></header>
      <p role="status" id="landError"></p>
      <nav><button id="shapesTab">Shapes & brushes</button><button id="rulesTab">Paint rules</button></nav>
      <section id="shapeForm">
      <label>Shape<select id="shape"><option value="">+ New shape</option></select></label>
      <label>Tool<select id="landTool"></select></label><p id="landHint"></p>
      <label>Radius (m)<input type="number" id="radiusLand" min="1" max="60" step=".25"></label>
      <label><span></span><input type="number" id="amountLand" step=".25"></label>
      <label>End (m)<input type="number" id="endLand" min="-12" max="12" step=".25"></label>
      <label>Seed<input type="number" id="seedLand" min="0" step="1"></label>
      <label>Colour<input type="color" id="paintLand"></label>
      <div id="shapeButtons"><button id="moveLand">Move points</button><button id="redrawLand">Redraw</button><button id="reverseLand">Reverse</button><button id="deleteLand">Delete</button></div>
      </section>
      <section id="ruleForm" hidden>
      <p>Paint matches both ranges. Later rules win. Hand paint stays on top.</p>
      <label>Rule<select id="rule"><option value="-1">+ New rule</option></select></label>
      <label>Colour<input type="color" id="ruleColour"></label>
      <label>Min height (m)<input type="number" step=".25" id="low"></label>
      <label>Max height (m)<input type="number" step=".25" id="high"></label>
      <label>Min slope (°)<input type="number" id="gentle"></label>
      <label>Max slope (°)<input type="number" id="steep"></label>
      <button id="deleteRule">Delete rule</button>
      </section>`;
    document.body.append(dialog);
    const el = (s: string) => dialog.querySelector<HTMLButtonElement>('#' + s)!;
    const field = (s: string) => dialog.querySelector<HTMLInputElement>('#' + s)!;
    const select = (s: string) => dialog.querySelector<HTMLSelectElement>('#' + s)!;
    const num = (s: string) => field(s).valueAsNumber;
    const colour = (s: string) => parseInt(field(s).value.slice(1), 16);
    const shapes = select('shape'),
      tools = select('landTool'),
      rules = select('rule');
    for (const s of land.shapes) shapes.add(new Option(s.id + ' · ' + title(s.tool), s.id));
    for (const t of landTools) tools.add(new Option(title(t), t));
    land.rules.forEach((r, i) => rules.add(new Option(i + 1 + ' · ' + hex(r.colour), String(i))));
    let paint = false;
    const current = () => land.shapes.find((s) => s.id === shapes.value);
    function refresh() {
      const s = current() ?? newLandShape('L' + n, tool);
      tools.disabled = !!current();
      tools.value = s.tool;
      el('landHint').textContent = hints[s.tool];
      el('shapeButtons').hidden = !current();
      el('reverseLand').hidden = s.points.length < 2;
      el('saveLand').textContent = paint || current() ? 'Apply' : 'Draw';
      const amount = field('amountLand');
      amount.previousElementSibling!.textContent =
        (
          {
            ramp: 'Start (m)',
            terrace: 'Level (m)',
            ridge: 'Rise (m)',
            hill: 'Rise (m)',
            river: 'Depth (m)',
            valley: 'Depth (m)',
            coast: 'Depth (m)',
          } as Record<string, string>
        )[s.tool] ?? 'Strength';
      amount.parentElement!.hidden = ['paint', 'erase'].includes(s.tool);
      field('endLand').parentElement!.hidden = s.tool !== 'ramp';
      field('paintLand').parentElement!.hidden = s.tool !== 'paint';
      field('seedLand').parentElement!.hidden = s.tool !== 'noise';
      field('paintLand').value = hex(s.colour);
      for (const k of ['radius', 'amount', 'seed', 'end'] as const) field(k + 'Land').value = String(s[k]);
    }
    function showRule() {
      const r = land.rules[Number(rules.value)] ?? { low: 1, high: 12, gentle: 0, steep: 90, colour: 0xa5bb67 };
      field('ruleColour').value = hex(r.colour);
      for (const k of ['low', 'high', 'gentle', 'steep'] as const) field(k).value = String(r[k]);
      el('deleteRule').hidden = rules.value === '-1';
    }
    function tab(isRule: boolean) {
      paint = isRule;
      el('shapeForm').hidden = paint;
      el('ruleForm').hidden = !paint;
      el('rulesTab').setAttribute('aria-pressed', String(paint));
      el('shapesTab').setAttribute('aria-pressed', String(!paint));
      el('saveLand').textContent = paint || current() ? 'Apply' : 'Draw';
    }
    function finish(ok: boolean) {
      if (ok) dialog.close();
      else el('landError').textContent = document.getElementById('msg')!.textContent;
    }
    function shape(): LandShape {
      return {
        ...(current() ?? newLandShape('L' + n, tool)),
        radius: num('radiusLand'),
        amount: num('amountLand'),
        end: num('endLand'),
        seed: num('seedLand'),
        colour: colour('paintLand'),
      };
    }
    function begin(move: boolean) {
      const s = shape();
      if (
        ![s.radius, s.amount, s.end, s.seed].every(Number.isFinite) ||
        s.radius < 1 ||
        s.radius > 60 ||
        Math.abs(s.amount) > 12 ||
        Math.abs(s.end) > 12 ||
        s.seed < 0 ||
        !Number.isInteger(s.seed) ||
        s.seed > 4294967295
      ) {
        el('landError').textContent = 'Use radius 1–60 m, levels −12 to 12 m and a whole seed.';
        return;
      }
      dialog.close();
      draw(s, move);
    }
    el('saveLand').onclick = () => {
      if (paint) {
        const i = Number(rules.value);
        finish(
          commit((l) => {
            l.rules[i < 0 ? l.rules.length : i] = {
              low: num('low'),
              high: num('high'),
              gentle: num('gentle'),
              steep: num('steep'),
              colour: colour('ruleColour'),
            };
          }),
        );
      } else if (current()) finish(save(shape()));
      else begin(false);
    };
    el('deleteRule').onclick = () => finish(commit((l) => l.rules.splice(Number(rules.value), 1)));
    el('deleteLand').onclick = () =>
      finish(
        commit((l) => {
          l.shapes = l.shapes.filter((s) => s.id !== shapes.value);
        }),
      );
    el('reverseLand').onclick = () => {
      const s = shape();
      s.points = [...s.points].reverse();
      finish(save(s));
    };
    el('moveLand').onclick = () => begin(true);
    el('redrawLand').onclick = () => begin(false);
    el('rulesTab').onclick = () => tab(true);
    el('shapesTab').onclick = () => tab(false);
    shapes.onchange = refresh;
    rules.onchange = showRule;
    tools.onchange = () => {
      tool = tools.value as LandTool;
      refresh();
    };
    el('leaveLand').onclick = () => dialog.close();
    if (land.shapes.some((s) => s.id === selected)) shapes.value = selected;
    showRule();
    refresh();
    tab(false);
    dialog.onclose = () => dialog.remove();
    dialog.showModal();
  };
}
