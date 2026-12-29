/**
 * Three.js WebGPU adapter wiring `AnimalSkinMesh` (`src/experimental/animals`) to
 * `FurCoat` (`src/experimental/fur`) plus anatomical eyes, wet nose pad, antlers/horns,
 * hoof keratin shoes, and flowing horse mane/tail / cow switch tassel.
 */
import * as THREE from 'three/webgpu';
import {
  ANIMAL_BONE,
  ANIMAL_COAT_PROFILES,
  AnimalWalker,
  buildAnimalMesh,
  evaluateAnimalGroom,
  type AnimalFeatureMesh,
  type AnimalGait,
  type AnimalGroomSample,
  type AnimalParams,
} from '../../../src/experimental/animals';
import { FurCoat, type FurLimits, type FurLook } from '../../../src/experimental/fur';
import type { QualityTier } from '../../../src/core/quality';

export type AnimalViewMode = 'clay' | 'silhouette' | 'coat';

export class DrivenAnimalSkeleton extends THREE.Skeleton {
  override update(): void {
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

export interface AnimalRigOptions {
  readonly view: AnimalViewMode;
  readonly tier: QualityTier;
  readonly detail?: 'full' | 'low';
  readonly furLimits?: Partial<FurLimits>;
  /** Shape the bind surface before the fur generator samples its roots. */
  readonly fit?: (geometry: THREE.BufferGeometry, skeleton: ReturnType<typeof buildAnimalMesh>['skeleton']) => void;
  readonly groundAt?: (x: number, z: number) => number;
  /** Subtle green-gold tapetum eyeshine glow for deer caught in headlights! */
  readonly eyeshine?: number;
  /** Local coat study overrides. Defaults keep the species preset. */
  readonly coat?: Partial<FurLook>;
  readonly comb?: (x:number,y:number,z:number,sample:AnimalGroomSample)=>void;
}

function makeFeatureGeo(src: AnimalFeatureMesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(src.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(src.normals, 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(src.skinIndices, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(src.skinWeights, 4));
  g.setIndex(new THREE.BufferAttribute(src.indices, 1));
  return g;
}

export class AnimalRig {
  readonly group = new THREE.Group();
  readonly walker: AnimalWalker;
  readonly skeleton: DrivenAnimalSkeleton;
  readonly bodyMesh: THREE.SkinnedMesh;
  readonly fur: FurCoat | null = null;
  readonly extras: THREE.SkinnedMesh[] = [];
  readonly clayMat: THREE.MeshStandardNodeMaterial;
  readonly silMat: THREE.MeshBasicNodeMaterial;
  readonly params: AnimalParams;
  readonly view: AnimalViewMode;
  readonly vertexCount: number;
  readonly triangleCount: number;
  private readonly disposables: Array<{ dispose(): void }> = [];

  constructor(params: AnimalParams, opts: AnimalRigOptions) {
    this.params = params;
    this.view = opts.view;
    const profile = ANIMAL_COAT_PROFILES[params.coat];
    this.walker = new AnimalWalker(params, opts.groundAt ?? (() => 0));
    const built = buildAnimalMesh(params, opts.detail ?? 'full');
    this.vertexCount = built.vertexCount;
    this.triangleCount = built.triangleCount;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(built.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(built.normals, 3));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(built.skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(built.skinWeights, 4));
    geo.setIndex(new THREE.BufferAttribute(built.indices, 1));
    opts.fit?.(geo, built.skeleton);
    this.disposables.push(geo);

    this.skeleton = new DrivenAnimalSkeleton(Array.from({ length: ANIMAL_BONE.COUNT }, () => new THREE.Bone()));
    this.clayMat = new THREE.MeshStandardNodeMaterial({ color: params.clayColor, roughness: 0.68, metalness: 0.0 });
    this.silMat = new THREE.MeshBasicNodeMaterial({ color: 0x0b0c0e });
    this.silMat.lights = false;
    this.disposables.push(this.clayMat, this.silMat);

    this.bodyMesh = new THREE.SkinnedMesh(geo, opts.view === 'silhouette' ? this.silMat : this.clayMat);
    this.bodyMesh.name = `animal:${params.name}`;
    this.bodyMesh.bindMode = THREE.DetachedBindMode;
    this.bodyMesh.bind(this.skeleton, new THREE.Matrix4());
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.bodyMesh.frustumCulled = false;
    this.group.add(this.bodyMesh);

    // Attach eyes, wet nose pad, keratin antlers/horns/hooves, and flowing mane/tail ribbons!
    const attach = (src: AnimalFeatureMesh | null, mat: THREE.Material, label: string, castShadow = true): void => {
      if (!src) return;
      const g = makeFeatureGeo(src);
      this.disposables.push(g);
      const m = new THREE.SkinnedMesh(g, opts.view === 'silhouette' ? this.silMat : mat);
      m.name = `${params.name}:${label}`;
      m.bindMode = THREE.DetachedBindMode;
      m.bind(this.skeleton, new THREE.Matrix4());
      m.castShadow = castShadow && opts.view !== 'silhouette';
      m.receiveShadow = opts.view !== 'silhouette';
      m.frustumCulled = false;
      this.group.add(m);
      this.extras.push(m);
    };

    const eyeShine = opts.eyeshine ?? 0;
    const eyeMat = new THREE.MeshStandardNodeMaterial({
      color: profile.eyeColor,
      roughness: 0.06,
      metalness: 0.05,
      emissive: eyeShine > 0 ? 0xe0d884 : 0x000000,
      emissiveIntensity: eyeShine,
    });
    const noseMat = new THREE.MeshStandardNodeMaterial({
      color: opts.view === 'clay' ? 0x3b3532 : profile.noseColor,
      roughness: 0.24,
      metalness: 0.02,
    });
    const hardColor = opts.view === 'clay' ? 0x7b7166 : (params.antlerScale > 0.05 ? profile.antlerColor : profile.hoofColor);
    const hardMat = new THREE.MeshStandardNodeMaterial({
      color: hardColor,
      roughness: params.antlerScale > 0.05 ? 0.62 : 0.42,
      metalness: 0.0,
    });
    const maneMat = new THREE.MeshStandardNodeMaterial({
      color: opts.view === 'clay' ? params.clayColor : profile.maneColor,
      roughness: opts.view === 'clay' ? 0.72 : 0.56,
      metalness: 0.0,
    });
    this.disposables.push(eyeMat, noseMat, hardMat, maneMat);

    attach(built.eyes, eyeMat, 'eyes', false);
    attach(built.nose, noseMat, 'nose', false);
    attach(built.hardParts, hardMat, 'hardParts', true);
    attach(built.hairCurtain, maneMat, 'hairCurtain', true);

    if (opts.view === 'coat') {
      // Scale strand width smoothly with body size so large animals (horse/cow/deer) stay lush & zero-speckle!
      const widthScale = Math.max(1.0, Math.pow(params.shoulderHeight / 0.50, 0.55));
      const look: FurLook = {
        length: profile.length,
        vary: profile.vary,
        lie: profile.lie,
        under: profile.under,
        underLength: profile.underLength,
        width: profile.width * widthScale,
        clump: profile.clump,
        curl: profile.curl,
        turns: profile.turns,
        frizz: profile.frizz,
        droop: profile.droop,
        soft: profile.soft,
        main: profile.main,
        light: profile.light,
        dark: profile.dark,
        marks: profile.marks,
        base: profile.base,
        ticking: profile.ticking,
        shine: profile.shine,
        glow: profile.glow,
        frost: profile.frost,
        ...opts.coat,
      };
      const scratch: AnimalGroomSample = { wayX: 0, wayY: 0, wayZ: 0, flat: 0.8, length: 0.02, light: 0, dark: 0, thick: 1, open: 1 };
      this.fur = new FurCoat(this.bodyMesh, {
        coat: look,
        tier: opts.tier,
        ...(opts.furLimits ? { limits: opts.furLimits } : {}),
        near: Math.max(2.4, params.shoulderHeight * 3.8),
        seed: params.name.length * 137 + 19,
        groom: (pt, nrm, out) => {
          evaluateAnimalGroom(pt.x, pt.y, pt.z, nrm.x, nrm.y, nrm.z, params, built.skeleton, scratch);
          opts.comb?.(pt.x,pt.y,pt.z,scratch);
          out.way.set(scratch.wayX, scratch.wayY, scratch.wayZ);
          out.flat = scratch.flat;
          out.length = scratch.length;
          out.light = scratch.light;
          out.dark = scratch.dark;
          out.thick = scratch.thick;
          out.open = scratch.open;
        },
      });
    }
  }

  syncPose(pose: ReturnType<AnimalWalker['step']>, dt: number, camera: THREE.Camera, renderer: THREE.WebGPURenderer): void {
    this.skeleton.boneMatrices!.set(pose.skinMatrices);
    this.skeleton.update();
    if (this.fur) this.fur.update(dt, camera, renderer);
  }

  poseAt(phase: number, gait: AnimalGait, speed: number, camera: THREE.Camera, renderer: THREE.WebGPURenderer): ReturnType<AnimalWalker['poseAtPhase']> {
    const pose = this.walker.poseAtPhase(phase, gait, speed);
    this.syncPose(pose, 0.016, camera, renderer);
    return pose;
  }

  dispose(): void {
    this.fur?.dispose();
    this.skeleton.dispose();
    for (const d of this.disposables) d.dispose();
    this.group.removeFromParent();
  }
}
