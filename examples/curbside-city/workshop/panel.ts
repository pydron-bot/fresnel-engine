import { onTap } from '../../../src/ui/tap';
import { mapExtent, type MapFile, type MapNode } from './mapFile';
import { readMap, encodeMap, editRoad, type RoadTool } from './roads';
import { parseProfile } from './profile';
import { CURBSIDE_STANDALONE } from '../curbsideRelease';

function button(parent: HTMLElement, label: string, action: () => void, primary = false) {
  const b = document.createElement('button');
  b.className = 'pm-btn' + (primary ? '' : ' sec');
  b.style.minHeight = '40px';
  b.textContent = label;
  onTap(b, action);
  parent.append(b);
  return b;
}
function row(box: HTMLElement) {
  const el = document.createElement('div');
  el.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px';
  box.append(el);
  return el;
}
function download(file: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function selectFile(status: HTMLElement, accept: (text: string) => void) {
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  file.onchange = async () => {
    const item = file.files?.[0];
    if (!item) return;
    try {
      if (item.size > 2_000_000) throw Error('File exceeds 2 MB.');
      accept(await item.text());
    } catch (e) {
      status.textContent = String(e);
    }
  };
  file.click();
}
export function addProfilePanel(box: HTMLElement, backup: () => string, restore: (text: string) => void) {
  box.innerHTML =
    '<h3>Campaign backup</h3><p>Includes all four maps, wallet, perks and progress. Custom maps have separate saves.</p>';
  const buttons = row(box);
  const status = document.createElement('p');
  status.role = 'status';
  box.append(status);
  button(
    buttons,
    'Download save',
    () => {
      try {
        download('curbside-save.json', backup());
      } catch (error) {
        status.textContent = String(error);
      }
    },
    true,
  );
  button(buttons, 'Copy Save JSON', async () => {
    try {
      await navigator.clipboard.writeText(backup());
      status.textContent = 'Copied.';
    } catch {
      status.textContent = 'Copy unavailable. Download the save instead.';
    }
  });
  button(buttons, 'Restore backup', () =>
    selectFile(status, (text) => {
      parseProfile(text);
      if (
        confirm(
          'Replace all campaign saves, settings and shared wallet in this installation? Download a backup first.',
        )
      )
        restore(text);
    }),
  );
}
export function addRoadPanel(box: HTMLElement, source: unknown, play: (text: string) => void) {
  box.innerHTML =
    '<h3>My Maps · Road editor</h3><p>Start from this world or open a Curbside map. Test drives use separate progress.</p>';
  const actions = row(box);
  const status = document.createElement('p');
  status.role = 'status';
  box.append(status);
  const editor = document.createElement('div');
  box.append(editor);
  const scope = CURBSIDE_STANDALONE ? new URL('./', location.href).pathname + ':' : '';
  const key = (i: number) => scope + 'fresnel-curbside-map-slot-' + i;
  const load = (text: string) => {
    try {
      open(readMap(text));
    } catch (error) {
      status.textContent = String(error);
    }
  };
  button(actions, 'Edit this world', () => load(JSON.stringify(source)), true);
  button(actions, 'Import map', () => selectFile(status, load));
  function slots() {
    for (const b of actions.querySelectorAll('[data-slot]')) b.remove();
    try {
      for (let i = 1; i <= 3; i++) {
        const text = localStorage.getItem(key(i));
        if (!text) continue;
        const entry = row(actions);
        entry.dataset.slot = String(i);
        let name = 'Unreadable map';
        try {
          name = String(JSON.parse(text).name).slice(0, 40);
        } catch {
          /* A damaged slot can still be cleared. */
        }
        button(entry, 'Open ' + i + ' · ' + name, () => load(text));
        button(entry, 'Delete ' + i, () => {
          if (!confirm('Delete the map in slot ' + i + '? Download a copy first to keep it.')) return;
          try {
            localStorage.removeItem(key(i));
            slots();
          } catch (error) {
            status.textContent = String(error);
          }
        });
      }
    } catch {
      status.textContent = 'Local slots unavailable. Use file import and download.';
    }
  }
  slots();
  function open(map: MapFile) {
    editor.replaceChildren();
    status.textContent = '';
    const tools = row(editor);
    const canvas = document.createElement('canvas');
    canvas.width = 850;
    canvas.height = 600;
    canvas.style.cssText =
      'display:block;width:min(100%,520px);margin:8px auto;border-radius:9px;touch-action:none;cursor:crosshair';
    const info = document.createElement('p');
    info.role = 'status';
    editor.append(canvas, info);
    const c = canvas.getContext('2d')!;
    const bounds = mapExtent(map);
    const scale = Math.min(
      780 / Math.max(1, bounds.maxX - bounds.minX),
      530 / Math.max(1, bounds.maxZ - bounds.minZ),
    );
    const ox = 425 - ((bounds.maxX + bounds.minX) * scale) / 2,
      oz = 300 - ((bounds.maxZ + bounds.minZ) * scale) / 2;
    const X = (x: number) => x * scale + ox,
      Z = (z: number) => z * scale + oz;
    const point = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = Math.round((((event.clientX - rect.left) * 850) / rect.width - ox) / scale);
      const z = Math.round((((event.clientY - rect.top) * 600) / rect.height - oz) / scale);
      let nearest: MapNode | undefined,
        dist = (18 * 850) / rect.width / scale;
      for (const node of map.roads.nodes) {
        const d = Math.hypot(node.x - x, node.z - z);
        if (d < dist) {
          dist = d;
          nearest = node;
        }
      }
      return { x, z, nearest };
    };
    let tool: RoadTool = 'move',
      selected: MapNode | undefined;
    const history: string[] = [];
    const hints = {
      move: 'Drag a junction to move it.',
      extend: 'Drag from a junction to open ground or another junction.',
      control: 'Tap a junction to cycle stop, signal or clear.',
      spawn: 'Tap a road to place the player.',
    };
    const draw = () => {
      c.fillStyle = '#0b1424';
      c.fillRect(0, 0, 850, 600);
      for (const surface of map.surfaces) {
        c.beginPath();
        for (const [x, z] of surface.poly) c.lineTo(X(x), Z(z));
        c.fillStyle = surface.kind === 'water' ? '#0f4261' : '#24354a';
        c.fill();
      }
      const nodes = new Map(map.roads.nodes.map((n) => [n.id, n]));
      c.lineWidth = 4;
      c.strokeStyle = '#85a6c3';
      c.beginPath();
      for (const e of map.roads.edges) {
        const a = nodes.get(e.a)!,
          b = nodes.get(e.b)!;
        c.moveTo(X(a.x), Z(a.z));
        for (const [x, z] of e.via ?? []) c.lineTo(X(x), Z(z));
        c.lineTo(X(b.x), Z(b.z));
      }
      c.stroke();
      function dot(n: { x: number; z: number }, color: string, r: number) {
        c.fillStyle = color;
        c.beginPath();
        c.arc(X(n.x), Z(n.z), r, 0, 2 * Math.PI);
        c.fill();
      }
      for (const n of nodes.values())
        dot(n, n.control === 'signal' ? '#66f2af' : n.control === 'stop' ? '#ff756f' : '#c6e3fc', 5);
      dot(map.places.spawn, '#ffca62', 9);
      if (selected) dot(selected, '#00d9ff', 10);
      info.textContent = hints[tool] + ' Gold = spawn · Red = stop · Green = signal.';
    };
    for (const id of ['move', 'extend', 'control', 'spawn'] as const) {
      const b = button(
        tools,
        id[0].toUpperCase() + id.slice(1),
        () => {
          tool = id;
          for (const item of tools.querySelectorAll('button')) item.classList.toggle('sec', item !== b);
          draw();
        },
        id === tool,
      );
    }
    const undo = button(tools, 'Undo', () => {
      const previous = history.pop();
      if (previous) map = readMap(previous);
      undo.disabled = !history.length;
      draw();
    });
    undo.disabled = true;
    canvas.onpointerdown = (e) => {
      if (!e.isPrimary) return;
      canvas.setPointerCapture(e.pointerId);
      selected = point(e).nearest;
      draw();
    };
    canvas.onpointercancel = () => {
      selected = undefined;
      draw();
    };
    canvas.onpointerup = (e) => {
      if (!e.isPrimary) return;
      if (!selected && tool !== 'spawn') {
        info.textContent = 'Start on a junction.';
        return;
      }
      const { x, z, nearest } = point(e);
      const prev = encodeMap(map);
      try {
        editRoad(map, tool, selected ?? map.roads.nodes[0], x, z, nearest);
        map = readMap(encodeMap(map));
        history.push(prev);
        if (history.length > 12) history.shift();
        undo.disabled = false;
        const id = selected?.id;
        selected = undefined;
        draw();
        if (tool === 'control')
          info.textContent = id + ' · ' + (map.roads.nodes.find((n) => n.id === id)?.control ?? 'clear');
      } catch (error) {
        map = readMap(prev);
        selected = undefined;
        draw();
        info.textContent = String(error);
      }
    };
    const footer = row(editor);
    const name = document.createElement('input');
    name.value = map.name;
    name.maxLength = 40;
    name.setAttribute('aria-label', 'Map name');
    name.style.cssText =
      'min-width:0;max-width:100%;border:1px solid #85a6c3;border-radius:8px;padding:7px;font-size:16px;background:#112339;color:white';
    footer.append(name);
    const run = (fn: (text: string) => void) => {
      try {
        map.name = name.value.trim() || 'My world';
        fn(encodeMap(readMap(encodeMap(map))));
      } catch (e) {
        info.textContent = String(e);
      }
    };
    button(footer, 'Test drive', () => run(play), true);
    button(footer, 'Download map', () => run((text) => download('curbside-map.json', text)));
    for (let i = 1; i <= 3; i++)
      button(footer, 'Save ' + i, () =>
        run((text) => {
          if (localStorage.getItem(key(i)) && !confirm('Replace the map in slot ' + i + '?')) return;
          localStorage.setItem(key(i), text);
          slots();
          info.textContent = 'Saved in slot ' + i + '.';
        }),
      );
    draw();
    tools.scrollIntoView({ block: 'start' });
  }
}
