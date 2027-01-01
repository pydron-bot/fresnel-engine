import { Color } from 'three/webgpu';
import { serializeEffectFile, parseEffectFile, type EffectFile } from '../../../src/experimental/effects/format';
import {
  History,
  originalCampfire,
  starters,
  template,
  campfire,
  ceiling,
  editPoint,
  maxKeys,
  move,
  readFire,
  roll,
  update,
  type Track,
} from './model';
import { preview } from './fire';
import './style.css';

export async function designFire(
  existing: EffectFile | undefined,
  objectName: string,
): Promise<EffectFile | null | undefined> {
  const modal = document.createElement('dialog');
  modal.className = 'fireDesigner';
  modal.setAttribute('aria-label', 'Effects designer');
  modal.innerHTML = `
 <div class="fxHead"><select aria-label="Starting effect"></select><button data-undo>Undo</button><button data-roll>Roll dice</button><button data-exit>Cancel</button></div>
 <div class="fxStage"><canvas aria-label="Live effect"></canvas>
 <div class="fxWeather" role="group" aria-label="Preview conditions">
 <button data-pause disabled>Pause</button><button data-sky="day">Day</button><button data-sky="night" aria-pressed="true">Night</button><button data-sky="rain">Rain</button>
 </div><output data-cost>Lighting…</output></div>
 <div class="fxTools">
 <label class="fxRow">Emitter<select aria-label="Emitter"></select></label>
 <div class="fxRow">Size over life<output data-size></output></div>
 <div class="fxPlot" data-track="size"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline fill="none" stroke="#ffa85e" stroke-width="3" vector-effect="non-scaling-stroke"/></svg></div>
 <div class="fxRow">Color over life<output data-time></output><input type="color" aria-label="Selected color"></div>
 <div class="fxBand" data-track="color"></div>
 <div class="fxRow fxLegend"><span>Birth</span><span>End</span></div>
 <div class="fxRow fxPoints"><button data-add="size">+ Size</button><button data-cut="size">− Size</button>
 <button data-add="color">+ Color</button><button data-cut="color">− Color</button></div>
 <div class="fxSwitches" aria-label="Behaviors"></div>
 <div class="fxFiles"><button data-load>Open file</button><button data-save>Save file</button><button data-remove>Remove</button></div>
 <input type="file" hidden accept=".json" />
 <div role="status"></div></div>
 <div class="fxFoot"><span></span><button data-attach>Attach &amp; save</button></div>`;
  document.body.appendChild(modal);
  const get = <T extends HTMLElement = HTMLButtonElement>(s: string) => modal.querySelector<T>(s)!;
  const text = get('[role=status]');
  get('.fxFoot span').textContent = objectName;
  get('[data-remove]').hidden = !existing;
  const history = new History(campfire());
  if (existing) {
    try {
      history.file = readFire(existing);
    } catch {
      text.textContent = 'Unsupported effect. Attach to replace with Campfire, or Cancel to keep it.';
    }
  }
  const preset = get<HTMLSelectElement>('select[aria-label="Starting effect"]'),
    choice = get<HTMLSelectElement>('select[aria-label="Emitter"]'),
    picker = get<HTMLInputElement>('input[type=color]');
  const upload = get<HTMLInputElement>('input[type=file]');
  starters.forEach((f) => preset.add(new Option(f.name, f.id)));
  let current: EffectFile;
  function sync() {
    const base = template(history.file);
    if (current === base) {
      key = Math.min(key, keys().length - 1);
      color = Math.min(color, stops().length - 1);
      if (size.querySelectorAll('button').length !== keys().length) knobs('size');
      if (band.querySelectorAll('button').length !== stops().length) knobs('color');
      return draw();
    }
    current = base;
    if (!starters.includes(base) && !preset.querySelector('[value=original]'))
      preset.add(new Option('Campfire (original)', 'original'));
    preset.value = starters.includes(base) ? base.id : 'original';
    choice.replaceChildren();
    history.file.emitters.forEach((e, i) => choice.add(new Option(e.name ?? e.id, String(i))));
    index = 0;
    key = color = 1;
    controls();
  }
  preset.onchange = () => {
    text.textContent = '';
    apply(structuredClone(starters[preset.selectedIndex] ?? originalCampfire));
  };
  let index = 0,
    color = 1,
    key = 1;
  let result: EffectFile | null | undefined;
  const closed = new Promise<void>((resolve) => {
    modal.onclose = () => resolve();
  });
  modal.onkeydown = (e) => e.stopPropagation();
  modal.showModal();
  let live: Awaited<ReturnType<typeof preview>> | undefined;
  const done = (f?: EffectFile | null) => {
    result = f;
    modal.close();
  };
  get('[data-exit]').onclick = () => done();
  get('[data-remove]').onclick = () => done(null);
  get('[data-attach]').onclick = () => done(readFire(history.file));
  get('[data-save]').onclick = () => {
    const url = URL.createObjectURL(new Blob([serializeEffectFile(history.file)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = history.file.name + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  get('[data-load]').onclick = () => upload.click();
  upload.onchange = async () => {
    const file = upload.files?.[0];
    if (!file) return;
    upload.value = '';
    try {
      if (file.size > 131072) throw Error();
      const data = readFire(parseEffectFile(await file.text()));
      if (!modal.open) return;
      apply(data);
      text.textContent = 'Opened ' + data.name + '.';
    } catch {
      text.textContent = 'Choose an effect JSON file from this designer.';
    }
  };
  const emitter = () => history.file.emitters[index];
  const keys = () => emitter().size.keys,
    stops = () => emitter().color.stops;
  const tone = (rgb: readonly number[]) => {
    const peak = Math.max(...rgb, 1);
    return '#' + new Color(rgb[0] / peak, rgb[1] / peak, rgb[2] / peak).getHexString();
  };
  const size = get('[data-track=size]'),
    band = get('[data-track=color]');
  const switches = get('.fxSwitches');
  function draw() {
    const top = ceiling(index, history.file);
    const list = keys();
    size
      .querySelector('polyline')!
      .setAttribute('points', list.map((k) => k.t * 100 + ',' + (100 - (100 * k.v) / top)).join(' '));
    band.style.background =
      'linear-gradient(90deg,' +
      stops()
        .map((k) => tone(k.rgb) + ' ' + k.t * 100 + '%')
        .join(',') +
      ')';
    get('[data-time]').textContent = Math.round(stops()[color].t * 100) + '%';
    get('[data-size]').textContent = list[key].v.toFixed(3) + ' m · ' + Math.round(list[key].t * 100) + '%';
    picker.value = tone(stops()[color].rgb);
    for (const b of modal.querySelectorAll<HTMLButtonElement>('[data-knob]')) {
      const i = Number(b.dataset.knob);
      const scalar = b.parentElement === size;
      b.style.left = (scalar ? list : stops())[i].t * 100 + '%';
      b.style.top = scalar ? 100 - (100 * list[i].v) / top + '%' : '50%';
      b.style.setProperty('--tint', scalar ? '#ffa85e' : tone(stops()[i].rgb));
      b.setAttribute('aria-pressed', String((scalar ? key : color) === i));
    }
    emitter().behaviors.forEach((b, i) =>
      switches.children[i].setAttribute('aria-pressed', String(b.enabled !== false)),
    );
    for (const track of ['size', 'color'] as const) {
      const n = track === 'size' ? keys().length : stops().length;
      const selected = track === 'size' ? key : color;
      get('[data-add=' + track + ']').disabled = n >= maxKeys;
      get('[data-cut=' + track + ']').disabled = selected === 0 || selected === n - 1;
    }
    get('[data-undo]').disabled = !history.canUndo;
    if (live) {
      live.apply(history.file);
      get('[data-cost]').textContent = live.particles + ' particles max · ' + live.draws + ' draws';
    }
  }
  function apply(f: EffectFile) {
    history.change(f);
    history.commit();
    sync();
  }
  function knobs(track: Track) {
    const scalar = track === 'size';
    const host = scalar ? size : band;
    host.querySelectorAll('button').forEach((b) => b.remove());
    (scalar ? keys() : stops()).forEach((_, i) => {
      const b = document.createElement('button');
      b.dataset.knob = String(i);
      b.setAttribute('aria-label', (scalar ? 'Size key ' : 'Color stop ') + (i + 1));
      const select = () => {
        if (scalar) key = i;
        else color = i;
        draw();
      };
      b.onfocus = select;
      b.onkeydown = (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        select();
        const offset = (axis: string, other: string) => Number(e.key === axis) - Number(e.key === other);
        const t = (scalar ? keys() : stops())[i].t + 0.02 * offset('ArrowRight', 'ArrowLeft');
        apply(
          move(
            history.file,
            index,
            track,
            i,
            t,
            scalar ? keys()[i].v + 0.025 * ceiling(index, history.file) * offset('ArrowUp', 'ArrowDown') : 0,
          ),
        );
      };
      b.onclick = select;
      b.onpointerdown = (e) => {
        if (!e.isPrimary || e.button !== 0) return;
        b.setPointerCapture(e.pointerId);
        select();
        history.begin();
        const bounds = host.getBoundingClientRect();
        const start = (scalar ? keys() : stops())[i].t;
        const initial = scalar ? keys()[i].v : 0;
        b.onpointermove = (m) => {
          if (m.pointerId !== e.pointerId) return;
          const t = start + (m.clientX - e.clientX) / bounds.width;
          const v = initial - ((m.clientY - e.clientY) / bounds.height) * ceiling(index, history.file);
          history.change(move(history.file, index, track, i, t, v));
          draw();
        };
        b.onpointercancel = () => {
          history.cancel();
          draw();
        };
        b.onlostpointercapture = () => {
          b.onpointermove = null;
          history.commit();
          draw();
        };
      };
      host.appendChild(b);
    });
  }
  function controls() {
    knobs('size');
    knobs('color');
    switches.replaceChildren();
    emitter().behaviors.forEach((b, i) => {
      const btn = document.createElement('button');
      btn.textContent = b.kind.replaceAll('_', ' ');
      btn.onclick = () =>
        apply(
          update(history.file, index, (e) => ({
            ...e,
            behaviors: e.behaviors.map((item, j) =>
              i === j ? { ...item, enabled: item.enabled === false } : item,
            ),
          })),
        );
      switches.appendChild(btn);
    });
    draw();
  }
  for (const track of ['size', 'color'] as const) {
    const edit = (remove?: number) => {
      const change = editPoint(history.file, index, track, remove);
      if (track === 'size') key = change.selected;
      else color = change.selected;
      apply(change.file);
    };
    get('[data-add=' + track + ']').onclick = () => edit();
    get('[data-cut=' + track + ']').onclick = () => edit(track === 'size' ? key : color);
  }
  choice.onchange = () => {
    index = choice.selectedIndex;
    key = color = 1;
    controls();
  };
  picker.oninput = () => {
    const { r, g, b } = new Color(picker.value).multiplyScalar(Math.max(1, ...stops()[color].rgb));
    const rgb = [r, g, b] as const;
    history.change(
      update(history.file, index, (e) => ({
        ...e,
        color: { ...e.color, stops: e.color.stops.map((s, i) => (i === color ? { ...s, rgb } : s)) },
      })),
    );
    draw();
  };
  picker.onchange = picker.onblur = () => {
    history.commit();
    draw();
  };
  get('[data-undo]').onclick = () => {
    history.undo();
    sync();
  };
  get('[data-roll]').onclick = () =>
    apply(roll(history.file, index, crypto.getRandomValues(new Uint32Array(1))[0]));
  try {
    sync();
    live = await preview(get<HTMLCanvasElement>('canvas'), history.file);
    draw();
    const pause = get<HTMLButtonElement>('[data-pause]');
    const refreshPause = () => {
      pause.textContent = live?.paused ? 'Play' : 'Pause';
      pause.setAttribute('aria-label', pause.textContent + ' effect preview');
    };
    refreshPause();
    pause.disabled = false;
    pause.onclick = () => {
      if (live) live.paused = !live.paused;
      refreshPause();
    };
    const sky = modal.querySelectorAll<HTMLButtonElement>('[data-sky]');
    for (const b of sky)
      b.onclick = () => {
        live?.conditions(b.dataset.sky as 'day' | 'night' | 'rain');
        for (const c of sky) c.setAttribute('aria-pressed', String(c === b));
      };
    await closed;
    return result;
  } finally {
    live?.dispose();
    modal.remove();
  }
}
