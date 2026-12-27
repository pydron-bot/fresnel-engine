import type { MapJobDef } from './missions';

/**
 * The job a payphone of somebody's own map rings with: the first one given to that phone that isn't done, of those
 * whose arc rings at this hour before the others. Once all are done they ring in turn. Undefined: nobody calls there.
 */
export function jobAtPhone(
  jobs: readonly MapJobDef[],
  phone: string,
  done: readonly string[],
  replays: number,
  rings: (arc: string) => boolean,
): MapJobDef | undefined {
  const own = jobs.filter((j) => !j.direct && j.phone === phone);
  const now = own.filter((j) => rings(j.arc ?? 'main'));
  const calls = now.length ? now : own;
  return calls.find((j) => !done.includes(j.id)) ?? calls[replays % calls.length];
}
