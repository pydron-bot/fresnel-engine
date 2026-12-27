# Components and prefabs

What a game's things are made of: entities with typed components, prefabs that many places share, and instances that keep what is different about them when the prefab changes. It is kept in a [project](studio-project.md), so saving, undo, two tabs and one-file export work as for everything else there.

Open the [Studio workspace](studio-shell.md) to edit these documents. The core API lives in `fresnel-engine/experimental` and may still change.

## Try the fleet in Studio

1. Create a project, choose **Edit in Studio**, then **＋** beside the document picker and **Fleet workshop**. The street places a road car and a police variant. Select a car in the tree or tap its body. On a phone, use **Tree** and **Inspect**.
2. Choose **Shared vehicle** in the document picker. Under **Vehicle**, set **Grip** to 1.18 and turn **Rear wing** on. Under **Paint**, enter `#ffbf24` in the hex box. Enter or leave the field to save. Grip is limited to 0.75 through 1.3.
3. Choose **Police variant**. **Changed here** lists the body colour and **Added here** marks the equipment. The variant inherits the grip and wing. **Open prefab** takes you back one level.
4. Return to **Fleet workshop**, choose **Patrol car**, then **Play**. Look for two wings, a yellow road car and a blue patrol car with a light bar. Drive with the arrow pad or WASD. **Test turn** runs the same bend for each tune. **Stop** leaves the documents as you edited them.
5. On the street, change the patrol car's grip to 0.91. **Revert** restores 1.18. Try 0.91 again and choose **Apply to prefab**. Confirm **Police variant** as the target. The street now follows the variant, while the shared car still has 1.18. **Undo** restores the variant and puts the street override back in one step. Ctrl or Command + Z also works outside a field.

[Desktop inspector](studio-proof/comp-desk.png) · [Both vehicles in Play](studio-proof/comp-play.png) · [Phone inspector](studio-proof/comp-phone.png) · [Landscape Play](studio-proof/comp-sideways.png)

## Make your own prefab

Choose **Component scene** in the new document menu. Use **＋** in the tree to add a vehicle, block or empty entity. **Add child** puts a part under the selection. Positions are in metres relative to the parent. A root at zero rests on the ground. Enter coordinates directly or focus the canvas and move the selection with arrow keys. **Add component** offers the components the entity can still take.

**Make prefab** moves the selection and its children to a file in `Prefabs/` and leaves a linked instance. Where the selection stood stays with the instance, and the prefab starts at zero. **Place prefab** offers other documents with one root, except those that already hold this one. It stands where the prefab says, or beside what is already there. Change its position in **Transform**. **Make variant** makes a prefab out of an instance, including the changes on that instance. **Unpack** detaches it one level. A prefab should keep one root, so new parts added inside a prefab file, or in a scene that is placed elsewhere, start as children.

The inspector shows defaults and limits beside each control. Apply or revert an inherited field separately. A locally added or removed component moves as one change. A removed inherited child can be restored or its removal applied from the instance root. Local names are labels on the placement. Clear one to use the prefab's name again. Rename the source to change the names of placements without local labels.

## When something is missing

The tree marks an instance with **◈** and one without its prefab with **!**. **Things to look at**, at the top of the inspector, says what has no effect and opens it.

- **A deleted prefab that is still in use.** The instance is empty and keeps what was changed in it. **Bring it back** works while a step that can be undone still has it. Project files also offers another prefab in its place.
- **A component this Studio doesn't know.** It is named and kept, also through **Make prefab** and **Unpack**. **Unpack** is refused when an instance changes a field of such a component.
- **A document with a newer version of a component.** It isn't shown and can't be edited. The rest of the project works, but **Make prefab** and **Unpack** are refused for what that document has an instance of.
- **A prefab inside itself.** It can't be made in one tab. Two tabs or a merged file can make one together. Everything in it stays editable, so delete one of the two.
- **A page that closes.** What is typed in a field is entered when the page goes to the background, and kept in the field when another save or tab redraws the inspector.

Studio registers Vehicle, Paint, Equipment, Block and Transform in [the workspace component definitions](../../examples/studio/project/components.ts). Unknown component data stays in the file. The 3D view builds temporary geometry from the resolved values and only root vehicles can be driven. Ordinary scenes and tiled worlds keep their own existing formats. For a standalone project reader, add `entitiesKind(studioTypes)` and the project's other extensions to the same registry used by the store and archive reader.

Run `npm test -- tests/studioComponents.test.ts` and `npm run test:studio-components`. The latter uses software WebGPU on desktop and WebGL 2 on a touch viewport, goes through the steps above, and then through [everything that can go wrong](../../scripts/studio-prefabs-smoke.mjs): quick hands, a killed page, two tabs, missing and unknown parts, and another browser. Set `ROADMAP_SHOTS` to a directory to capture the views.

## Use it

```ts
import {
  component, ComponentTypes, entitiesKind, EntityEditor, EntityScene, field,
  MemoryProjectBackend, ProjectKinds, ProjectStore,
} from 'fresnel-engine/experimental';

const Car = component('car', {
  fields: {
    speed: field.number(40, { min: 0, unit: 'm/s' }),
    handling: field.group({ grip: field.number(1) }),
  },
});
const Paint = component('paint', {
  fields: { color: field.color('#c03020'), finish: field.choice(['gloss', 'matt']) },
});
const Siren = component('siren', {
  fields: { pattern: field.text('wail'), aims: field.entity() },
});
const types = new ComponentTypes([Car, Paint, Siren]);

const store = new ProjectStore(new MemoryProjectBackend(), {
  kinds: new ProjectKinds().with(entitiesKind(types)),
});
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
  fields: {
    topSpeed: field.number(20),
    lights: field.map(field.group({ watts: field.number(50) })),
  },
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
- The core leaves spatial meaning to the game. Studio uses a local position and heading in its Transform component.
- `extract` and `unpack` can't follow links inside a component this game doesn't know.
- `prefab` documents of the Worlds editor are another, older thing: loose objects to place many times, without instances.
