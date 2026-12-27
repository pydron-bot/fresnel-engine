import { SNOW_SHARE } from '../../../src/index';
import { CURBSIDE_GRADE_TUNING, CURBSIDE_SKY_KEYS } from '../curbsideLook';
import planting from '../districtPlanting.json';
import { CURBSIDE_COUNTRY_TRAFFIC, VALLEY_SERVICES } from '../trafficProfile';
import type { CurbsidePlace } from './types';

/** A mill town in a mountain valley, with 24,000 trees round it. */
export const northridge: CurbsidePlace = {
  id: 'northridge',
  names: { short: 'Northridge', full: 'Northridge Valley' },
  meta: {
    name: 'NORTHRIDGE',
    tagline: 'Alpine mountain valley · ski lodge, quarry, wildlife & MAVIS’s 3 jobs',
    defaultHour: 13.5,
    hasWater: true,
    waterLevel: -1.4,
    hasSnow: true,
    hasShark: false,
    crossingTo: [
      { targetMap: 'city', label: 'Tunnel back to THE CITY', x: 240, z: 0 },
    ],
  },
  title: {
    order: 4,
    place: 'the valley',
    sub: 'To the mountains',
    icon: 'peak',
    observe: 'Watch the valley',
    detail: 'Sport drive, trees & debris',
  },
  story: { openingJob: null, sideModesAfter: null },
  look: {
    keys: CURBSIDE_SKY_KEYS,
    grade: CURBSIDE_GRADE_TUNING,
    sky: { show: 'aurora', ridges: 'alpine', clouds: 'Fair-weather cumulus' },
  },
  ground: { biome: 'forest', bends: true, relief: true, roadsOverlap: true, tracks: { kind: 'gravel' }, sea: { chop: 0.45, deep: 0x0b2938, shallow: 0x265d6e } },
  buildings: { blocks: false, pitched: 'all', awnings: true },
  streets: { traffic: CURBSIDE_COUNTRY_TRAFFIC, metresPerCar: 50, always: VALLEY_SERVICES },
  life: {
    wild: true,
    scenes: ['plough', 'hunters'],
    waterside: ['angler'],
    bombers: 0.4,
    barks: {
      hello: [
        { text: 'Hi! Is it always this quiet up here?', role: 'tourist' },
        { text: 'Grand {time} along the ridge, isn’t it?' },
      ],
      smalltalk: [
        { text: 'Heard the sawmill starting up before dawn. Better than a rooster.' },
        { text: 'Bear got in the bins again. Left the salad.' },
        { text: 'Snow on the tops already. Won’t be long.' },
        { text: 'Watch for deer on the valley bends at dusk.' },
        { text: 'Logging truck went by like it was late for its own funeral.' },
        { text: 'No signal past the covered bridge. That’s why I like it.' },
        { text: 'Lights over the ridge last night. Green ones. Beautiful.' },
        { text: 'Drive-in’s showing the same film as last month.' },
        { text: 'Somebody carved a bear with a chainsaw. It’s quite good, actually.' },
        { text: 'The mine’s been shut for years. So who’s that lamp?' },
        { text: 'My truck starts when it feels like it.' },
      ],
      rain: [
        { text: 'That’ll be snow on the pass.' },
      ],
    },
  },
  air: { sound: 'country', score: 'northridge', snowShare: SNOW_SHARE, mist: 'mountain', afar: 'hills' },
  afterHours: {
    label: 'Northridge',
    legend: 'Ridge',
    hour: 21.25,
    palette: { ink: '#121f40', glow: '#25365b', neon: '#8ddaff', gold: '#e1efff', dusk: '#9384ff' },
    art: `<path fill="var(--ink)" d="M0 194L52 107L74 124L138 34L173 99L190 82L260 194V245H0Z"/>
      <path fill="#fcfaff" d="M86 108L138 34L168 90L141 66L147 92L126 73L101 111L105 92ZM32 141L52 107L74 124L57 120L61 133L48 122ZM177 98L190 82L216 124L188 99L193 109Z"/>
      <path fill="var(--neon)" opacity=".55" d="M138 34L173 99L190 82L231 151L187 117L177 141L155 110L163 153Z"/>
      <defs><g id="ridge-fir"><path fill="#0a1531" d="M19 0L5 30H12L1 51H11L0 75H38L26 51H36L25 30H33Z"/>
      <path stroke="var(--neon)" stroke-width="2" d="M19 6L10 25H15M15 32L6 47H13M14 54L5 70"/></g></defs>
      <use href="#ridge-fir" x="207" y="109"/><use href="#ridge-fir" transform="translate(10 88) scale(1.25)"/><use href="#ridge-fir" x="37" y="131"/>
      <path fill="var(--neon)" d="M85 245C116 215 225 209 143 185S135 149 151 145Q85 157 149 174Q253 203 159 229L130 245Z"/>
      <path stroke="var(--gold)" stroke-width="3" d="M50 244C116 205 192 211 132 188S101 162 107 159"/>`,
    routes: [
      {
        name: 'Mill Shift',
        brief: 'Rush a drive belt to Mill Flats. Take the gravel turn and arrive at 18 km/h or less.',
        limit: 110,
        gold: 51,
        pay: 700,
        maxSpeed: 18,
        start: [105, 60],
        gates: [
          [210, 60],
          [335, 52],
          [470, 22],
          [620, -18],
          [765, -60],
          [720, -190],
        ],
      },
      {
        name: 'Route 9 Radar',
        brief: 'Calibrate the radar on Route 9. Pass three pink gates at 65 km/h or faster before the gorge.',
        limit: 115,
        gold: 48,
        pay: 1150,
        minSpeed: 65,
        start: [-105, 170],
        gates: [
          [0, 170],
          [0, 60],
          [0, -50],
          [-22, -200],
          [28, -355],
          [6, -505],
          [-18, -640],
        ],
      },
      {
        name: 'Elk Meadow Relay',
        brief: 'Haul radio valves over dirt tracks. Keep 65% of the seal and finish at 14 km/h or less.',
        limit: 200,
        gold: 99,
        pay: 2100,
        seal: 0.65,
        maxSpeed: 14,
        start: [105, 170],
        gates: [
          [0, 170],
          [22, 290],
          [-8, 405],
          [-18, 540],
          [-149.89, 487.7],
          [-244.59, 487.31],
          [-277.22, 581.57],
          [-285.37, 688.08],
          [-98.49, 695.97],
          [38, 672],
          [183.93, 721.6],
        ],
      },
    ],
  },
  districts: {
    kit: { arch: 'Ridge', plant: 'Heath', halfSpan: 8.74 },
    sites: [{ x: -20, z: 60, heading: Math.PI / 2, label: 'NORTHRIDGE', accent: '#ffc767', base: '#452b27' }],
    // Heather at the foot of the trading post's and the saloon's windows.
    beds: () => [-48, -37, -29, -22].flatMap((x) => [49.5, 70.7].flatMap((z) => [0, 1, 2].map((k) => ({ x: x + k, z, scale: 0.76 + 0.19 * k })))),
    planting: planting.northridge,
  },
  foliage: {
    season: 'summer',
    standIns: {
      fir: { mix: [['fir', 5], ['spruce', 1]], tall: [8.8, 11.4] },
      spruce: { mix: [['spruce', 1]], tall: [8, 10.2] },
      pine: { mix: [['pine', 1]], tall: [9, 11.4] },
      fir_young: { mix: [['firYoung', 1]], tall: [2.8, 4.4] },
      fir_stand: { mix: [['fir', 6], ['spruce', 2], ['firTall', 1]], tall: [8, 12.4] },
      pine_stand: { mix: [['pine', 5], ['fir', 1]], tall: [8.6, 11.6] },
      spruce_stand: { mix: [['spruce', 4], ['fir', 2]], tall: [7, 10.4] },
      aspen: { mix: [['aspen', 3], ['birch', 1]], tall: [6.4, 8.6] },
      cedar: { mix: [['cedar', 1]], tall: [9.4, 12.2] },
      fir_tall: { mix: [['firTall', 1]], tall: [12, 14.5] },
      // Main Street's own trees.
      tree_tall: { mix: [['aspen', 2], ['birch', 1]], tall: [4.6, 5.4] },
      snag: { mix: [['snag', 1]], tall: [6.4, 8.8] },
      fern: { mix: [['fern', 1]], tall: [0.45, 0.75] },
      salal: { mix: [['shrub', 1]], tall: [0.6, 1] },
      tall_grass: { mix: [['tallGrass', 1]], tall: [0.7, 1.05] },
      wildflowers: { mix: [['flowers', 1]], tall: [0.34, 0.5] },
      log_fallen: { mix: [['fallenLog', 1]], tall: [0.78, 0.86] },
      stump: { mix: [['stump', 1]], tall: [0.55, 0.75] },
      boulder_s: { mix: [['boulderRound', 2], ['boulderFlat', 1]], tall: [0.45, 0.65] },
      boulder_m: { mix: [['boulderTall', 1], ['boulderRound', 1]], tall: [1, 1.3] },
    },
    cover: [
      { where: { on: ['forest', 'woods'] }, density: 0.16, patches: 0.6, mix: [['fern', 4], ['grass', 5], ['groundcover', 2]] },
      { where: { on: ['meadow', 'lawn'] }, density: 0.42, patches: 0.5, mix: [['grass', 9], ['tallGrass', 2], ['flowers', 1]] },
    ],
  },
  board: { ground: '#2d4544', roof: 0xa6c9da },
  spawns: {
    safeHouse: { x: -48, z: 64, heading: 1.5708 },
    policeSteps: { x: -71, z: 70.5, heading: 3.1416 },
    hospitalSteps: { x: -3.21, z: 211.03, heading: 1.7303 },
  },
  forestProps: true,
};
