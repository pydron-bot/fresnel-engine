import { describe, expect, it } from 'vitest';
import { interiorRoomLightCpu } from '../src/world/interiorRoom';

describe('interiorRoom', () => {
  it('lights some rooms at night and none in full daylight', () => {
    expect(interiorRoomLightCpu(0.05, 0.9, 0.5, 0, 0, 1).lit).toBe(0);
    expect(interiorRoomLightCpu(0.05, 0.9, 0.5, 1, 0, 1).lit).toBe(1);
    expect(interiorRoomLightCpu(0.95, 0.9, 0.5, 1, 0, 1).lit).toBe(0);
  });

  it('assigns flickering TVs to a minority of upper rooms and lamps to the rest', () => {
    const tv = interiorRoomLightCpu(0.05, 0.9, 0.08, 1, 0, 0.2);
    const tvLater = interiorRoomLightCpu(0.05, 0.9, 0.08, 1, 0, 0.55);
    const lamp = interiorRoomLightCpu(0.05, 0.9, 0.5, 1, 0, 0.2);
    expect(tv.hasTv).toBe(true);
    expect(tv.hasLamp).toBe(false);
    expect(tvLater.flicker).not.toBeCloseTo(tv.flicker, 2);
    expect(tv.flicker).toBeGreaterThanOrEqual(0.3);
    expect(tv.flicker).toBeLessThanOrEqual(1.01);
    expect(lamp.hasLamp).toBe(true);
    expect(lamp.hasTv).toBe(false);
  });

  it('keeps ground-floor shops free of upper-room TV classification', () => {
    expect(interiorRoomLightCpu(0.05, 0.9, 0.05, 1, 0, 1, 0).hasTv).toBe(false);
  });
});
