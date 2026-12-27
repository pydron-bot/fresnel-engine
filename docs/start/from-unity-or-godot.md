# Coming from Unity or Godot

You know most of this already under other names. The big change is that there is no editor in the middle. You write TypeScript, the browser runs it, and your own loop calls everything.

[The smallest scene](../../examples/gpu-starter/index.html) is one file, and it is all there.

If you would rather place things by hand, [Studio](../roadmap/studio-first-game.md) is an editor in the browser. It makes games of its own kind, and cannot open a game that you wrote in code.

To build a small game step by step, begin with [the first lesson of Night Round](first-game/1-ground.md).

## The same script, twice

In Unity:

```cs
public class Marble : MonoBehaviour {
  public float speed = 6;
  void FixedUpdate() {
    transform.position += Vector3.right * speed * Time.fixedDeltaTime;
  }
}
```

Here:

```ts with=scene
import { EngineLoop } from 'fresnel-engine';

class Marble {
  speed = 6;
  ball = new THREE.Mesh(new THREE.SphereGeometry(1));
  step(dt: number) {
    this.ball.position.x += this.speed * dt;
  }
}

const marble = new Marble();
scene.add(marble.ball);
new EngineLoop({
  onFixedUpdate: (dt) => marble.step(dt), // you call it
  onRender: (dt) => pipeline.render(dt),
}).start();
```

## Your word, our word

A dot behind a name means that it is experimental: it may change in any release. So is everything you find under rigid bodies, animation, finding the way and several players.

### Scene and code

| Unity / Godot | Here |
| --- | --- |
| GameObject / Node3D | three.js objects, groups and meshes |
| MonoBehaviour / script on a node | A class or a function that your loop calls |
| `FixedUpdate` / `_physics_process` | `onFixedUpdate` of `EngineLoop` |
| `Update` / `_process` | `onRender` of `EngineLoop`. See [How a frame is made](../guides/frame.md) |
| `Time.timeScale` / `Engine.time_scale` | `loop.timeScale` |
| Prefab / PackedScene | A function that builds the thing. In Studio, [prefabs](../roadmap/components.md) |
| Scene change | `SceneManager` |
| UnityEvent / signal | `EventBus`, or a plain callback |
| ECS | `GameWorld`, small and optional |
| PlayerPrefs / ConfigFile | `SaveStore` |

### Moving and bumping

| Unity / Godot | Here |
| --- | --- |
| CharacterController / CharacterBody3D | `CharacterActor`, which has a body and walks. Or `addCharacter` in rigid bodies |
| Collider, for walls and rays | `CollisionWorld`. See [Walls, rays and triggers](../guides/walls-rays-triggers.md) |
| Rigidbody, Joint / RigidBody3D, Joint3D | `createPhysicsWorld`. See [Rigid bodies](../roadmap/physics-world.md) |
| OnTriggerEnter / Area3D | A zone you ask each step, or a sensor in rigid bodies |
| WheelCollider / VehicleBody3D | `VehicleActor`, simple to drive |
| Input System / InputMap | `InputManager`, `ActionInput`, and `TouchControls` for phones |
| Cinemachine / SpringArm3D | `GameCameraRig` |

### People and enemies

| Unity / Godot | Here |
| --- | --- |
| Animator / AnimationTree | `Animator`. See [Animation](../roadmap/animation.md) |
| NavMesh / NavigationRegion3D | `NavMesh`. See [Finding the way](../roadmap/navigation.md) |
| Netcode / multiplayer nodes | `ReplicationServer`. See [Several players](../roadmap/replication.md) |

### Picture, sound and screen

| Unity / Godot | Here |
| --- | --- |
| URP, HDRP / Forward+ | `GamePipeline` |
| Directional light and skybox / WorldEnvironment | `GameSky` |
| Volume / Environment effects | `pipeline.set(...)` and `addPostEffect` |
| Shader Graph / visual shader | Node materials in TSL, three.js's shader language |
| Quality settings | Five tiers and `QualityManager` |
| Particle System / GPUParticles3D | `ParticleSystem`, `EffectsSystem` |
| Terrain | `TerrainSystem`: the ground is a function, `heightAt(x, z)` |
| AudioSource / AudioStreamPlayer3D | `SoundKit` and `SoundSpace`, `AudioBus` for a few made sounds |
| Canvas, UI Toolkit / Control nodes | HTML and CSS over the canvas. Studio has a [HUD designer](../roadmap/studio-ui.md) |
| Profiler | `EngineProfiler`, `pipeline.perf`, and your browser's own tools |

## Five real differences

**1. Nothing runs by itself.** A new object does nothing until your loop calls it. Forget `sky.update` and the sun stands still. In return, the whole order of a frame stands in one place that you can read.

**2. You put things between the steps.** Unity has a setting for it on each Rigidbody, Godot in the project settings. Here you call `interpolate(alpha)` on people and cars yourself, once for each picture.

**3. Directions.** One unit is a meter, Y is up, and angles are in radians. As in Godot, X goes right and Z comes toward you. In Unity Z goes away from you, so a place copied from there needs its Z turned round. A person or a car at `yaw` 0 looks toward +Z. A camera at `yaw` 0 looks toward −Z. So a camera behind a car needs the car's yaw plus half a turn. `GameCameraRig` does that for you when it follows from behind.

**4. No import step.** A model is a GLB file that the game loads as it is. Nothing makes smaller textures or simpler models for phones on its own. Shaders are compiled on the player's machine, when a material is first seen. Do that [behind the loading screen](../guides/frame.md#what-is-compiled-when).

**5. You are on a web page.** Players download everything first, so size matters. Sound starts only after a tap or a key. A phone may close the page at any moment, so save early. What you create with `new` in graphics memory you free with `dispose()`.

## What does not exist here

- **An export for app stores, consoles or a desktop program.** You get a web page, which people can put on their Home Screen and play offline.
- **C#, GDScript, or a graph for game logic.** The language is TypeScript.
- **Baked light with a button in an editor.** There is an experimental [light baker](../roadmap/baked-light.md) for the command line. It takes a scene of boxes and lamps from a JSON file, not your models.
- **Tweens and coroutines.** Count time in `onFixedUpdate`, or bring a tween library from npm.
- **An importer for FBX.** Export glTF from your modeling program. three.js has add-ons for other formats, which nobody has tested here.
- **Code that changes while the game keeps its state.** Vite reloads the page.
- **An asset store.** Check the license of what you find elsewhere.
