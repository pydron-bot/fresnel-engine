import { describe, it, expect } from 'vitest';
import {
  ActionInput,
  PAD,
  CLASSIC_STICK_RADIUS,
  CLASSIC_STEER_DEADZONE,
  CLASSIC_STEER_EXPO,
  POINT_DRIVE_DEADZONE,
  POINT_DRIVE_EXPO,
  CLASSIC_PEDAL_REACH,
  CLASSIC_PAD_WIDTH,
  CLASSIC_PAD_HEIGHT,
  normalizeTouchSteering,
  computeClassicStick,
  computePointStick,
  computeTouchSteeringOutput,
  buildClassicPedalLayout,
  hitTestClassicPedals,
} from '../src/index';

describe('Classic touch steering 1:1 parity (src/ui/touchControls.ts + src/input/actions.ts)', () => {
  it('normalizes steering mode with Point as default', () => {
    expect(normalizeTouchSteering(undefined)).toBe('point');
    expect(normalizeTouchSteering('point')).toBe('point');
    expect(normalizeTouchSteering('directional')).toBe('point');
    expect(normalizeTouchSteering('classic')).toBe('classic');
  });

  it('Classic stick steers left/right only with 0.08 deadzone and 1.5 expo, ignoring vertical deflection', () => {
    // Inside deadzone (0.08 * 58 = 4.64 px)
    expect(computeClassicStick(4.0, -50).steer).toBe(0);
    expect(computeClassicStick(-4.5, 50).steer).toBe(0);

    // Pure vertical drag produces 0 steer and 0 moveY (throttle comes only from pedals)
    const vert = computeClassicStick(0, -CLASSIC_STICK_RADIUS);
    expect(vert.steer).toBe(0);
    expect(vert.moveY).toBe(0);

    // Mid deflection: exact shapeAxis formula ((a - dz)/(1 - dz))^expo
    const dx = CLASSIC_STICK_RADIUS * 0.54;
    const mid = computeClassicStick(dx, -20);
    const expected = ((0.54 - CLASSIC_STEER_DEADZONE) / (1 - CLASSIC_STEER_DEADZONE)) ** CLASSIC_STEER_EXPO;
    expect(mid.steer).toBeCloseTo(expected, 9);
    expect(mid.moveY).toBe(0);

    // Full left / full right
    expect(computeClassicStick(-CLASSIC_STICK_RADIUS * 1.5, 0).steer).toBe(-1);
    expect(computeClassicStick(CLASSIC_STICK_RADIUS * 1.5, 0).steer).toBe(1);
  });

  it('Point stick produces 360-degree direction vector with 0.10 deadzone and 1.15 expo', () => {
    // Inside 0.10 deadzone (5.8 px)
    const inside = computePointStick(3, -4);
    expect(inside.magnitude).toBe(0);
    expect(inside.moveX).toBe(0);
    expect(inside.moveY).toBe(0);

    // Straight up (-dy) -> moveY > 0
    const up = computePointStick(0, -CLASSIC_STICK_RADIUS * 0.55);
    const expectedMag = ((0.55 - POINT_DRIVE_DEADZONE) / (1 - POINT_DRIVE_DEADZONE)) ** POINT_DRIVE_EXPO;
    expect(up.magnitude).toBeCloseTo(expectedMag, 9);
    expect(up.moveX).toBeCloseTo(0, 9);
    expect(up.moveY).toBeCloseTo(expectedMag, 9);
  });

  it('produces exact driving inputs in Point vs Classic modes', () => {
    const classicGas = computeTouchSteeringOutput('classic', CLASSIC_STICK_RADIUS, -CLASSIC_STICK_RADIUS, {
      gas: true,
      brake: false,
      hand: false,
    });
    expect(classicGas).toEqual({ steer: 1, throttle: 1, handbrake: false, moveX: 1, moveY: 0 });

    const classicBrake = computeTouchSteeringOutput('classic', -CLASSIC_STICK_RADIUS, 0, {
      gas: false,
      brake: true,
      hand: false,
    });
    expect(classicBrake).toEqual({ steer: -1, throttle: -1, handbrake: false, moveX: -1, moveY: 0 });

    const classicDrift = computeTouchSteeringOutput('classic', 0, 0, {
      gas: true,
      brake: false,
      hand: true,
    });
    expect(classicDrift).toEqual({ steer: 0, throttle: 1, handbrake: true, moveX: 0, moveY: 0 });

    const pointMode = computeTouchSteeringOutput('directional', 0, -CLASSIC_STICK_RADIUS, {
      gas: false,
      brake: false,
      hand: false,
    });
    expect(pointMode.moveY).toBeCloseTo(1, 9);
    expect(pointMode.throttle).toBe(0);
  });

  it('mirrors Classic pedal pad geometry and hit-testing symmetrically for left-handed layout', () => {
    const right = buildClassicPedalLayout(CLASSIC_PAD_WIDTH, CLASSIC_PAD_HEIGHT, false);
    const left = buildClassicPedalLayout(CLASSIC_PAD_WIDTH, CLASSIC_PAD_HEIGHT, true);

    // Exact X mirror across padWidth = 204
    expect(left.gas.x).toBe(CLASSIC_PAD_WIDTH - right.gas.x);
    expect(left.brake.x).toBe(CLASSIC_PAD_WIDTH - right.brake.x);
    expect(left.hand.x).toBe(CLASSIC_PAD_WIDTH - right.hand.x);
    expect(left.chord.minX).toBeCloseTo(CLASSIC_PAD_WIDTH - right.chord.maxX, 9);
    expect(left.chord.maxX).toBeCloseTo(CLASSIC_PAD_WIDTH - right.chord.minX, 9);

    // Y coordinates & radii unchanged
    expect(left.gas.y).toBe(right.gas.y);
    expect(left.gas.r).toBe(49);
    expect(left.brake.r).toBe(40);
    expect(left.hand.r).toBe(33);

    // Hit-testing GAS, BRAKE, HAND, and DRIFT chord in both handedness modes
    for (const layout of [right, left]) {
      expect(hitTestClassicPedals([{ x: layout.gas.x, y: layout.gas.y }], layout, CLASSIC_PEDAL_REACH)).toEqual({
        gas: true, brake: false, hand: false, throttle: 1, handbrake: false,
      });
      expect(hitTestClassicPedals([{ x: layout.brake.x, y: layout.brake.y }], layout, CLASSIC_PEDAL_REACH)).toEqual({
        gas: false, brake: true, hand: false, throttle: -1, handbrake: false,
      });
      expect(hitTestClassicPedals([{ x: layout.hand.x, y: layout.hand.y }], layout, CLASSIC_PEDAL_REACH)).toEqual({
        gas: false, brake: false, hand: true, throttle: 0, handbrake: true,
      });
      const chordX = (layout.chord.minX + layout.chord.maxX) / 2;
      const chordY = (layout.chord.minY + layout.chord.maxY) / 2;
      expect(hitTestClassicPedals([{ x: chordX, y: chordY }], layout, CLASSIC_PEDAL_REACH)).toEqual({
        gas: true, brake: false, hand: true, throttle: 1, handbrake: true,
      });
    }
  });

  it('ActionInput keyboard & gamepad triggers match original in both Point and Classic modes', () => {
    const fakeWin = {
      addEventListener() {},
      removeEventListener() {},
      matchMedia: () => ({ matches: false }),
    } as unknown as Window;
    const input = new ActionInput({
      holds: ['handbrake', 'boost'],
      presses: [],
      keyboard: {
        up: ['KeyW'],
        down: ['KeyS'],
        left: ['KeyA'],
        right: ['KeyD'],
        bindings: [{ codes: ['Space'], hold: 'handbrake' }],
      },
      gamepad: {
        buttons: [{ button: PAD.A, hold: 'handbrake' }],
        gas: PAD.RT,
        brake: PAD.LT,
      },
      vehicle: { handbrake: 'handbrake', boost: 'boost' },
    }, fakeWin);

    const car = { x: 0, z: 0, heading: 0, vx: 0, vz: 5, speed: 5, slide: 0 };

    // Keyboard driving: identical in point and classic
    input.keyboard.steer = 1;
    input.keyboard.throttle = 1;
    input.steering = 'point';
    const kbPoint = { ...input.readVehicle(car, 0.016) };
    input.steering = 'classic';
    const kbClassic = { ...input.readVehicle(car, 0.016) };
    expect(kbPoint).toEqual(kbClassic);
    expect(kbClassic.steer).toBe(1);
    expect(kbClassic.throttle).toBe(1);
    input.keyboard.steer = 0;
    input.keyboard.throttle = 0;

    // Gamepad RT/LT trigger gas/brake + left stick steer: identical in point and classic
    input.gamepad.steer = -0.6;
    input.gamepad.throttle = 0.75; // RT 0.75 - LT 0
    input.steering = 'point';
    const gpPoint = { ...input.readVehicle(car, 0.016) };
    input.steering = 'classic';
    const gpClassic = { ...input.readVehicle(car, 0.016) };
    expect(gpPoint).toEqual(gpClassic);
    expect(gpClassic.steer).toBeCloseTo(-0.6, 9);
    expect(gpClassic.throttle).toBeCloseTo(0.75, 9);
    input.gamepad.steer = 0;
    input.gamepad.throttle = 0;

    // Touch in Classic mode uses touch.steer + touch.throttle directly
    input.steering = 'classic';
    input.touch.steer = 0.8;
    input.touch.throttle = 1;
    input.touch.moveX = 0;
    input.touch.moveY = -1; // ignored in classic mode
    const touchClassic = { ...input.readVehicle(car, 0.016) };
    expect(touchClassic.steer).toBeCloseTo(0.8, 9);
    expect(touchClassic.throttle).toBe(1);
  });
});
