/** Serialized names only. Keep the smallest player free of rig and clip builders. */
export const guardStyles = ['boxes', 'harbour', 'station', 'gatehouse'] as const;
export type GuardStyle = (typeof guardStyles)[number];
export type Uniform = Exclude<GuardStyle, 'boxes'>;
export function isUniform(value: unknown): value is Uniform {
  return value === 'harbour' || value === 'station' || value === 'gatehouse';
}
