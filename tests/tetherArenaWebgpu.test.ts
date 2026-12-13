/**
 * Tethered: Tailings Basin on WebGPU: the converted render pieces (floodlight shafts, the first-person viewmodel's
 * muzzle flash, the tailings terrain with its classic PBR maps + cloud-shadow-ready node material) build as node graphs
 * and compile to WGSL and GLSL in Node, within WebGPU's per-stage texture budget; the viewmodel stays inside the
 * player's collision radius (the anti-wall-clipping contract that replaces a separate viewmodel pass).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { FloodlightRig, floodlightLevel } from '../examples/tether-arena/floodlights';
import { FirstPersonViewModelRig } from '../src/ui/viewmodel';
import { TerrainSystem } from '../src/world/terrain';
import { compileNodeMaterial, wgslTextureBindings } from './fixtures/nodeShaders';

function litScene(): { scene: THREE.Scene; camera: THREE.PerspectiveCamera } {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0x8899aa, 0x332211, 0.6));
  const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.04, 650);
  camera.position.set(0, 2, 10);
  camera.lookAt(0, 1, 0);
  scene.add(camera);
  return { scene, camera };
}

function compileBoth(object: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera): { vertex: string; fragment: string } {
  const glsl = compileNodeMaterial(object, scene, camera, 'glsl');
  expect(glsl.fragment.length).toBeGreaterThan(100);
  return compileNodeMaterial(object, scene, camera, 'wgsl');
}

describe('Tether arena floodlights (SpotLight + TSL light shaft)', () => {
  it('are off by day and fully on from late dusk', () => {
    expect(floodlightLevel(0.55)).toBe(0);
    expect(floodlightLevel(0.22)).toBe(0);
    expect(floodlightLevel(0.12)).toBeGreaterThan(0.3);
    expect(floodlightLevel(0.0)).toBe(1);
    expect(floodlightLevel(-0.3)).toBe(1);
  });

  it('adds an aimed spot light + shaft per lamp, toggles them with the level and brightens the lamp panel', () => {
    const rig = new FloodlightRig();
    const lampMat = new THREE.MeshStandardMaterial({ name: 'worklight', emissive: 0xffe0aa, emissiveIntensity: 2.5 });
    const other = new THREE.MeshStandardMaterial({ name: 'steel' });
    const lamp = new THREE.Group();
    lamp.add(new THREE.Mesh(new THREE.BoxGeometry(), lampMat), new THREE.Mesh(new THREE.BoxGeometry(), other));
    const head = new THREE.Vector3(-14, 6.5, 22);
    const target = new THREE.Vector3(-3.4, 1.4, 11.4);
    rig.add(head, target, lamp);
    rig.add(head.clone().setX(14), target.clone().setX(3.4), lamp);
    expect(rig.lights).toHaveLength(2);
    expect(rig.shafts).toHaveLength(2);
    expect(rig.lights[0].castShadow).toBe(false);
    expect(rig.lights[0].target.position.equals(target)).toBe(true);
    // The shaft's -Y axis (the cone's opening direction) points at the target.
    const axis = new THREE.Vector3(0, -1, 0).applyQuaternion(rig.shafts[0].quaternion);
    expect(axis.dot(target.clone().sub(head).normalize())).toBeCloseTo(1, 5);

    rig.update(0.6); // day
    expect(rig.lights.every((l) => !l.visible)).toBe(true);
    expect(rig.shafts.every((s) => !s.visible)).toBe(true);
    expect(lampMat.emissiveIntensity).toBeCloseTo(2.5);
    rig.update(-0.2); // night
    expect(rig.level).toBe(1);
    expect(rig.lights.every((l) => l.visible && l.intensity > 100)).toBe(true);
    expect(rig.shafts.every((s) => s.visible)).toBe(true);
    expect(lampMat.emissiveIntensity).toBeCloseTo(2.5 * 4.5);
    expect(other.emissiveIntensity).toBe(1);
    rig.dispose();
  });

  it('shaft material is an unlit additive node material that compiles on both backends', () => {
    const { scene, camera } = litScene();
    const rig = new FloodlightRig();
    rig.add(new THREE.Vector3(0, 6, 0), new THREE.Vector3(0, 0, -12));
    scene.add(rig.group);
    rig.update(-0.1);
    const mat = rig.shaftMaterial;
    expect(mat.isNodeMaterial).toBe(true);
    expect(mat.lights).toBe(false);
    expect(mat.blending).toBe(THREE.AdditiveBlending);
    expect(mat.depthWrite).toBe(false);
    const wgsl = compileBoth(rig.shafts[0], scene, camera);
    expect(wgslTextureBindings(wgsl.fragment)).toBe(0);
    rig.dispose();
  });
});

describe('First-person viewmodel rig on WebGPU', () => {
  it('muzzle flash is a MeshBasicNodeMaterial that compiles on both backends', () => {
    const { scene, camera } = litScene();
    const rig = new FirstPersonViewModelRig(camera, 0.38);
    const flash = rig.vmRoot.getObjectByName('fe-vm-muzzle-flash') as THREE.Mesh;
    expect(flash).toBeDefined();
    const mat = flash.material as THREE.MeshBasicNodeMaterial;
    expect(mat.isNodeMaterial).toBe(true);
    expect(mat.blending).toBe(THREE.AdditiveBlending);
    rig.setSlots([{ group: new THREE.Group() }]);
    rig.triggerRecoil(1, 0x38e8ff);
    expect(mat.color.getHex()).toBe(0x38e8ff);
    compileBoth(flash, scene, camera);
    rig.dispose();
  });

  it('keeps the weapon (hip, ADS, recoil, slash) within the player collision radius: no wall clipping', () => {
    const { camera } = litScene();
    camera.position.set(0, 0, 0);
    camera.rotation.set(0, 0, 0);
    camera.updateMatrixWorld(true);
    const rig = new FirstPersonViewModelRig(camera, 0.38);
    // A 0.62 m-long rifle (longer than the Tethered viewmodels) pointing down -Z, muzzle at the front.
    const gun = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.62));
    body.position.z = -0.2;
    gun.add(body);
    rig.setSlots([{ group: gun }, { group: new THREE.Group(), isMelee: true }]);
    const box = new THREE.Box3();
    const PLAYER_RADIUS = 0.62;
    const NEAR = 0.04;
    for (const ads of [false, true]) {
      for (let f = 0; f < 30; f++) {
        if (f === 3) rig.triggerRecoil(1.6);
        rig.update({ dt: 1 / 60, moveSpeed: 10.6, onGround: true, ads, lookDeltaX: 0.2, lookDeltaY: -0.2, visible: true });
        rig.anchor.updateMatrixWorld(true);
        box.setFromObject(body);
        const farthest = Math.max(...[box.min, box.max].flatMap((p) => [Math.hypot(p.x, p.y, p.z)]), -box.min.z);
        expect(farthest).toBeLessThan(PLAYER_RADIUS);
        // Nothing of the weapon reaches behind the near plane.
        expect(-box.max.z).toBeGreaterThan(NEAR * 0.5);
      }
    }
    rig.dispose();
  });
});

describe('Tailings terrain (classic PBR maps on the TerrainSystem node material)', () => {
  it('compiles with map + bump + roughness maps on both backends within the 16-texture stage budget', () => {
    const { scene, camera } = litScene();
    scene.environment = new THREE.CubeTexture();
    const terrain = new TerrainSystem(scene, { size: 40, segments: 8, heightAt: (x, z) => Math.sin(x * 0.1) + Math.cos(z * 0.1) });
    const tex = () => {
      const t = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(24, 24);
      t.needsUpdate = true;
      return t;
    };
    const mat = terrain.material;
    mat.map = tex();
    mat.bumpMap = tex();
    mat.bumpScale = 0.24;
    mat.roughnessMap = tex();
    mat.needsUpdate = true;
    const wgsl = compileBoth(terrain.mesh, scene, camera);
    expect(wgslTextureBindings(wgsl.fragment)).toBeLessThanOrEqual(16);
    expect(wgsl.fragment).toMatch(/terrain|vertexColor|nodeVarying/i);
    terrain.dispose();
  });
});
