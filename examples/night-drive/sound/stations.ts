/**
 * Who is on the air between St. Louis and Springfield tonight: seven invented stations with their masts along the road.
 * They play the engine's own songs (Curbside's: `song()` sheets for `ProceduralMusicEngine`, no recordings).
 */
import type { Transmitter } from '../../../src/audio/broadcast';
import { ALL_STATIONS, type CurbsideStation } from '../../curbside-city/music/stations';

export interface NightStation extends CurbsideStation, Transmitter {}

const songs = (id: string): CurbsideStation['tracks'] => ALL_STATIONS.find((s) => s.id === id)!.tracks;

/** In the order one meets them. `at` and `range` in meters along the route. */
export const NIGHT_STATIONS: readonly NightStation[] = [
  { id: 'lantern', name: 'LANTERN 94.9', genre: 'Night synth', at: 12_000, range: 74_000, tracks: songs('nightdrive') },
  { id: 'gravel', name: 'GRAVEL & CHROME 101.3', genre: 'Funk and road rock', at: 66_000, range: 60_000, tracks: songs('getaway') },
  { id: 'lowlamp', name: 'LOW LAMP 88.7', genre: 'Slow and late', at: 118_000, range: 62_000, tracks: songs('lowtide') },
  { id: 'freight', name: 'MIDNIGHT FREIGHT 106.1', genre: 'Dub for long hauls', at: 168_000, range: 76_000, tracks: songs('dubwise') },
  { id: 'hollow', name: 'OZARK HOLLOW 90.3', genre: 'Hill country folk', at: 226_000, range: 70_000, tracks: songs('highpass') },
  { id: 'kettle', name: 'COPPER KETTLE 97.5', genre: 'Latin after hours', at: 276_000, range: 64_000, tracks: songs('calor') },
  { id: 'glimmer', name: 'GLIMMER 99.1', genre: 'Arcade electro', at: 331_000, range: 66_000, tracks: songs('insertcoin') },
];
