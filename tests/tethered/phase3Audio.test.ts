import { describe, expect, it, vi } from 'vitest';
import { parseSteps } from '../../src/audio/drums.ts';
import { TETHER_MOODS } from '../../examples/tethered/src/client/music.ts';
import { Audio } from '../../examples/tethered/src/client/audio.ts';
import { makeMap } from '../../examples/tethered/src/sim/map.ts';
import { World } from '../../examples/tethered/src/sim/world.ts';

function makeMockAudioContext() {
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() });
  const node = () => ({
    connect: vi.fn(function (this: unknown, dst: unknown) {
      return dst;
    }),
    disconnect: vi.fn(),
    gain: param(),
    frequency: param(),
    Q: param(),
    pan: param(),
    positionX: param(),
    positionY: param(),
    positionZ: param(),
    forwardX: param(),
    forwardY: param(),
    forwardZ: param(),
    upX: param(),
    upY: param(),
    upZ: param(),
    type: 'sine',
    loop: false,
    buffer: null,
    playbackRate: param(),
    detune: param(),
    start: vi.fn(),
    stop: vi.fn(),
    onended: null as null | (() => void),
  });
  return class MockAudioContext {
    state = 'running';
    sampleRate = 48000;
    currentTime = 1;
    destination = node();
    listener = node();
    createGain = vi.fn(node);
    createDynamicsCompressor = vi.fn(node);
    createBiquadFilter = vi.fn(node);
    createOscillator = vi.fn(node);
    createBufferSource = vi.fn(node);
    createStereoPanner = vi.fn(node);
    createBuffer = vi.fn((ch: number, len: number) => ({
      getChannelData: () => new Float32Array(len),
      numberOfChannels: ch,
      length: len,
    }));
    resume = vi.fn(async () => {});
    suspend = vi.fn(async () => {});
  };
}

describe('TETHER Phase 3 music & spatial audio', () => {
  it('defines valid procedural moods for all 4 uses and parses every drum/bass pattern cleanly', () => {
    const uses = new Set(Object.values(TETHER_MOODS).map((m) => m.use));
    expect(uses).toEqual(new Set(['title', 'day', 'night', 'tension']));
    for (const m of Object.values(TETHER_MOODS)) {
      expect(m.chords?.length).toBeGreaterThanOrEqual(4);
      for (const tr of m.drumTracks ?? []) {
        const parsed = parseSteps(tr.steps);
        expect(parsed.bad).toEqual([]);
        expect(parsed.steps.length).toBe(16);
      }
      if (m.bassline) expect(parseSteps(m.bassline.replace(/5/g, 'x')).bad).toEqual([]);
    }
  });

  it('runs safely on minimal Web Audio contexts with occlusion, footsteps, ambience, rail whine, and UI cues', () => {
    const prev = globalThis.AudioContext;
    vi.stubGlobal('AudioContext', makeMockAudioContext());
    try {
      const a = new Audio();
      a.start();
      const w = new World(makeMap('smelter'));
      const p = w.addPlayer('Runner', 0, false);
      const q = w.addPlayer('Enemy', 1, false);
      p.pos = { x: 0, y: 0, z: 0 };
      p.onGround = true;
      p.vel = { x: 8, y: 0, z: 0 };
      q.pos = { x: 10, y: 0, z: 0 };
      q.onGround = true;
      q.vel = { x: 0, y: 0, z: 7 };

      a.setListener(0, 1.6, 0, 0, 0);
      a.setAmbience(w, true);
      a.updateRailCharge(0.7);
      a.updateRailCharge(0);
      a.stepFootsteps(w, p.id, 0.35);
      a.consume(
        [
          { type: 'explode', pos: { x: 12, y: 1, z: 0 }, radius: 5, kind: 'arcCombo', owner: p.id },
          { type: 'breach', pos: { x: 10, y: 1, z: 2 }, by: p.id, index: 0 },
          { type: 'relay', what: 'rotate', team: -1, index: 1 },
          { type: 'hit', attacker: p.id, victim: q.id, damage: 25, head: false, kind: 'carbine', broke: 'shield' },
        ],
        w,
        p.id,
      );
      a.uiClick();
      a.uiDeploy();
      a.dryClick();
      a.setMusicVolume(0.25);
      expect(a.musicVolume).toBe(0.25);
      a.dispose();
    } finally {
      if (prev) vi.stubGlobal('AudioContext', prev);
      else vi.unstubAllGlobals();
    }
  });
});
