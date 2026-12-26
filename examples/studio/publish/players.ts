import type { prepareGame } from './game';
import type { Player } from './site';

type Prepared = Pick<Awaited<ReturnType<typeof prepareGame>>, 'hasTrees' | 'hasMission' | 'hasMotion'>;

/** The smallest player with everything this game needs. Trees come with missions and characters. */
export async function playerFor({ hasTrees, hasMission, hasMotion }: Prepared): Promise<Player> {
  if (hasTrees) return (await import('virtual:studio-forest')).default;
  if (hasMission) return (await import('virtual:studio-mission')).default;
  if (hasMotion) return (await import('virtual:studio-motion')).default;
  return (await import('virtual:studio-player')).default;
}
