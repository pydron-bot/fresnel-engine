import { describe, expect, it } from 'vitest';
import {
  classifyDoorProp,
  DOOR_CONTACT_MAX_GAIN,
  DOOR_CONTACT_SPECS,
  DOOR_CONTACT_SPEECH_DUCK,
  DoorContactSound,
  probeDoorContact,
} from '../examples/curbside-city/people/doorContactSound';

function makeMockAudioContext() {
  let time = 1.0;
  let activeOscs = 0;
  let maxOscs = 0;
  const freqs: number[] = [];
  const gains: number[] = [];
  const ctx = {
    get currentTime() { return time; },
    set currentTime(v: number) { time = v; },
    state: 'running' as AudioContextState,
    destination: {} as AudioDestinationNode,
    createGain() {
      return {
        gain: {
          setValueAtTime(v: number) { gains.push(v); },
          linearRampToValueAtTime(v: number) { gains.push(v); },
          exponentialRampToValueAtTime() {},
        },
        connect() { return this; },
        disconnect() {},
      };
    },
    createOscillator() {
      let stopped = false;
      const osc = {
        type: 'sine' as OscillatorType,
        onended: null as (() => void) | null,
        frequency: {
          setValueAtTime(v: number) { freqs.push(v); },
          exponentialRampToValueAtTime() {},
        },
        connect() { return this; },
        disconnect() {},
        start() {
          activeOscs++;
          if (activeOscs > maxOscs) maxOscs = activeOscs;
        },
        stop() {
          if (stopped) return;
          stopped = true;
          activeOscs = Math.max(0, activeOscs - 1);
          osc.onended?.();
        },
      };
      return osc;
    },
  };
  return {
    ctx: ctx as unknown as AudioContext,
    setTime(v: number) { time = v; },
    freqs,
    gains,
    getActiveOscs: () => activeOscs,
    getMaxOscs: () => maxOscs,
  };
}

describe('curbside door contact sound (Job 300)', () => {
  it('classifies metal post, wooden fence, and leaves soft/unrelated props silent', () => {
    expect(classifyDoorProp('lamp_post')).toBe('metal_post');
    expect(classifyDoorProp('signal_pole')).toBe('metal_post');
    expect(classifyDoorProp('mailbox_post')).toBe('metal_post');
    expect(classifyDoorProp('split_rail_fence')).toBe('wooden_fence');
    expect(classifyDoorProp('park_bench')).toBe('wooden_fence');
    expect(classifyDoorProp('bush')).toBeNull();
    expect(classifyDoorProp('flower_bed')).toBeNull();
  });

  it('probes metal_post, wooden_fence, and wall along door edge points', () => {
    const pts = [{ x: 1, z: 2 }];
    const metal = probeDoorContact(pts, () => [{ kind: 'lamp_post', x: 1.25, z: 2 }], () => false);
    expect(metal?.material).toBe('metal_post');

    const wood = probeDoorContact(pts, () => [{ kind: 'split_rail_fence', x: 1.7, z: 2 }], () => false);
    expect(wood?.material).toBe('wooden_fence');

    const wall = probeDoorContact(pts, () => undefined, () => true);
    expect(wall?.material).toBe('wall');

    const clear = probeDoorContact(pts, () => [{ kind: 'lamp_post', x: 5, z: 5 }], () => false);
    expect(clear).toBeNull();
  });

  it('keeps strictly one short voice at a time, below speech, with ducking and distinct signatures', () => {
    const mock = makeMockAudioContext();
    const player = new DoorContactSound(() => mock.ctx, () => 0.8);

    // 1. Metal post hit on rising edge; repeated frame while still touching does not retrigger.
    expect(player.observeContact({ material: 'metal_post', x: 0, z: 0 }, true)).toBe(true);
    expect(player.observeContact({ material: 'metal_post', x: 0, z: 0 }, true)).toBe(false);
    expect(player.stats.playCount).toBe(1);
    expect(player.stats.lastMaterial).toBe('metal_post');
    expect(player.stats.maxConcurrentVoices).toBe(1);
    expect(player.stats.lastPeakGain).toBeLessThanOrEqual(DOOR_CONTACT_MAX_GAIN);
    expect(mock.freqs).toContain(DOOR_CONTACT_SPECS.metal_post.mainHz);

    // 2. Clear and hit wooden fence shortly after cooldown.
    player.observeContact(null, false);
    mock.setTime(1.25);
    expect(player.observeContact({ material: 'wooden_fence', x: 0, z: 0 }, true)).toBe(true);
    expect(player.stats.lastMaterial).toBe('wooden_fence');
    expect(player.stats.maxConcurrentVoices).toBe(1);
    expect(mock.freqs).toContain(DOOR_CONTACT_SPECS.wooden_fence.mainHz);

    // 3. Speech active: ducked strictly below normal peak gain.
    const normalGain = player.stats.lastPeakGain;
    player.observeContact(null, false);
    player.noteSpeech(2.5);
    mock.setTime(1.50);
    expect(player.observeContact({ material: 'wall', x: 0, z: 0 }, true)).toBe(true);
    expect(player.stats.lastMaterial).toBe('wall');
    expect(player.stats.duckedCount).toBe(1);
    expect(player.stats.lastPeakGain).toBeLessThan(normalGain * (DOOR_CONTACT_SPEECH_DUCK + 0.05));
    expect(player.stats.maxConcurrentVoices).toBe(1);
    expect(mock.freqs).toContain(DOOR_CONTACT_SPECS.wall.mainHz);

    // 4. All three durations stay short (<= 210 ms).
    for (const spec of Object.values(DOOR_CONTACT_SPECS)) {
      expect(spec.durationSec).toBeLessThanOrEqual(0.21);
    }

    // 5. Clean dispose leaves zero active voices.
    player.dispose();
    expect(player.stats.activeVoices).toBe(0);
    expect(mock.getActiveOscs()).toBe(0);
  });

  it('safely no-ops when audio is disabled or context is absent', () => {
    const player = new DoorContactSound(() => null, () => 0);
    expect(player.play('metal_post')).toBe(false);
    expect(player.stats.playCount).toBe(0);
    player.dispose();
  });
});
