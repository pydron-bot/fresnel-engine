import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ParticleSystem, WeatherSystem } from '../src/index';

describe('Fresnel Engine v0.5.0 — ParticleSystem & WeatherSystem', () => {
  it('pools, updates, and expires soft & additive particles cleanly', () => {
    const scene = new THREE.Scene();
    const ps = new ParticleSystem(scene, 64, 64);

    ps.emitTireSmoke(0, 0, 0, 5, 0);
    ps.emitNitroFlame(0, 0.5, 0, 0, -1);
    ps.burst({ x: 1, y: 1, z: 1, count: 12, lifeMin: 0.2, lifeMax: 0.3, additive: true });
    ps.update(0.05);
    expect(ps.activeCount).toBe(14);

    // Advance well beyond max lifetime -> all particles should expire
    for (let i = 0; i < 40; i++) ps.update(0.05);
    expect(ps.activeCount).toBe(0);
    ps.dispose();
  });

  it('ramps WeatherSystem precipitation, wetness & visibility across modes', () => {
    const scene = new THREE.Scene();
    const weather = new WeatherSystem(scene, 64, 48);
    const cam = new THREE.Vector3(10, 4, 10);

    weather.setMode('clear', true);
    weather.update(0.016, cam);
    expect(weather.rainMesh.visible).toBe(false);
    expect(weather.snowMesh.visible).toBe(false);
    expect(weather.wetness).toBe(0);

    weather.setMode('storm');
    for (let i = 0; i < 40; i++) weather.update(0.05, cam, 3.0, 1.0);
    expect(weather.rainMesh.visible).toBe(true);
    expect(weather.rainIntensity).toBeGreaterThan(0.8);
    expect(weather.wetness).toBeGreaterThan(0.5);

    weather.setMode('snow', true);
    weather.update(0.05, cam);
    expect(weather.snowMesh.visible).toBe(true);
    expect(weather.rainMesh.visible).toBe(false);
    weather.dispose();
  });
});
