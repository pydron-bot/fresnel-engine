# Bring in your character

Open the animation example. Compare a returning foot with the ground. A moving root and a moving actor can apply the same displacement twice.

## Check the source at rest

Export one binary glTF file with its skin, skeleton and clips. Name the clips before export. Check scale against a metre cube. Put `runner.glb` in `public/models/` for this block. Here `scene` is the game's scene.

```ts with=scene
import { AssetLibrary, AnimationStateMachine } from 'fresnel-engine';

const models = new AssetLibrary();
const loaded = await models.loadManifest('./models/', ['runner']);
if (!loaded.includes('runner')) throw Error('Missing runner.glb');
const runner = models.cloneSkinned('runner');
if (!runner) throw Error('Cannot copy runner');
scene.add(runner);

const clips = models.getAnimations('runner');
const walk = clips.find(clip => clip.name === 'Walk');
if (!walk) throw Error('Expected a clip named Walk');
const motion = new AnimationStateMachine(runner, clips);
motion.fadeTo(walk.name, { loop: true, fadeSec: 0.12 });
```

Call `motion.update(dt)` each frame with seconds. Give each actor a separate skinned clone. Change only one actor's clip and check the others stay put.

## Put the feet on the ground

Choose whether the animation or the simulation owns forward motion. For a collision-controlled character, export walking in place and advance the actor with physics. Match the clip rate to speed. Use a clip event for a footstep. A value polled every frame near the contact point can trigger more than once.

Copies can share meshes and textures while their bones and animation mixers still cost time. Try fewer bones or a batch for a crowd. A humanoid rig with different rest axes may need retargeting. See [Animation](../roadmap/animation.md).
