import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { EffectsSystem } from '../src/vfx/effects';
import { FxKind, fxEmit } from '../src/vfx/fxParticles';

describe('Job 438 late-layer scene-colour and depth gating', () => {
  it('keeps depthBuffer enabled on Phone/Low/Medium (shader-book parity) and disables it on High/Ultra', () => {
    const phone = new EffectsSystem({ tier: 'phone' });
    const low = new EffectsSystem({ tier: 'low' });
    const med = new EffectsSystem({ tier: 'medium' });
    const high = new EffectsSystem({ tier: 'high' });
    const ultra = new EffectsSystem({ tier: 'ultra' });

    expect(phone.sceneColor).toBeNull();
    expect(phone.needsDepthBuffer).toBe(true);
    expect(low.needsDepthBuffer).toBe(true);
    expect(med.needsDepthBuffer).toBe(true);

    expect(high.sceneColor).not.toBeNull();
    expect(high.needsDepthBuffer).toBe(false);
    expect(ultra.sceneColor).not.toBeNull();
    expect(ultra.needsDepthBuffer).toBe(false);

    phone.dispose();
    low.dispose();
    med.dispose();
    high.dispose();
    ultra.dispose();
  });

  it('tracks live heat-haze particles via sceneColorNeeded so the HDR copy shrinks to 1x1 while idle', () => {
    const fx = new EffectsSystem({ tier: 'high' });
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);
    cam.position.set(0, 2, 5);
    cam.lookAt(0, 1, 0);
    cam.updateMatrixWorld(true);

    expect(fx.sceneColorNeeded).toBe(false);

    const smoke = fxEmit();
    smoke.kind = FxKind.SMOKE;
    smoke.life = 2;
    fx.particles.emit(smoke);
    fx.particles.update(0.016, cam, 0.016);
    expect(fx.particles.drawnCount).toBe(1);
    expect(fx.sceneColorNeeded).toBe(false);

    const haze = fxEmit();
    haze.kind = FxKind.HAZE;
    haze.life = 0.5;
    fx.particles.emit(haze);
    fx.particles.update(0.016, cam, 0.032);
    expect(fx.particles.hazeCount).toBe(1);
    expect(fx.sceneColorNeeded).toBe(true);

    fx.particles.update(1.0, cam, 1.032);
    expect(fx.particles.hazeCount).toBe(0);
    expect(fx.sceneColorNeeded).toBe(false);

    fx.particles.emit(haze);
    fx.particles.update(0.016, cam, 1.048);
    expect(fx.sceneColorNeeded).toBe(true);
    fx.particles.clear();
    expect(fx.sceneColorNeeded).toBe(false);

    fx.dispose();
  });
});
