import { strokePoint } from './streetStroke';
import {
  layoutRoads,
  roadGround,
  roadStyles,
  type RoadPoint,
  type RoadStyle,
} from '../../src/experimental/worldRoads';
import { townSource } from './townSite';
import { RoadProject, valleyRoads } from './roadProject';
import { roadView } from './roadView';

import {
  streetFrontage,
  docksideTown,
  harbourTown,
  emptyTown,
  townLimits,
  type TownDocument,
} from '../../src/experimental/town';
import { landPanel } from './landPanel';
import { townGestures } from './townGestures';
import { townPanel } from './townPanel';

const sample = new URLSearchParams(location.search).get('world');
const blank = sample === 'blank';
const docks = sample === 'dockside';
const harbour = sample === 'town' || docks;
const key = docks
  ? 'fresnel.dockside.v1'
  : blank
    ? 'fresnel.blank-town.v1'
    : harbour
      ? 'fresnel.harbour-town.v1'
      : 'fresnel.trail-roads.v1';
export async function startRoads() {
  const title = docks ? 'Dockside' : blank ? 'New town' : harbour ? 'Harbour town' : 'Trail Valley';
  document.title = title + ' · Studio Roads';
  document.body.innerHTML = `
 <style>
 body{grid-template-rows:auto minmax(0,1fr) auto;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
 #tools,#actions{display:flex;align-items:center;gap:5px;padding:6px;background:var(--panel);overflow-x:auto;white-space:nowrap}
 body[data-walk] #tools, body[data-walk] #viewport+div{display:none}
 body[data-walk] #viewport{grid-row:1/-1}
 #walk{color:var(--accent)}
 #tools b {color:var(--accent);letter-spacing:.12em;margin:0 12px}
 #tools a{display:grid;place-items:center;text-decoration:none;color:var(--text);height:44px;min-width:44px;font-size:23px}
 #tools select{max-width:110px}
 #overlay{position:absolute;inset:0;pointer-events:none;width:100%;height:100%}
 #wheel{position:absolute;inset:auto 12px 12px;justify-content:space-between}
 #wheel:not([hidden]){display:flex}
 #wheel button{width:78px;height:60px;font-size:23px;touch-action:none}
 #wheel button:active,#tools [aria-pressed=true],#actions [aria-pressed=true]{background:var(--accent);color:#152331}
 #msg{position:static;max-width:100%;display:block;text-align:center; padding:5px 6px;font-size:13px;color:var(--accent)}
 #settings {width:min(390px,95%);border-radius:16px;border:1px solid var(--line);background:var(--panel);color:var(--text);max-height:92dvh}
 #settings label{display:flex;justify-content:space-between;align-items:center;min-height:44px}
 #settings input{width:45%;min-height:40px}
 #settings input[type=checkbox]{width:28px}
 #settings::backdrop{background:#07101bb0}
 #settings h2{margin:0 0 8px}
 #settings button{margin:6px 3px 0}
 #settings #apply{background:var(--accent);color:#152331}
 #actions{justify-content:safe center}
 @media(max-width:590px){#tools b{display:none} #tools,#actions{gap:4px;padding:4px} #tools button,#actions button,#tools select{padding:0 8px}}
 #actions button[hidden]{display:none}
 #town,#land{color:var(--accent)}
 #actions,#tools{scrollbar-width:thin}
 #actions>* , #tools>* {flex-shrink:0}
 #tools select{min-width:50px}
 body[data-live] #actions :is(#insert,#remove){display:none}
 @media(max-width:500px){#actions,#tools{flex-wrap:wrap;justify-content:center}#tools select{max-width:87px}#actions button,#tools button,#tools a,#tools select{font-size:13px;min-height:40px;min-width:36px}}
 @media(max-width:460px){
 #tools{display:grid;grid-template-columns:44px minmax(70px,1fr) 44px 44px;grid-template-areas:"back road undo redo" "new new new new";gap:4px}
 #tools a{grid-area:back}#tools select{grid-area:road;width:100%;max-width:none}
 #undo{grid-area:undo}#redo{grid-area:redo}
 #tools .tools-group{grid-area:new;display:flex;gap:4px}#tools .tools-group button{flex:1;min-height:42px}
 }
 @media(min-width:461px){#tools .tools-group{display:contents}}
 </style>
 <nav id="tools">
 <a href="?world=sample${location.search.includes('webgl') ? '&webgl' : ''}" aria-label="Back to Worlds">‹</a>
 <b>${title.toUpperCase()}</b>
 <select aria-label="Road" id="which"></select>
 <div class="tools-group"><button id="new">+ Road</button>
 <button id="style">Style</button><button id="town">Town</button><button id="land">Land</button><button id="wood">Wood</button></div>
 <button id="undo" aria-label="Undo">↶</button><button id="redo" aria-label="Redo">↷</button>
 </nav>
 <div id="viewport"><svg id="overlay"></svg>
 <div id="wheel" hidden><button value="-1" aria-label="Steer left">◀</button><button value="1" aria-label="Steer right">▶</button></div></div>
 <div><div id="deck" hidden><label><input type="checkbox" id="lockLevel">Level</label> <input type="number" id="deckHeight" value="0" step=".25" min="-10" max="10" aria-label="Locked height"> m <label><input id="autoFront" type="checkbox">Fill street</label></div><span id="msg" role="status">Opening ${title}…</span>
 <nav id="actions"><button id="edit">Edit</button><button id="play">Play</button><button id="walk" hidden>Walk</button><button id="light">Dusk</button><input aria-label="Hour" type="range" id="hour" min="13" max="20" step=".25" value="13" style="width:66px;accent-color:var(--accent)"><button id="eye" hidden>Street</button><button id="insert">+ Point</button><button id="remove">− Point</button><button id="orbit">Orbit</button><button id="drive">Drive</button></nav></div>
 <dialog id="settings">
 <h2>Road profile</h2>
 <label>Preset<select id="preset"><option value="">Custom</option>${Object.keys(roadStyles)
   .map((k) => '<option>' + k + '</option>')
   .join('')}</select></label>
 ${[
   ['width', 'Width', 3, 16, 0.5],
   ['lanes', 'Lanes', 1, 4, 1],
   ['sidewalk', 'Sidewalk', 0, 3, 0.5],
   ['threshold', 'Bridge / tunnel', 1, 8, 0.5],
   ['height', 'Point level', -10, 10, 0.25],
 ]
   .map(
     ([id, name, lo, hi, step]) =>
       `<label>${name} <output id="o${id}"></output><input id="${id}" type="range" min="${lo}" max="${hi}" step="${step}"></label>`,
   )
   .join('')}
 <label>Curbs<input id="curb" type="checkbox"></label>
 <label>Guard rails<input id="rails" type="checkbox"></label>
 <button id="apply">Apply</button><button id="cancel">Cancel</button><button id="delete">Delete road</button><button id="reset">Restore sample</button>
 </dialog>`;
  const get = <E extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as E;
  const which = get<HTMLSelectElement>('which'),
    settings = get<HTMLDialogElement>('settings'),
    overlay = document.querySelector<SVGElement>('#overlay')!;
  const notify = (s: string) => (get('msg').textContent = s);
  const site = harbour ? 'coast' : blank ? 'flat' : 'valley';
  const source = townSource(site);
  const original: TownDocument = blank
    ? { roads: [], town: emptyTown() }
    : harbour
      ? docks
        ? docksideTown()
        : harbourTown()
      : { roads: valleyRoads(), town: emptyTown() };
  function restoreSample() {
    update(() =>
      project.edit((ds, town) => {
        ds.splice(0, ds.length, ...structuredClone(original.roads));
        delete town.land;
        Object.assign(town, structuredClone(original.town));
      }),
    );
  }
  let project: RoadProject,
    saved: string | null = null,
    warning = '',
    blocked = '';
  try {
    saved = localStorage.getItem(key);
    const file = saved === null ? original : JSON.parse(saved);
    const doc = Array.isArray(file) ? { roads: file, town: emptyTown() } : file;
    if (!Array.isArray(doc.roads) || !doc.town) throw Error('Invalid town');
    project = new RoadProject(source, doc.roads, doc.town);
  } catch {
    if (saved !== null) {
      try {
        localStorage.setItem(key + '.unreadable.' + Date.now(), saved);
        warning = 'Unreadable roads backed up. Showing the sample.';
      } catch {
        blocked = 'Could not back up unreadable roads. Saving paused.';
      }
    } else blocked = 'Storage unavailable. Changes stay in this tab.';
    project = new RoadProject(source, original.roads, original.town);
  }
  function changedElsewhere() {
    blocked = 'Roads changed in another tab. Saving paused. Reload to see changes.';
    notify(blocked);
  }
  window.addEventListener('storage', (e) => {
    if ((e.key === key || e.key === null) && e.storageArea === localStorage) changedElsewhere();
  });
  const v = await roadView(get('viewport'), project, notify);
  let road = 0,
    point = 0,
    draft: RoadPoint[] | null = null,
    adding = false;
  const current = () => project.designs[road];
  const d2 = (a: RoadPoint, b: RoadPoint) => Math.hypot(a.x - b.x, a.z - b.z);
  const lock = get<HTMLInputElement>('lockLevel'),
    level = get<HTMLInputElement>('deckHeight'),
    auto = get<HTMLInputElement>('autoFront');
  auto.checked = lock.checked = blank || harbour;
  function deckHeight() {
    return Math.max(-10, Math.min(10, level.valueAsNumber || 0));
  }
  const newStyle = () => ({ ...roadStyles.Street, ...(lock.checked ? { threshold: 1.5 } : {}) });
  function handles(pts = draft ?? current()?.points ?? []) {
    overlay.replaceChildren();
    if (v.mode !== 'edit') return;
    const coords = pts.map(v.screen);
    const put = (name: string, attrs: Record<string, string | number>) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', name);
      for (const [k, value] of Object.entries(attrs)) node.setAttribute(k, String(value));
      overlay.append(node);
    };
    for (const r of project.layout.roads) {
      const line = r.line.filter((q) => q.section === 'tunnel');
      for (let i = 1; i < line.length; i++) {
        if (line[i].s - line[i - 1].s > 1.5 || Math.floor(line[i].s / 2) % 2) continue;
        put('polyline', {
          points: [line[i - 1], line[i]].map((p) => v.screen(p).join(',')).join(' '),
          stroke: '#d5f7ff',
          'stroke-width': 2,
          fill: 'none',
        });
      }
    }
    if (draft || pts !== current()?.points)
      put('polyline', {
        points: coords.map((p) => p.join(',')).join(' '),
        stroke: '#123943',
        'stroke-width': 3,
        fill: 'none',
      });
    if (draft && pts.length >= 2) {
      try {
        const { line } = layoutRoads(project.town.land ? project.plan.tiles : source, [
          { id: 'preview', style: newStyle(), points: pts },
        ]).roads[0];
        const segments: string[] = [];
        for (let i = 1; i < line.length; i++)
          if (line[i].section === 'bridge') {
            segments.push('M' + v.screen(line[i - 1]).join(',') + 'L' + v.screen(line[i]).join(','));
          }
        if (segments.length) {
          put('path', {
            id: 'bridgePreview',
            d: segments.join(' '),
            stroke: '#ffc165',
            'stroke-width': 11,
            fill: 'none',
          });
          put('path', { d: segments.join(' '), stroke: '#20516a', 'stroke-width': 6, fill: 'none' });
        }
      } catch {
        /* Finish gives the alignment error once the gesture is complete. */
      }
    }
    for (const [i, [cx, cy]] of coords.entries())
      put('circle', {
        cx,
        cy,
        r: i === point ? 10 : 7,
        fill: i === point ? '#ffbb56' : '#63ffe3',
        stroke: '#122736',
        'stroke-width': 2,
      });
  }
  function ui() {
    clearTownSelection();
    road = Math.max(0, Math.min(road, project.designs.length - 1));
    point = Math.max(0, Math.min(point, (current()?.points.length ?? 1) - 1));
    which.replaceChildren(...project.designs.map((d, i) => new Option(d.id, String(i))));
    which.value = String(road);
    which.disabled = !current() || !!draft;
    get('undo').disabled = !project.canUndo && !draft;
    get('redo').disabled = !project.canRedo || !!draft;
    get('deck').hidden = !draft;
    get('new').textContent = draft ? 'Finish' : '+ Road';
    for (const id of ['insert', 'drive', 'remove']) get(id).disabled = !current() || !!draft;
    get('style').textContent = current() ? 'Style' : 'Restore';
    get('style').disabled = !!draft;
    get('remove').disabled ||= current()?.points.length <= 2;
    for (const id of ['edit', 'orbit', 'drive']) get(id).setAttribute('aria-pressed', String(v.mode === id));
    get('insert').setAttribute('aria-pressed', String(adding));
    get('walk').hidden = get('eye').hidden = v.mode !== 'play';
    get('town').disabled = get('land').disabled = get('wood').disabled = !!draft;
    document.body.toggleAttribute('data-live', v.mode === 'play');
    get('play').setAttribute('aria-pressed', String(v.mode === 'play'));
    handles();
    if (v.mode === 'play')
      return notify(
        blocked ||
          warning ||
          title +
            ' · ' +
            v.metrics.cars +
            ' cars · ' +
            v.metrics.walkers +
            ' walkers · ' +
            project.plan.houses.length +
            ' homes',
      );
    const r = project.layout.roads[road];
    notify(
      blocked ||
        warning ||
        (draft
          ? 'Tap points or draw a line. Finish saves. Edit cancels.'
          : adding
            ? 'Tap the road to insert a point.'
            : v.mode === 'orbit'
              ? 'Drag to orbit · Pinch or scroll to zoom'
              : r
                ? r.id +
                  ' · ' +
                  Math.round(r.line.at(-1)!.s) +
                  ' m · Point ' +
                  (point + 1) +
                  ' · ' +
                  r.points[point].y.toFixed(2) +
                  ' m · Drag to move'
                : 'Tap + Road to begin.'),
    );
  }
  const strokes: number[] = [];
  function map() {
    // The map takes the walking controls away, so their full-screen layout goes too.
    document.body.removeAttribute('data-walk');
    drag = undefined;
    strokes.length = 0;
    draft = null;
    adding = false;
    v.change('edit');
    ui();
  }
  function update(action: () => void) {
    try {
      action();
    } catch (e) {
      notify((e as Error).message);
      handles();
      return false;
    }
    // Draw first. A town that can't be drawn must not be what opens next time.
    v.rebuild();
    if (!blocked) {
      try {
        // Also check before writing in case the storage event is still queued.
        if (localStorage.getItem(key) !== saved) changedElsewhere();
        else {
          const next = JSON.stringify(
            !harbour && JSON.stringify(project.town) === JSON.stringify(emptyTown())
              ? project.designs
              : project.document,
          );
          localStorage.setItem(key, next);
          saved = next;
          warning = '';
        }
      } catch {
        warning = 'Storage unavailable · Changes stay in this tab';
      }
    }
    map();
    return true;
  }
  function modify(fn: (d: ReturnType<typeof current>) => void) {
    return update(() => project.edit((ds) => fn(ds[road])));
  }
  which.onchange = () => {
    road = Number(which.value);
    point = 0;
    map();
  };
  // After dragging on the canvas Chromium can suppress the compatibility click
  // on the next tap. Commit a stationary touch on release and consume that click.
  for (const button of document.querySelectorAll('nav button')) {
    if (!(button instanceof HTMLButtonElement)) continue;
    let start: Touch | undefined;
    button.addEventListener(
      'touchstart',
      (e) => {
        start = e.touches.length === 1 ? e.touches[0] : undefined;
      },
      { passive: true },
    );
    button.addEventListener(
      'touchend',
      (e) => {
        const t = e.changedTouches[0];
        if (!start || e.touches.length || t.identifier !== start.identifier || !e.cancelable) return;
        if (
          Math.hypot(t.clientX - start.clientX, t.clientY - start.clientY) > 10 ||
          document.elementFromPoint(t.clientX, t.clientY) !== button
        )
          return;
        e.preventDefault();
        button.click();
      },
      { passive: false },
    );
  }
  get('edit').onclick = map;
  const eyes = ['above', 'street', 'car'] as const;
  let eye = 0;
  function play() {
    if (draft) return notify('Finish or cancel the road first.');
    v.play(eyes[eye]);
    get('eye').textContent = ['Street', 'Car', 'Above'][eye];
    ui();
  }
  get('play').onclick = play;
  get('walk').onclick = () => {
    if (
      v.walk(() => {
        document.body.removeAttribute('data-walk');
        play();
      })
    ) {
      document.body.setAttribute('data-walk', '');
    } else notify('Leave dry land for a starting place.');
  };
  get('eye').onclick = () => {
    eye = (eye + 1) % eyes.length;
    play();
  };
  const hour = get<HTMLInputElement>('hour');
  function setHour(value: number) {
    hour.value = String(value);
    hour.setAttribute('aria-valuetext', Math.floor(value) + ' hours ' + Math.round((value % 1) * 60) + ' minutes');
    get('light').textContent = value >= 18 ? 'Day' : 'Dusk';
    v.setHour(value);
  }
  hour.oninput = () => setHour(hour.valueAsNumber);
  get('light').onclick = () => setHour(hour.valueAsNumber >= 18 ? 13 : 20);
  get('land').onclick = landPanel(project, v, update, map, notify);
  get('town').onclick = () => townPanel(project, current()?.id, update, notify, hour.valueAsNumber, title, site);

  for (const mode of ['orbit', 'drive'] as const)
    get(mode).onclick = () => {
      if (draft) return notify('Finish or cancel the road first.');
      adding = false;
      v.change(mode, project.layout.roads[road]);
      ui();
    };
  get('undo').onclick = () => {
    if (draft) {
      if (drag) cancel();
      else draft.length = strokes.pop() ?? 0;
      if (!draft.length) map();
      else ui();
      return;
    }
    cancel();
    update(() => project.undo());
  };
  get('redo').onclick = () => update(() => project.redo());
  lock.onchange = level.oninput = () => {
    if (!draft) return;
    if (lock.checked) for (const p of draft) p.y = deckHeight();
    handles();
  };
  get('new').onclick = () => {
    if (!draft) {
      map();
      draft = [];
      ui();
      return;
    }
    if (draft.length < 2) return notify('Add at least two points.');
    const next = { id: project.newId(), style: newStyle(), points: draft };
    if (
      update(() =>
        project.edit((ds, t) => {
          ds.push(next);
          if (auto.checked) t.fronts.push(streetFrontage(next.id));
        }),
      )
    ) {
      road = project.designs.length - 1;
      point = 0;
      ui();
      const empty = !project.plan.houses.some((h) => h.id.startsWith(next.id + '/'));
      if (project.plan.full && auto.checked && !blocked && !warning)
        notify(
          townLimits.houses +
            ' of ' +
            townLimits.houses +
            ' buildings stand. ' +
            next.id +
            (empty ? ' stays empty.' : ' is only partly filled.'),
        );
    }
  };
  get('insert').onclick = () => {
    const on = !adding;
    map();
    adding = on;
    ui();
  };
  get('remove').onclick = () => modify((d) => d.points.splice(point, 1));
  const input = (id: string) => get<HTMLInputElement>(id);
  const fields = ['width', 'lanes', 'sidewalk', 'threshold'] as const;
  const preset = get<HTMLSelectElement>('preset');
  function labels() {
    for (const k of [...fields, 'height']) get('o' + k).textContent = input(k).value + (k === 'lanes' ? '' : ' m');
  }
  function setStyle(h: RoadStyle) {
    for (const k of fields) input(k).value = String(h[k]);
    for (const k of ['rails', 'curb'] as const) input(k).checked = h[k];
    labels();
  }
  settings.oninput = (e) => {
    if (e.target !== preset && e.target !== input('height')) preset.value = '';
    labels();
  };
  preset.onchange = () => {
    if (preset.value) setStyle(roadStyles[preset.value]);
  };
  get('style').onclick = () => {
    map();
    const d = current();
    if (!d) {
      restoreSample();
      return;
    }
    preset.value =
      Object.keys(roadStyles).find((k) => JSON.stringify(roadStyles[k]) === JSON.stringify(d.style)) ?? '';
    input('height').value = String(d.points[point].y);
    setStyle(d.style);
    settings.showModal();
  };
  get('apply').onclick = () => {
    settings.close();
    modify((d) => {
      for (const k of fields) d.style[k] = input(k).valueAsNumber;
      for (const k of ['rails', 'curb'] as const) d.style[k] = input(k).checked;
      d.points[point].y = input('height').valueAsNumber;
    });
  };
  get('cancel').onclick = () => settings.close();
  get('delete').onclick = () => {
    settings.close();
    update(() => project.edit((ds) => ds.splice(road, 1)));
  };
  get('reset').onclick = () => {
    settings.close();
    restoreSample();
  };

  const clearTownSelection = townGestures(
    project,
    v,
    update,
    map,
    notify,
    () => v.mode === 'edit' && !draft && !adding && !drag && !document.body.hasAttribute('data-land'),
  );
  const canvas = v.canvas;
  let drag: { id: number; start: RoadPoint; before: number; points: RoadPoint[] } | undefined;
  function pick(e: PointerEvent) {
    const { x, z } = v.pick(e.clientX, e.clientY);
    if (Math.max(Math.abs(x), Math.abs(z)) > 59) return;
    if (draft && lock.checked) return { x, y: deckHeight(), z };
    return {
      x,
      z,
      y: Math.max(
        -10,
        Math.min(10, Math.round(roadGround(project.town.land ? project.plan.tiles : source, x, z) * 4) / 4),
      ),
    };
  }
  function cancel() {
    if (drag && draft) draft.length = drag.before;
    drag = undefined;
    handles();
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (v.mode !== 'edit' || document.body.hasAttribute('data-land')) return;
    if (drag || !e.isPrimary) {
      cancel();
      return;
    }
    const p = pick(e);
    if (!p) return notify('Stay inside the nine tiles.');
    const d = current();
    if (adding && d) {
      let cost = Infinity,
        k = 0,
        best = p;
      for (let i = 1; i < d.points.length; i++) {
        const a = d.points[i - 1],
          b = d.points[i];
        const t = Math.max(
          0,
          Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / d2(a, b) ** 2),
        );
        const m = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t };
        if (d2(m, p) < cost) {
          cost = d2(m, p);
          k = i;
          best = m;
        }
      }
      if (cost > 10) return notify('Tap closer to the road.');
      if (modify((r) => r.points.splice(k, 0, { ...p, y: Math.round(best.y * 4) / 4 }))) {
        point = k;
        ui();
      }
      return;
    }
    if (!draft) {
      let nearest = 23,
        n = -1;
      for (const [i, q] of (d?.points ?? []).entries()) {
        const [x, y] = v.screen(q),
          dist = Math.hypot(x - e.offsetX, y - e.offsetY);
        if (dist < nearest) {
          nearest = dist;
          n = i;
        }
      }
      if (n < 0) {
        let closest = 6;
        for (const [i, r] of project.layout.roads.entries())
          for (const q of r.line) {
            const dist = d2(p, q);
            if (dist < closest) {
              road = i;
              point = 0;
              closest = dist;
            }
          }
        ui();
        return;
      }
      point = n;
      ui();
    }
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, start: p, before: draft?.length ?? 0, points: draft ?? structuredClone(d.points) };
    if (draft) strokePoint(draft,p,'down');
    handles();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const p = pick(e);
    if (!p) return;
    if (draft) {
      strokePoint(draft,p,'move');
    } else {
      const q = current().points[point];
      drag.points[point] = { x: q.x + p.x - drag.start.x, z: q.z + p.z - drag.start.z, y: q.y };
    }
    handles(drag.points);
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const { points, start, before } = drag;
    drag = undefined;
    const p = pick(e);
    if (draft) {
      if (p) strokePoint(draft,p,'up');
      if (draft.length > before) strokes.push(before);
      handles();
      return;
    }
    if (p && d2(p, start) > 0.35) {
      const q = current().points[point];
      points[point] = { x: q.x + p.x - start.x, z: q.z + p.z - start.z, y: q.y };
      modify((d) => (d.points = points));
    } else handles();
  });
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('lostpointercapture', cancel);
  window.addEventListener('keydown', (e) => {
    // On foot or driving, Escape belongs to the walking controls and there is nothing on screen to undo.
    if (document.querySelector('dialog[open]') || document.body.hasAttribute('data-walk')) return;
    if (e.key === 'Escape' && !e.repeat) map();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      get(e.shiftKey ? 'redo' : 'undo').click();
    }
  });
  new ResizeObserver(() => requestAnimationFrame(() => handles())).observe(canvas);
  v.rebuild();
  if (harbour) play();
  else map();
  if (new URLSearchParams(location.search).has('probe')) Object.assign(window, { __roads: { project, view: v } });
}
