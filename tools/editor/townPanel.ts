import { resizeTownHouse, streetFrontage, townKinds, townLimits, type TownKind } from '../../src/experimental/town';
import type { RoadProject } from './roadProject';
import { townBytes, townFile, readTown } from '../../src/experimental/townFile';
import './town.css';
import { previewFront } from './townPreview';

export function townPanel(
  project: RoadProject,
  road: string | undefined,
  update: (fn: () => void) => boolean,
  notify: (s: string) => void,
  hour: number,
  title: string,
  site: import('./townSite').TownSite,
) {
  const panel = document.createElement('dialog');
  panel.className = 'town-sheet';
  let t = structuredClone(project.town);
  const f = t.fronts.find((v) => v.road === road) ?? streetFrontage(road ?? '');
  const kinds = townKinds.map((k) => '<option>' + k + '</option>').join('');
  panel.innerHTML = `
 <header><h2>Town</h2><button id="closeTown">Cancel</button><button id="saveTown">Apply</button></header>
 <p id="townError" role="status"></p>
 <details><summary>Town files</summary>
 <p>Save the editable sketch or build it for a game. Open a sketch on its original terrain.</p>
 <button id="exportTown">Export playable town</button>
 <p>Unzip and serve the folder on any web server. Uses the last applied changes and current hour.</p>
 <button id="sketch">Save sketch</button><button id="gameFile">Build for game</button>
 <button id="openTown">Open sketch</button><input type="file" id="townFile" accept=".json" hidden>
 </details>
 <button id="newTown">New town</button> <span>Clear this site · one undo</span>
 <h3>In Play</h3>
 <label>Cars <output></output><input id="cars" type="range" min="0" max="32"></label>
 <label>People <output></output><input id="people" type="range" min="0" max="48"></label>
 <p>Road length and sidewalk space limit how many can join.</p>
 <details id="front"><summary>Along <span id="frontName"></span></summary>
 <div id="lotPlan"><canvas aria-label="Preview of the selected street and lots"></canvas><output></output></div>
 <label>Street style<select id="streetMix"><option value="custom">Custom</option><option value="homes">Harbour</option><option value="dock">Dockside</option></select></label>
 <label>Build on<select id="side"><option value="0">Both sides</option><option value="-1">Left</option><option value="1">Right</option></select></label>
 <p>Looking from the first point towards the last. Tap kinds in the order to repeat them. Clear for no houses.</p>
 <div id="kinds"></div>
 <label>Setback (m)<input id="back" type="number" min="0" max="12" step=".5"></label>
 <p>Spacing in metres. Use zero to leave a row out.</p>
 <label>Lamps<input id="lamps" type="number"></label>
 <label>Signs<input id="signs" type="number"></label>
 <label>Trees<input id="trees" type="number"></label>
 <button id="unfill">Clear frontage</button>
 </details>
 <details><summary>Individual houses</summary>
 <p>Choose a house, change its kind, colour or position and pin it. It stays put when its road moves. Release to follow the road again.</p>
 <label>House<select id="house"></select></label>
 <label>Kind<select id="kind">${kinds}</select></label>
 <label>Colour<input type="number" id="paint" min="0" max="5"></label>
 <label>East (m)<input type="number" id="east" step=".25"></label>
 <label>South (m)<input type="number" id="south" step=".25"></label>
 <button id="pin">Pin changes</button><button id="release">Release</button>
 </details>
 <details><summary>Woodland</summary>
 <label>Area<select id="area"></select></label>
 <label>East (m)<input type="number" id="cx"></label>
 <label>South (m)<input type="number" id="cz"></label>
 <label>Radius (m)<input type="number" id="radius"></label>
 <label>Spacing (m)<input type="number" id="spacing" step=".1"></label>
 <button id="plant">Set area</button><button id="clearWood">Remove area</button>
 </details>`;
  document.body.append(panel);
  const el = (id: string) => panel.querySelector<HTMLElement>('#' + id)!;
  const input = (id: string) => el(id) as HTMLInputElement;
  const select = (id: string) => el(id) as HTMLSelectElement;
  const num = (id: string) => input(id).valueAsNumber;
  const put = (id: string, n: number) => (input(id).value = String(n));
  const message = (s: string) => (el('townError').textContent = s);
  for (const key of ['cars', 'people'] as const) {
    const node = input(key);
    put(key, t[key]);
    const show = () => {
      node.previousElementSibling!.textContent = node.value;
    };
    node.oninput = show;
    show();
  }
  el('front').hidden = !road;
  el('frontName').textContent = road ?? '';
  select('side').value = String(f.side);
  put('back', f.setback);
  for (const k of ['lamps', 'signs', 'trees'] as const) put(k, f[k]);
  let frontageEdited = false;
  el('front').oninput = () => {
    frontageEdited = true;
    showPlan();
  };
  const chosen = [...f.kinds];
  function readFront() {
    return {
      ...f,
      side: Number(select('side').value) as typeof f.side,
      kinds: chosen,
      setback: num('back'),
      lamps: num('lamps'),
      signs: num('signs'),
      trees: num('trees'),
    };
  }
  function showPlan() {
    if (!road || !(el('front') as HTMLDetailsElement).open) return;
    const out = el('lotPlan').querySelector('output')!;
    try {
      const count = previewFront(el('lotPlan').querySelector('canvas')!, project, readFront());
      out.textContent = count + ' lots · ' + road + ' → · building side in teal';
    } catch (e) {
      out.textContent = (e as Error).message;
    }
  }
  el('front').addEventListener('toggle', showPlan);
  const redraw = () => {
    el('kinds').replaceChildren(
      ...townKinds.map((k) => {
        const button = document.createElement('button');
        button.textContent = k;
        button.setAttribute('aria-pressed', String(chosen.includes(k)));
        button.onclick = () => {
          frontageEdited = true;
          if (chosen.includes(k)) chosen.splice(0, chosen.length, ...chosen.filter((c) => c !== k));
          else chosen.push(k);
          redraw();
          showPlan();
        };
        return button;
      }),
    );
  };
  select('streetMix').onchange = () => {
    const mix = select('streetMix').value;
    if (mix === 'custom') return;
    const dock = mix === 'dock';
    chosen.splice(0, chosen.length, ...((dock ? ['factory', 'warehouse'] : ['keys', 'shop']) as TownKind[]));
    put('trees', dock ? 0 : 12);
    put('lamps', dock ? 13 : 14);
    put('back', dock ? 4 : 3);
    frontageEdited = true;
    redraw();
    showPlan();
  };
  redraw();
  const house = select('house'),
    area = select('area');
  for (const h of project.plan.houses) house.add(new Option(h.id + ' · ' + h.kind, h.id));
  const pickHouse = () => project.plan.houses.find((h) => h.id === house.value);
  function fillHouse() {
    const h = pickHouse();
    if (!h) return;
    select('kind').value = h.kind;
    put('paint', h.palette);
    put('east', h.x);
    put('south', h.z);
    (el('release') as HTMLButtonElement).disabled = !t.pinned.some((p) => p.id === h.id);
  }
  house.onchange = fillHouse;
  fillHouse();
  function fillWood() {
    const a = t.woods[Number(area.value)] ?? { x: 30, z: -35, radius: 14, spacing: 4 };
    put('cx', a.x);
    put('cz', a.z);
    put('radius', a.radius);
    put('spacing', a.spacing);
  }
  area.replaceChildren(
    ...t.woods.map((_, i) => new Option('Wood ' + (i + 1), String(i))),
    new Option('+ New wood', '-1'),
  );
  area.onchange = fillWood;
  fillWood();
  function commit(clear = false) {
    t.cars = num('cars');
    t.people = num('people');
    if (road && !clear && (frontageEdited || (el('front') as HTMLDetailsElement).open)) {
      Object.assign(f, readFront());
      t.fronts = t.fronts.map((a) => (a.road === road ? f : a));
      if (!t.fronts.includes(f)) t.fronts.push(f);
    }

    if (update(() => project.edit((_, town) => Object.assign(town, t)))) {
      panel.close();
      notify(
        project.plan.houses.length +
          (project.plan.full ? ' of ' + townLimits.houses + ' houses, no room for more' : ' houses') +
          ' · ' +
          project.plan.props.length +
          ' street and woodland objects',
      );
    } else {
      t = structuredClone(project.town);
      message(document.getElementById('msg')!.textContent ?? 'Check the values');
    }
  }
  el('pin').onclick = () => {
    const h = pickHouse();
    if (!h) return message('Add a frontage first.');
    const changed = resizeTownHouse(
      { ...h, x: num('east'), z: num('south'), palette: num('paint') },
      select('kind').value as TownKind,
    );
    t.pinned = t.pinned.filter((p) => p.id !== h.id).concat(changed);
    commit();
  };
  el('release').onclick = () => {
    t.pinned = t.pinned.filter((p) => p.id !== house.value);
    commit();
  };
  el('plant').onclick = () => {
    const i = Number(area.value);
    const old = t.woods[i];
    const boundary = old?.boundary?.map((p) => ({
      x: num('cx') + ((p.x - old.x) * num('radius')) / old.radius,
      z: num('cz') + ((p.z - old.z) * num('radius')) / old.radius,
    }));
    t.woods[i < 0 ? t.woods.length : i] = {
      ...(boundary ? { boundary } : {}),
      x: num('cx'),
      z: num('cz'),
      radius: num('radius'),
      spacing: num('spacing'),
    };
    commit();
  };
  el('clearWood').onclick = () => {
    if (Number(area.value) >= 0) t.woods.splice(Number(area.value), 1);
    commit();
  };
  el('unfill').onclick = () => {
    t.fronts = t.fronts.filter((a) => a.road !== road);
    commit(true);
  };
  el('newTown').onclick = () => {
    if (
      update(() =>
        project.edit((ds, t) => {
          ds.length = 0;
          t.pinned = [];
          t.woods = [];
          t.fronts = [];
          delete t.land;
        }),
      )
    ) {
      panel.close();
      notify('Empty site · draw a road or undo to restore.');
    }
  };
  el('closeTown').onclick = () => panel.close();
  el('saveTown').onclick = () => commit();
  const publish = el('exportTown') as HTMLButtonElement;
  publish.onclick = async () => {
    publish.disabled = true;
    message('Packing town and player…');
    try {
      const snapshot = townFile(project.source, project.document);
      const { exportTown } = await import('./townExport');
      await exportTown(snapshot, site, hour, title);
      message('Unzip town.zip and serve index.html with player.js.');
    } catch (e) {
      message((e as Error).message);
    } finally {
      publish.disabled = false;
    }
  };
  function download(game: boolean) {
    const file = townFile(project.source, project.document);
    const blob = new Blob([game ? townBytes(file) : JSON.stringify(file)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = game ? 'town.play.json' : 'sketch.town.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  el('sketch').onclick = () => download(false);
  el('gameFile').onclick = () => download(true);
  el('openTown').onclick = () => input('townFile').click();
  input('townFile').onchange = async () => {
    const file = input('townFile').files?.[0];
    if (!file) return;
    try {
      if (file.size > 8 * 1024 * 1024) throw Error('Maximum file size is 8 MiB');
      const data = readTown(await file.text());
      if (!panel.open) return;
      if (JSON.stringify(data.source) !== JSON.stringify(project.source))
        throw Error('Open this sketch on its original terrain.');
      if (
        update(() =>
          project.edit((roads, town) => {
            roads.splice(0, roads.length, ...data.document.roads);
            delete town.land;
            Object.assign(town, data.document.town);
          }),
        )
      )
        panel.close();
      else message(document.getElementById('msg')!.textContent ?? 'Check the town file.');
    } catch (e) {
      message((e as Error).message);
    }
  };
  panel.onclose = () => panel.remove();
  panel.showModal();
}
