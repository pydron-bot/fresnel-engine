/**
 * Compiled documentation snippets — Rendering, Look Parity, Background Apply & Water (`docs/GUIDE.md` §2.9, §13.1–§13.4).
 * Typechecked by `npm run typecheck` and `tests/docsSnippets.test.ts`.
 */
import * as THREE from 'three/webgpu';
import {
  WaterSurface,
  type QualityTier,
} from 'fresnel-engine';
import {
  GamePipeline,
  CrestOcean,
  createAgxGradeUniforms,
  agxGradeNode,
  AGX_GRADE_PRESETS,
  FoliageField,
  FOLIAGE_BUDGETS,
  buildWind,
} from 'fresnel-engine/webgpu';
import {
  NeonReflectRenderer,
  packNeonSources,
  type NeonSourceInput,
} from 'fresnel-engine/urban';

/** §13.1 — Custom AgX colour grade (`toneMapNode`) + threshold bloom (`core`). */
export async function snippetAgxGradeAndBloom(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const gradeU = createAgxGradeUniforms(AGX_GRADE_PRESETS.default);

  const pipeline = await GamePipeline.create(scene, camera, {
    toneMapNode: (hdr) => agxGradeNode(hdr, gradeU),
    bloomThreshold: true,
    exposure: 1.0,
  });

  // Per-frame day → night ramp (uniform-only: zero shader recompiles)
  pipeline.setBloomThreshold(0.82);
  pipeline.setBloomStrength(0.62);
  gradeU.setExposure(1.38);

  return { pipeline, gradeU };
}

/** §13.2 — Background settings apply (`applySettingsAsync`) without 1 fps stalls (`core`). */
export async function snippetBackgroundSettingsApply(
  pipeline: GamePipeline,
  nextTier: QualityTier,
  onBadge: (visible: boolean) => void,
) {
  onBadge(true);
  try {
    await pipeline.applySettingsAsync(() => {
      pipeline.setQuality(nextTier);
    });
  } finally {
    onBadge(false);
  }
}

/** §13.3 — Neon reflections on wet city roads (`kit:urban`, 1 instanced draw). */
export function snippetNeonReflections(
  scene: THREE.Scene,
  camera: THREE.Camera,
  sources: readonly NeonSourceInput[],
) {
  const neonReflect = new NeonReflectRenderer(128);
  const packed = packNeonSources(sources);
  scene.add(neonReflect.mesh);

  // Per frame (0 draws by day)
  neonReflect.update(packed, camera.position, 1.0, 0.85);
  return neonReflect;
}

/** §13.4 — Water systems: Gerstner `WaterSurface` & `CrestOcean` (`core`). */
export function snippetWaterSystems(scene: THREE.Scene, camera: THREE.Camera) {
  const lake = new WaterSurface(scene, {
    size: 160,
    segments: 64,
    waterLevel: 0,
  });
  lake.update(
    1.0,
    1.0,
    new THREE.Vector3(0.4, 0.8, 0.4),
    new THREE.Color(0xfff1dc),
    new THREE.Color(0x28568e),
    new THREE.Color(0x88b4dc),
  );

  const ocean = new CrestOcean({ waterLevel: 0, chopScale: 0.45 });
  const { mesh, uniforms } = ocean.createMesh({ size: 512, segments: 96 });
  scene.add(mesh);
  uniforms.uTime.value = 1.0;

  return { lake, ocean, mesh, uniforms };
}

/** §2.9 — A place's plants (`webgpu`). */
export function snippetFoliageField(scene: THREE.Scene, renderer: THREE.WebGPURenderer, sunDir: THREE.Vector3, sunColor: THREE.Color) {
  const wind = buildWind();
  const field = new FoliageField({
    budget: FOLIAGE_BUDGETS.phone, // or low, medium, high, ultra
    plants: [{ kind: 'maple', x: 4, y: 0, z: -12, turn: 0.6, scale: 1, seed: 0.42 }],
    season: 'autumn',
    wind,
  });
  scene.add(field.group);
  field.prepare(renderer); // the trees' pictures: once, behind the loading screen, before the prewarm

  // Each frame, before rendering:
  return (dt: number, time: number, camera: THREE.Camera, snowCover: number, wetness: number) => {
    wind.update(dt, time, 0.8, camera, new THREE.Vector4());
    field.light({ dir: sunDir, color: sunColor });
    field.weather(snowCover, wetness);
    field.update(camera, renderer.domElement.height);
  };
}
