import { describe, expect, it, vi } from 'vitest';
import { CurbsideSound } from '../examples/curbside-city/sound';

function fixture(enabled = true) {
  const context = { state: 'running', resume: vi.fn(async () => {}) };
  const bus = {
    isEnabled: false,
    get context() {
      return this.isEnabled ? (context as unknown as AudioContext) : null;
    },
    toggle: vi.fn(() => (bus.isEnabled = !bus.isEnabled)),
    setVolume: vi.fn(),
  };
  const radio = { setPlayback: vi.fn(), setVolumes: vi.fn() };
  const settings = { sound: enabled, musicVol: 0.42, sfxVol: 0.65 };
  const state = { paused: false, changingTier: false };
  const sound = new CurbsideSound(bus, radio, settings, () => state.paused || state.changingTier);
  sound.sync();
  return { sound, settings, state, radio, bus, context };
}

describe('Curbside sound', () => {
  it('starts both mixes only after input and reuses the context', () => {
    const { sound, bus, radio, context } = fixture();
    expect(bus.toggle).not.toHaveBeenCalled();
    expect(radio.setPlayback).toHaveBeenLastCalledWith(null);
    sound.activate();
    sound.activate();
    expect(bus.toggle).toHaveBeenCalledTimes(1);
    expect(radio.setPlayback).toHaveBeenLastCalledWith(context);
    expect(bus.setVolume).toHaveBeenLastCalledWith(1);
    expect(radio.setVolumes).toHaveBeenLastCalledWith(0.42, 0.65);
  });

  it('makes the sound while the game loads, in two steps, and starts nothing', () => {
    const { sound, bus, radio, settings, context } = fixture();
    const [open, instruments] = [vi.fn(() => context), vi.fn()];
    Object.assign(bus, { prepare: open });
    Object.assign(radio, { prepare: instruments });
    const steps = sound.prepare();
    steps.next();
    expect([open.mock.calls.length, instruments.mock.calls.length]).toEqual([1, 0]);
    expect(steps.next().done).toBe(true);
    expect(instruments).toHaveBeenCalledWith(context);
    expect(bus.isEnabled).toBe(false);
    expect(radio.setPlayback).toHaveBeenLastCalledWith(null);
    // Refused, or sound off: the first touch does it, or nobody.
    open.mockImplementation(() => { throw new Error('not before a touch'); });
    expect(() => [...sound.prepare()]).not.toThrow();
    settings.sound = false;
    open.mockClear();
    expect([...sound.prepare()]).toEqual([]);
    expect(open).not.toHaveBeenCalled();
  });

  it('respects a saved mute and distinguishes it from zero effects volume', () => {
    const { sound, bus, settings, radio, context } = fixture(false);
    sound.activate();
    expect(sound.test()).toBe('Sound off');
    expect(bus.toggle).not.toHaveBeenCalled();
    settings.sound = true;
    settings.sfxVol = 0;
    sound.activate();
    expect(sound.test()).toBe('Raise SFX');
    expect(radio.setPlayback).toHaveBeenLastCalledWith(context);
    expect(bus.setVolume).toHaveBeenLastCalledWith(0);
  });

  it('keeps the game silent until both pause and quality changes have finished', () => {
    const { sound, bus, settings, radio, state } = fixture();
    sound.activate();
    state.paused = true;
    sound.sync();
    state.changingTier = true;
    settings.sfxVol = 0.325;
    sound.sync();
    state.paused = false;
    sound.sync();
    expect(bus.setVolume).toHaveBeenLastCalledWith(0);
    expect(radio.setPlayback).toHaveBeenLastCalledWith(null);
    state.changingTier = false;
    sound.sync();
    expect(bus.setVolume).toHaveBeenLastCalledWith(0.5);
    state.paused = true;
    settings.sound = false;
    sound.sync();
    state.paused = false;
    sound.sync();
    sound.activate();
    expect(bus.isEnabled).toBe(false);
    expect(radio.setPlayback).toHaveBeenLastCalledWith(null);
  });

  it('recovers after a denied creation and retries an interrupted or suspended context', () => {
    const { sound, bus, context } = fixture();
    bus.toggle.mockImplementationOnce(() => {
      throw new Error('blocked');
    });
    sound.activate();
    expect(bus.isEnabled).toBe(false);
    sound.activate();
    expect(bus.isEnabled).toBe(true);
    context.state = 'interrupted';
    context.resume.mockRejectedValueOnce(new Error('not allowed'));
    sound.activate();
    context.state = 'suspended';
    sound.activate();
    context.state = 'closed';
    sound.activate();
    expect(context.resume).toHaveBeenCalledTimes(2);
  });
});
