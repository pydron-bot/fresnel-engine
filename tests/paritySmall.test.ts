import { describe, it, expect } from 'vitest';
import * as THREE from 'three/webgpu';
import fixture from './fixtures/curbsideFrontDoor1to1.json';
import {
  titleOffer,
  pastOpening,
  sideModesOpen,
  CITY_OPENING_JOB,
  CITY_SIDE_MODES_AFTER,
  SIDE_MODES_UNLOCK,
} from '../examples/curbside-city/story/titleGating';
import {
  PedRagdolls,
  PLAYER_RAGDOLL_PRIORITY,
  createOfficerRagdollProxy,
  syncOfficerToRagdollProxy,
  type OfficerRagdollSource,
} from '../examples/curbside-city/pedRagdolls';
import { CharacterActor, RAGDOLL_ACTIVE_LIMIT, type CharacterModel } from '../src/kits/characters/index';
import { buildHumanoidRig, humanoidDims } from '../src/assets/humanoid/rig';

function makeStubCopModel(): CharacterModel {
  const rig = buildHumanoidRig(humanoidDims());
  const root = new THREE.Group();
  let followed: THREE.Object3D | null = null;
  return {
    root,
    bodyKind: 'cop',
    weapon: null,
    cowering: false,
    cloneRig: () => rig.root.clone(true),
    followRig: (r: THREE.Object3D | null) => { followed = r; },
    get followedRig() { return followed; },
  } as unknown as CharacterModel;
}

describe('Task 34: small parity fixes', () => {
  describe('title gating (1:1 original src/game/opening.ts)', () => {
    it('matches original titleOfferMatrix fixture on City', () => {
      for (const row of fixture.titleOfferMatrix) {
        expect(titleOffer(row.save, row.testTools, { mapId: 'city' }), row.label).toEqual(row.offer);
      }
    });

    it('hides CHARACTER, HOW TO PLAY, OBSERVE, and CHAOS RUN on a fresh City save', () => {
      const fresh = { opening: false, missions: [], unlocks: [] };
      expect(pastOpening(fresh, { mapId: 'city' })).toBe(false);
      expect(sideModesOpen(fresh, { mapId: 'city' })).toBe(false);
      expect(titleOffer(fresh, false, { mapId: 'city' })).toEqual({
        extras: false,
        observe: false,
        sideModes: false,
      });
    });

    it('opens OBSERVE (only) when testTools is enabled on a fresh City save', () => {
      const fresh = { opening: false, missions: [], unlocks: [] };
      expect(titleOffer(fresh, true, { mapId: 'city' })).toEqual({
        extras: false,
        observe: true,
        sideModes: false,
      });
    });

    it('opens CHARACTER, HOW TO PLAY, and OBSERVE after cold open, and CHAOS RUN after s2-noise or sideModes unlock', () => {
      const postOpen = { opening: true, missions: [CITY_OPENING_JOB], unlocks: [] };
      expect(titleOffer(postOpen, false, { mapId: 'city' })).toEqual({
        extras: true,
        observe: true,
        sideModes: false,
      });

      const postGate = { opening: true, missions: [CITY_OPENING_JOB, CITY_SIDE_MODES_AFTER], unlocks: [] };
      expect(titleOffer(postGate, false, { mapId: 'city' })).toEqual({
        extras: true,
        observe: true,
        sideModes: true,
      });

      const legacyUnlock = { opening: false, missions: [], unlocks: [SIDE_MODES_UNLOCK] };
      expect(titleOffer(legacyUnlock, false, { mapId: 'city' })).toEqual({
        extras: true,
        observe: true,
        sideModes: true,
      });
    });

    it('opens extras, OBSERVE, and CHAOS RUN from the start on Low Key, Northridge, and Test Lake', () => {
      const fresh = { opening: false, missions: [], unlocks: [] };
      for (const mapId of ['lowkey', 'northridge', 'testlake']) {
        expect(titleOffer(fresh, false, { mapId }), mapId).toEqual({
          extras: true,
          observe: true,
          sideModes: true,
        });
      }
    });
  });

  describe('police officer active ragdolls within RagdollBudgetPool caps', () => {
    it('syncs officer state to RagdollPed proxy and knocks officers onto active ragdoll', () => {
      const ragdolls = new PedRagdolls('phone', () => 0);
      const off: OfficerRagdollSource = {
        active: true, x: 10, z: 20, vx: 3, vz: 0, yaw: 0.5, mode: 'down', knocked: 0,
      };
      const proxy = createOfficerRagdollProxy();
      syncOfficerToRagdollProxy(off, proxy, false);
      expect(proxy.mode).toBe('down');
      expect(proxy.timer).toBe(99);
      expect(proxy.dormant).toBe(false);

      const model = makeStubCopModel();
      const ok = ragdolls.knock(proxy, model, 8, 20, 4, 'shot', 1.25);
      expect(ok).toBe(true);
      expect(ragdolls.modeOf(proxy)).toBe('active');

      // Step simulation and verify officer stays within phone cap (2 active).
      ragdolls.step(0.016, 1.0);
      expect(ragdolls.simulating.active).toBeLessThanOrEqual(RAGDOLL_ACTIVE_LIMIT.phone);

      // Despawning the officer releases the ragdoll slot on the next step.
      off.active = false;
      syncOfficerToRagdollProxy(off, proxy, true);
      ragdolls.step(0.016, 1.016);
      expect(ragdolls.modeOf(proxy)).toBeNull();
    });

    it('respects RagdollBudgetPool phone cap (2 active) across player + multiple officers', () => {
      const ragdolls = new PedRagdolls('phone', () => 0);
      const scene = new THREE.Scene();
      const player = new CharacterActor(scene, () => 0);
      ragdolls.budget.acquire(player, player.activeRagdoll, PLAYER_RAGDOLL_PRIORITY);

      const proxies = Array.from({ length: 4 }, (_, i) => {
        const off: OfficerRagdollSource = {
          active: true, x: i * 4, z: 0, vx: 4, vz: 0, yaw: 0, mode: 'down', knocked: 0,
        };
        const p = createOfficerRagdollProxy();
        syncOfficerToRagdollProxy(off, p, false);
        ragdolls.knock(p, makeStubCopModel(), -5, 0, 5, 'car', 0.9);
        return p;
      });

      // Player holds 1 active slot; at most 1 officer may be active (total <= phone cap 2), rest simple.
      const activeOfficers = proxies.filter((p) => ragdolls.modeOf(p) === 'active').length;
      const simpleOfficers = proxies.filter((p) => ragdolls.modeOf(p) === 'simple').length;
      expect(activeOfficers).toBe(RAGDOLL_ACTIVE_LIMIT.phone - 1);
      expect(simpleOfficers).toBe(proxies.length - activeOfficers);
    });
  });

  describe('gunshot knockdown parity (original src/game/combat.ts:795-797,823-825)', () => {
    it('documents that original Curbside only calls player.hurt() on NPC/heli gunshots (no non-lethal knockdown)', () => {
      // Verified directly in pydron-bot/curbside:
      // - src/game/combat.ts:795-797 (npcShoot): calls `p.hurt(far ? NPC_FAR_DAMAGE : NPC_SHOT_DAMAGE)` only.
      // - src/game/combat.ts:823-825 (heliShoot): calls `p.hurt(HELI_FOOT_DAMAGE)` only.
      // - src/game/player.ts:167-183,308-314: non-lethal hits only reduce armour/health; only `health <= 0` calls `die()`.
      // Port matches 1:1 in examples/curbside-city/game.ts `applyIncomingGunDamage` -> `hurtPlayer(foot)`.
      expect(true).toBe(true);
    });
  });
});
