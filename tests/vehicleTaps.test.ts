import { afterEach, describe, expect, it, vi } from 'vitest';
import { VirtualController } from '../src/input/virtualController';
import { TOUCH_TUNING_SPECS, TuningRegistry } from '../src/input/tuning';
import { createVehicleState } from '../src/physics/arcadeVehicle';
import { CurbsideInput } from '../examples/curbside-city/controls/curbsideInput';

// DOM stand-in with the default landscape pedal sizes. Deliver real event
// sequences to the controller, including implicit capture loss after pointerup.
class NodeStub extends EventTarget {
  className = '';
  dataset = {};
  style = { setProperty() {} };
  classList = { add() {}, remove() {}, toggle() {} };
  append() {}
  remove() {}
  setPointerCapture() {}
  getBoundingClientRect() {
    const [left, top, width, height] = this.className.endsWith('-gas')
      ? [106, 80, 98, 98]
      : this.className.endsWith('-brake')
        ? [0, 94, 80, 80]
        : this.className.endsWith('-hand')
          ? [122, 0, 66, 66]
          : [0, 0, 204, 178];
    return { left, top, width, height };
  }
}

afterEach(() => vi.unstubAllGlobals());

function mount() {
  const elements: NodeStub[] = [];
  vi.stubGlobal('window', Object.assign(new EventTarget(), { innerWidth: 844, innerHeight: 390 }));
  vi.stubGlobal('document', {
    head: new NodeStub(),
    createElement() {
      const el = new NodeStub();
      elements.push(el);
      return el;
    },
  });
  const input = new CurbsideInput(window);
  input.setDriving(true);
  const pedal = { label: '', icon: '' };
  const vc = new VirtualController({
    root: new NodeStub() as unknown as HTMLElement,
    out: input.touch,
    modes: ['car', 'foot'],
    mirrorBody: false,
    stick: { roles: { car: 'drive', foot: 'walk' } },
    tuning: new TuningRegistry(TOUCH_TUNING_SPECS, { storageKey: 'test' }),
    pedals: { modes: ['car'], hand: 'handbrake', gas: pedal, brake: pedal, handPedal: pedal },
    buttons: [{ id: 'nos', className: 'nos', html: '', modes: ['car'], hold: 'boost' }],
  });
  input.addResetHook(() => vc.reset());
  const car = createVehicleState(0, 0, 0);
  function send(type: string, x = 155, y = 129, id = 1) {
    const el = elements.find((e) => e.className === (x < 0 ? 'tbtn nos' : 'pedal-pad'))!;
    el.dispatchEvent(Object.assign(new Event(type), { pointerId: id, clientX: x, clientY: y }));
    if (type === 'pointerup') send('lostpointercapture', x, y, id);
  }
  return { vc, input, send, tick: (dt = 1 / 60) => ({ ...input.readVehicle(car, dt) }) };
}

const neutral = { throttle: 0, handbrake: false, boost: false };

describe('touch driving between simulation ticks', () => {
  it.each(['classic', 'point'] as const)('delivers quick taps for one step in %s steering', (steering) => {
    const { input, send, tick } = mount();
    input.steering = steering;
    for (const [x, y, throttle, handbrake, boost] of [
      [155, 129, 1, false, false],
      [40, 134, -1, false, false],
      [155, 33, 0, true, false],
      [155, 72, 1, true, false],
      [-1, 0, 0, false, true],
    ] as const) {
      send('pointerdown', x, y);
      send('pointerup', x, y);
      expect(tick(0)).toMatchObject(neutral);
      expect(tick()).toMatchObject({ throttle, handbrake, boost });
      expect(tick()).toMatchObject(neutral);
    }
  });
  it('does not extend a sampled hold or replay it on minor movement', () => {
    const { send, tick } = mount();
    send('pointerdown');
    send('pointerdown', -1, 0, 2);
    expect(tick()).toMatchObject({ throttle: 1, boost: true });
    expect(tick()).toMatchObject({ throttle: 1, boost: true });
    send('pointermove', 153, 130);
    send('pointerup');
    send('pointerup', -1, 0, 2);
    expect(tick()).toMatchObject(neutral);
  });
  it('tracks sliding between pedals and independent fingers', () => {
    const { send, tick } = mount();
    send('pointerdown');
    send('pointermove', 40, 134);
    send('pointerdown', 155, 33, 2);
    send('pointerup', 40, 134);
    send('pointerup', 155, 33, 2);
    expect(tick()).toMatchObject({ throttle: -1, handbrake: true });
    send('pointerdown', -1, 0, 3);
    send('pointerdown', -1, 0, 4);
    send('pointerup', -1, 0, 3);
    expect(tick()).toMatchObject({ boost: true });
    expect(tick()).toMatchObject({ boost: true });
    send('pointerup', -1, 0, 4);
    expect(tick()).toMatchObject(neutral);
  });
  it.each(['pointercancel', 'lostpointercapture'])('discards cancelled contacts on %s', (type) => {
    const { send, tick } = mount();
    send('pointerdown', 155, 72);
    send('pointerdown', -1, 0, 2);
    send(type, 155, 72);
    send(type, -1, 0, 2);
    expect(tick()).toMatchObject(neutral);
  });
  it('drops pending taps on pause, mode changes, context reset and teardown', () => {
    const { vc, input, send, tick } = mount();
    for (const reset of [
      () => input.resetAll(),
      () => input.resetActions(),
      () => {
        vc.setMode('foot');
        vc.setMode('car');
      },
      () => vc.dispose(),
    ]) {
      send('pointerdown', 155, 72);
      send('pointerdown', -1, 0, 2);
      send('pointerup', 155, 72);
      send('pointerup', -1, 0, 2);
      reset();
      expect(tick()).toMatchObject(neutral);
    }
  });
});
