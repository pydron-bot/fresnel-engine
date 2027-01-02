import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { CpuEffectRunner } from '../src/experimental/effects';
import { dressPerson } from '../src/experimental/cloth';
import { applyDeepPropRelief, applySkinMicroDetail, buildPropHeightTexture } from '../src/materials';
import {
  buildTetherHitSparksEffect,
  buildTetherShieldBurstEffect,
  TetherNextEffects,
} from '../examples/tethered/src/client/nextEngine';

const ROOT = join(import.meta.dirname, '..');

function makeHeightTex(): THREE.DataTexture {
  const data = new Uint8Array(4 * 4 * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = 180;
    data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, 4, 4, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

describe('Job 431 — release 129 review regression tests', () => {
  it('Item 7: studio-person gates default Pine jersey cloth behind ?cloth=1', () => {
    const streetSrc = readFileSync(join(ROOT, 'examples/studio-person/street.ts'), 'utf8');
    expect(streetSrc).toMatch(/get\('cloth'\)\s*===\s*'1'/);
    expect(streetSrc).toMatch(/clothOptIn\s*&&\s*jerseyMesh/);
  });

  it('Item 8: dressPerson pins hanging garments to the actual skinned pin ring on shorter rigs', () => {
    const root = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = 'hips';
    hips.position.set(0, 0.60, 0);
    root.add(hips);
    const skeleton = new THREE.Skeleton([hips]);

    const rows = 4;
    const stride = 8;
    const positions = new Float32Array(rows * stride * 3);
    const si = new Uint16Array(rows * stride * 4);
    const sw = new Float32Array(rows * stride * 4);
    const indices: number[] = [];
    for (let r = 0; r < rows; r++) {
      const y = 0.61 - r * 0.055; // pin row at 0.61 m, 1 cm above 0.60 m child hips
      for (let c = 0; c < stride; c++) {
        const ang = (c / stride) * Math.PI * 2;
        const vi = r * stride + c;
        positions[vi * 3] = Math.cos(ang) * 0.14;
        positions[vi * 3 + 1] = y;
        positions[vi * 3 + 2] = Math.sin(ang) * 0.14;
        si[vi * 4] = 0;
        sw[vi * 4] = 1;
        if (r + 1 < rows) {
          const nc = (c + 1) % stride;
          const a = vi;
          const b = r * stride + nc;
          const d = (r + 1) * stride + c;
          const e = (r + 1) * stride + nc;
          indices.push(a, b, d, b, e, d);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    geo.setIndex(indices);
    geo.userData.hang = { pin: 0, rows, stride, closed: true, lining: 0 };

    const skirt = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
    skirt.name = 'ChildSkirt';
    skirt.bind(skeleton, new THREE.Matrix4());
    root.add(skirt);
    root.updateMatrixWorld(true);

    const dressed = dressPerson(skirt, { hangLineY: 0.61, gravity: 9.81, gravityScale: 0.85, iterations: 4 });
    for (let i = 0; i < 120; i++) dressed.step(1 / 60);

    // Without the mend, pinWorldY was 0.60 + (0.61 - 0.90) = 0.31 m, tearing free row 1 down below 0.45 m.
    const pos = skirt.geometry.attributes.position;
    let row1SumY = 0;
    for (let c = 0; c < stride; c++) row1SumY += pos.getY(stride + c);
    const row1MeanY = row1SumY / stride;
    expect(row1MeanY).toBeGreaterThan(0.50);
  });

  it('Item 12: skin_bake.py reads untouched source views and bakes shared images once', () => {
    const pySrc = readFileSync(join(ROOT, 'scripts/lathe/skin_bake.py'), 'utf8');
    expect(pySrc).toContain('src_views = list(views)');
    expect(pySrc).toContain('baked_n');
    expect(pySrc).toContain('baked_o');

    let hasDeps = false;
    try {
      execFileSync('python3', ['-c', 'import PIL, numpy'], { stdio: 'ignore' });
      hasDeps = true;
    } catch { /* system python lacks PIL/numpy in CI */ }
    if (hasDeps) {
      const out = execFileSync('python3', ['-c', `
import io, json, struct, sys, tempfile
from pathlib import Path
import numpy as np
from PIL import Image
sys.path.insert(0, 'scripts/lathe')
import skin_bake
src = Path('examples/public/assets/visitors/harbor-cannon.glb')
with tempfile.TemporaryDirectory() as td:
    dst = Path(td) / 'out.glb'
    skin_bake.bake_glb(src, dst, 'boat', 128)
    raw = dst.read_bytes()
    jn = struct.unpack_from('<I', raw, 12)[0]
    g = json.loads(raw[20:20+jn])
    b = 28 + jn
    t = g['textures'][g['materials'][0]['normalTexture']['index']]
    ns = t.get('extensions', {}).get('EXT_texture_webp', {}).get('source', t.get('source'))
    v = g['bufferViews'][g['images'][ns]['bufferView']]
    im = np.asarray(Image.open(io.BytesIO(raw[b+v['byteOffset']:b+v['byteOffset']+v['byteLength']])).convert('RGB'), dtype=np.float32)
    print(float((im[..., 2] / 255.0 * 2.0 - 1.0).mean()))
`], { cwd: ROOT, encoding: 'utf8' });
      // The baker reports what it made before that.
      expect(Number(out.trim().split('\n').pop())).toBeGreaterThan(0.8);
    }
  });

  it('Item 13, 15, 16: detail dy sign uses handedness, no normalize(T/B), and POM uses geomCotangentFrame', () => {
    const skinSrc = readFileSync(join(ROOT, 'src/materials/applySkinDetail.ts'), 'utf8');
    const deepSrc = readFileSync(join(ROOT, 'src/materials/applyDeepPropRelief.ts'), 'utf8');
    expect(skinSrc).not.toMatch(/normalize\(\s*tangentView\s*\)/);
    expect(skinSrc).not.toMatch(/normalize\(\s*bitangentView/);
    expect(deepSrc).not.toMatch(/normalize\(\s*tangentView\s*\)/);
    expect(deepSrc).not.toMatch(/normalize\(\s*bitangentView/);
    expect(skinSrc).toContain('detailBitangentSign');
    expect(skinSrc).toContain('dy.mul(dySign)');
    expect(deepSrc).toContain('detailBitangentSign');
    expect(deepSrc).toContain('dy.mul(dySign)');
    expect(deepSrc).toContain('geomCotangentFrame(uv(ch))');
    expect(deepSrc).toContain('.once()');
    const pomStart = deepSrc.indexOf('const computePomUv');
    const pomEnd = deepSrc.indexOf('}).once();', pomStart);
    const pomBody = deepSrc.slice(pomStart, pomEnd);
    expect(pomBody).not.toMatch(/\b(tangentView|bitangentView|normalView)\b/);
  });

  it('Item 14 & 18: applyDeepPropRelief preserves material properties, skips custom colorNode, and shares uniforms safely', () => {
    const map = makeHeightTex();
    const emissiveMap = makeHeightTex();
    const alphaMap = makeHeightTex();
    const hTex = makeHeightTex();

    const mat = new THREE.MeshStandardMaterial({
      name: 'CannonPart',
      map,
      emissive: new THREE.Color(0xffffff),
      emissiveMap,
      emissiveIntensity: 1.5,
      alphaMap,
      alphaTest: 0.5,
      vertexColors: true,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 2,
    });
    mat.userData = { tag: 'cannon' };
    const meshA = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
    const meshB = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const hA = applyDeepPropRelief(meshA, { enabled: true, tier: 'high', heightTex: hTex, depthScale: 0.01 });
    const hB = applyDeepPropRelief(meshB, { enabled: true, tier: 'high', heightTex: hTex, depthScale: 0.02 });
    expect(hA.applied).toBe(true);
    expect(hB.applied).toBe(true);
    expect(hB.depthUniform).toBe(hA.depthUniform);

    const pomMat = meshA.material as unknown as THREE.MeshStandardNodeMaterial;
    expect(pomMat.vertexColors).toBe(true);
    expect(pomMat.flatShading).toBe(true);
    expect(pomMat.alphaTest).toBe(0.5);
    expect(pomMat.alphaMap).toBe(alphaMap);
    expect(pomMat.emissiveMap).toBe(emissiveMap);
    expect(pomMat.emissiveNode).toBeTruthy();
    expect(pomMat.polygonOffset).toBe(true);
    expect(pomMat.userData.tag).toBe('cannon');

    hA.dispose();
    // Second clone still shares the live material until hB disposes.
    expect(meshB.material).toBe(pomMat);
    hB.dispose();
    expect(meshB.material).toBe(mat);

    const customNodeMat = new THREE.MeshStandardNodeMaterial({ map });
    customNodeMat.colorNode = new THREE.MeshStandardNodeMaterial().colorNode ?? (map as never);
    const customMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), customNodeMat);
    const hCustom = applyDeepPropRelief(customMesh, { enabled: true, tier: 'high', heightTex: hTex });
    expect(hCustom.applied).toBe(false);
    expect(hCustom.skippedMaterialCount).toBe(1);
    // As `applySkinMicroDetail` leaves a material: its grain is a node, and would be lost.
    const grained = new THREE.MeshStandardNodeMaterial({ map });
    grained.normalNode = vec3(0, 0, 1) as never;
    expect(applyDeepPropRelief(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), grained), { enabled: true, tier: 'high', heightTex: hTex }).skippedMaterialCount).toBe(1);
    warnSpy.mockRestore();

    // Item 18 on applySkinMicroDetail: second handle shares live strengthUniform and keeps textures alive until last dispose.
    const skinMat = new THREE.MeshStandardMaterial({ name: 'SharedSkin', roughness: 0.5 });
    const sA = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), skinMat);
    const sB = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), skinMat);
    const wm = { width: 4, height: 4, rgba: new Uint8Array(4 * 4 * 4).fill(255), slots: ['skin_pores', 'none', 'none', 'none'] as const };
    const dsA = applySkinMicroDetail(sA, { enabled: true, tier: 'high', slots: ['skin_pores', 'none', 'none', 'none'], weightMap: wm });
    const dsB = applySkinMicroDetail(sB, { enabled: true, tier: 'high', slots: ['skin_pores', 'none', 'none', 'none'], weightMap: wm });
    expect(dsB.strengthUniform).toBe(dsA.strengthUniform);
    dsA.dispose();
    expect((skinMat as unknown as THREE.MeshStandardNodeMaterial).normalNode).toBeTruthy();
    dsB.dispose();
    expect((skinMat as unknown as THREE.MeshStandardNodeMaterial).normalNode).toBeUndefined();
  });

  it('turns the height over with a picture that is turned over on upload', () => {
    const size = 8, dark = new Uint8Array(size * size * 4).fill(255);
    for (let y = 0; y < 2; y++) for (let x = 0; x < size; x++) dark.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3);
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data: { buffer: dark.slice().buffer } }) }) }) });
    const of = (flipY: boolean) => {
      const t = new THREE.Texture({} as never);
      t.flipY = flipY;
      return buildPropHeightTexture(null, t, size, 4).image.data as Uint8Array;
    };
    const as = of(false), over = of(true);
    vi.unstubAllGlobals();
    const row = (d: Uint8Array, y: number) => [...d.subarray(y * size * 4, (y + 1) * size * 4)];
    expect(row(as, 0)).not.toEqual(row(as, size - 1));
    for (let y = 0; y < size; y++) expect(row(over, y)).toEqual(row(as, size - 1 - y));
  });

  it('Item 19 & 20: TETHER ?next=1 effects play once on CPU without fixed-y=0.02 bounce jump', () => {
    const hit = buildTetherHitSparksEffect();
    const shield = buildTetherShieldBurstEffect();
    for (const em of [...hit.emitters, ...shield.emitters]) {
      expect(em.loop).toBe(false);
    }
    expect(hit.emitters[0].behaviors.some((b) => b.kind === 'bounce_ground')).toBe(false);

    const scene = new THREE.Scene();
    const fx = new TetherNextEffects(scene, true, 'high');
    expect(fx.mode).toBe('cpu');

    // Step shield burst past its 0.45 s emitter duration: zero particles should respawn at 0.46–0.65 s.
    const shieldRunner = new CpuEffectRunner(shield, 'high');
    shieldRunner.restart(0, 0, 0);
    let maxAliveAfterEnd = 0;
    for (let f = 0; f < 40; f++) {
      shieldRunner.step(1 / 60, 0, 0, 0);
      if ((f + 1) / 60 > 0.46) {
        const alive = shieldRunner.emitters.reduce((sum, e) => sum + e.liveCount, 0);
        maxAliveAfterEnd = Math.max(maxAliveAfterEnd, alive);
      }
    }
    expect(maxAliveAfterEnd).toBe(0);

    // Step hit sparks in Tailings Basin's cut (y = -3.0): no spark may jump upward > 1 m in a single step.
    const hitRunner = new CpuEffectRunner(hit, 'high');
    hitRunner.restart(0, -3.0, 0);
    let prevY: Float32Array | null = null;
    let maxJump = 0;
    const em = hitRunner.emitters[0];
    for (let f = 0; f < 30; f++) {
      hitRunner.step(1 / 60, 0, -3.0, 0);
      if (prevY) {
        for (let i = 0; i < em.capacity; i++) {
          if (em.posLife[i * 4 + 3] < 0) continue;
          const dy = em.posLife[i * 4 + 1] - prevY[i];
          if (prevY[i] > -1e5 && dy > maxJump) maxJump = dy;
        }
      }
      prevY = new Float32Array(em.capacity);
      for (let i = 0; i < em.capacity; i++) prevY[i] = em.posLife[i * 4 + 3] >= 0 ? em.posLife[i * 4 + 1] : -1e6;
    }
    expect(maxJump).toBeLessThan(1.0);
  });
});
