/** The places' ids, oldest first. Light: pages that only need the names of the maps import this. */
export const PLACE_IDS = ['city', 'lowkey', 'northridge', 'testlake', 'sterling', 'northpass', 'palmera'] as const;
export type CurbsideMapId = (typeof PLACE_IDS)[number];
export const isPlaceId = (id: unknown): id is CurbsideMapId => (PLACE_IDS as readonly unknown[]).includes(id);
