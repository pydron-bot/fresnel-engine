import {
  projectRef, type ProjectManifest,
  type EntitiesEdit,
  type Field,
  type Json,
  type EntityChange,
  type ResolvedEntity,
} from 'fresnel-engine/experimental';
import { studioTypes } from '../project/components';
import { button, choose, make } from '../project/sheet';
import {bucket,type Program} from '../behavior/document';
import { choice, line, numberField, textField } from './fields';

type Edit = (title: string, update: (doc: EntitiesEdit) => void) => void;
/** A new value, or how to get it from the one there is when it is this change's turn. */
type Next = Json | ((now: Json) => Json);

function display(v: Json): string {
  if (Array.isArray(v)) return v.map(display).join(', ');
  if (typeof v === 'boolean') return v ? 'On' : 'Off';
  if (v === null) return 'None';
  return String(v);
}

/** `#fb2` and `ffbb22` as `#ffbb22`. */
const sixDigits = (hex: string) => '#' + hex.replace('#', '').toLowerCase().replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3');

/** The control and the limits beside it come from the same schema as the file check. */
function control(f: Field, label: string, value: Json, manifest: ProjectManifest, write: (next: Next) => void) {
  if (f.kind === 'list' && f.item?.kind === 'vector') {
    const group = make('div'), points = value as number[][];
    group.append(make('span', label + ' · offsets from home in meters'));
    points.forEach((pair, i) => group.append(line(
      ...pair.map((v, axis) => numberField('Stop ' + (i + 1) + ' ' + 'XZ'[axis], v,
        next => write(now => (now as number[][]).map((p, j) => j === i ? p.map((a, k) => k === axis ? next : a) : p)),
        0.1, f.item!.min, f.item!.max, (i + 1) + ' ' + 'XZ'[axis])),
      button('−', () => write(now => (now as number[][]).filter((_, j) => j !== i)), 'Remove stop ' + (i + 1)),
    )));
    if (points.length < f.max!) group.append(button('Add stop', () => write(now => [...now as number[][], [0, 1]])));
    return group;
  }
  if (f.kind === 'ref') {
    const options: [string,string][] = [['','None']];
    for(const [id,doc] of Object.entries({...manifest.documents,...manifest.assets}))
      if(doc.kind===f.refers) options.push([projectRef(doc.kind,id),doc.name]);
    if (value && !options.some(([ref])=>ref===value)) options.push([String(value),'Missing file']);
    return choice(label,options,String(value??''),key=>write(key||null));
  }
  if (f.kind === 'text') return textField(label,String(value),write);
  if (f.kind === 'number') return numberField(label, Number(value), write, f.whole ? 1 : 0.01, f.min, f.max);
  if (f.kind === 'choice')
    return choice(
      label,
      f.options!.map((v) => [v, v[0].toUpperCase() + v.slice(1)]),
      String(value),
      write,
    );
  if (f.kind === 'boolean') {
    const b = button(label + ' · ' + display(value), () => write((now) => !now), label, 'flag');
    b.setAttribute('aria-pressed', String(value));
    return b;
  }
  if (f.kind === 'color') {
    const picker = make('input');
    picker.type = 'color';
    picker.setAttribute('aria-label', label + ' picker');
    picker.value = String(value);
    picker.onchange = () => write(picker.value);
    const hex = make('input');
    hex.value = String(value);
    hex.setAttribute('aria-label', label + ' hex');
    hex.maxLength = 7;
    hex.pattern = '#?([0-9A-Fa-f]{3}){1,2}';
    hex.title = 'Such as #ffbf24';
    hex.required = true;
    hex.onchange = () => {
      if (hex.reportValidity()) write(sixDigits(hex.value));
      else hex.value = String(value);
    };
    hex.onkeydown = (e) => {
      if (e.key === 'Enter') hex.blur();
    };
    const group = make('div');
    group.append(make('span', label), line(picker, hex));
    return group;
  }
  if (f.kind === 'vector') {
    const values = value as number[];
    const group = make('div');
    group.append(
      make('span', label),
      line(
        ...values.map((v, i) =>
          numberField(
            label + ' ' + 'XYZ'[i],
            v,
            (next) => write((now) => (now as number[]).map((old, axis) => (axis === i ? next : old))),
            0.1,
            f.min,
            f.max,
            'XYZ'[i],
          ),
        ),
      ),
    );
    return group;
  }
  return make('p', 'Field unavailable · ' + label, 'warning');
}

export function componentFields(
  panel: HTMLElement,
  entity: ResolvedEntity,
  unknown: string[],
  change: EntityChange | undefined,
  source: string,
  edit: Edit,
  closed: Set<string>,
  manifest: ProjectManifest,
  programs: ReadonlyMap<string,Program>,
  open:(id:string)=>void,
) {
  const { path, components } = entity;
  function transfer(target: string, label: string) {
    return line(
      button('Revert', () => edit('Revert ' + label, (d) => d.reset(path, target)), 'Revert ' + label),
      button(
        'Apply to prefab',
        async () => {
          if (
            await choose(
              'Update ' + source + '?',
              label + ' will change for every instance that follows this prefab.',
              [{ label: 'Apply change', value: true }],
            )
          )
            edit('Apply ' + label, (d) => d.apply(path, target));
        },
        'Apply ' + label + ' to prefab',
      ),
    );
  }
  const available = [...studioTypes].filter((t) => !components[t.name] && !change?.without?.includes(t.name));
  if (available.length)
    panel.append(
      button(
        '＋ Add component',
        async () => {
          const name = await choose(
            'Add component',
            entity.name,
            available.map((t) => ({ label: t.label, value: t.name })),
          );
          if (name) {
            closed.delete(name);
            edit('Add ' + name, (d) => d.addComponent(path, name));
          }
        },
        'Add component',
        'subtle',
      ),
    );
  for (const name of change?.without ?? []) {
    const label = studioTypes.get(name)?.label ?? name;
    panel.append(make('p', 'Removed here · ' + label, 'delta'), transfer(name, label));
  }
  for (const type of studioTypes) {
    const { name, label } = type,
      data = components[name];
    if (!data) continue;
    const added = !!change?.added?.[name];
    const changed = change?.components?.[name];
    const group = make('details', '', 'component');
    group.open = !closed.has(name);
    group.ontoggle = () => {
      if (group.isConnected) {
        if (group.open) closed.delete(name);
        else closed.add(name);
      }
    };
    const heading = make('summary', label);
    const badge = added ? 'Added here' : changed ? 'Changed here' : source ? 'Inherited' : '';
    if (badge) heading.append(make('small', badge, added || changed ? 'delta' : ''));
    group.append(heading);
    if (added) group.append(transfer(name, label));
    for (const [key, f] of Object.entries(type.fields)) {
      if(name==='behavior'&&f.kind==='map'){
        const props=data[key] as Record<string,Json>;
        const edits=changed?.[key] as Record<string,Json>|undefined;
        const defaults=programs.get(String(data.script))?.defaults??{};
        for(const [slot,initial] of Object.entries(defaults)){
          if(bucket(initial)!==key)continue;
          const at='behavior.'+key+'.'+slot;
          const row=make('div','','property');
          const has=Object.hasOwn(props,slot);
          const value=has?props[slot]:initial;
          row.append(control(f.item!,slot,value,manifest,next=>edit('Set '+slot,d=>{
            const result=typeof next==='function'?next(value):next;
            if(has)d.set(path,at,result);else d.addEntry(path,'behavior.'+key,slot,result);
          })),make('small','Default '+display(initial)));
          if(edits&&Object.hasOwn(edits,slot))row.append(make('small','Changed here','delta'),transfer(at,slot));
          else if(has&&(!source||added))row.append(button('Use default',()=>edit('Default '+slot,d=>d.removeEntry(path,at)),'Default '+slot));
          else if(source&&!added)row.append(make('small','From '+source));
          group.append(row);
        }
        continue;
      }
      const at = name + '.' + key,
        title = f.label ?? key,
        value = data[key];
      const row = make('div', '', 'property');
      row.append(
        control(f, title, value, manifest, (next) =>
          edit('Set ' + title, (d) => d.set(path, at, typeof next === 'function' ? next(d.field(path, at).value) : next)),
        ),
      );
      const limit = f.min !== undefined && f.max !== undefined ? ' · ' + f.min + ' to ' + f.max : '';
      row.append(make('small', 'Default ' + (f.kind === 'list' && f.item?.kind === 'vector' ? 'stand watch' : display(f.default)) + limit + (f.unit ? ' ' + f.unit : '')));
      if (f.hint) row.append(make('small', f.hint));
      if (changed && Object.hasOwn(changed, key)) {
        row.append(make('small', 'Changed here', 'delta'), transfer(at, title));
      } else if (!source || added) {
        if (JSON.stringify(value) !== JSON.stringify(f.default))
          row.append(
            button(
              'Use default',
              () => edit('Default ' + title, (d) => d.set(path, at, f.default)),
              'Default ' + title,
              'quiet',
            ),
          );
      } else row.append(make('small', 'From ' + source));
      group.append(row);
    }
    if(name==='behavior'&&data.graph)group.append(button('Edit logic',()=>open(String(data.graph).split(':')[2])));
    if(name==='behavior'&&data.script)group.append(button('Edit code',()=>open(String(data.script).split(':')[2])));
    if (!added)
      group.append(
        button(
          'Remove ' + label,
          async () => {
            if (
              await choose('Remove ' + label + '?', entity.name, [
                { label: 'Remove component', value: true, danger: true },
              ])
            )
              edit('Remove ' + label, (d) => d.removeComponent(path, name));
          },
          '',
          'quiet',
        ),
      );
    panel.append(group);
  }
  for (const name of unknown) {
    const box = make('section', '', 'component');
    box.append(make('strong', name), make('p', 'This Studio doesn’t know this component. It is kept as it is.'));
    panel.append(box);
  }
}
