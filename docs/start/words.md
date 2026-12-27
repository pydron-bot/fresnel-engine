# Words you will meet

Short answers for words that the guides and the code use. The link leads to the page or the export where the word matters.

## The picture

- **Backend.** What the browser draws with: WebGPU, or WebGL 2 where there is no WebGPU. You write your game once for both. See [no WebGPU on the phone](when-something-is-wrong.md#no-webgpu-on-the-phone).
- **Pipeline.** The object that turns your scene into a picture, with shadows, glow and color. You make one: [`GamePipeline`](https://deeek.org/fresnel-engine/learn/index.html#core/GamePipeline).
- **Tier.** How much the pipeline draws: `phone`, `low`, `medium`, `high` or `ultra`. It starts with `phone` on a phone, `medium` on an iPad and `high` on a computer. Add `?tier=low` to a game's address to try another.
- **Quality manager.** Watches how long the pictures take, and asks for another tier when they take too long: [`QualityManager`](https://deeek.org/fresnel-engine/learn/index.html#core/QualityManager).
- **Governor.** Does the same in small steps within one tier: fewer pixels and weaker effects for a while. It is off until you switch it on: [`GpuBudgetGovernor`](https://deeek.org/fresnel-engine/learn/index.html#core/GpuBudgetGovernor).
- **Draw call.** One order to the graphics card to draw something. A thousand small things in one draw are far cheaper than a thousand draws.
- **Instancing.** Drawing the same shape many times in one draw call. The trees and the grass of Night Round work this way.
- **Level of detail, LOD.** A simpler shape, or a flat picture, for things far away.
- **Material.** What a surface looks like: its color, how rough it is, whether it glows. The ones whose names contain `Node` can be extended with TSL.
- **Shader.** The small program on the graphics card that draws a material.
- **TSL.** The way three.js writes shaders in TypeScript. One text works on both backends. Night Round has two lines of it, in [lesson 3](first-game/3-goal.md#beacons).
- **Compile.** The browser must prepare each shader before it can draw with it. That takes a moment, and in the middle of a game you see it as a stutter.
- **Prewarm.** Compiling everything before play begins. See the end of [lesson 6](first-game/6-phone.md#as-fast-as-it-can).
- **Render scale.** The share of the screen's pixels that is really drawn. The rest is filled in, which is quicker and softer.
- **Post.** What happens to the finished picture: glow, color, sharpening.

## Time and movement

- **Loop.** Calls your code again and again while the game runs: [`EngineLoop`](https://deeek.org/fresnel-engine/learn/index.html#core/EngineLoop). All the words of this part come together in [How a frame is made](../guides/frame.md).
- **Frame.** One picture on the screen.
- **Fixed step.** A sixtieth of a second of game time. The game moves only in such steps, so it plays the same on a slow screen and a fast one.
- **Alpha.** How far a frame lies between two fixed steps, from 0 to 1: [between two steps](../guides/frame.md#between-two-steps).
- **Interpolate.** Drawing something between its last two places, so that it glides.
- **Yaw and pitch.** Two angles: turning left and right, and looking up and down. They count in radians. A half turn is about 3.14.
- **Seed.** The number a [`SeededRandom`](https://deeek.org/fresnel-engine/learn/index.html#core/SeededRandom) starts from. The same seed gives the same numbers, and so the same forest.

## Things in the world

- **Scene.** Three.js's list of everything that is drawn.
- **Actor.** An object that moves something and draws it: a person ([`CharacterActor`](https://deeek.org/fresnel-engine/learn/index.html#characters/CharacterActor)) or a car ([`VehicleActor`](https://deeek.org/fresnel-engine/learn/index.html#vehicles/VehicleActor)).
- **Rig.** What holds and moves something else. A camera rig follows a player: [`GameCameraRig`](https://deeek.org/fresnel-engine/learn/index.html#core/GameCameraRig). In a model, the rig is the bones under the skin.
- **Clip.** One recorded movement of a model, such as walking or cheering.
- **Collider.** The simple shape that stops others: a circle for a tree, a box for a house. A `CollisionWorld` holds them: [Walls, rays and triggers](../guides/walls-rays-triggers.md).
- **Rigid body.** A thing that falls, rolls and pushes others: [Rigid bodies and joints](../roadmap/physics-world.md).
- **Ragdoll.** A body that falls limp instead of playing a clip.
- **Navigation mesh.** The floor that people can walk on, cut into pieces, so that they can find a way over it: [Finding the way, and senses](../roadmap/navigation.md).
- **Component and prefab.** A component gives a thing one ability. A prefab is a thing you made once and use many times: [Components and prefabs](../roadmap/components.md).

## Files and releases

- **Core and kits.** The core is `fresnel-engine`, which every game needs. A kit is a part for one sort of game, such as people, cars or towns: [what to import from where](get-the-engine.md#what-to-import-from-where).
- **Supported and experimental.** A supported name never goes without a warning in an earlier release. An experimental one may change in any release: [Import paths and what is promised](../reference/import-paths.md).
- **GLB.** A file with a 3D model, its materials and its clips.
- **Build.** Making the files you publish out of the files you write: `npm run build`.
- **Service worker.** A script that the browser keeps for your address. It stores the game for [offline play](first-game/7-online.md#make-it-an-app).
