import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as root from 'fresnel-engine';
import * as urban from 'fresnel-engine/urban';
import * as vehicles from 'fresnel-engine/vehicles';
import * as characters from 'fresnel-engine/characters';
import * as combat from 'fresnel-engine/combat';
import * as stylized from 'fresnel-engine/stylized';

describe('7.0 Split Kit Subpath Exports (Step 5)', () => {
  it('declares all 5 kit subpaths in package.json exports', () => {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'));
    for (const kit of ['urban', 'vehicles', 'characters', 'combat', 'stylized'] as const) {
      expect(pkg.exports[`./${kit}`]).toEqual({
        types: `./dist/kits/${kit}/index.d.ts`,
        import: `./dist/kits/${kit}/index.js`,
      });
    }
  });

  it('exports urban kit symbols matching the transitional root re-exports', () => {
    expect(urban.CityBuilder).toBe(root.CityBuilder);
    expect(urban.MapCityBuilder).toBe(root.MapCityBuilder);
    expect(urban.RoadGraph).toBe(root.RoadGraph);
    expect(urban.TrafficSystem).toBe(root.TrafficSystem);
    expect(urban.SidewalkCrowdSim).toBe(root.SidewalkCrowdSim);
    expect(urban.MinimapRadar).toBe(root.MinimapRadar);
    expect(urban.WorldMapOverlay).toBe(root.WorldMapOverlay);
    expect(urban.NeonReflectRenderer).toBe(root.NeonReflectRenderer);
    expect(urban.Destruction).toBe(root.Destruction);
    expect(typeof urban.createCityShadingUniforms).toBe('function');
  });

  it('exports vehicles kit symbols matching the transitional root re-exports', () => {
    expect(vehicles.VehicleActor).toBe(root.VehicleActor);
    expect(vehicles.BoatActor).toBe(root.BoatActor);
    expect(vehicles.stepVehicle).toBe(root.stepVehicle);
    expect(vehicles.tuneSpec).toBe(root.tuneSpec);
    expect(vehicles.AutopilotDriver).toBe(root.AutopilotDriver);
    expect(vehicles.StuntTracker).toBe(root.StuntTracker);
    expect(vehicles.Nitro).toBe(root.Nitro);
    expect(vehicles.Stingers).toBe(root.Stingers);
    expect(vehicles.CarEngineAudio).toBe(root.CarEngineAudio);
    expect(typeof vehicles.CarPartMaterial).toBe('function');
  });

  it('exports characters kit symbols matching the transitional root re-exports', () => {
    expect(characters.CharacterActor).toBe(root.CharacterActor);
    expect(characters.ActiveRagdollController).toBe(root.ActiveRagdollController);
    expect(characters.RagdollBudgetPool).toBe(root.RagdollBudgetPool);
    expect(characters.CharacterBatch).toBe(root.CharacterBatch);
    expect(characters.HUMANOID_BONES).toBe(root.HUMANOID_BONES);
  });

  it('exports combat kit symbols matching the transitional root re-exports', () => {
    expect(combat.resolveHitscan).toBe(root.resolveHitscan);
    expect(combat.stepProjectile).toBe(root.stepProjectile);
    expect(combat.PlayerHealth).toBe(root.PlayerHealth);
    expect(combat.ShieldDomes).toBe(root.ShieldDomes);
  });

  it('exports stylized kit symbols matching the transitional root re-exports', () => {
    expect(stylized.BroadcastPost).toBe(root.BroadcastPost);
    expect(stylized.DynamicFlashLights).toBe(root.DynamicFlashLights);
    expect(stylized.PrintedConstruction).toBe(root.PrintedConstruction);
    expect(stylized.applyBandedRimShader).toBe(root.applyBandedRimShader);
    expect(stylized.FormantVoice).toBe(root.FormantVoice);
  });
});
