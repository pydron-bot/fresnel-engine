# Components in code

Watch the fixed steps in Frame Lab. Health recovery belongs there, even if the display draws only every second step.

## Define a component once

```ts
import { GameWorld, defineComponent } from 'fresnel-engine';

const Health = defineComponent<{ current: number }>('health');
const world = new GameWorld();
const player = world.createEntity();
world.addComponent(player, Health, { current: 60 });

world.addSystem({
  name: 'recovery',
  fixedUpdate(seconds, entities) {
    entities.each(Health, (_, hp) => {
      hp.current = Math.min(100, hp.current + 2 * seconds);
    });
  },
});
```

Share the component definition across systems. An entity with no health does not participate. Use a second required component to restrict a system to active actors. Run movement before systems that read the new position.

## Keep the frame predictable

Reuse a scratch array with `queryInto` if you need to collect entity IDs before destroying them. Keep scene meshes outside small numeric components. Serialise durable IDs rather than object references.

A `GameWorld` is data and systems. A `SceneManager` organises the game states that own them. When changing scenes, unsubscribe from events and release the resources owned by the outgoing scene. Studio component documents have their own registration and authoring rules.
