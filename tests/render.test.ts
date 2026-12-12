import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GtaoPass, SsrPass, CinematicGradePass, ComputeSwarmField, probeWebGpuLimits } from '../src/index';

describe('Fresnel Engine v2.6.0–v3.0.0 — GTAO, SSR, Cinematic Passes & WebGPU Swarm', () => {
  it('constructs, configures, and resizes GtaoPass, SsrPass, and CinematicGradePass cleanly', () => {
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 500);
    cam.position.set(0, 5, 10);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();

    const gtao = new GtaoPass(1280, 720, cam, { radius: 1.8, intensity: 1.2, contactShadows: 0.6 });
    gtao.setSunDirection(new THREE.Vector3(0.5, 0.8, 0.3).normalize());
    gtao.setSize(1920, 1080);
    expect(gtao.radius).toBe(1.8);
    expect(gtao.intensity).toBe(1.2);
    expect(gtao.contactShadows).toBe(0.6);
    gtao.dispose();

    const ssr = new SsrPass(1280, 720, cam);
    ssr.strength = 0.52;
    ssr.maxDistance = 30;
    ssr.setSize(1920, 1080);
    expect(ssr.strength).toBe(0.52);
    expect(ssr.maxDistance).toBe(30);
    ssr.dispose();

    const cine = new CinematicGradePass(1280, 720, cam);
    cine.dofStrength = 0.45;
    cine.dofFocus = 14;
    cine.motionBlur = 0.3;
    cine.aaEnabled = true;
    cine.setSize(1920, 1080);
    expect(cine.dofStrength).toBe(0.45);
    expect(cine.motionBlur).toBe(0.3);
    cine.dispose();
  });

  it('probes WebGPU limits safely in headless Node and steps ComputeSwarmField boids', async () => {
    const report = await probeWebGpuLimits();
    expect(report.maxSampledTextures).toBeGreaterThanOrEqual(16);

    const scene = new THREE.Scene();
    const swarm = new ComputeSwarmField(scene, { count: 128, radius: 24, speed: 5 });
    const x0 = swarm.pos[0];
    swarm.update(0.1, 0, 2, 0);
    expect(swarm.pos[0]).not.toBe(x0);
    expect(swarm.count).toBe(128);
    swarm.dispose();
  });
});
