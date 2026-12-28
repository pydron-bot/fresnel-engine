// `mapId` and `events` are the running game’s, in `examples/curbside-city/game.ts`.
declare const mapId: string;
declare const events: import('./events/index').CurbsideEvents;
declare const car: Parameters<typeof events.took>[0];
declare const [x, z]: [number, number];
declare const byPlayer: boolean;
