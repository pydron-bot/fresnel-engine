/** Every event of Curbside's own. A place adds more in its `life.events` (docs/curbside-events.md). */
import { CRIME } from './crime';
import { GATHERINGS } from './gatherings';
import { MISHAPS } from './mishaps';
import type { CurbsideEvent } from './types';
import { WILD } from './wild';

export const CATALOGUE: readonly CurbsideEvent[] = [...CRIME, ...MISHAPS, ...GATHERINGS, ...WILD];
