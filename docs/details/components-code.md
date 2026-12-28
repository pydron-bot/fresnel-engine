# Components in code · integration notes

[Current guide](../guides/components-code.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 3.2 `GameWorld` (ECS)

```ts
interface Health { current: number; max: number }
const Health = defineComponent<Health>('health');
const Position = defineComponent<{ x: number; z: number }>('position');

const world = new GameWorld();
const player = world.createEntity();
world.addComponent(player, Position, { x: 0, z: 0 });
world.addComponent(player, Health, { current: 60, max: 100 });

const scratch: number[] = []; // reused by queryInto: no per-frame allocation
const regen: GameSystem = {
  name: 'regen',
  fixedUpdate(dt, w) {
    // Typed payload, no casts; `also` filters to entities that have Position too.
    w.each(Health, (_id, hp) => { hp.current = Math.min(hp.max, hp.current + 2 * dt); }, [Position]);
    for (const id of w.queryInto([Health, Position], scratch)) {
      if (w.getComponent(id, Health)!.current <= 0) w.destroyEntity(id);
    }
  },
};
world.addSystem(regen);
```

Notes on the API:

- **Systems need a unique `name`.** Their hooks are `fixedUpdate(dt, world)` and
  `renderUpdate(dt, alpha, world)`; the world comes last. `removeSystem(name)` disposes the system.
- **Queries:** `query()` allocates a new array. `queryInto()` and `each()` do not.
- **Deleting inside `each()` is safe** for the visited entity: `destroyEntity` and `removeComponent` work.
- **String keys work but are untyped.** `addComponent(id, 'hp', …)` still compiles; `defineComponent` keys carry
  the payload type.
- **`dispose()`** disposes the systems in reverse registration order.

### 13.9 Story State Machines (`core`)

`src/core/storyState.ts` decouples game-flow state from rendering and DOM:
- `LifeCycleStateMachine`: WASTED (`3.0 s` → `hospitalSteps`), BUSTED (`3.5 s` pull-out → `policeSteps`), and
  post-opening save load (`safeHouse`).
- `ColdOpenMachine`: timed chase/crash/fallback sequencing (`COLD_OPEN_CHASE_WAIT`, `COLD_OPEN_CRASH_BY`,
  `COLD_OPEN_GIVE_UP`).
- Arc & job progression helpers: `storyArcOf`, `storyArcRings` (day/night split), `nextStoryJobInArc`,
  `storyReplayJob`. Compiled snippet: [`tests/docs/uiAndStory.ts`](../../tests/docs/uiAndStory.ts).
