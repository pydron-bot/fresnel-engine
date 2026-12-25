import type { ProjectDocumentKind } from '../../../src/experimental/projectKinds';

export interface BehaviorFile {
  format: 'fresnel-behavior-v1';
  source: string;
}
export const behaviorKind: ProjectDocumentKind = {
  kind: 'behavior',
  label: 'TypeScript behavior',
  folder: 'Scripts',
  extension: 'ts',
  check(raw) {
    const f = raw as BehaviorFile;
    if (f?.format !== 'fresnel-behavior-v1' || typeof f.source !== 'string' || f.source.length > 16000)
      throw Error('Use a behavior with up to 16,000 characters.');
  },
};
export const gateSource = `export const fields = {
  radius: 2.5,
  height: 3,
  key: "brass",
  enabled: true
};

export function update(game: Game): void {
  if (fields.enabled && game.distance < fields.radius && game.hasKey(fields.key)) {
    game.lift(fields.height);
    game.say("Gate open");
  } else {
    game.lift(0);
  }
}
`;
export type Value = string | number | boolean;
export type Values = Record<string, Value>;
export type Instruction = { line: number; op: string; arg?: Value };
export type Program = { defaults: Values; code: Instruction[] };
export type Binding = {
  ref: string;
  revision: string;
  name: string;
  values: Values;
  program: Program;
  source?: string;
};
export const bucket = (v: Value) =>
  typeof v === 'number' ? 'numbers' : typeof v === 'boolean' ? 'flags' : 'words';
export const api = [
  ['standing', 'Are the walking player’s feet on top of this level block?'],
  ['distance', 'Distance from this object to the player, in metres'],
  ['dt', 'Seconds since the last step'],
  ['time', 'Seconds since Play started'],
  ['state', 'A number kept on this instance across updates'],
  ['hasKey("brass")', 'Does the player have this key?'],
  ['lift(3)', 'Move towards this height over the starting position'],
  ['turn(90)', 'Turn by this many degrees from the starting heading'],
  ['say("Open")', 'Show a short message'],
] as const;

export function compatible(before: Program, after: Program) {
  const keys = Object.keys(before.defaults);
  return (
    keys.length === Object.keys(after.defaults).length &&
    keys.every((k) => typeof before.defaults[k] === typeof after.defaults[k])
  );
}
export function values(data: Record<string, unknown>, program: Program) {
  const result: Values = {};
  for (const [name, initial] of Object.entries(program.defaults)) {
    const saved = (data[bucket(initial)] as Values | undefined)?.[name];
    if (saved !== undefined) {
      if (typeof saved !== typeof initial) throw Error('Check the type of ' + name + '.');
      result[name] = saved;
    }
  }
  return result;
}
