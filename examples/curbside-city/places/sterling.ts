import type { AgxGradeTuning, SkyKey } from '../../../src/index';
import { CURBSIDE_GRADE_TUNING, CURBSIDE_SKY_KEYS, rgb } from '../curbsideLook';
import planting from '../districtPlanting.json';
import { CURBSIDE_PORT_TRAFFIC, TOWN_SERVICES } from '../trafficProfile';
import type { CurbsidePlace } from './types';

// Port Sterling retains the common sun path, window schedule and lightning.
// Cool skylight over the water separates the cargo silhouettes from the warm work lights.
export const STERLING_GRADE: Readonly<AgxGradeTuning> = {
  ...CURBSIDE_GRADE_TUNING,
  saturation: 1.01, pinkMids: 0, violetShadows: 0.08, roseHighlights: 0.1,
};
export const STERLING_SKY_KEYS: readonly SkyKey[] = CURBSIDE_SKY_KEYS.map((k) => {
  if (k.band === 'night') return {
    ...k, lightColor: rgb(0xa3c8eb), sky: rgb(0x466686), ground: rgb(0x262c36),
    hemi: 1.03, fog: rgb(0x122c42), fogNear: 64, fogFar: 210, exposure: 1.12,
  };
  if (k.band === 'dusk' || (k.band === 'dawn' && !k.light)) return {
    ...k, sky: rgb(0x57799b), ground: rgb(0x353a46), hemi: 1.36,
    fog: rgb(0x345674), fogNear: 70, fogFar: 235, exposure: 1.04,
  };
  if (k.band === 'sunset' || k.band === 'dawn') return {
    ...k, sky: rgb(0x829fbb), ground: rgb(0x5b5050), lightColor: rgb(0xffac6c),
    fog: rgb(0xc69378), fogNear: 86, fogFar: 270, exposure: .67,
  };
  if (k.band === 'golden') return {
    ...k, sky: rgb(0x81adcb), lightColor: rgb(0xffc07e), light: 4.8,
    fog: rgb(0xe5ac80), fogNear: 120, fogFar: 340, exposure: .47,
  };
  return { ...k, sky: rgb(0x83accd), ground: rgb(0x756754) };
});

/** Two quays, two bridges and the last night shift. */
export const sterling: CurbsidePlace = {
  id: 'sterling',
  names: { short: 'Port Sterling', full: 'Port Sterling' },
  meta: {
    name: 'PORT STERLING',
    tagline: 'Twin spans · the container port & Nell’s 2 jobs',
    defaultHour: 17.9,
    hasWater: true,
    waterLevel: -0.35,
    hasSnow: false,
    hasShark: false,
  },
  title: {
    order: 3,
    place: 'the docks',
    sub: 'To the docks',
    icon: 'map',
    observe: 'Watch the port',
    detail: 'Sport drive, trees & debris',
  },
  story: { openingJob: null, sideModesAfter: null },
  look: {
    keys: STERLING_SKY_KEYS,
    grade: STERLING_GRADE,
    sky: { clouds: 'Layered stratus', skyline: { coast: (a) => Math.max(0, Math.cos(2 * a) * 0.85 + 0.36), chimneys: true } },
    // Cold air over the channel warms up where the sun drops behind the freight yards.
    air(fog, sky) {
      const amber = Math.max(0, 1 - Math.abs(sky.hour - 18.3) / 1.5);
      fog.color.r *= 0.72 + 0.38 * amber;
      fog.color.g *= 1.04;
      fog.color.b *= 1.16 - 0.27 * amber;
      fog.near *= 0.87 - 0.32 * sky.mist;
    },
  },
  ground: { biome: 'meadow', bends: true, shapeRoads: true, quay: true, marks: true, sea: { chop: 0.45, deep: 0x0b2938, shallow: 0x265d6e } },
  buildings: {
    blocks: false,
    walls: ['#b36349', '#dbc18d', '#678d89', '#8da6ba', '#a04d38', '#ddd2bd', '#7a8991', '#dba061', '#9fada6', '#e8e3d7', '#c9a776', '#567386'],
    masonry: true,
    pitched: 'old',
    awnings: true,
    fronts: 'port',
  },
  streets: { traffic: CURBSIDE_PORT_TRAFFIC, metresPerCar: 50, always: TOWN_SERVICES },
  life: {
    wild: false,
    waterside: ['angler'],
    docks: true,
    visitors: true,
    barks: {
      smalltalk: [
        { text: 'Third shift is still unloading that ship.' },
        { text: 'Ferry stopped running when they built the second bridge.' },
      ],
    },
  },
  air: { sound: 'city', score: 'sterling', snowShare: 0, mist: 'sea', afar: 'hills' },
  afterHours: {
    label: 'Port Sterling',
    legend: 'Port',
    hour: 18.55,
    palette: { ink: '#092239', glow: '#19434b', gold: '#ffe3ac', neon: '#ff9963', dusk: '#cc4439' },
    art: `<path fill="var(--ink)" d="M0 192H260V208H0ZM115 153H229L216 178H129ZM135 151V132H161V151ZM167 151V132H193V151Z"/>
      <path stroke="var(--ink)" stroke-width="8" fill="none" d="M30 193L62 60L97 193M14 99H204M47 133H81"/>
      <path stroke="var(--gold)" stroke-width="3" fill="none" d="M10 99L62 54L204 99M178 98V123M184 98V123"/>
      <path stroke="var(--neon)" stroke-width="4" d="M12 215H81M127 215H234M43 226H117M174 226H211M10 239H54M142 239H201"/>`,
    routes: [
      {
        name: 'Change of Watch', brief: 'Pick up the ferry crew. Cross West Span and stop at Old Ferry below 16 km/h.',
        start: [-300, -95], gates: [[-140, -95], [-140, 95], [-300, 95]],
        limit: 90, gold: 39, pay: 650, maxSpeed: 16,
      },
      {
        name: 'Last Container', brief: 'Make the sailing. Trip the two pink cameras at 52 km/h or faster.',
        start: [-300, -205], gates: [[-140, -205], [0, -205], [140, -205], [300, -205], [300, -95]],
        limit: 97, gold: 46, pay: 1100, minSpeed: 52,
      },
      {
        name: 'Glass Buoys', brief: 'Take both spans with 72% of the seal intact. Brake to 12 km/h at customs.',
        start: [300, 95], gates: [[140, 95], [140, -95], [0, -95], [-140, -95], [-140, 95], [-140, 205], [0, 205]],
        limit: 146, gold: 75, pay: 1800, seal: 0.72, maxSpeed: 12,
      },
    ],
  },
  districts: {
    kit: { arch: 'City', plant: 'Rushes', halfSpan: 8.74 },
    sites: [{ x: -202, z: -95, heading: Math.PI / 2, label: 'PORT STERLING', accent: '#ffbb52', base: '#113849' }],
    planting: planting.sterling,
  },
  foliage: {
    season: 'summer',
    standIns: {
      tree_round: { mix: [['oak', 2], ['birch', 1], ['maple', 1]], tall: [5.4, 7.2] },
    },
    rows: [
      // Wind-bent pines and birches behind the quays.
      { roads: ['street', 'lane', 'boulevard', 'causeway'], every: 17, back: 4.6, share: 0.42, mix: [['pine', 2], ['birch', 3], ['spruce', 1]], tall: [5.4, 8.6] },
    ],
    gardens: [
      { lots: ['house', 'motel'], every: 2.1, share: 0.45, mix: [['shrub', 4], ['flowerShrub', 1], ['fern', 1]] },
    ],
    woods: [
      { where: { on: ['land'] }, every: 15, gaps: 0.86, clumps: 1, road: 5, wall: 4, mix: [['birch', 2], ['pine', 1]], tall: [4.8, 8], under: { every: 6.5, gaps: 0.8, mix: [['sagebrush', 3], ['shrub', 2], ['boulderFlat', 2], ['boulderRound', 1]] } },
    ],
    cover: [
      { where: { on: ['land'] }, density: 0.24, patches: 0.85, mix: [['grass', 9], ['tallGrass', 2], ['flowers', 0.5]] },
    ],
  },
  board: { ground: '#173f52', roof: 0xd7c591 },
  spawns: {
    safeHouse: { x: -245, z: -98, heading: 1.5708 },
    policeSteps: { x: -202, z: -107, heading: 0 },
    hospitalSteps: { x: 201, z: 193, heading: 0 },
  },
  kit: () => import('../sterling').then((m) => ({ parent, map, collision, authored, rest }) => authored ? m.buildHarbor(parent, map.lots, collision, rest) : null),
};
