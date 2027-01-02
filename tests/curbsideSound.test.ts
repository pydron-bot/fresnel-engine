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

  it('has everything made before the first touch, without turning the sound on', () => {
    const { settings, context } = fixture();
    const made: string[] = [], ctx = context as unknown as AudioContext;
    const bus = { isEnabled: false, context: ctx, toggle: vi.fn(() => (bus.isEnabled = true)), setVolume: vi.fn(), prepare: () => void made.push('bus') };
    const radio = { setPlayback: vi.fn(), setVolumes: vi.fn(), prepare: () => void made.push('mixer') };
    const opened = vi.fn();
    const sound = new CurbsideSound(bus, radio, settings, () => false, opened);
    sound.prepare(() => ctx, () => void made.push('the rest'));
    expect(made).toEqual(['bus', 'mixer', 'the rest']);
    // A browser may let the context run from the start: still nobody has asked for sound.
    expect(bus.toggle).not.toHaveBeenCalled();
    expect(radio.setPlayback).not.toHaveBeenCalled();
    expect(opened).not.toHaveBeenCalled();
    sound.activate();
    sound.activate();
    expect(opened).toHaveBeenCalledTimes(1);
    expect(radio.setPlayback).toHaveBeenLastCalledWith(ctx);
  });

  it('makes nothing for a player whose sound is off, and goes on when a context is refused', () => {
    const off = fixture(false), context = vi.fn(() => null);
    off.sound.prepare(context);
    expect(context).not.toHaveBeenCalled();
    const on = fixture(), warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => on.sound.prepare(() => { throw new Error('blocked'); })).not.toThrow();
    expect(warned).toHaveBeenCalledOnce();
    warned.mockRestore();
    on.sound.activate();
    expect(on.bus.isEnabled).toBe(true);
  });
});
