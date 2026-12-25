/** Components, prefabs with instances in instances, edits across documents, and entities at play. */
import { describe, expect, it } from 'vitest';
import {
  component, ComponentTypes, decodeEntities, emptyEntities, encodeEntities, ENTITIES_KIND, entitiesKind, EntityEditor, EntityResolver, EntityScene, field, findProjectRefs, isBroken, isInstance, MemoryProjectBackend, migration,
  projectRef, ProjectKinds, ProjectStore, readEntities, readProjectArchive, writeProjectArchive,
  type EntitiesDocument, type EntitiesEdit, type GameProject, type ResolvedEntities,
} from '../src/experimental';

const Car = component('car', {
  label: 'Car',
  fields: {
    speed: field.number(40, { min: 0, max: 120, unit: 'm/s' }),
    seats: field.integer(4, { min: 1 }),
    handling: field.group({ grip: field.number(1, { min: 0 }), drift: field.boolean(false) }),
    gears: field.list(field.number(), [3, 2, 1]),
    lights: field.map(field.group({ color: field.color('#ffffff'), power: field.number(1) }), { head: { color: '#ffffee', power: 5 } }),
  },
});
const Paint = component('paint', { fields: { color: field.color('#c03020'), finish: field.choice(['gloss', 'matt', 'chrome']) } });
const Siren = component('siren', { fields: { pattern: field.text('wail', { max: 20 }), aims: field.entity(), clip: field.ref('audio') } });
const Range = component('range', { fields: { min: field.number(0), max: field.number(10) }, check: (d) => { if (d.min > d.max) throw Error('min is above max'); } });
const types = new ComponentTypes([Car, Paint, Siren, Range]);

const setup = async (backend = new MemoryProjectBackend(), known = types) => {
  const store = new ProjectStore(backend, { kinds: new ProjectKinds().with(entitiesKind(known)) }), project = await store.create('Game');
  return { store, backend, project, editor: new EntityEditor(project, known) };
};
const by = (r: ResolvedEntities, name: string) => r.entities.find((e) => e.name === name)!;
const comp = (r: ResolvedEntities, name: string, c: string) => by(r, name).components[c] as any;
const docs = async (p: GameProject) => Object.fromEntries(await Promise.all(Object.keys(p.manifest.documents).map(async (id) => [id, await p.text(id)])));

/** A car with a body and four wheels, a police variant of it, and a street with both. */
async function garage() {
  const s = await setup();
  const id = {} as Record<'car' | 'police' | 'street' | 'root' | 'body' | 'wheel' | 'variant' | 'bar' | 'taxi' | 'unit', string>;
  await s.editor.edit('A car', async (e) => {
    const car = await e.create('Car');
    id.car = car.id;
    id.root = car.add('Car', { components: { car: {}, paint: {} } });
    id.body = car.add('Body', { parent: id.root, components: { paint: { finish: 'gloss' } } });
    for (let i = 0; i < 4; i++) id.wheel = car.add(`Wheel ${i + 1}`, { parent: id.root });
  });
  await s.editor.edit('A police car', async (e) => {
    const police = await e.create('Police car');
    id.police = police.id;
    id.variant = police.place(id.car, { name: 'Police car' });
    police.set(id.variant, 'paint.color', '#1040a0');
    police.addEntry(id.variant, 'car.lights', 'bar', { color: '#2040ff', power: 9 });
    id.bar = police.add('Light bar', { parent: `${id.variant}/${id.body}`, components: { siren: { pattern: 'yelp', aims: `${id.variant}/${id.wheel}` } } });
  });
  await s.editor.edit('A street', async (e) => {
    const street = await e.create('Street', 'Scenes');
    id.street = street.id;
    id.taxi = street.place(id.car, { name: 'Taxi' });
    id.unit = street.place(id.police, { name: 'Unit 7' });
    street.set(id.unit, 'car.seats', 2);
  });
  return { ...s, id };
}

describe('fields', () => {
  const read = (c: unknown, data: unknown) => {
    const type = c as typeof Car;
    return readEntities({ format: 'fresnel-entities-v1', versions: { [type.name]: type.version }, entities: { 'e-aaaaaaaaaaaaaaaa': { name: 'A', parent: null, order: 1, components: { [type.name]: data } } } }, types);
  };
  it('take what they allow and say what is wrong with the rest', () => {
    for (const [data, message] of [
      [{ speed: 'fast' }, 'must be a number'], [{ speed: NaN }, 'must be a number'], [{ speed: 121 }, 'at most 120'], [{ seats: 1.5 }, 'whole'], [{ handling: { grip: -1 } }, 'car|Car.handling.grip'], [{ wings: 2 }, 'no field "wings"'],
      [{ handling: 3 }, 'record'], [{ gears: 4 }, 'list'], [{ gears: [1, null] }, 'gears[1]'], [{ lights: { '__proto__x': {} } }, 'entry called'], [{ lights: { a: { color: 'red' } } }, 'colour'], [[], 'record'],
      [{ lights: { head: { $removed: true } } }, 'no field "$removed"'], [{ constructor: 1 }, 'no field "constructor"'],
    ] as const) expect(() => read(Car, data), JSON.stringify(data)).toThrow(message.includes('|') ? message.split('|')[1] : message);
    for (const data of [{ pattern: 'x'.repeat(21) }, { aims: 'body' }, { clip: 'ref:model:a-aaaaaaaaaaaaaaaa' }, { clip: 'x' }]) expect(() => read(Siren, data)).toThrow();
    expect(() => read(Paint, { finish: 'shiny' })).toThrow('gloss, matt, chrome');
    expect(() => read(Paint, JSON.parse('{"__proto__":{"color":"#000000"}}'))).toThrow('no field');
  });
  it('refuse a type that contradicts itself', () => {
    expect(() => field.number(5, { max: 3 })).toThrow('at most 3');
    expect(() => component('Car', { fields: {} })).toThrow('name');
    expect(() => component('x', { fields: { 'a.b': field.number() } })).toThrow('name');
    expect(() => component('x', { fields: {}, version: 2 })).toThrow('version 1 up to date');
    expect(() => component('x', { fields: { min: field.number(3), max: field.number(1) }, check: (d) => { if (d.min > d.max) throw Error('upside down'); } })).toThrow('upside down');
    expect(() => new ComponentTypes([Car, Car])).toThrow('two');
  });
});

describe('prefabs', () => {
  it('a shared car changes, and the police variant keeps its equipment and paint', async () => {
    const { editor, project, id } = await garage(), before = await editor.resolve(id.street);
    expect(before.issues).toEqual([]);
    expect(before.entities.map((e) => e.name)).toEqual(['Taxi', 'Body', 'Wheel 1', 'Wheel 2', 'Wheel 3', 'Wheel 4', 'Unit 7', 'Body', 'Light bar', 'Wheel 1', 'Wheel 2', 'Wheel 3', 'Wheel 4']);
    const saved = await docs(project);
    await editor.edit('Faster, silver, with fog lights', (e) => {
      const car = e.open(id.car);
      car.set(id.root, 'car.speed', 70);
      car.set(id.root, 'car.handling.grip', 1.5);
      car.set(id.root, 'paint.color', '#c0c0c0');
      car.set(id.root, 'paint.finish', 'matt');
      car.addEntry(id.root, 'car.lights', 'fog', { color: '#ffd080' });
      car.add('Spare wheel', { parent: id.root });
    });
    const after = await editor.resolve(id.street);
    expect(after.issues).toEqual([]);
    expect(comp(after, 'Taxi', 'paint')).toEqual({ color: '#c0c0c0', finish: 'matt' });
    // Its own colour, and the finish of the shared car.
    expect(comp(after, 'Unit 7', 'paint')).toEqual({ color: '#1040a0', finish: 'matt' });
    expect(comp(after, 'Unit 7', 'car')).toEqual({ speed: 70, seats: 2, handling: { grip: 1.5, drift: false }, gears: [3, 2, 1], lights: { head: { color: '#ffffee', power: 5 }, bar: { color: '#2040ff', power: 9 }, fog: { color: '#ffd080', power: 1 } } });
    expect(comp(after, 'Taxi', 'car').lights).not.toHaveProperty('bar');
    expect(comp(after, 'Light bar', 'siren')).toMatchObject({ pattern: 'yelp', aims: `${id.unit}/${id.variant}/${id.wheel}` });
    expect(after.entities.filter((e) => e.name === 'Spare wheel').length).toBe(2);
    // Every entity that was there still has its path.
    const paths = after.entities.map((e) => e.path);
    for (const e of before.entities) expect(paths).toContain(e.path);
    // Only the shared car's file was written.
    const now = await docs(project);
    expect(Object.keys(now).filter((k) => now[k] !== saved[k])).toEqual([id.car]);
    await project.undo();
    expect(await docs(project)).toEqual(saved);
    expect(await editor.resolve(id.street)).toEqual(before);
  });

  it('says who set a field, and an instance can follow its prefab again', async () => {
    const { editor, id } = await garage();
    await editor.edit('Look', (e) => {
      const street = e.open(id.street);
      expect(street.field(id.unit, 'car.seats')).toEqual({ value: 2, from: 'here' });
      expect(street.field(id.unit, 'paint.color')).toEqual({ value: '#1040a0', from: 'prefab' });
      expect(street.field(id.unit, 'car.lights.bar.power')).toEqual({ value: 9, from: 'prefab' });
      expect(street.field(id.unit, 'car.speed')).toEqual({ value: 40, from: 'default' });
      expect(e.open(id.police).field(id.variant, 'car.lights.bar.power')).toEqual({ value: 9, from: 'here' });
      street.set(id.unit, 'car.handling.grip', 3);
      street.reset(id.unit, 'car.seats');
      street.reset(id.unit, 'car.handling.grip');
    });
    const street = await editor.read(id.street);
    expect(street.entities[id.unit]).toMatchObject({ changes: {} });
    expect(comp(await editor.resolve(id.street), 'Unit 7', 'car').seats).toBe(4);
  });

  it('entities and components can be added, taken out and put back in one instance', async () => {
    const { editor, id } = await garage(), body = `${id.taxi}/${id.body}`, wheel = `${id.taxi}/${id.wheel}`;
    await editor.edit('A stripped taxi', (e) => {
      const s = e.open(id.street);
      s.add('Sign', { parent: body });
      s.remove(wheel);
      s.removeComponent(body, 'paint');
      s.addComponent(id.taxi, 'siren', { pattern: 'horn' });
      s.set(id.taxi, 'siren.pattern', 'honk');
      s.removeEntry(id.taxi, 'car.lights.head');
      s.rename(body, 'Yellow body');
      expect(() => s.addComponent(id.taxi, 'siren')).toThrow('already');
      expect(() => s.set(body, 'paint.color', '#000000')).toThrow('no component');
      expect(() => s.set(wheel, 'car.speed', 1)).toThrow('not there');
      expect(() => s.set(id.taxi, 'car.lights', {})).toThrow('one by one');
      expect(() => s.set(id.taxi, 'car.lights.head.power', 1)).toThrow('no car.lights.head');
      expect(() => s.move(body, { parent: null })).toThrow('belongs to a prefab');
    });
    let r = await editor.resolve(id.street);
    expect(r.issues).toEqual([]);
    expect(r.entities.filter((e) => e.path.startsWith(id.taxi)).map((e) => e.name)).toEqual(['Taxi', 'Yellow body', 'Wheel 1', 'Wheel 2', 'Wheel 3']);
    expect(by(r, 'Sign').parent).toBe(body);
    expect(by(r, 'Yellow body').components).toEqual({});
    expect(comp(r, 'Taxi', 'siren').pattern).toBe('honk');
    expect(comp(r, 'Taxi', 'car').lights).toEqual({});
    await editor.edit('As before', (e) => {
      const s = e.open(id.street);
      s.reset(body);
      s.reset(wheel);
      s.reset(id.taxi);
      s.remove(by(r, 'Sign').path);
    });
    r = await editor.resolve(id.street);
    expect((await editor.read(id.street)).entities[id.taxi]).toMatchObject({ changes: {} });
    expect(r.entities.filter((e) => e.path.startsWith(id.taxi)).length).toBe(6);
  });

  it('what the prefab loses leaves the changes asleep, and says so', async () => {
    const { editor, id, project } = await garage();
    await editor.edit('Lose the body, a component and an entry', (e) => {
      const s = e.open(id.street), car = e.open(id.car);
      s.set(id.taxi, 'car.lights.head.power', 7);
      s.set(id.taxi, 'paint.finish', 'chrome');
      car.removeEntry(id.root, 'car.lights.head');
      car.removeComponent(id.root, 'paint');
      car.remove(id.body);
      car.remove(id.wheel);
    });
    const r = await editor.resolve(id.street);
    expect(r.issues.map((i) => i.kind).sort()).toEqual(['gone-component', 'gone-component', 'gone-entry', 'gone-link', 'gone-parent']);
    // The light bar isn't lost: it is on the car now.
    expect(by(r, 'Light bar').parent).toBe(`${id.unit}`);
    expect(comp(r, 'Light bar', 'siren').aims).toBeNull();
    expect(comp(r, 'Taxi', 'car').lights).toEqual({});
    // And when the prefab has it back, so has the variant.
    await project.undo();
    expect((await editor.resolve(id.street)).issues).toEqual([]);
  });

  it('a prefab can’t be inside itself, however deep', async () => {
    const { editor, id, project } = await garage(), saved = await docs(project);
    await expect(editor.edit('Loop', (e) => void e.open(id.car).place(id.street, { parent: id.root }))).rejects.toThrow('single entity');
    await expect(editor.edit('Loop', (e) => void e.open(id.car).place(id.police, { parent: id.root }))).rejects.toThrow('inside itself');
    await expect(editor.edit('Loop', (e) => void e.open(id.car).place(id.car, { parent: id.root }))).rejects.toThrow('inside itself');
    expect(await docs(project)).toEqual(saved);
    // One that arrives in a file is cut open, and the rest still works.
    const loop: Record<string, EntitiesDocument> = {}, [a, b] = ['d-aaaaaaaaaaaaaaaa', 'd-bbbbbbbbbbbbbbbb'], e1 = 'e-aaaaaaaaaaaaaaaa', e2 = 'e-bbbbbbbbbbbbbbbb';
    for (const [me, other] of [[a, b], [b, a]]) loop[me] = { ...emptyEntities(), entities: { [e1]: { name: me, parent: null, order: 1, components: {} }, [e2]: { parent: e1, order: 1, prefab: projectRef(ENTITIES_KIND, other), changes: {} } } };
    const r = new EntityResolver((d) => loop[d], types).resolve(a);
    expect(r.issues.map((i) => i.kind)).toEqual(['prefab-loop']);
    expect(r.entities.length).toBe(3);
  });

  it('two tabs can make a loop together, and everything in it can still be edited until one side is taken out', async () => {
    const { store, project, editor } = await setup(), ids = {} as Record<'a' | 'b' | 'rootA' | 'rootB', string>;
    await editor.edit('Two prefabs', async (e) => {
      const a = await e.create('Shed'), b = await e.create('Crate');
      Object.assign(ids, { a: a.id, b: b.id, rootA: a.add('Shed', { components: { paint: {} } }), rootB: b.add('Crate') });
    });
    const there = new EntityEditor((await store.open(project.id)).project, types);
    let inA = '';
    await editor.edit('Crate in the shed', (e) => void (inA = e.open(ids.a).place(ids.b, { parent: ids.rootA })));
    await there.edit('Shed in the crate', (e) => void e.open(ids.b).place(ids.a, { parent: ids.rootB }));
    await project.refresh();
    expect((await editor.resolve(ids.a)).issues.map((i) => i.kind)).toContain('prefab-loop');
    await editor.edit('Paint it', (e) => e.open(ids.a).set(ids.rootA, 'paint.color', '#123456'));
    await expect(editor.edit('Another', async (e) => void (await e.create('Yard')).place(ids.a))).rejects.toThrow('inside itself');
    await editor.edit('Out again', (e) => e.open(ids.a).remove(inA));
    expect((await editor.resolve(ids.a)).issues).toEqual([]);
    expect((await editor.resolve(ids.b)).entities.map((e) => e.name)).toEqual(['Crate', 'Shed']);
  });

  it('an instance can go by its prefab’s name again', async () => {
    const { editor, id } = await garage(), names = async () => (await editor.resolve(id.street)).entities.map((e) => e.name);
    await editor.edit('Names', (e) => {
      e.open(id.car).rename(id.root, 'Saloon');
      e.open(id.street).rename(`${id.taxi}/${id.body}`, 'Shell');
    });
    expect(await names()).toContain('Shell');
    expect(await names()).toContain('Taxi');
    await editor.edit('As the prefab', (e) => {
      e.open(id.street).rename(id.taxi, null);
      e.open(id.street).rename(`${id.taxi}/${id.body}`, null);
    });
    expect(await names()).toContain('Saloon');
    expect(await names()).not.toContain('Shell');
    expect((await editor.read(id.street)).entities[id.taxi]).toMatchObject({ changes: {} });
    await expect(editor.edit('Nothing to go by', (e) => e.open(id.car).rename(id.root, null))).rejects.toThrow('Only an instance');
  });

  it('refuses more than a game could hold, before it is built', () => {
    // Twenty documents, each with ten of the one before.
    const id = (i: number) => 'd-' + 'a'.repeat(14) + String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26)), e = (i: number) => 'e-' + 'a'.repeat(14) + String.fromCharCode(97 + Math.floor(i / 26), 97 + (i % 26));
    const all = new Map<string, EntitiesDocument>();
    for (let i = 0; i < 20; i++) all.set(id(i), { ...emptyEntities(), entities: { [e(0)]: { name: 'top', parent: null, order: 0, components: {} }, ...(i && Object.fromEntries(Array.from({ length: 10 }, (_, k) => [e(k + 1), { parent: e(0), order: k, prefab: projectRef(ENTITIES_KIND, id(i - 1)), changes: {} }]))) } });
    expect(() => new EntityResolver((d) => all.get(d), types).resolve(id(19))).toThrow('more than 100000');
  });
});

describe('edits across documents', () => {
  it('hands a change on to the prefab: for one field, one component or everything, and undo takes back both files', async () => {
    const { editor, project, id } = await garage(), start = await docs(project);
    await editor.edit('Better taxi', (e) => {
      const s = e.open(id.street);
      s.set(id.taxi, 'car.speed', 90);
      s.set(id.taxi, 'car.handling.grip', 2);
      s.set(id.taxi, 'paint.color', '#ffcc00');
      s.set(`${id.taxi}/${id.body}`, 'paint.finish', 'chrome');
      s.addComponent(id.taxi, 'siren', { aims: `${id.taxi}/${id.body}` });
      s.removeEntry(id.taxi, 'car.lights.head');
      s.set(id.unit, 'paint.finish', 'matt');
      s.set(`${id.unit}/${id.variant}/${id.wheel}`.replace(`${id.wheel}`, id.body), 'paint.color', '#0000ff');
    });
    const middle = await docs(project), looks = await editor.resolve(id.street);
    await editor.edit('For every car', (e) => {
      const s = e.open(id.street);
      s.apply(id.taxi, 'car.speed');
      s.apply(id.taxi, 'siren');
      s.apply(`${id.taxi}/${id.body}`);
      // One level only: from the street to the police car.
      s.apply(id.unit);
      s.apply(`${id.unit}/${id.variant}/${id.body}`);
    });
    const r = await editor.resolve(id.street);
    // Nothing looks different in the two cars it was about …
    expect(comp(r, 'Taxi', 'car')).toEqual(comp(looks, 'Taxi', 'car'));
    expect(comp(r, 'Taxi', 'siren').aims).toBe(`${id.taxi}/${id.body}`);
    expect(comp(r, 'Unit 7', 'paint')).toEqual(comp(looks, 'Unit 7', 'paint'));
    // … and the other one has it too.
    expect(comp(r, 'Unit 7', 'car')).toMatchObject({ speed: 90, handling: { grip: 1 }, seats: 2 });
    expect(comp(r, 'Unit 7', 'siren').aims).toBe(`${id.unit}/${id.variant}/${id.body}`);
    const street = await editor.read(id.street), police = await editor.read(id.police);
    expect(street.entities[id.taxi]).toMatchObject({ changes: { '.': { components: { car: { handling: { grip: 2 }, lights: { head: { $removed: true } } }, paint: { color: '#ffcc00' } } } } });
    expect(street.entities[id.unit]).toMatchObject({ changes: {} });
    expect(police.entities[id.variant]).toMatchObject({ changes: { '.': { components: { car: { seats: 2 }, paint: { finish: 'matt', color: '#1040a0' } } }, [id.body]: { components: { paint: { color: '#0000ff' } } } } });
    expect(Object.entries(await docs(project)).filter(([k, v]) => v !== middle[k]).length).toBe(3);
    await project.undo();
    expect(await docs(project)).toEqual(middle);
    await project.undo();
    expect(await docs(project)).toEqual(start);
    await project.redo();
    await project.redo();
    expect(await editor.resolve(id.street)).toEqual(r);
  });

  it('an entity becomes a prefab in its place, and nothing that led into it notices', async () => {
    const { editor, id, project } = await garage();
    await editor.edit('Something in the wheel', (e) => {
      const car = e.open(id.car), axle = car.add('Axle', { parent: id.wheel, components: { paint: {} } }), s = e.open(id.street);
      car.addComponent(id.root, 'siren', { aims: axle });
      s.set(`${id.taxi}/${axle}`, 'paint.color', '#111111');
      s.set(`${id.unit}/${id.variant}/${axle}`, 'paint.color', '#222222');
      s.add('Mud', { parent: `${id.unit}/${id.variant}/${axle}`, components: { siren: { aims: `${id.taxi}/${axle}` } } });
    });
    const shape = (r: ResolvedEntities) => r.entities.map((e) => [e.name, r.entities.find((p) => p.path === e.parent)?.name, JSON.stringify(e.components).replace(/e-[\w/-]+/g, (p) => r.entities.find((x) => x.path === p)!.name)]);
    const before = await editor.resolve(id.street);
    let made = '';
    await editor.edit('A wheel of its own', async (e) => void (made = (await e.open(id.car).extract(id.wheel, 'Wheel')).id));
    const after = await editor.resolve(id.street);
    expect(after.issues).toEqual([]);
    expect(shape(after)).toEqual(shape(before));
    expect(Object.keys((await editor.read(made)).entities).length).toBe(2);
    // And back again.
    await expect(editor.edit('Too deep', (e) => e.open(id.street).unpack(`${id.taxi}/${id.wheel}`))).rejects.toThrow('belongs to a prefab');
    await editor.edit('No, it is part of the car', (e) => e.open(id.car).unpack(id.wheel));
    const back = await editor.resolve(id.street);
    expect(back.issues).toEqual([]);
    expect(shape(back)).toEqual(shape(before));
    expect(Object.values((await editor.read(id.car)).entities).some(isInstance)).toBe(false);
    // A variant loses its prefab one level at a time.
    await editor.edit('An independent police car', (e) => e.open(id.police).unpack(id.variant));
    const free = await editor.resolve(id.street);
    expect(free.issues).toEqual([]);
    expect(shape(free)).toEqual(shape(before));
    await editor.edit('Unit 7 as well', (e) => e.open(id.street).unpack(id.unit));
    expect(shape(await editor.resolve(id.street))).toEqual(shape(before));
    expect(project.undoLabel).toBe('Unit 7 as well');
  });

  it('keeps an extracted part closed: a link out of it is refused, and nothing is saved', async () => {
    const { editor, id, project } = await garage();
    await editor.edit('Link', (e) => void e.open(id.car).addComponent(id.wheel, 'siren', { aims: id.body }));
    const saved = await docs(project);
    await expect(editor.edit('Extract', async (e) => void (await e.open(id.car).extract(id.wheel, 'Wheel')))).rejects.toThrow('outside');
    await expect(editor.edit('Apply', (e) => {
      const s = e.open(id.street), sign = s.add('Sign');
      s.addComponent(id.taxi, 'siren', { aims: sign });
      s.apply(id.taxi);
    })).rejects.toThrow('outside');
    expect(await docs(project)).toEqual(saved);
    expect(project.undoLabel).toBe('Link');
  });

  it('refuses numbers that don’t go together, but not for what was wrong before', async () => {
    const { editor, id, project } = await garage();
    let e1 = '';
    await editor.edit('Range', (e) => {
      e1 = e.open(id.car).add('R', { parent: id.root, components: { range: { min: 2, max: 5 } } });
      e.open(id.street).set(`${id.taxi}/${e1}`, 'range.min', 4);
    });
    await expect(editor.edit('Bad', (e) => e.open(id.car).set(e1, 'range.min', 9))).rejects.toThrow('go together');
    // Right in the prefab, wrong together with what the taxi changed.
    await editor.edit('Less', (e) => e.open(id.car).set(e1, 'range.max', 3));
    const r = await editor.resolve(id.street);
    expect(r.issues.map((i) => [i.kind, i.document])).toEqual([['bad-component', id.street]]);
    expect(r.entities.find((e) => e.path === `${id.taxi}/${e1}`)!.components.range).toEqual({ min: 0, max: 10 });
    await editor.edit('Something else', (e) => e.open(id.street).rename(id.taxi, 'Cab'));
    expect(project.undoLabel).toBe('Something else');
  });

  it('two tabs, a file and a missing prefab', async () => {
    const { store, project, editor, id } = await garage(), other = new EntityEditor((await store.open(project.id)).project, types);
    await editor.edit('Here', (e) => e.open(id.car).set(id.root, 'car.speed', 50));
    await other.edit('There', (e) => e.open(id.police).set(id.variant, 'paint.color', '#000080'));
    await project.refresh();
    const r = await editor.resolve(id.street);
    expect(comp(r, 'Unit 7', 'car').speed).toBe(50);
    expect(comp(r, 'Unit 7', 'paint').color).toBe('#000080');
    // Through a file, into another store.
    const { blob } = await writeProjectArchive(project.contents()), fresh = await setup(), contents = await readProjectArchive(blob);
    const copy = await fresh.store.add(contents);
    expect(await new EntityEditor(copy, types).resolve(id.street)).toEqual(r);
    // The prefab goes. The street says so, and mending it brings everything back.
    await project.commit('Remove the car', (d) => d.remove(id.car));
    expect((await project.references()).filter(isBroken).map((x) => x.name)).toEqual(['Car', 'Car']);
    const poor = await editor.resolve(id.street);
    expect(new Set(poor.issues.map((i) => i.kind))).toEqual(new Set(['missing-prefab', 'gone-component', 'gone-parent', 'gone-link']));
    expect(poor.entities.map((e) => e.name)).toEqual(['Taxi', 'Unit 7', 'Light bar']);
    await project.commit('Bring back', async (d) => void (await d.bringBack(id.car)));
    expect(await editor.resolve(id.street)).toEqual(r);
    // Or it is taken out of the documents, as the project page does.
    await project.commit('Without', async (d) => {
      d.remove(id.car);
      for (const from of [id.police, id.street]) for (const { ref } of findProjectRefs(await d.read(from))) if (ref.includes(id.car)) await d.repoint(from, ref, undefined);
    });
    expect((await editor.resolve(id.street)).entities.map((e) => e.name)).toEqual(['Taxi', 'Unit 7', 'Light bar']);
  });
});

describe('versions', () => {
  // The same car, two releases later: km/h became m/s, grip moved, lights have watts, and the default number of seats is another.
  const Car3 = component('car', {
    version: 3,
    fields: {
      topSpeed: field.number(11, { min: 0 }), seats: field.integer(5), tyres: field.group({ grip: field.number(1), drift: field.boolean() }), handling: field.group({ drift: field.boolean() }),
      gears: field.list(field.number(), [3, 2, 1]), lights: field.map(field.group({ color: field.color(), watts: field.number(50) }), { head: { color: '#ffffee', watts: 250 } }),
    },
    migrate: {
      1: [migration.rename('speed', 'topSpeed'), migration.change('topSpeed', (v: number) => v / 4), migration.keepDefault('seats', 4), migration.keepDefault('topSpeed', 10)],
      2: [migration.rename('handling.grip', 'tyres.grip'), migration.rename('lights.*.power', 'lights.*.watts'), migration.change('lights.*.watts', (v: number) => v * 50)],
    },
  });
  const later = new ComponentTypes([Car3, Paint, Siren, Range]);

  it('bring data and changes to prefabs up to date alike, without touching a file until it is edited', async () => {
    const { backend, project, editor, id } = await garage();
    await editor.edit('More changes', (e) => {
      const s = e.open(id.street);
      s.set(id.unit, 'car.speed', 80);
      s.set(id.unit, 'car.handling.grip', 2);
      s.set(id.taxi, 'car.lights.head.power', 3);
      s.set(id.unit, 'car.lights.bar.power', 4);
    });
    const saved = await docs(project), store = new ProjectStore(backend, { kinds: new ProjectKinds().with(entitiesKind(later)) }), newer = new EntityEditor((await store.open(project.id)).project, later);
    const r = await newer.resolve(id.street);
    expect(r.issues).toEqual([]);
    expect(comp(r, 'Taxi', 'car')).toEqual({ topSpeed: 10, seats: 4, tyres: { grip: 1, drift: false }, handling: { drift: false }, gears: [3, 2, 1], lights: { head: { color: '#ffffee', watts: 150 } } });
    expect(comp(r, 'Unit 7', 'car')).toMatchObject({ topSpeed: 20, seats: 2, tyres: { grip: 2 }, lights: { head: { watts: 250 }, bar: { color: '#2040ff', watts: 200 } } });
    expect(await docs(project)).toEqual(saved);
    // Edited, the street is written in the new form. The car's file, still in the old one, goes with it as before.
    await newer.edit('Rename', (e) => e.open(id.street).rename(id.taxi, 'Cab'));
    const text = JSON.parse(await newer.project.text(id.street));
    expect(text.versions).toEqual({ car: 3 });
    expect(comp(await newer.resolve(id.street), 'Unit 7', 'car')).toEqual(comp(r, 'Unit 7', 'car'));
    expect(JSON.parse(await newer.project.text(id.car)).versions).toEqual({ car: 1, paint: 1 });
    // The older release says why it can't, and breaks nothing. It can still edit the rest.
    await project.refresh();
    await expect(editor.resolve(id.street)).rejects.toThrow('newer Fresnel (version 3)');
    await expect(editor.edit('Old', (e) => e.open(id.street).rename(id.taxi, 'X'))).rejects.toThrow('newer');
    await editor.edit('Old', (e) => e.open(id.car).set(id.root, 'car.speed', 60));
    await expect(editor.edit('Old', async (e) => void (await e.open(id.car).extract(id.wheel, 'W')))).rejects.toThrow('stay as they are');
  });
  it('that are too new hold back only what they could refer to', async () => {
    const { project, editor, id } = await garage();
    const later = (entities: object, format = 'fresnel-entities-v1') => ({ format, versions: { car: 9 }, entities });
    const kinds = project.store.kinds.documents, kind = kinds.get('entities')!;
    kinds.set('entities', { ...kind, check() {} });
    const add = async (name: string, doc: object) => {
      let made = '';
      await project.commit(name, async (d) => void (made = await d.add('entities', name, doc)));
      return made;
    };
    const part = (e: EntitiesEdit) => e.extract(id.wheel, 'Wheel');
    const truck = await add('Truck', later({ 'e-aaaaaaaaaaaaaaaa': { name: 'Truck', parent: null, order: 1, components: { car: { axles: 3 } } } }));
    await editor.edit('Apart', async (e) => void (await part(e.open(id.car))));
    expect((await editor.resolve(id.street)).issues).toEqual([]);
    expect(JSON.parse(await project.text(truck)).entities['e-aaaaaaaaaaaaaaaa'].components.car).toEqual({ axles: 3 });
    await project.undo();
    // One that holds the police car holds the car as well.
    await add('Yard', later({ 'e-bbbbbbbbbbbbbbbb': { parent: null, order: 1, prefab: projectRef(ENTITIES_KIND, id.police), changes: { '.': { components: { car: { axles: 3 } } } } } }));
    await expect(editor.edit('Apart', async (e) => void (await part(e.open(id.car))))).rejects.toThrow('“Yard” can’t be read');
    await project.undo();
    // What a later format says can't be told at all.
    await add('Unheard', later({}, 'fresnel-entities-v2'));
    await expect(editor.edit('Apart', async (e) => void (await part(e.open(id.car))))).rejects.toThrow('“Unheard” can’t be read');
  });
  it('keep what this game doesn’t know, word for word', async () => {
    const { editor, id, backend, project } = await garage(), few = new ComponentTypes([Paint]), store = new ProjectStore(backend, { kinds: new ProjectKinds().with(entitiesKind(few)) });
    const poor = new EntityEditor((await store.open(project.id)).project, few), was = await editor.read(id.street), r = await poor.resolve(id.street);
    expect(new Set(r.issues.map((i) => i.kind))).toEqual(new Set(['unknown-component']));
    expect(comp(r, 'Unit 7', 'paint').color).toBe('#1040a0');
    await poor.edit('Paint', (e) => e.open(id.street).set(id.taxi, 'paint.color', '#ffcc00'));
    await project.refresh();
    const now = await editor.read(id.street);
    expect(now.entities[id.unit]).toEqual(was.entities[id.unit]);
    expect(now.versions).toEqual({ car: 1, paint: 1 });
  });
  it('go along when what this game doesn’t know moves into a prefab or out of one', async () => {
    const { editor, id, backend, project } = await garage(), few = new ComponentTypes([Paint]), store = new ProjectStore(backend, { kinds: new ProjectKinds().with(entitiesKind(few)) });
    const poor = new EntityEditor((await store.open(project.id)).project, few);
    const was = await editor.resolve(id.street);
    let kit = '';
    // The light bar holds a siren this game has never heard of.
    await poor.edit('Bar', async (e) => void (kit = (await e.open(id.police).extract(id.bar, 'Light bar')).id));
    expect((await poor.read(kit)).versions).toEqual({ siren: 1 });
    await project.refresh();
    expect(comp(await editor.resolve(id.street), 'Light bar', 'siren').pattern).toBe('yelp');
    await poor.edit('Back', (e) => e.open(id.police).unpack(id.bar));
    await project.refresh();
    expect(await editor.resolve(id.street)).toEqual(was);
    // Two sets of changes in one can't be put together unseen, and nothing is lost by trying.
    const before = await docs(project);
    await poor.project.refresh();
    await expect(poor.edit('Apart', (e) => e.open(id.street).unpack(id.unit))).rejects.toThrow('doesn’t know the component car');
    expect(await docs(project)).toEqual(before);
  });
  it('are named when a migration fails', () => {
    const Broken = component('paint', { version: 2, fields: { color: field.color() }, migrate: { 1: migration.change('color', () => { throw Error('oops'); }) } });
    const doc = { format: 'fresnel-entities-v1', versions: { paint: 1 }, entities: { 'e-aaaaaaaaaaaaaaaa': { name: 'Door', parent: null, order: 1, components: { paint: { color: '#ffffff' } } } } };
    expect(() => readEntities(doc, new ComponentTypes([Broken]))).toThrow('“Door”: paint can’t be brought from version 1 to 2: oops');
    expect(() => migration.rename('a.*.b', 'c')).toThrow('same entry');
  });
});

describe('documents', () => {
  const [a, b, c] = ['e-aaaaaaaaaaaaaaaa', 'e-bbbbbbbbbbbbbbbb', 'e-cccccccccccccccc'], plain = (parent: string | null = null) => ({ name: 'X', parent, order: 1, components: {} });
  const doc = (entities: Record<string, unknown>, more: object = {}) => ({ format: 'fresnel-entities-v1', versions: {}, entities, ...more });
  it('that make no sense are refused with a reason', () => {
    const instance = { parent: null, order: 1, prefab: 'ref:entities:d-aaaaaaaaaaaaaaaa', changes: {} };
    for (const [value, message] of [
      [null, 'not a document'], [doc({}, { format: 'fresnel-entities-v2' }), 'newer Fresnel (version 2)'], [doc({}, { format: 'x' }), 'not a document'], [doc({}, { extra: 1 }), 'extra'], [doc({ door: plain() }), 'valid ID'],
      [doc({ [a]: { ...plain(), name: '' } }), 'name'], [doc({ [a]: plain('nobody') }), 'valid parent'], [doc({ [a]: plain(b) }), 'isn’t there'], [doc({ [a]: plain(b), [b]: plain(c), [c]: plain(a) }), 'inside itself'], [doc({ [a]: plain(a) }), 'inside itself'],
      [doc({ [a]: plain(`${a}/${b}`) }), 'inside itself'], [doc({ [a]: plain(), [b]: plain(`${a}/${c}`) }), 'no instance'], [doc({ [a]: { ...plain(), order: Infinity } }), 'order'], [doc({ [a]: { ...plain(), components: { car: {} } } }), 'its version'],
      [doc({ [a]: { ...plain(), speed: 1 } }), '"speed"'], [doc({ [a]: { ...instance, prefab: 'ref:scene:d-aaaaaaaaaaaaaaaa' } }), 'nothing valid'], [doc({ [a]: { ...instance, prefab: 'ref:entities:curbside/car' } }), 'nothing valid'],
      [doc({ [a]: { ...instance, changes: { '.': { removed: true } } } }), 'can’t remove'], [doc({ [a]: { ...instance, changes: { up: {} } } }), 'can’t be an entity'], [doc({ [a]: { ...instance, changes: { [b]: { parent: null } } } }), '"parent"'],
      [doc({}, { versions: { car: 0 } }), 'version'],
    ] as const) expect(() => readEntities(value, types), message).toThrow(message);
    expect(() => decodeEntities('{', types)).toThrow('damaged');
  });
  it('are the same text whatever order they were made in, and hold no version nobody uses', () => {
    const e = { [b]: { ...plain(a), order: -0 }, [a]: { ...plain(), components: { paint: { finish: 'matt', color: '#000000' } } } }, x = encodeEntities(doc(e, { versions: { paint: 1, siren: 1 } }) as never, types);
    expect(encodeEntities(doc({ [a]: { components: { paint: { color: '#000000', finish: 'matt' } }, order: 1, parent: null, name: 'X' }, [b]: { ...plain(a), order: 0 } }, { versions: { paint: 1 } }) as never, types)).toBe(x);
    expect(encodeEntities(decodeEntities(x, types), types)).toBe(x);
    expect(JSON.parse(x).versions).toEqual({ paint: 1 });
  });
});

describe('at random', () => {
  const random = (seed: number) => (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  it('hundreds of edits: every state is sound, reads back the same, and undo returns through all of them', async () => {
    for (const seed of [3, 77, 1234]) {
      const { editor, project, backend } = await setup(), r = random(seed), states: Record<string, string>[] = [await docs(project)];
      const pick = <T,>(list: readonly T[]): T | undefined => list[r(list.length || 1)];
      let done = 0, refused = 0;
      const wrong: string[] = [];
      for (let i = 0; i < 160; i++) {
        const ids = Object.keys(project.manifest.documents);
        try {
          const { changed } = await editor.edit(`Step ${i}`, async (e) => {
            if (ids.length < 3 || r(25) === 0) {
              const d = await e.create(`Doc ${i}`);
              d.add('Root', { components: { car: {}, paint: {} } });
              return;
            }
            const d: EntitiesEdit = e.open(pick(ids)!), path = pick(d.paths()) ?? '', at = pick(['car.speed', 'car.handling.grip', 'car.lights.head.power', 'paint.color', 'siren.aims', 'siren.pattern'])!;
            const value = { 'paint.color': '#' + (r(0xffffff) + 0x1000000).toString(16).slice(1), 'siren.aims': pick(d.paths()) ?? null, 'siren.pattern': `p${i}` }[at] ?? r(100);
            await [
              () => d.add(`E${i}`, { parent: path, components: r(2) ? { siren: { aims: pick(d.paths()) ?? null } } : { car: {} } }), () => d.place(pick(ids)!, { parent: path }), () => d.place(pick(ids)!, { parent: path }), () => d.set(path, at, value), () => d.set(path, at, value), () => d.set(path, at, value),
              () => d.reset(path, r(2) ? at : undefined), () => (r(3) ? d.addEntry(path, 'car.lights', `k${r(4)}`, { power: r(9) }) : d.removeEntry(path, `car.lights.k${r(4)}`)), () => d.removeComponent(path, pick(['car', 'siren', 'paint'])!), () => d.addComponent(path, pick(['car', 'siren', 'paint'])!),
              () => (r(3) ? d.move(path, { order: r(9) }) : d.move(path, { parent: pick(d.paths())! })), () => (r(4) ? d.rename(path, `N${i}`) : d.remove(path)), () => d.apply(path, r(2) ? at : undefined), () => d.extract(path, `Part ${i}`).then(() => {}), () => d.unpack(path),
            ][r(15)]();
          });
          if (changed) {
            done++;
            states.push(await docs(project));
          }
        } catch (e) {
          if ((e as Error).name !== 'ComponentError' && !/prefab|entities/.test((e as Error).message)) wrong.push((e as Error).stack!.slice(0, 400));
          refused++;
          expect(await docs(project)).toEqual(states.at(-1));
        }
      }
      expect(wrong).toEqual([]);
      expect(done, `seed ${seed}`).toBeGreaterThan(50);
      expect(refused).toBeGreaterThan(5);
      // What another browser makes of it.
      const again = new EntityEditor((await new ProjectStore(backend, { kinds: new ProjectKinds().with(entitiesKind(types)) }).open(project.id)).project, types);
      for (const id of Object.keys(project.manifest.documents)) {
        const x = await editor.resolve(id);
        expect(await again.resolve(id)).toEqual(x);
        const paths = x.entities.map((e) => e.path);
        expect(new Set(paths).size).toBe(paths.length);
        x.entities.forEach((e, i) => expect(e.parent === null || paths.indexOf(e.parent) < i).toBe(true));
        expect(encodeEntities(await editor.read(id), types)).toBe(await project.text(id));
      }
      for (let i = states.length - 2; i >= Math.max(0, states.length - 51); i--) {
        expect(await project.undo()).toBe(true);
        expect(await docs(project)).toEqual(states[i]);
      }
    }
  }, 60000);

  it('taken apart twice in one place, a prefab keeps siblings of the same order as they stood', async () => {
    const { editor } = await garage(), at = {} as Record<'rack' | 'shop' | 'one' | 'two', string>;
    await editor.edit('A rack', async (e) => {
      const rack = await e.create('Rack'), shop = await e.create('Shop', 'Scenes');
      at.rack = rack.id;
      at.shop = shop.id;
      const root = rack.add('Rack');
      for (let i = 0; i < 12; i++) rack.add(`Hook ${i}`, { parent: root, order: 3 });
      rack.add('Sign', { parent: root, order: 3.5 });
      at.one = shop.place(rack.id, { name: 'One' });
      at.two = shop.place(rack.id, { name: 'Two' });
    });
    const names = async () => (await editor.resolve(at.shop)).entities.map((e) => e.name), before = await names();
    // The second one's hooks can't keep their ids: the first one's have them.
    await editor.edit('Take the first apart', (e) => e.open(at.shop).unpack(at.one));
    expect(await names()).toEqual(before);
    await editor.edit('Take the second apart', (e) => e.open(at.shop).unpack(at.two));
    expect(await names()).toEqual(before);
  });

  it('extracting and unpacking never changes what a game gets', async () => {
    for (const seed of [5, 50, 500, 5000]) {
      const { editor, id, project } = await garage(), r = random(seed);
      await editor.edit('Depth', (e) => {
        const d = e.open(id.car), s = e.open(id.street);
        for (let i = 0; i < 12; i++) d.add(`D${i}`, { parent: d.paths()[r(d.paths().length)], components: { paint: {}, siren: {} } });
        for (let i = 0; i < 14; i++) {
          const p = s.paths()[r(s.paths().length)];
          try {
            s.set(p, r(2) ? 'paint.color' : 'siren.aims', r(2) ? '#123456' : s.paths()[r(s.paths().length)]);
          } catch {
            // Not on this one, or not a colour.
          }
        }
      });
      const look = async () => {
        const x = await editor.resolve(id.street), index = new Map(x.entities.map((e, i) => [e.path, i]));
        return [x.issues.length, x.entities.map((e) => [e.name, e.parent && index.get(e.parent), JSON.stringify(e.components).replace(/e-[a-z0-9/-]{16,}/g, (p) => String(index.get(p)))])];
      };
      const before = await look();
      for (let i = 0; i < 25; i++) {
        const target = Object.keys(project.manifest.documents)[r(Object.keys(project.manifest.documents).length)], doc = await editor.read(target), ids = Object.keys(doc.entities), e1 = ids[r(ids.length)];
        try {
          await editor.edit('Shuffle', async (e) => (isInstance(doc.entities[e1]) ? e.open(target).unpack(e1) : void (await e.open(target).extract(e1, `X${i}`))));
        } catch (e) {
          expect((e as Error).message).toMatch(/outside/);
        }
        expect(await look(), `seed ${seed}, step ${i}`).toEqual(before);
      }
    }
  }, 60000);
});

describe('entities at play', () => {
  interface Events {
    alarm: { from: string };
  }
  it('start with their parents, hear events, follow edits and stop once', async () => {
    const { editor, id } = await garage(), log: string[] = [], scene = new EntityScene<Events>(types);
    scene
      .behave(Car, { start: (s, d) => void log.push(`start ${s.name} ${d.speed}`), update: (s, d, dt) => void (d.speed += dt), change: (s, d, was) => void log.push(`${s.name} ${was.speed} to ${d.speed}`), stop: (s) => void log.push(`stop ${s.name}`) })
      .behave(Siren, { start(s, d) { s.on('alarm', ({ from }) => log.push(`${s.name} hears ${from}, aims at ${s.scene.find(d.aims!)!.name}`)); }, stop: (s) => void log.push(`stop ${s.name}`) });
    scene.load(await editor.resolve(id.street));
    expect(log.splice(0)).toEqual(['start Taxi 40', 'start Unit 7 40']);
    scene.emit('alarm', { from: 'dispatch' });
    expect(log.splice(0)).toEqual(['Light bar hears dispatch, aims at Wheel 4']);
    scene.update(0.5);
    expect(scene.find(id.taxi)!.get(Car)!.speed).toBe(40.5);
    const taxi = scene.find(id.taxi)!.id;
    // Only what was edited is touched. The taxi keeps the state of the game.
    await editor.edit('Edit while it plays', (e) => {
      e.open(id.police).set(id.variant, 'car.speed', 60);
      e.open(id.street).rename(id.taxi, 'Cab');
    });
    scene.load(await editor.resolve(id.street));
    expect(log.splice(0)).toEqual(['Unit 7 40.5 to 60']);
    expect(scene.find(id.taxi)).toMatchObject({ id: taxi, name: 'Cab' });
    expect(scene.find(id.taxi)!.get(Car)!.speed).toBe(40.5);
    // The same again is nothing new.
    const same = await editor.resolve(id.street);
    scene.load(same);
    scene.load(same);
    expect(log).toEqual([]);
    scene.remove(id.unit);
    expect(log.splice(0)).toEqual(['stop Light bar', 'stop Unit 7']);
    scene.emit('alarm', { from: 'nobody' });
    expect(log).toEqual([]);
    expect(scene.world.entityCount).toBe(6);
    scene.dispose();
    expect(log).toEqual(['stop Cab']);
    expect(scene.world.entityCount).toBe(0);
    // Playing never reaches the document.
    expect(comp(await editor.resolve(id.street), 'Cab', 'car').speed).toBe(40);
  });
  it('may take each other out in the middle of a step', async () => {
    const { editor, id } = await garage(), scene = new EntityScene(types), seen: string[] = [];
    scene.behave(Car, { update: (s) => { seen.push(s.name); s.scene.remove(id.taxi); s.scene.remove(id.unit); expect(() => s.scene.update(1)).toThrow('within'); }, stop: (s) => s.scene.remove(id.taxi) });
    scene.load(await editor.resolve(id.street));
    scene.update(1);
    expect(seen).toEqual(['Taxi', 'Unit 7']);
    expect([...scene.entities]).toEqual([]);
    expect(() => scene.behave(component('other', { fields: {} }), {})).toThrow('not one of');
  });
});
