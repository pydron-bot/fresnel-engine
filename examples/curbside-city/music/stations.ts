/** Curbside's radio: every station and the piece behind every title. */
import type { MusicDef } from '../../../src/index';
import * as nightdrive from './nightdrive';
import * as breakneck from './breakneck';
import * as lowtide from './lowtide';
import * as sideways from './sideways808';
import * as getaway from './getaway';
import * as dubwise from './dubwise';
import * as insertcoin from './insertcoin';
import * as calor from './calor';
import * as highpass from './highpass';

export interface StationTrack {
  title: string;
  artist: string;
  bpm: number;
  key: string;
  music: MusicDef;
}
export interface CurbsideStation {
  id: string;
  name: string;
  genre: string;
  /** Where it broadcasts from: it is the one a car there is tuned to first. */
  home?: string;
  tracks: readonly StationTrack[];
}

const by = (artist: string, music: MusicDef): StationTrack => ({ title: music.name, artist, bpm: heardBpm(music), key: music.key!, music });
/** The beat a listener taps: compound time counts dotted quarters. */
const heardBpm = (m: MusicDef): number => (m.id === 'payphone-blues' ? m.pulseRate! / 0.75 : m.id === 'kerb-check' ? m.pulseRate! * 2 : m.pulseRate!);

/** The seven that have always been on the dial. */
export const CURBSIDE_STATIONS: readonly CurbsideStation[] = [
  {
    id: 'nightdrive', name: 'NIGHTDRIVE FM', genre: 'Synthwave / Outrun', home: 'city',
    tracks: [by('K. Mercer', nightdrive.velvetAsphalt), by('Chrome Static', nightdrive.midnightExpressway), by('Neon District', nightdrive.rainOnChrome), by('Sable Drive', nightdrive.lastBusDowntown)],
  },
  {
    id: 'breakneck', name: 'BREAKNECK 99.1', genre: 'Drum & Bass / Breakbeat',
    tracks: [by('Sub-Zero Crew', breakneck.redlineOverpass), by('DJ Kerb', breakneck.slipstream), by('Riot Signal', breakneck.threeStarAlley), by('Apex Drift', breakneck.fullLock)],
  },
  {
    id: 'lowtide', name: 'LOW TIDE', genre: 'Coastline Chill / Balearic', home: 'lowkey',
    tracks: [by('Pier 9', lowtide.marinaDusk), by('Low Key Trio', lowtide.saltSpray), by('Boardwalk', lowtide.pelicanDrift), by('Calm Harbour', lowtide.lighthouseBeam)],
  },
  {
    id: 'sideways808', name: 'SIDEWAYS 808', genre: 'Boom-Bap / Street Hip-Hop',
    tracks: [by('Vipers Click', sideways.neonMileWalk), by('Lil’ Concrete', sideways.boomboxCorner), by('808 Taxi', sideways.kerbCheck), by('Docks Syndicate', sideways.nightShiftFlow)],
  },
  {
    id: 'getaway', name: 'GETAWAY 104.3', genre: 'Funk / Chase Rock', home: 'northridge',
    tracks: [by('The Resprays', getaway.hotwireBoogie), by('Tarmac Brass', getaway.bumperToBumper), by('Doreen & The Chimes', getaway.payphoneBlues), by('The Loud Ones', getaway.noKerbNoCurbside)],
  },
  {
    id: 'dubwise', name: 'DUBWISE 88.8', genre: 'Roots Dub / Reggae', home: 'sterling',
    tracks: [by('King Pier', dubwise.rustwaterSkank), by('Tape Delay Sound', dubwise.echoDock), by('Rico Dub', dubwise.harbourFog), by('Channel Dub', dubwise.heavyBassline)],
  },
  {
    id: 'insertcoin', name: 'INSERT COIN', genre: 'Chiptune / Arcade Electro',
    tracks: [by('8-Bit Arcade', insertcoin.chaosRun1989), by('Bitshift', insertcoin.turboToken), by('Pixel Patrol', insertcoin.highScoreAlley), by('Laser Coin', insertcoin.continue987)],
  },
];

/** The two that came with the roads to Palmera and Northpass. */
export const REGIONAL_STATIONS: readonly CurbsideStation[] = [
  {
    id: 'calor', name: 'CALOR 101.7', genre: 'Latin House / Neon Coast', home: 'palmera',
    tracks: [by('Costa Voltaje', calor.palmaNeon), by('Orquesta Malecón', calor.avenidaDelMar), by('Room 14', calor.flamingoMotel), by('Luz del Faro', calor.medianoche)],
  },
  {
    id: 'highpass', name: 'HIGH PASS 90.3', genre: 'Mountain Folk / Ambient', home: 'northpass',
    tracks: [by('Treeline', highpass.larchRoad), by('Ada Fell', highpass.firstSnow), by('The Fire Lookouts', highpass.rangersWaltz), by('Kindling', highpass.campfireRadio)],
  },
];

/** The whole dial, in tuning order. */
export const ALL_STATIONS: readonly CurbsideStation[] = [...CURBSIDE_STATIONS, ...REGIONAL_STATIONS];
