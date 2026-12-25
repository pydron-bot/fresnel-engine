# Components and prefabs

What a game's things are made of: entities with typed components, prefabs that many places share, and instances that keep what is different about them when the prefab changes. It is kept in a [project](studio-project.md), so saving, undo, two tabs and one-file export work as for everything else there.

This is the core, in `fresnel-engine/experimental`. Studio has no page for it yet, and names may change until it does.

## Use it

```ts
import { component, ComponentTypes, entitiesKind, EntityEditor, EntityScene, field, MemoryProjectBackend, ProjectKinds, ProjectStore } from 'fresnel-engine/experimental';

const Car = component('car', { fields: { speed: field.number(40, { min: 0, unit: 'm/s' }), handling: field.group({ grip: field.number(1) }) } });
const Paint = component('paint', { fields: { color: field.color('#c03020'), finish: field.choice(['gloss', 'matt']) } });
const Siren = component('siren', { fields: { pattern: field.text('wail'), aims: field.entity() } });
const types = new ComponentTypes([Car, Paint, Siren]);

const store = new ProjectStore(new MemoryProjectBackend(), { kinds: new ProjectKinds().with(entitiesKind(types)) });
const project = await store.create('Harbour Nights');
const editor = new EntityEditor(project, types);

let car = '', root = '', street = '';
await editor.edit('A car, a police car and a street', async (edit) => {
  const shared = await edit.create('Car');
  car = shared.id;
  root = shared.add('Car', { components: { car: {}, paint: {} } });

  const police = await edit.create('Police car');
  const variant = police.place(car); // a prefab that is an instance of another one
  police.set(variant, 'paint.color', '#1040a0');
  police.add('Light bar', { parent: variant, components: { siren: { aims: variant } } });

  const scene = await edit.create('Street', 'Scenes');
  scene.place(police.id, { name: 'Unit 7' });
  street = scene.id;
});

// Every car is faster and matt. Unit 7 keeps its colour and its light bar.
await editor.edit('Faster cars', (edit) => {
  edit.open(car).set(root, 'car.speed', 60);
  edit.open(car).set(root, 'paint.finish', 'matt');
});
const { entities, issues } = await editor.resolve(street);

// Play it.
const game = new EntityScene<{ alarm: { street: string } }>(types).behave(Siren, {
  start: (self, siren) => self.on('alarm', () => console.info(self.name, siren.pattern)),
});
game.load({ entities, issues });
game.emit('alarm', { street: 'Quay' });

await project.undo(); // the whole step, in every document it touched
```

## Components

A component has a name, a version and fields: `number`, `integer`, `boolean`, `text`, `choice`, `color`, `vector2`, `vector3`, `rotation`, `ref` to a document or asset, `entity`, `list`, `group` and `map`. Each has a default and may have limits, a label, a hint and a unit for an inspector. `check` is for what the fields can't say alone.

Only what somebody set is stored. A default that changes therefore changes everything that never set it. When it shouldn't, or when data means something new, raise `version` and say what to do:

```ts
import { component, field, migration } from 'fresnel-engine/experimental';

component('car', {
  version: 2,
  fields: { topSpeed: field.number(20), lights: field.map(field.group({ watts: field.number(50) })) },
  migrate: {
    1: [
      migration.rename('speed', 'topSpeed'),
      migration.change('topSpeed', (kmh: number) => kmh / 3.6),
      migration.rename('lights.*.power', 'lights.*.watts'),
      migration.keepDefault('topSpeed', 11), // what version 1 had
    ],
  },
});
```

The same steps run over what instances changed, so those survive too. A file is brought up to date when it is read and rewritten when it is next edited. One from a newer version of a component is refused, and stays as it is. A component the game doesn't know is kept word for word.

## Prefabs

A document holds entities. One with a single entity at the top can be placed in others, as often and as deep as you like. A variant is a prefab whose top entity is an instance.

| In an instance | What it keeps when the prefab changes |
|---|---|
| `set` a field | That field. The rest of the component follows. |
| `addEntry`, `removeEntry` in a map | That entry. A list is one value: change it, and the instance no longer follows the prefab's list. |
| `addComponent`, `removeComponent`, `rename`, `move` to another order | That |
| `add` an entity below one of the prefab's | It, with its place |
| `remove` one of the prefab's | It stays out |

`field` says what a value is and who set it: `here`, a `prefab` or the `default`. `reset` follows the prefab again. `apply` hands a change on to the prefab, one level at a time. `extract` makes a prefab of a part and leaves an instance, and `unpack` takes one apart. Both change no picture: whatever leads to those entities from other documents is changed with them, in the same step.

An entity's ID never changes. One inside an instance has a path, `<instance>/<entity>`, that is the same on every load.

When a prefab loses something that an instance changed, the change stays in the file and does nothing. `resolve` lists it in `issues`. If the prefab gets it back, for example by undo, it counts again. Something added below a lost entity moves up to the instance. A missing prefab, or one inside itself, leaves an empty entity and an issue.

## Playing

`EntityScene` puts the resolved entities into a `GameWorld`. `behave` says what a component does: `start`, `update`, `change` and `stop`. Parents start before their children and stop after them. Events are typed, heard at once, and end with the entity that listens. Calling `load` again with an edited document changes only what is different, and the rest keeps the state of the game.

## Limits

- 20,000 entities in a document, 100,000 with everything its prefabs bring, 32 prefabs deep.
- What a prefab brings can change its order in an instance, but not its parent.
- Two tabs that edit the same document at once get two versions of it, as for every document of a project.
- There is no component for a place in space yet, so moving an entity under another says nothing about where it is.
- `extract` and `unpack` can't follow links inside a component this game doesn't know.
- `prefab` documents of the Worlds editor are another, older thing: loose objects to place many times, without instances.
