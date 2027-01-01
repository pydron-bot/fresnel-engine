import type { AgxGradeTuning, SkyKey } from '../../../src/index';
import { CURBSIDE_GRADE_TUNING, CURBSIDE_SKY_KEYS, rgb } from '../curbsideLook';
import { CURBSIDE_COUNTRY_TRAFFIC, TOWN_SERVICES } from '../trafficProfile';
import { PARK_EVENTS } from '../events/park';
import { parkCanoes, parkPiers, parkScenes } from '../parkLayout';
import type { CurbsidePlace } from './types';

/** Clear mountain air: a mile of it, blue in the shade and amber where the sun gets in. */
export const NORTHPASS_GRADE: Readonly<AgxGradeTuning> = {
  ...CURBSIDE_GRADE_TUNING,
  contrast: CURBSIDE_GRADE_TUNING.contrast - 0.01, saturation: 1.12, darkSaturation: 1.1, pinkMids: 0.08, violetShadows: 0.55, roseHighlights: 0.3,
};
export const NORTHPASS_SKY_KEYS: readonly SkyKey[] = CURBSIDE_SKY_KEYS.map((k) => {
  // Fog in the shared keys ends at 340 m, a city's view. Here the far wall of the valley is a mile off.
  const far = { fogNear: k.fogNear * 2.2, fogFar: k.fogFar * 5.2 };
  if (k.band === 'night') return {
    ...k, ...far, lightColor: rgb(0xa9c4f2), light: k.light * 0.8, sky: rgb(0x34486c), ground: rgb(0x1a2029), fog: rgb(0x0a1426), exposure: k.exposure * 0.8,
  };
  if (k.band === 'dusk' || (k.band === 'dawn' && !k.light)) return { ...k, ...far, sky: rgb(0x54699c), ground: rgb(0x322f3e), fog: rgb(0x4a5478), fogFar: k.fogFar * 3 };
  if (k.band === 'dawn') return { ...k, ...far, fogNear: 30, fogFar: 640, sky: rgb(0x93a6d2), fog: rgb(0xd9b7a4), lightColor: rgb(0xffb27a) };
  if (k.band === 'sunset') return { ...k, ...far, fogNear: k.fogNear * 3.2, fogFar: k.fogFar * 7.5, sky: rgb(0x8a93c4), ground: rgb(0x66483a), lightColor: rgb(0xff9a55), fog: rgb(0xd99a78) };
  if (k.band === 'golden') return { ...k, ...far, fogNear: k.fogNear * 3.2, fogFar: k.fogFar * 7, sky: rgb(0x86a6dc), ground: rgb(0x7c5c3c), lightColor: rgb(0xffc27c), light: 4.7, fog: rgb(0xd8b898) };
  return { ...k, ...far, sky: rgb(0x86aeee), ground: rgb(0x77643f), fog: rgb(0xa6c3e2) };
});

/** A park in the mountains, the first week the aspens turn. */
export const northpass: CurbsidePlace = {
  id: 'northpass',
  names: { short: 'Northpass', full: 'Northpass National Park' },
  meta: {
    name: 'NORTHPASS',
    tagline: 'Mirror Lake, the falls & the lookout road · WINIFRED’s 3 jobs',
    defaultHour: 17.1,
    // The lake and rivers are the ground's (`mountainLand.ts`): no open sea. Boats sail the lake (`lakeOf`).
    hasWater: false,
    waterLevel: -0.35,
    hasSnow: false,
    hasShark: false,
  },
  title: {
    order: 5,
    place: 'the park',
    sub: 'Up into the park',
    icon: 'peak',
    observe: 'Watch the park',
    detail: 'Sport drive, trees & debris',
  },
  story: { openingJob: null, sideModesAfter: null },
  look: {
    keys: NORTHPASS_SKY_KEYS,
    grade: NORTHPASS_GRADE,
    sky: { show: 'meteors', dark: true, clouds: 'Fair-weather cumulus' },
    view: 2100,
    // At first light the valley fills with fog, and the ridges stand out of it.
    air(fog, sky) {
      fog.near *= 1 - 0.7 * sky.mist;
      fog.far *= 1 - 0.45 * sky.mist;
    },
  },
  ground: { biome: null, bends: true, shapeRoads: true, tracks: { kind: 'gravel' }, sea: { chop: 0.1, deep: 0x0b2f33, shallow: 0x2d5f5c } },
  buildings: {
    blocks: false,
    walls: ['#6d4a32', '#7d5a3c', '#5b4636', '#87694a', '#49604f', '#8a4b36', '#a88a62', '#5d6a63', '#6f5140', '#94714b', '#3f5247'],
    pitched: 'all',
    awnings: true,
    beacons: false,
  },
  streets: { traffic: CURBSIDE_COUNTRY_TRAFFIC, metresPerCar: 95, always: TOWN_SERVICES },
  life: {
    wild: true,
    waterside: ['angler'],
    posts: [
      { x: 137, z: 338.6, heading: Math.PI }, { x: -302.5, z: 325, heading: 2.6 }, { x: 547.4, z: -516.4, heading: 0.9 },
      { x: -623.6, z: -286, heading: 0.8 }, { x: 744, z: 38.6, heading: -0.4 }, { x: -331, z: -227.4, heading: 0.7 },
    ],
    bombers: 0.5,
    events: PARK_EVENTS,
    barks: {
      hello: [
        { text: 'Morning! Is this the trail, or a deer’s idea of one?', role: 'tourist' },
        { text: 'Lovely {time} for a walk. Mind the elk.' },
      ],
      smalltalk: [
        { text: 'Ranger says don’t feed the bear. The bear disagrees.' },
        { text: 'The aspens went gold on Tuesday. All of them. At once.' },
        { text: 'I came for one night. That was in June.' },
        { text: 'Winifred can see your picnic from up there. Offer her a sandwich.' },
        { text: 'Hot springs are free. The towel is nine dollars.' },
        { text: 'My map says road. My tyres say river.' },
        { text: 'Those trees were here before the pyramids. Better parking, too.' },
        { text: 'The mill closed in ’61. The night shift never heard.' },
        { text: 'Caught a trout this long. Then the light changed.' },
        { text: 'You can hear the falls from the lodge. You can hear the lodge from the falls.' },
        { text: 'Eleven bends to the lookout. I counted. I was in the back.' },
      ],
      rain: [
        { text: 'It isn’t rain. It’s the falls, commuting.' },
        { text: 'Rocks come down in this. I’d not park under anything taller than me.' },
      ],
    },
  },
  air: { sound: 'country', score: 'northpass', falls: { x: 452, z: -590, reach: 420 }, brooks: ['silver-fork', 'outlet'], leaves: [0xe0a526, 0xd9882a, 0xf0c244, 0xb8472a, 0xc99a3a, 0x96512a], snowShare: 0, mist: 'mountain', afar: 'hills' },
  afterHours: {
    label: 'Northpass',
    legend: 'Park',
    hour: 20.4,
    palette: { ink: '#1b2320', glow: '#3a3d2c', neon: '#ffb14a', gold: '#ffe7b8', dusk: '#d8653a' },
    art: `<path fill="var(--glow)" d="M0 172L40 118L66 138L112 62L146 116L170 92L214 150L236 132L260 164V245H0Z"/>
      <path fill="var(--gold)" d="M112 62L96 88L106 84L112 97L120 84L131 92Z"/>
      <path fill="var(--ink)" d="M0 196C60 176 176 182 260 190V245H0Z"/>
      <path stroke="var(--ink)" stroke-width="4" fill="none" d="M196 186L204 132H226L234 186M200 160H230M203 144L228 174M227 144L202 174"/>
      <path fill="var(--ink)" d="M194 132V112H236V132ZM188 113L215 97L242 113Z"/><path fill="var(--neon)" d="M200 117H212V127H200ZM218 117H230V127H218Z"/>
      <path stroke="var(--neon)" stroke-width="3" fill="none" d="M20 240C90 236 150 226 96 214S62 200 128 197S190 196 206 189"/>
      <path fill="var(--ink)" d="M34 206L24 176H30L20 154H28L38 126L48 154H56L46 176H52L42 206ZM70 208L63 188H67L61 172H66L74 152L82 172H87L81 188H85L78 208Z"/>`,
    routes: [
      {
        name: 'Night Watch', brief: 'Take batteries up to the lookout. All eleven bends, and 14 km/h or less at the top.',
        start: [92, 326], gates: [[226, 330], [440, 196], [742, 26]],
        limit: 205, gold: 108, pay: 1300, maxSpeed: 14,
      },
      {
        name: 'Mirror Mile', brief: 'Round the lake before the fog does. Pass every gate at 55 km/h or faster.',
        start: [-318, 316], gates: [[-300, 372], [-560, 392], [-792, 190], [-812, -92]],
        limit: 165, gold: 74, pay: 1500, minSpeed: 55,
      },
      {
        name: 'Glass for the Lodge', brief: 'Lamps from the birch wood to Main Street, over the arch. Keep 70% of the seal.',
        start: [-206, -430], gates: [[128, -436], [462, -372], [650, -300], [596, -110], [440, 196], [226, 330]],
        limit: 260, gold: 128, pay: 2300, seal: 0.7, maxSpeed: 12,
      },
    ],
  },
  districts: {
    kit: { arch: 'Ridge', plant: 'Heath', halfSpan: 8.74 },
    sites: [{ x: -14, z: 334.4, heading: Math.PI / 2, label: 'NORTHPASS', accent: '#ffc767', base: '#3b2a20' }],
  },
  foliage: {
    season: 'autumn',
    wild: true,
    tone: [1.32, 1.08, 1.2],
    standIns: {},
    woods: [
      // Trees that were old when the lake had ice on it all year, and the ferns that own the ground under them.
      {
        where: { surfaces: ['old-growth'] }, every: 15, gaps: 0.16, road: 4.6, wall: 7, mix: [['cedar', 5], ['firTall', 4]], tall: [27, 41],
        under: { every: 3.6, gaps: 0.32, mix: [['fern', 14], ['shrub', 3], ['fallenLog', 1], ['stump', 0.6], ['boulderRound', 1]] },
      },
      {
        where: { surfaces: ['birch-wood'] }, every: 5.4, gaps: 0.22, clumps: 0.7, road: 3.2, mix: [['birch', 7], ['aspen', 2]], tall: [8.5, 14],
        under: { every: 6, gaps: 0.62, mix: [['shrub', 4], ['fern', 5], ['fallenLog', 0.5], ['boulderFlat', 1]] },
      },
      // What the fire left, and what came up first.
      {
        where: { surfaces: ['burnt'] }, every: 7.4, gaps: 0.24, road: 3.4, mix: [['snag', 12], ['firYoung', 1.4]], tall: [4, 13],
        under: { every: 5, gaps: 0.5, mix: [['fallenLog', 2], ['stump', 2.4], ['shrub', 3], ['boulderFlat', 1.4], ['boulderTall', 0.6]] },
      },
      { where: { surfaces: ['larch-east'] }, every: 7, gaps: 0.32, clumps: 0.7, mix: [['larch', 6], ['aspen', 2], ['fir', 1]], tall: [10, 17], under: { every: 7, gaps: 0.6, mix: [['shrub', 4], ['fern', 3], ['boulderRound', 1]] } },
      { where: { surfaces: ['maple-shore'] }, every: 7.6, gaps: 0.34, clumps: 0.6, mix: [['maple', 6], ['oak', 1], ['birch', 2]], tall: [7.5, 12.5], under: { every: 6, gaps: 0.6, mix: [['shrub', 4], ['fern', 4]] } },
      { where: { surfaces: ['aspen-west'] }, every: 5.6, gaps: 0.26, clumps: 0.7, mix: [['aspen', 9], ['spruce', 1]], tall: [8, 13], under: { every: 7, gaps: 0.7, mix: [['shrub', 3], ['fern', 3]] } },
      // A handful in the open, with the light all round them.
      { where: { on: ['meadow'] }, every: 24, gaps: 0.72, clumps: 0.4, road: 4, wall: 5, mix: [['aspen', 3], ['maple', 3], ['birch', 2], ['spruce', 2], ['larch', 1]], tall: [7, 12.5], under: { every: 13, gaps: 0.5, mix: [['shrub', 4], ['boulderRound', 1], ['boulderFlat', 1]] } },
      // The forest: dark, with gold run through it like seams.
      {
        where: { on: ['forest'] }, every: 8.2, gaps: 0.36, clumps: 0.55, road: 3.6, wall: 4, slope: 0.92, below: 178,
        mix: [['fir', 7], ['spruce', 6], ['pine', 3], ['firTall', 1.5], ['larch', 2], ['aspen', 2], ['maple', 0.6], ['firYoung', 1]], tall: [10, 20],
        under: { every: 9.5, gaps: 0.5, mix: [['fern', 6], ['shrub', 5], ['fallenLog', 0.5], ['stump', 0.6], ['boulderRound', 1], ['boulderTall', 0.7]] },
      },
    ],
    lush: 2.6,
    cover: [
      { where: { surfaces: ['old-growth'] }, density: 0.34, patches: 0.3, mix: [['fern', 8], ['groundcover', 5]] },
      { where: { surfaces: ['birch-wood', 'maple-shore', 'larch-east', 'aspen-west'] }, density: 0.4, patches: 0.4, mix: [['grass', 9], ['fern', 3], ['flowers', 0.6], ['groundcover', 2]] },
      { where: { surfaces: ['burnt'] }, density: 0.34, patches: 0.7, mix: [['tallGrass', 5], ['grass', 4], ['flowers', 3]] },
      { where: { on: ['forest'] }, density: 0.28, patches: 0.5, mix: [['fern', 4], ['grass', 5], ['groundcover', 3]] },
      { where: { on: ['meadow', 'lawn'] }, density: 0.5, patches: 0.35, mix: [['grass', 10], ['tallGrass', 5], ['flowers', 1.2]] },
    ],
  },
  board: { ground: '#3c4a35', roof: 0x9a7a52 },
  spawns: {
    safeHouse: { x: 92, z: 436, heading: 1.5708 },
    policeSteps: { x: 128, z: 337.2, heading: 3.1416 },
    hospitalSteps: { x: 2, z: 341.5, heading: 3.1416 },
  },
  forestProps: true,
  weatheredLogs: true,
  waterside(map, graph) {
    const scenes = parkScenes(map, graph);
    return { piers: parkPiers(scenes), solids: parkCanoes(scenes) };
  },
  kit: () => import('../park').then((m) => ({ parent, map, tier, collision, lift, canopy, rest }) => m.buildParkSteps({ parent, map, tier, collision, lift, canopy, rest })),
};
