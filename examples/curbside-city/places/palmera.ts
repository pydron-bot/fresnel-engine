import type { AgxGradeTuning, SkyKey } from '../../../src/index';
import { CURBSIDE_GRADE_TUNING, CURBSIDE_SKY_KEYS, rgb } from '../curbsideLook';
import { PASTELS, TUB } from '../resort/deco';
import { PALMERA_EVENTS } from '../resort/events';
import { CAROUSEL, HULLS, STAGE, moorings } from '../resort/layout';
import { CURBSIDE_RESORT_TRAFFIC, TOWN_SERVICES } from '../trafficProfile';
import type { CurbsidePlace } from './types';

/** Hot paint and deep shade by day; at night the neon's own colours, not the street lamps'. */
export const PALMERA_GRADE: Readonly<AgxGradeTuning> = {
  ...CURBSIDE_GRADE_TUNING,
  contrast: CURBSIDE_GRADE_TUNING.contrast + 0.01, saturation: 1.17, darkSaturation: 1.3, pinkMids: 0.1, violetShadows: 0.9, roseHighlights: 0.35,
};
/** A white sun at noon, a violet hour with a coral edge, and nights lit from the street up. */
export const PALMERA_SKY_KEYS: readonly SkyKey[] = CURBSIDE_SKY_KEYS.map((k) => {
  // The bay is wide: the towers should show across it, most of all with the sun behind them.
  const low = k.band === 'sunset' || k.band === 'golden', far = { fogNear: k.fogNear * (low ? 2.8 : 1.7), fogFar: k.fogFar * (low ? 4.6 : 3.1) };
  if (k.band === 'night') return { ...k, ...far, light: k.light * 0.8, hemi: k.hemi * 0.78, lightColor: rgb(0x9db4ff), sky: rgb(0x3e4390), ground: rgb(0x3c2440), fog: rgb(0x171433), exposure: 0.96 };
  if (k.band === 'dusk' || (k.band === 'dawn' && !k.light)) return { ...k, ...far, hemi: k.hemi * 0.8, sky: rgb(0x6a5cb4), ground: rgb(0x4c3050), fog: rgb(0x513c80), exposure: 1.0 };
  if (k.band === 'dawn') return { ...k, ...far, sky: rgb(0xa7a4e2), ground: rgb(0x7a5a52), lightColor: rgb(0xffb489), fog: rgb(0xe8c4b8) };
  if (k.band === 'sunset') return { ...k, ...far, sky: rgb(0x7f78d6), ground: rgb(0x7a4c50), lightColor: rgb(0xff8a4c), light: 4.2, fog: rgb(0xc98a92) };
  if (k.band === 'golden') return { ...k, ...far, sky: rgb(0x86a0ee), ground: rgb(0x8a6650), lightColor: rgb(0xffb468), light: 5.4, fog: rgb(0xecba94) };
  return { ...k, ...far, sky: rgb(0x86bcf6), ground: rgb(0x9a8462), lightColor: rgb(0xfff2dc), light: k.light * 1.07, fog: rgb(0xa9d3ec) };
});

/** Ocean Parade: a mile of hotels that agree about nothing but the sea. */
export const palmera: CurbsidePlace = {
  id: 'palmera',
  names: { short: 'Palmera', full: 'Palmera' },
  meta: {
    name: 'PALMERA',
    tagline: 'Ocean Parade, the pier & the canals · DOLORES’s 3 jobs',
    defaultHour: 18.6,
    // The sea, the canals and the pools of light on them are the ground's (`coastGround.ts`): no second ocean over it.
    hasWater: false,
    waterLevel: -0.35,
    hasSnow: false,
    hasShark: false,
  },
  title: {
    order: 6,
    place: 'the Parade',
    sub: 'Down to the neon',
    subFrom: { sterling: 'Over the Skyway', lowkey: 'Over the Skyway' },
    icon: 'sun',
    observe: 'Watch the Parade',
    detail: 'Sport drive, trees & debris',
  },
  story: { openingJob: null, sideModesAfter: null },
  look: {
    keys: PALMERA_SKY_KEYS,
    grade: PALMERA_GRADE,
    // Low Key's lights lie east over the water; the west is all ocean.
    sky: { show: 'reef-dusk', clouds: 'Fair-weather cumulus', night: 0.35 },
    view: 1250,
    // Warm rain: it shuts the view down and glows with the town at night.
    air(fog, sky) {
      const night = sky.hour < 5.5 || sky.hour > 19.6 ? 1 : 0;
      fog.near *= 1 - 0.45 * sky.mist;
      fog.far *= 1 - 0.3 * sky.mist;
      fog.color.r *= 1 + 0.12 * night;
    },
  },
  ground: { biome: null, bends: true, shapeRoads: true, ownCauseways: true, tracks: { kind: 'sand', damp: 0.25 }, sea: { chop: 0.5, deep: 0x07415c, shallow: 0x1fb0ac, bottom: 0xe3d3a1, calmBase: 0.10, waveScale: 0.92 } },
  buildings: { kit: true, deck: 0.04, blocks: false, walls: PASTELS, pitched: 'none', awnings: false, ownSpray: true },
  streets: { traffic: CURBSIDE_RESORT_TRAFFIC, metresPerCar: 44, always: TOWN_SERVICES },
  life: {
    wild: false,
    beachwear: true,
    waterside: ['beach', 'angler', 'beach', 'beach'],
    events: PALMERA_EVENTS,
    barks: {
      hello: [
        { text: 'Hello! Are you famous? Never mind. Lovely {time}.', role: 'tourist' },
        { text: 'Mind the wet paint. It’s been wet since 1938.' },
      ],
      smalltalk: [
        { text: 'My room has a sea view if you lean. I leaned. I have a cast now.' },
        { text: 'Which hotel? The pink one. No, the other pink one.' },
        { text: 'They turn the neon on at seven. Nobody has ever found the switch.' },
        { text: 'The valet asked for my keys. I came by bus.' },
        { text: 'Dolores says no running in the lobby. Dolores isn’t even in the lobby.' },
        { text: 'I put on sun cream in the lift. The lift is very smooth now.' },
        { text: 'The Ferris wheel stopped with me at the top. Best twenty minutes of the week.' },
        { text: 'That yacht’s for sale. So’s the marina it’s in. Ask politely.' },
        { text: 'I won eleven dollars at the casino. It cost me forty.' },
        { text: 'You can swim in the canals. You can also not.' },
        { text: 'Five palms for every person here. I counted the palms.' },
        { text: 'The gulls work in pairs. One smiles at you.' },
      ],
      rain: [
        { text: 'Warm rain. It’s like being sneezed on by a cloud.' },
        { text: 'Best time to see the Parade. There are two of it.' },
      ],
    },
  },
  air: {
    sound: 'island', score: 'palmera', snowShare: 0, mist: 'sea', steam: false, afar: 'towers', pack: 'resort.pack',
    haunts: [
      { sound: 'organ', x: CAROUSEL.x, z: CAROUSEL.z, reach: 7, from: 10, to: 1.5 },
      { sound: 'band', x: STAGE.x, z: STAGE.z, reach: 5, from: 19, to: 1 },
      // Tables on the café street, the market, the casino's court, the pier, the sand.
      { sound: 'murmur', x: -134, z: 180, reach: 26, from: 8, to: 2 },
      { sound: 'murmur', x: -37, z: 240, reach: 38, from: 10, to: 23 },
      { sound: 'murmur', x: -62, z: 0, reach: 20, from: 17, to: 4 },
      { sound: 'murmur', x: -480, z: 60, reach: 34, from: 10, to: 1.5 },
      { sound: 'murmur', x: -236, z: -60, reach: 22, from: 9, to: 19, gain: 0.7 },
      { sound: 'murmur', x: -240, z: 160, reach: 24, from: 9, to: 1, gain: 0.8 },
    ],
  },
  afterHours: {
    label: 'Palmera',
    legend: 'Parade',
    hour: 21.2,
    palette: { ink: '#1c1033', glow: '#4b1d63', neon: '#ff4fa3', gold: '#ffe08a', dusk: '#ff7a59' },
    art: `<path fill="var(--glow)" d="M0 178H24V120H52V148H66V88H72V78H80V88H86V152H104V104H140V160H158V132H186V96H194V84H202V96H210V150H232V118H260V245H0Z"/>
      <path stroke="var(--neon)" stroke-width="3" fill="none" d="M24 128H52M66 96H86M66 106H86M66 116H86M104 112H140M104 122H140M186 104H210M186 114H210M232 126H260M0 186H260"/>
      <path fill="var(--gold)" d="M30 136H36V142H30ZM40 136H46V142H40ZM110 130H116V136H110ZM122 130H128V136H122ZM190 122H196V128H190ZM200 134H206V140H200ZM238 134H244V140H238Z"/>
      <path fill="var(--ink)" d="M0 206C70 196 170 196 260 206V245H0ZM36 214Q52 168 44 118L50 117Q58 168 46 214ZM47 120Q26 104 6 128Q12 104 36 106Q20 88 8 92Q28 78 46 106Q48 82 70 76Q60 92 54 108Q76 98 90 122Q70 110 56 116Q70 128 66 150Q56 128 47 120Z"/>
      <path stroke="var(--dusk)" stroke-width="3" fill="none" d="M84 222H176M112 232H150M190 216H236"/>`,
    routes: [
      {
        name: 'Last Launch', brief: 'Over four bridges to the marina before the boat goes. Stop on the quay at 14 km/h or less.',
        start: [16, 60], gates: [[222, 60], [222, -60], [16, -60], [16, -180], [222, -180]],
        limit: 140, gold: 68, pay: 1400, maxSpeed: 14,
      },
      {
        name: 'Ocean Drive', brief: 'The band is late for its own concert. All of the Parade, and the turn at the end, at 52 km/h or faster.',
        start: [-194.9, -420], gates: [[-186, -300], [-180, -180], [-180, -60], [-180, 60], [-180.5, 180], [-189.9, 300], [-88, 300]],
        limit: 115, gold: 53, pay: 1800, minSpeed: 52,
      },
      {
        name: 'Champagne, Unshaken', brief: 'Forty bottles for the villa on the hill. Keep 72% of the seal, and pull up at 12 km/h or less.',
        start: [-88, 180], gates: [[16, 180], [16, 300], [-46, 486]],
        limit: 170, gold: 82, pay: 2100, seal: 0.72, maxSpeed: 12,
      },
    ],
  },
  districts: {
    kit: { arch: 'Key', plant: 'Yucca', halfSpan: 9.74 },
    sites: [{ x: -78, z: -474, heading: 0.22, label: 'PALMERA', accent: '#ff7eb6', base: '#2b1b4a' }],
  },
  foliage: {
    season: 'summer',
    tone: [1.36, 0.98, 1.25],
    standIns: {
      palm: { mix: [['palm', 4], ['palmTall', 3], ['fanPalm', 2]], tall: [6.6, 9.4] },
    },
    // By the shop doors (`deco.ts` draws the tubs).
    tubs: { mix: [['palm', 3], ['fanPalm', 2], ['cypress', 2]], tall: [1.9, 2.7], raise: TUB - 0.1 },
    rows: [
      // Along the front, over everything. (Those down the Parade's median are the map's own.)
      { roads: ['boulevard'], every: 15, back: 2.1, share: 0.86, mix: [['palmTall', 3], ['fanPalm', 1]], tall: [8.5, 12] },
      { roads: ['street'], every: 19, back: 1.9, share: 0.6, mix: [['palmTall', 3], ['fanPalm', 2], ['palm', 1]], tall: [7, 10.5] },
    ],
    woods: [
      // The garden: a jungle that is watered every morning.
      {
        where: { surfaces: ['botanical'] }, every: 6.4, gaps: 0.42, clumps: 0.6, road: 3.4, wall: 3, mix: [['palmTall', 4], ['fanPalm', 5], ['palm', 4], ['flameTree', 2]], tall: [6, 13],
        under: { every: 2.5, gaps: 0.4, mix: [['tropical', 8], ['fern', 4], ['flowerShrub', 4], ['agave', 1]] },
      },
      {
        where: { surfaces: ['hill'] }, every: 11, gaps: 0.5, clumps: 0.75, road: 5.5, wall: 5, slope: 0.7, mix: [['fanPalm', 4], ['palm', 3], ['palmTall', 2], ['cypress', 3], ['pine', 1]], tall: [5, 10],
        under: { every: 5.4, gaps: 0.45, mix: [['shrub', 4], ['agave', 3], ['tropical', 3], ['flowerShrub', 3], ['boulderRound', 0.6]] },
      },
      { where: { on: ['land'] }, every: 13, gaps: 0.55, clumps: 0.5, road: 4.4, wall: 3, slope: 0.6, mix: [['palm', 4], ['fanPalm', 4], ['palmTall', 2], ['flameTree', 1]], tall: [5.4, 9.5], under: { every: 5, gaps: 0.55, mix: [['tropical', 5], ['flowerShrub', 3], ['shrub', 2], ['agave', 1]] } },
    ],
    gardens: [
      { lots: ['house'], every: 1.7, share: 0.7, mix: [['tropical', 5], ['flowerShrub', 4], ['shrub', 2], ['agave', 2]] },
      { lots: ['motel'], every: 2.2, share: 0.3, mix: [['tropical', 3], ['agave', 2], ['flowerShrub', 2]] },
    ],
    cover: [
      { where: { surfaces: ['botanical'] }, density: 0.6, patches: 0.3, mix: [['groundcover', 5], ['flowers', 4], ['fern', 4], ['grass', 3]] },
      { where: { on: ['land', 'park'] }, density: 0.34, patches: 0.5, mix: [['grass', 10], ['flowers', 1.4], ['groundcover', 2]] },
      { where: { on: ['sand'] }, density: 0.012, patches: 1, mix: [['tallGrass', 6], ['agave', 1]] },
    ],
    lush: 1.8,
  },
  board: { ground: '#12405c', roof: 0xf4a9a8 },
  spawns: {
    safeHouse: { x: -165.6, z: -30, heading: -1.5708 },
    policeSteps: { x: 0.4, z: -120, heading: 1.5708 },
    hospitalSteps: { x: -76.4, z: 118, heading: -1.5708 },
  },
  // Start on Ocean Parade itself rather than tucked under the motel portico (5.6 m from the wall, blocking chase cam).
  start: { x: -174, z: -30, heading: Math.PI, insteadOf: { x: -165.6, z: -30, heading: -1.5708 } },
  exportBay: { x: -160, z: -550 },
  // The rails along the hill roads, SOL GAS and the rocks.
  forestProps: true,
  waterside: (map) => ({ piers: [], solids: moorings(map).map((m) => ({ x: m.x, z: m.z, rot: m.rot, w: HULLS[m.model][0], d: HULLS[m.model][1] })) }),
  kit: () => import('../resort/index').then((m) => m.buildResortSteps),
};
