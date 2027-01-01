import { component, ComponentTypes, field, projectRef, type EntitiesEdit, type EntityEdit } from 'fresnel-engine/experimental';
import { guardStyles } from '../guards/styles';
import { installedExtensions } from './extensions';
import { HANDLING_GRIP_RANGE } from '../../../src/physics/handlingTuning';

const [min, max] = HANDLING_GRIP_RANGE;
export const studioExtensions = installedExtensions().usable;
export const builtins = new ComponentTypes([
  component('vehicle', {
    label: 'Vehicle',
    fields: {
      preset: field.choice(['sedan', 'sports', 'pickup'], 'sedan', { label: 'Handling preset' }),
      grip: field.number(1, { label: 'Grip', min, max, hint: 'Higher grip tightens turns.' }),
      wing: field.boolean(false, { label: 'Rear wing' }),
    },
  }),
  component('paint', {
    label: 'Paint',
    fields: {
      color: field.color('#ef6235', { label: 'Body colour' }),
      finish: field.choice(['satin', 'gloss', 'matt'], 'satin', { label: 'Finish' }),
    },
  }),
  component('equipment', {
    label: 'Equipment',
    fields: {
      bar: field.choice(['patrol', 'amber', 'off'], 'patrol', { label: 'Light bar' }),
      guard: field.boolean(true, { label: 'Front guard' }),
    },
  }),
  component('guard', {
    label: 'Guard',
    fields: {
      uniform: field.choice([...guardStyles], 'boxes', { label: 'Night uniform', hint: 'Boxes load fastest. A custom model takes priority.' }),
      patrol: field.list(field.vector2([0, 0], { min: -40, max: 40 }), [], { label: 'Patrol', max: 16 }),
      sight: field.number(9, { label: 'Sight', min: 0, max: 60, unit: 'm' }),
      angle: field.number(100, { label: 'View angle', min: 10, max: 360, unit: '°' }),
      hearing: field.number(4, { label: 'Hear steps', min: 0, max: 60, unit: 'm' }),
      memory: field.number(3, { label: 'Memory', min: 0.25, max: 60, unit: 's' }),
      speed: field.number(2, { label: 'Patrol speed', min: 0.2, max: 6, unit: 'm/s' }),
      notice: field.choice(['chase', 'watch'], 'chase', { label: 'On notice' }),
      lost: field.choice(['search', 'return'], 'search', { label: 'On loss' }),
      catch: field.choice(['reset', 'signal'], 'reset', { label: 'On catch' }),
    },
  }),
  component('behavior', {
    label: 'Behavior',
    fields: {
      barrier: field.boolean(false,{label:'Block walking',hint:'A block lets the player through once it rises 1.8 m.'}),
      script: field.ref('behavior', { label: 'TypeScript file' }),
      graph: field.ref('logic', {label:'Logic graph',hint:'Choose a graph or a TypeScript file, one at a time.'}),
      numbers: field.map(field.number(0)),
      flags: field.map(field.boolean(false)),
      words: field.map(field.text('', { max: 160 })),
    },
  }),
  component('pickup', {
    label: 'Key pickup',
    fields: {
      key: field.text('brass', { label: 'Key name', max: 40 }),
      radius: field.number(1, {label: 'Pickup radius', min: 0.1, max: 50, unit: 'm'}),
    },
  }),
  component('walker', {
    label: 'Character',
    fields: {
      graph: field.ref('motion', { label: 'Motion graph', hint: 'Speed follows movement. A seat sets the seated switch.' }),
      path: field.boolean(false, { label: 'Park path', hint: 'Use a gravel path and lawn for the scene.' }),
    },
  }),
  component('prop', {
    label: 'Model',
    fields: {
      model: field.ref('model', { label: 'Model file' }),
      seat: field.boolean(false, { label: 'Seat', hint: 'Use the point named seat in this model.' }),
    },
  }),
  component('block', {
    label: 'Block',
    fields: {
      solid: field.boolean(false, { label: 'Solid cover', hint: 'Static wall for walking, patrols and sight.' }),
      size: field.vector3([1, 1, 1], { label: 'Size', min: 0.01, max: 1000, unit: 'm' }) },
  }),
  component('transform', {
    label: 'Transform',
    fields: {
      position: field.vector3([0, 0, 0], { label: 'Position', unit: 'm', min: -100000, max: 100000 }),
      yaw: field.number(0, { label: 'Heading', min: -360, max: 360, unit: '°' }),
    },
  }),
  component('tilt', {
    label: 'Surface tilt',
    fields: {
      pitch: field.number(0, { label: 'Pitch', min: -180, max: 180, unit: '°' }),
      roll: field.number(0, { label: 'Roll', min: -180, max: 180, unit: '°' }),
    },
  }),
]);

export const studioTypes = new ComponentTypes([...builtins, ...studioExtensions.map((e) => e.type)]);

/** One undo step creates all three documents. Only the street owns the parking positions. */
export async function fleetWorkshop(edit: EntityEdit, name: string) {
  const base = await edit.create('Shared vehicle');
  base.add('Road car', { components: { vehicle: {}, paint: {}, transform: {} } });
  const police = await edit.create('Police variant');
  const patrol = police.place(base.id, { name: 'Patrol car' });
  police.set(patrol, 'paint.color', '#1656b6');
  police.addComponent(patrol, 'equipment');
  const street = await edit.create(name, 'Scenes');
  const car = street.place(base.id);
  const unit = street.place(police.id);
  street.set(car, 'transform.position', [-1.55, 0, 0]);
  street.set(unit, 'transform.position', [1.55, 0, 0]);
  if (!edit.draft.manifest.entry) edit.draft.set({ entry: projectRef('entities', street.id) });
  return { street: street.id, base: base.id, police: police.id, car, unit, patrol };
}

/**
 * Make a prefab of an entity and leave an instance. Where it stands stays with the instance: in the prefab it would move
 * every other placement as well.
 */
export async function extractPrefab(doc: EntitiesEdit, path: string, name: string) {
  const fields = [
    ['transform.position', [0, 0, 0]],
    ['transform.yaw', 0],
    ['tilt.pitch', 0],
    ['tilt.roll', 0],
  ] as const;
  const placed = fields.filter(([key]) => doc.has(path, key.split('.')[0]));
  const was = placed.map(([at]) => doc.field(path, at).value);
  const variant = doc.isInstance(path);
  const prefab = await doc.extract(path, name);
  placed.forEach(([at, zero], i) => {
    if (variant) prefab.reset(path, at);
    if (prefab.field(path, at).from === 'here') prefab.set(path, at, zero);
    if (JSON.stringify(doc.field(path, at).value) !== JSON.stringify(was[i])) doc.set(path, at, was[i]);
  });
  return prefab;
}
