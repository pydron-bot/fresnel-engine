/**
 * Exports that a supported entry point carries but does not support yet, by the file that declares them, with why.
 * Everything exported by `fresnel-engine/experimental` is experimental and needs no line here.
 *
 * Moving a file out of this list is a promise (docs/roadmap/compatibility.md). Moving a supported one in breaks one,
 * so it needs a deprecation like a removal does.
 */
export const EXPERIMENTAL_FILES = {
  'assets/humanoid/face.ts': 'New in 9.0.0-rc, its shapes still change (docs/roadmap/faces.md)',
  'assets/humanoid/hair.ts': 'New in 9.0.0-rc, belongs to the lively faces (docs/roadmap/faces.md)',
  'assets/humanoid/faceMotion.ts': 'New in 9.0.0-rc, belongs to the lively faces (docs/roadmap/faces.md)',
  'assets/livelyFaces.ts': 'New in 9.0.0-rc, belongs to the lively faces (docs/roadmap/faces.md)',
  'audio/soundSpace.ts': 'New in 9.0.0-rc, its options still change with each game',
  'audio/wideSound.ts': 'New in 9.0.0-rc, its options still change with each game',
  'kits/characters/animatedPerson.ts': 'New in 9.0.0-rc, belongs to the experimental animation (docs/roadmap/animation.md)',
  'experimental/people/bodyModel.ts': 'New in 9.0.0-rc, the measured body still changes (docs/GUIDE.md 6.9)',
  'experimental/people/bodyTune.ts': 'New in 9.0.0-rc, the measured body still changes (docs/GUIDE.md 6.9)',
  'experimental/people/bodyWeights.ts': 'New in 9.0.0-rc, the measured body still changes (docs/GUIDE.md 6.9)',
  'experimental/people/clothes.ts': 'New in 9.0.0-rc, the clothes of the measured body still change (docs/GUIDE.md)',
  'experimental/people/clothesMaterial.ts': 'New in 9.0.0-rc, the clothes of the measured body still change (docs/GUIDE.md)',
  'experimental/people/garments.ts': 'New in 9.0.0-rc, the clothes of the measured body still change (docs/GUIDE.md)',
  'experimental/people/feminine.ts': 'New in 9.0.0-rc, the measured body still changes (docs/GUIDE.md 6.9)',
  'experimental/people/headShape.ts': 'New in 9.0.0-rc, the measured body still changes (docs/GUIDE.md 6.9)',
  'experimental/people/measuredPerson.ts': 'New in 9.0.0-rc, the measured body still changes (docs/GUIDE.md 6.9)',
  'experimental/people/measuredSkin.ts': 'New in 9.0.0-rc, the measured body still changes (docs/GUIDE.md 6.9)',
  'webgpu/foliage/foliageField.ts': 'New in 9.0.0-rc.57, only Curbside draws with it',
  'webgpu/foliage/foliageKinds.ts': 'New in 9.0.0-rc.57, its kinds are still being added to',
  'webgpu/foliage/foliageTiles.ts': 'New in 9.0.0-rc.57, its tiles are still being repacked',
  'webgpu/foliage/hyperTextures.ts': 'New since 9.0.0-rc.50, its texture atlases are still being repacked',
  'webgpu/foliage/hyperTrees.ts': 'New since 9.0.0-rc.50, its options still change with each species',
  'webgpu/foliage/hyperUndergrowth.ts': 'New in 9.0.0-rc.51',
  'webgpu/foliage/hyperBiomes.ts': 'New in 9.0.0-rc.51',
  'webgpu/lighting/bakedLight.ts': 'New in 9.0.0-rc, only its own page draws with it',
  'webgpu/lighting/lightBaker.ts': 'New in 9.0.0-rc, its file format may still change',
  'webgpu/lighting/virtualShadowMaps.ts': 'Only Render Lab draws with it',
  'webgpu/post/vrs.ts': 'Only Render Lab draws with it',
  'vfx/lampHalos.ts': 'New in 9.0.0-rc.86, only Curbside draws with it',
  'webgpu/post/dither.ts': 'New in 9.0.0-rc.86, the pipeline uses it by itself',
  'webgpu/sky/rainbow.ts': 'New in 9.0.0-rc.86, only Curbside draws with it',
  'world/interiorRoom.ts': 'New in 9.0.0-rc.86, its inputs still change with each kind of building',
  'world/snowSparkle.ts': 'New in 9.0.0-rc.86, only Curbside draws with it',
  'webgpu/water/fluid3d.ts': 'Only Render Lab draws with it',
  'vfx/sfxVolumetric.ts': 'Only its own test page draws with it',
};
