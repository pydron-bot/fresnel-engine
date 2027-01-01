# Load your own model · integration notes

[Current guide](../guides/models.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 7.1 `AssetLibrary`, animation, viewmodels

```ts
const assets = new AssetLibrary();
const loaded = await assets.loadManifest('./assets/models/', ['hero', 'crate', 'rifle']); // missing files are skipped
if (!loaded.includes('hero')) return;

const crate = assets.clone('crate', { cloneMaterials: true, castShadow: true });
const hero = assets.cloneSkinned('hero'); // SkeletonUtils clone: its own skeleton
if (!crate || !hero) return;
scene.add(crate, hero);
AssetLibrary.applySilhouetteRim(AssetLibrary.findMaterials(hero, 'body'), 0x62c8ff, 'team-blue', 0.45);

const anim = new AnimationStateMachine(hero, assets.getAnimations('hero'));
anim.addEvent('walk', 0.25, 'footstep', () => console.info('step'));
anim.fadeTo('walk', { loop: true, fadeSec: 0.12 });
anim.update(dt);

const rifle = assets.clone('rifle');
const vm = new FirstPersonViewModelRig(camera, 0.38);
if (rifle) vm.setSlots([{ group: rifle, hipOffset: [0.22, -0.22, -0.45], adsOffset: [0, -0.16, -0.35] }]);
vm.setActiveSlot(0);
vm.triggerRecoil(0.9, 0x66e8ff);
vm.update({ dt, moveSpeed: 0, onGround: true, ads: false, lookDeltaX: 0, lookDeltaY: 0, visible: true });
```

Notes:

- **Loading.** `loadManifest` loads `<name>.glb` files in parallel. It never rejects: files that fail are logged
  and missing from the returned list, so the game can fall back to procedural models.
- **Rigged models.** Use `cloneSkinned` for anything with a skeleton; a plain clone shares the skeleton between
  instances.
- **Materials.** `GLTFLoader` returns classic materials (§2.5). Convert them with `toNodeMaterial` before adding
  features.
- **Disposal.** `dispose()` frees the source models, and clones share their geometry. Dispose the library only after
  its clones are gone.
- **Viewmodel.** `FirstPersonViewModelRig` keeps the weapon as ordinary geometry parented to the camera, scaled to
  fit inside the player's collision radius. It therefore receives the scene's shadows and IBL and writes consistent
  depth for the post chain; no separate viewmodel pass is needed.
- **Animation events.** `AnimationStateMachine` fires an event once each time playback crosses its time, once per loop for looping clips. An event at `at = 0` fires once on entry, and a clamped one-shot clip never fires again.
