# Moonlight and water

[Open Moonrise](https://deeek.org/fresnel-engine/bay/index.html?stop=moon) and adjust Time and Rain in Options. The moon moves over the bay, lights buildings and leaves a silver reflection on the waves. Rain weakens the highlights. Medium and higher tiers reuse the directional shadow map, with the stronger source controlling the shadow direction. Phone and Low skip the shadow map. Near twilight the shadow direction can change as the moon takes over.

```ts
import { moonDirection } from 'fresnel-engine/experimental';
const towardMoon = moonDirection(22.6);
moonDirection(23, towardMoon); // reuse the vector on later frames
```

The scene uses an authored 24-hour orbit, a fixed nearly full phase and an enlarged disc for small screens. The [coast](../../examples/bay/coast.ts) shares this direction between the engine's night sky, the water's specular shading and the scene light. The path is an artistic choice and does not model a real date or latitude.
