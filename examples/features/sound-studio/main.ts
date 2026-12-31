import { measuring, meter } from '../compare/measure';
/**
 * Feature page: the engine's desk for sound (`Mixer`, `Rack`, `Equalizer`, the dynamics and `SoundMeter`). Five sounds
 * made in code play over and over: a small band, a car and rain. Tap one below, pull the points of its equalizer over
 * the live spectrum, and switch everything off and on again to hear the difference.
 * Then go into a tunnel, under water or into the menu: the same desk, softly, as another one.
 * URL: `?strip=drums`, `?at=tunnel`, `?touched=0`, and every control by its id.
 */
import {
  Mixer, SOUND_CHAINS, SoundDesk, SoundMeter, KIT_RATE, equalizerCurve, renderComp, renderKitDrum, renderStringBass, suspendWhenHidden,
  type Compressor, type DeskEffect, type DeskState, type EqualizerBand, type KitDrum, type KnobSettings,
} from '../../../src/index';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';

const load = startLoading('sound-studio', [{ ...STAGE.scene, label: 'Making the sounds' }]);
await load.step('scene');

// ---- Five sounds, two bars each at 100 beats a minute, made in code. Each ends where it begins.
const BEAT = 0.6, LONG = BEAT * 8;
type Put = (at: number, sound: Float32Array, gain: number) => void;
/** A loop: what rings past its end goes on at its beginning. */
function loop(fill: (put: Put) => void): Float32Array {
  const d = new Float32Array(Math.round(LONG * KIT_RATE));
  fill((beat, sound, gain) => {
    const from = Math.round(beat * BEAT * KIT_RATE);
    for (let i = 0; i < sound.length; i++) d[(from + i) % d.length] += sound[i] * gain;
  });
  return d;
}
const drum = new Map<KitDrum, Float32Array>();
const hit = (name: KitDrum): Float32Array => drum.get(name) ?? (drum.set(name, renderKitDrum(name)), drum.get(name)!);
/** Noise that fits its own beginning: two rounds of it, one fading as the other comes. */
function hush(soft: number, gain: (t: number) => number): Float32Array {
  const n = Math.round(LONG * KIT_RATE), long = new Float32Array(n * 2), d = new Float32Array(n);
  let seed = 11, y = 0;
  for (let i = 0; i < long.length; i++) {
    seed = (seed * 16807) % 2147483647;
    y += ((seed / 2147483647) * 2 - 1 - y) * soft;
    long[i] = y;
  }
  for (let i = 0; i < n; i++) d[i] = (long[i] * Math.sqrt(i / n) + long[i + n] * Math.sqrt(1 - i / n)) * gain(i / n);
  return d;
}
const SOUNDS = {
  drums: loop((put) => {
    for (const b of [0, 2.5, 4, 5.5]) put(b, hit('punch'), 0.8);
    for (const b of [1, 3, 5, 7]) put(b, hit('crack'), 0.55);
    for (let b = 0; b < 8; b += 0.5) put(b, hit('closed'), b % 1 ? 0.3 : 0.18);
    // A noisy room, for the gate.
    put(0, hush(0.5, () => 0.012), 1);
  }),
  bass: loop((put) => [[0, 33], [1.5, 33], [2.5, 40], [4, 29], [5.5, 29], [6.5, 36]].forEach(([b, m]) => put(b, renderStringBass('finger', m), 0.5))),
  keys: loop((put) => [[0.5, [57, 60, 64, 67]], [2.5, [57, 60, 64, 69]], [4.5, [53, 57, 60, 64]], [6.5, [55, 59, 62, 67]]].forEach(([b, m]) => put(b as number, renderComp('rhodes', m as number[]), 0.6))),
  car: (() => {
    // An engine that pulls away and lets go, a whole number of turns long.
    const n = Math.round(LONG * KIT_RATE), d = new Float32Array(n);
    let turn = 0;
    const speed = (t: number): number => 46 + 34 * Math.sin(Math.PI * t) ** 2;
    let all = 0;
    for (let i = 0; i < n; i++) all += speed(i / n) / KIT_RATE;
    const fit = Math.round(all) / all;
    for (let i = 0; i < n; i++) {
      turn += (speed(i / n) * fit) / KIT_RATE;
      let x = 0;
      for (let h = 1; h < 14; h++) x += (Math.sin(2 * Math.PI * h * turn + h * h) * (h % 2 ? 1 : 0.6)) / h ** 0.8;
      d[i] = Math.tanh(x * 0.5) * (0.3 + 0.5 * Math.sin((Math.PI * i) / n) ** 2);
    }
    return d;
  })(),
  rain: hush(0.7, (t) => 0.3 + 0.06 * Math.sin(2 * Math.PI * t)),
};
type Name = keyof typeof SOUNDS | 'music' | 'mix';
const STRIPS: { id: Name; label: string; color: string }[] = [
  { id: 'drums', label: 'Drums', color: '#ff9d5c' }, { id: 'bass', label: 'Bass', color: '#ffd166' }, { id: 'keys', label: 'Keys', color: '#8be28b' },
  { id: 'music', label: 'Music', color: '#5fd4c4' }, { id: 'car', label: 'Car', color: '#79beff' }, { id: 'rain', label: 'Rain', color: '#b9a3ff' }, { id: 'mix', label: 'Whole mix', color: '#e8eef8' },
];
const START: Record<Name, number> = { drums: 0.8, bass: 0.8, keys: 0.7, car: 0.35, rain: 0.35, music: 1, mix: 1 };
const band = (kind: EqualizerBand['kind'], hz: number, gain?: number): EqualizerBand => ({ kind, hz, gain, on: kind.endsWith('cut') ? false : undefined });
const FLAT = (): EqualizerBand[] => [band('low cut', 40), band('low shelf', 120, 0), band('bell', 500, 0), band('bell', 2400, 0), band('high shelf', 7000, 0), band('high cut', 16000)];
/** As it opens: what somebody at a desk might do with these five. */
const DONE: Partial<Record<Name, EqualizerBand[]>> = {
  drums: [{ ...band('low cut', 32), on: true }, band('low shelf', 90, 3), band('bell', 420, -4), band('bell', 3200, 3), band('high shelf', 8000, 2), band('high cut', 16000)],
  bass: [{ ...band('low cut', 35), on: true }, band('low shelf', 90, 0), band('bell', 260, -4), band('bell', 900, 3), band('high shelf', 5000, -4), band('high cut', 16000)],
  keys: [{ ...band('low cut', 140), on: true }, band('low shelf', 200, 0), band('bell', 380, -3), band('bell', 2600, 2.5), band('high shelf', 7000, 2), band('high cut', 16000)],
  car: [{ ...band('low cut', 45), on: true }, band('low shelf', 120, 0), band('bell', 320, -5), band('bell', 1800, -3), band('high shelf', 6000, -5), band('high cut', 16000)],
  rain: [{ ...band('low cut', 300), on: true }, band('low shelf', 500, 0), band('bell', 900, -3), band('bell', 3000, -4), band('high shelf', 8000, 0), { ...band('high cut', 11000), on: true }],
};
const bands = Object.fromEntries(STRIPS.map(({ id }) => [id, DONE[id] ?? FLAT()])) as Record<Name, EqualizerBand[]>;
const volumes = { ...START }, sides: Record<string, number> = { keys: -0.25, car: 0.2 };
const mutes = new Set<Name>(), solos = new Set<Name>();
let chosen: Name = 'drums', touched = true;

// ---- The desk. It is made at the first touch, as browsers want it.
const switches = { gate: true, glue: true, duck: true, three: true, limiter: true };
const numbers = { attack: 0, sustain: 0, push: 8 };
/** The desk as the page says, as data. */
function state(): DeskState {
  const effect = (id: string, kind: DeskEffect['effect'], on: boolean, settings: KnobSettings = {}): DeskEffect => ({ id, effect: kind, on: touched && on, settings });
  const eq = (id: Name): DeskEffect => effect('tone', 'equalizer', true, { bands: bands[id] as unknown as KnobSettings[] });
  const racks: Partial<Record<Name, DeskEffect[]>> = {
    drums: [effect('gate', 'gate', switches.gate, { threshold: -34, release: 0.08, ahead: 0.002 }), eq('drums'), effect('strokes', 'transients', numbers.attack !== 0 || numbers.sustain !== 0, { attack: numbers.attack, sustain: numbers.sustain })],
    music: [
      eq('music'), effect('glue', 'compressor', switches.glue, { threshold: -20, ratio: 3, attack: 0.015, release: 0.15, gain: 2 }),
      effect('duck', 'compressor', switches.duck, { threshold: -30, ratio: 4, attack: 0.03, release: 0.35, side: 'car' }),
    ],
  };
  return {
    strips: Object.fromEntries(STRIPS.filter(({ id }) => id !== 'mix').map(({ id }) => [id, { volume: volumes[id], side: sides[id] ?? 0, mute: mutes.has(id), rack: racks[id] ?? [eq(id)] }])),
    mix: [eq('mix'), effect('three', 'threeBands', switches.three), effect('limit', 'limiter', switches.limiter, { gain: numbers.push })],
  };
}
/** Other places the same desk can be in. What they don't say stays. */
const PLACES: Record<string, DeskState> = {
  menu: { strips: { music: { volume: 0.55, rack: SOUND_CHAINS.nextRoom }, car: { volume: 0 }, rain: { volume: 0.12 } } },
  tunnel: { strips: { car: { volume: 0.5, rack: SOUND_CHAINS.tunnel }, rain: { volume: 0 }, music: { volume: 0.8 } } },
  water: { mix: SOUND_CHAINS.underWater },
  slow: { strips: { car: { rack: [{ id: 'slow', effect: 'pitch', settings: { semitones: -9 } }] }, drums: { rack: [{ id: 'slow', effect: 'pitch', settings: { semitones: -7 } }] }, music: { rack: [{ id: 'far', effect: 'sweep', settings: { hz: 900, q: 3 } }] } }, mix: [{ id: 'space', effect: 'reverb', settings: { seconds: 3.5, mix: 0.35 } }] },
  phone: { strips: { music: { rack: SOUND_CHAINS.telephone }, rain: { volume: 0.1 }, car: { volume: 0.1 } } },
};

interface Desk {
  context: AudioContext;
  mixer: Mixer;
  desk: SoundDesk;
  meters: Record<Name, SoundMeter>;
}
let desk: Desk | null = null;
function begin(): void {
  if (desk) return;
  const context = new AudioContext();
  const mixer = new Mixer(context, context.destination, {
    channels: { drums: { into: 'music' }, bass: { into: 'music' }, keys: { into: 'music' }, car: 1, rain: 1 },
    groups: { music: 1 },
  });
  const meters = {} as Desk['meters'];
  for (const { id } of STRIPS) meters[id] = new SoundMeter(context, id === 'mix' ? mixer.output : mixer.tap(id), { size: id === 'mix' ? 4096 : 2048 });
  desk = { context, mixer, desk: new SoundDesk(mixer, state(), PLACES, matchMedia('(pointer: coarse)').matches ? 'low' : 'high'), meters };
  const at = context.currentTime + 0.1;
  for (const [name, d] of Object.entries(SOUNDS)) {
    const buffer = context.createBuffer(1, d.length, KIT_RATE);
    buffer.copyToChannel(d as Float32Array<ArrayBuffer>, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(mixer.channel(name));
    source.start(at);
  }
  suspendWhenHidden(context);
  void context.resume().catch(() => {});
  go(place);
}
for (const type of ['pointerup', 'keydown', 'touchend'] as const) addEventListener(type, begin, { capture: true, once: true });

let place = '';
/** To another place, softly. */
function go(to: string): void {
  place = to;
  lab?.setActiveButton(to || 'here');
  desk?.desk.go(to, 0.8);
}
/** Everything as the page says. What is off is out of the chain. */
function apply(): void {
  desk?.desk.load(state());
  if (desk) for (const { id } of STRIPS) if (id !== 'mix') desk.mixer.solo(id, solos.has(id));
}

let lab: ReturnType<typeof createLab> | null = null;
const made = createLab('sound-studio', [
  { kind: 'toggle', id: 'touched', label: 'As mixed (off: as it came)', value: true, hotkey: 'KeyB', onChange: (v) => ((touched = v), apply()) },
  { kind: 'buttons', label: 'Where you are', buttons: [
    { id: 'here', label: 'Here', hotkey: 'Digit1', onClick: () => go('') }, { id: 'menu', label: 'In the menu', hotkey: 'Digit2', onClick: () => go('menu') }, { id: 'tunnel', label: 'In a tunnel', hotkey: 'Digit3', onClick: () => go('tunnel') },
    { id: 'water', label: 'Under water', hotkey: 'Digit4', onClick: () => go('water') }, { id: 'slow', label: 'Slow motion', hotkey: 'Digit5', onClick: () => go('slow') }, { id: 'phone', label: 'On the phone', hotkey: 'Digit6', onClick: () => go('phone') },
  ] },
  { kind: 'section', label: 'The one you tapped' },
  { kind: 'slider', id: 'volume', label: 'Volume', min: 0, max: 1.5, step: 0.01, value: START.drums, onInput: (v) => {
    if (chosen !== 'mix') volumes[chosen] = v;
    apply();
  } },
  { kind: 'slider', id: 'side', label: 'Left and right', min: -1, max: 1, step: 0.05, value: 0, onInput: (v) => {
    if (chosen !== 'mix') sides[chosen] = v;
    apply();
  } },
  { kind: 'buttons', buttons: [
    { id: 'mute', label: 'Mute', hotkey: 'KeyM', onClick: () => flip(mutes) }, { id: 'solo', label: 'Solo', hotkey: 'KeyS', onClick: () => flip(solos) },
    { id: 'flat', label: 'Equalizer flat', onClick: () => ((bands[chosen] = FLAT()), apply()) },
  ] },
  { kind: 'section', label: 'Drums' },
  { kind: 'toggle', id: 'gate', label: 'Gate: no hiss between the strokes', value: true, onChange: (v) => ((switches.gate = v), apply()) },
  { kind: 'slider', id: 'attack', label: 'Strokes, softer or sharper', min: -12, max: 12, step: 0.5, value: 0, unit: ' dB', onInput: (v) => ((numbers.attack = v), apply()) },
  { kind: 'slider', id: 'sustain', label: 'What rings on', min: -12, max: 12, step: 0.5, value: 0, unit: ' dB', onInput: (v) => ((numbers.sustain = v), apply()) },
  { kind: 'section', label: 'Music' },
  { kind: 'toggle', id: 'glue', label: 'Compressor: the band holds together', value: true, onChange: (v) => ((switches.glue = v), apply()) },
  { kind: 'toggle', id: 'duck', label: 'Steps back for the car', value: true, onChange: (v) => ((switches.duck = v), apply()) },
  { kind: 'section', label: 'Whole mix' },
  { kind: 'toggle', id: 'three', label: 'Compressor in three bands', value: true, onChange: (v) => ((switches.three = v), apply()) },
  { kind: 'toggle', id: 'limiter', label: 'Limiter that looks ahead', value: true, onChange: (v) => ((switches.limiter = v), apply()) },
  { kind: 'slider', id: 'push', label: 'Louder, into the limiter', min: 0, max: 16, step: 0.5, value: 8, unit: ' dB', onInput: (v) => ((numbers.push = v), apply()) },
]);
lab = made;
const duck = (): number => (desk?.desk.effect('music', 'duck') as Compressor | null)?.reduction ?? 0;
function flip(set: Set<Name>): void {
  if (chosen === 'mix') return;
  if (!set.delete(chosen)) set.add(chosen);
  apply();
}
function choose(id: Name): void {
  chosen = id;
  made.set('volume', volumes[id]);
  made.set('side', sides[id] ?? 0);
}

// ---- The picture: an equalizer over the live spectrum, and the strips under it.
const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!;
canvas.id = 'sound-spectrum';
canvas.style.touchAction = 'none';
document.body.prepend(canvas);
const box = { x: 0, y: 0, w: 1, h: 1, split: 0 };
const LOW = 25, HIGH = 20000, SPAN = 18;
const xOf = (hz: number): number => box.x + (box.w * Math.log(hz / LOW)) / Math.log(HIGH / LOW);
const hzOf = (x: number): number => LOW * (HIGH / LOW) ** Math.min(1, Math.max(0, (x - box.x) / box.w));
const yOf = (db: number): number => box.y + (box.split - box.y) * (0.5 - db / (2 * SPAN));
const gainless = (b: EqualizerBand): boolean => b.kind.endsWith('cut') || b.kind === 'notch';
const pointOf = (b: EqualizerBand): [number, number] => [xOf(b.hz), yOf(gainless(b) ? 0 : (b.gain ?? 0))];
const columns = (): { id: Name; x: number; w: number }[] => STRIPS.map(({ id }, i) => ({ id, x: box.x + (box.w * i) / STRIPS.length, w: box.w / STRIPS.length }));

let held = -1;
canvas.addEventListener('pointerdown', (e) => {
  if (e.offsetY > box.split) {
    const c = columns().find((c) => e.offsetX >= c.x && e.offsetX < c.x + c.w);
    if (c) choose(c.id);
    return;
  }
  const far = bands[chosen].map((b) => Math.hypot(pointOf(b)[0] - e.offsetX, pointOf(b)[1] - e.offsetY));
  held = far.indexOf(Math.min(...far));
  if (far[held] > 44) held = -1;
  else canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (held < 0) return;
  const b = bands[chosen][held], db = (0.5 - (e.offsetY - box.y) / (box.split - box.y)) * 2 * SPAN;
  // A cut has no height: pulled to its end of the picture it is off.
  const hz = Math.round(hzOf(e.offsetX));
  const on = b.kind === 'low cut' ? hz > LOW * 1.25 : b.kind === 'high cut' ? hz < HIGH / 1.25 : b.on;
  bands[chosen] = bands[chosen].map((o, i) => (i === held ? { ...o, hz, on, ...(!gainless(o) && { gain: Math.abs(db) < 0.4 ? 0 : Math.max(-SPAN, Math.min(SPAN, db)) }) } : o));
  apply();
});
for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, () => (held = -1));
canvas.addEventListener('wheel', (e) => {
  const i = bands[chosen].findIndex((b) => b.kind === 'bell' && Math.hypot(pointOf(b)[0] - e.offsetX, pointOf(b)[1] - e.offsetY) < 44);
  if (i < 0) return;
  e.preventDefault();
  bands[chosen] = bands[chosen].map((o, k) => (k === i ? { ...o, q: Math.min(12, Math.max(0.3, (o.q ?? 1) * (e.deltaY < 0 ? 1.15 : 1 / 1.15))) } : o));
  apply();
}, { passive: false });

const text = (s: string, x: number, y: number, color = '#93a6bd', align: CanvasTextAlign = 'left', size = 11): void => {
  g.font = `600 ${size}px system-ui, sans-serif`;
  g.textAlign = align;
  g.fillStyle = color;
  g.fillText(s, x, y);
};
function draw(): void {
  const { top, left, right, bottom } = made.insets(), ratio = Math.min(2, devicePixelRatio || 1);
  if (canvas.width !== Math.round(innerWidth * ratio) || canvas.height !== Math.round(innerHeight * ratio)) {
    canvas.width = Math.round(innerWidth * ratio);
    canvas.height = Math.round(innerHeight * ratio);
  }
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, innerWidth, innerHeight);
  box.x = left + 16;
  box.y = top + 14;
  box.w = Math.max(80, innerWidth - left - right - 32);
  box.h = Math.max(160, innerHeight - top - bottom - 28);
  box.split = box.y + box.h * 0.62;
  const { color, label } = STRIPS.find((s) => s.id === chosen)!;
  // Lines for pitch and height.
  g.lineWidth = 1;
  for (const hz of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
    g.strokeStyle = 'rgba(255,255,255,0.07)';
    g.beginPath();
    g.moveTo(xOf(hz), box.y);
    g.lineTo(xOf(hz), box.split);
    g.stroke();
    if (box.w > 420 || [100, 1000, 10000].includes(hz)) text(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, xOf(hz), box.split - 5, '#627389', 'center', 10);
  }
  for (const db of [-12, -6, 0, 6, 12]) {
    g.strokeStyle = db ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.2)';
    g.beginPath();
    g.moveTo(box.x, yOf(db));
    g.lineTo(box.x + box.w, yOf(db));
    g.stroke();
    if (db) text(`${db > 0 ? '+' : ''}${db}`, box.x + 2, yOf(db) - 3, '#627389', 'left', 10);
  }
  // What sounds now.
  const d = desk;
  if (d) {
    const s = d.meters[chosen].readSpectrum(), half = d.context.sampleRate / 2;
    g.beginPath();
    g.moveTo(box.x, box.split);
    for (let x = 0; x <= box.w; x += 2) {
      const a = Math.max(1, Math.floor((hzOf(box.x + x) / half) * s.length)), b = Math.max(a + 1, Math.ceil((hzOf(box.x + x + 2) / half) * s.length));
      let most = -140;
      for (let i = a; i < b && i < s.length; i++) most = Math.max(most, s[i]);
      g.lineTo(box.x + x, box.split - (box.split - box.y) * Math.min(1, Math.max(0, (most + 100) / 90)));
    }
    g.lineTo(box.x + box.w, box.split);
    g.fillStyle = color + '33';
    g.fill();
  }
  g.strokeStyle = touched ? color : '#627389';
  g.lineWidth = 2.5;
  g.beginPath();
  for (let x = 0; x <= box.w; x += 3) {
    const y = Math.min(box.split, Math.max(box.y, yOf(touched ? equalizerCurve(bands[chosen], hzOf(box.x + x)) : 0)));
    if (x) g.lineTo(box.x + x, y);
    else g.moveTo(box.x, y);
  }
  g.stroke();
  bands[chosen].forEach((b, i) => {
    const [x, y] = pointOf(b), works = touched && b.on !== false;
    g.beginPath();
    g.arc(x, y, i === held ? 11 : 8, 0, 7);
    g.fillStyle = works ? color : '#223044';
    g.fill();
    g.strokeStyle = '#0a0f18';
    g.stroke();
    if (i === held) text(`${b.kind} · ${b.hz} Hz${gainless(b) ? (b.on === false ? ' · off' : '') : ` · ${(b.gain ?? 0).toFixed(1)} dB`}`, Math.min(box.x + box.w - 90, Math.max(box.x + 90, x)), Math.max(box.y + 12, y - 18), '#eef4fc', 'center', 12);
  });
  text(label, box.x + 2, box.y + 14, color, 'left', 15);
  if (!d) text('Tap or press a key to hear it', box.x + box.w / 2, box.y + 34, '#eef4fc', 'center', 14);
  // The strips.
  const top2 = box.split + 14, end = box.y + box.h, tall = end - top2 - 34;
  for (const { id, x, w } of columns()) {
    const s = STRIPS.find((o) => o.id === id)!;
    g.fillStyle = id === chosen ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.035)';
    g.beginPath();
    g.roundRect(x + 2, top2, w - 4, end - top2, 8);
    g.fill();
    text(w < 62 ? s.label.slice(0, 5) : s.label, x + w / 2, end - 18, s.color, 'center', w < 62 ? 10 : 12);
    const r = d?.meters[id].read(), heard = (db: number): number => Math.min(1, Math.max(0, (db + 60) / 60));
    const mx = x + w / 2 - 8;
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fillRect(mx, top2 + 8, 16, tall);
    if (r) {
      g.fillStyle = s.color;
      g.fillRect(mx, top2 + 8 + tall * (1 - heard(r.level)), 16, tall * heard(r.level));
      g.fillStyle = r.peak > -0.1 ? '#ff5c5c' : '#fff';
      g.fillRect(mx, top2 + 7 + tall * (1 - heard(r.peak)), 16, 2);
    }
    if (id !== 'mix') {
      const y = top2 + 8 + tall * (1 - volumes[id] / 1.5);
      g.fillStyle = '#eef4fc';
      g.fillRect(mx - 6, y - 1.5, 28, 3);
    }
    const mark = mutes.has(id) ? 'muted' : solos.has(id) ? 'solo' : id === 'music' && d && touched && switches.duck && duck() < -1 ? `${duck().toFixed(0)} dB` : '';
    if (mark) text(mark, x + w / 2, end - 5, '#cfe0f4', 'center', 10);
  }
}

let frames = 0, told = 0, last = measuring ? 0 : performance.now();
function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  frames++;
  desk?.desk.step(Math.min(0.1, (now - last) / 1000));
  last = now;
  draw();
  if (now - told < 250) return;
  told = now;
  const r = desk?.meters.mix.reading;
  const n = (x: number): string => (x < -99 ? '–' : x.toFixed(1));
  made.setStats(r ? `${n(r.shortTerm)} LUFS · true peak ${n(r.truePeak)} dB · width ${(r.width * 100).toFixed(0)} %` : 'Tap or press a key to hear it');
}
made.apply();
choose((STRIPS.find((s) => s.id === new URLSearchParams(location.search).get('strip')) ?? STRIPS[0]).id);
const first = new URLSearchParams(location.search).get('at') ?? '';
go(first in PLACES ? first : '');
if (measuring) meter({ canvas, backend: () => 'Canvas 2D' })!(frame);
else requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: 'none', frames, sound: desk?.context.state ?? 'none', reading: desk?.meters.mix.reading, running: desk ? [desk.mixer.rackOf('drums').running, desk.mixer.rackOf('music').running, desk.mixer.rack.running] : [], ducked: duck(), at: desk?.desk.at }),
  lab: made, choose, go, desk: () => desk,
};
