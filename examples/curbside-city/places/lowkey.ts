import { CURBSIDE_GRADE_TUNING, CURBSIDE_SKY_KEYS } from '../curbsideLook';
import planting from '../districtPlanting.json';
import { CURBSIDE_CITY_TRAFFIC, TOWN_SERVICES } from '../trafficProfile';
import type { CurbsidePlace } from './types';

/** The plants down the middle of the Strip, clear of its junctions. */
export const medianBeds = (centre: (x: number) => number) => () => {
  const beds: { x: number; z: number; scale: number }[] = [];
  for (const anchor of [-93, -70, -47, 31, 62]) {
    for (let j = -3; j <= 3; j++) {
      const x = anchor + j * 1.17;
      beds.push({ x, z: centre(x) + Math.sin(j * 2.61) * 0.36, scale: 0.69 + Math.cos(x * 2.31) * 0.25 });
    }
  }
  return beds;
};

/** A palm island at the end of the causeway. */
export const lowkey: CurbsidePlace = {
  id: 'lowkey',
  names: { short: 'Low Key', full: 'Low Key Island' },
  meta: {
    name: 'LOW KEY',
    tagline: 'Sunlit tropical island · marina, lighthouse, shark & RICO’s 3 jobs',
    defaultHour: 15.8,
    hasWater: true,
    waterLevel: -0.35,
    hasSnow: false,
    hasShark: true,
    crossingTo: [
      { targetMap: 'city', label: 'Causeway back to THE CITY', x: -240, z: 0 },
    ],
  },
  title: {
    order: 1,
    place: 'the island',
    sub: 'To the island',
    icon: 'sun',
    observe: 'Watch the island',
    detail: 'Sport drive, trees & debris',
  },
  story: { openingJob: null, sideModesAfter: null },
  look: {
    keys: CURBSIDE_SKY_KEYS,
    grade: CURBSIDE_GRADE_TUNING,
    // The mainland's towers stand to the north only: the rest is open sea.
    sky: { show: 'reef-dusk', clouds: 'Fair-weather cumulus', skyline: { coast: (a) => Math.max(0, Math.cos(a) * 2 - 1) } },
  },
  ground: { biome: 'meadow', bends: true, tracks: { kind: 'sand', damp: 0.25 }, sea: { chop: 0.95, deep: 0x053a54, shallow: 0x16a3a8, bottom: 0xdcc891, calmBase: 0.14, waveScale: 1.0 } },
  buildings: { blocks: false, pitched: 'none', awnings: false, beacons: false },
  streets: { traffic: CURBSIDE_CITY_TRAFFIC, metresPerCar: 50, always: TOWN_SERVICES },
  life: {
    wild: false,
    beachwear: true,
    waterside: ['beach', 'angler', 'beach'],
    barks: {
      hello: [
        { text: 'Hi! Which way’s the beach? Every way? Lovely.', role: 'tourist' },
      ],
      smalltalk: [
        { text: 'Tide’s out. So’s half the town.' },
        { text: 'Sand in the car, sand in the bed, sand in the toaster.' },
        { text: 'You can see the City from the causeway on a clear night. Close enough.' },
        { text: 'Gull had my chips. Whole bag. Didn’t even run.' },
        { text: 'Storm shutters are up. Or I forgot to take them down.' },
        { text: 'Lighthouse kept me awake. Can’t complain, it’s doing its job.' },
        { text: 'The shrimp hut’s sold out. It’s barely lunchtime.' },
        { text: 'Nobody’s in a hurry here. Except whoever drives like that.' },
        { text: 'I came for a weekend. That was six years ago.' },
        { text: 'Flame trees are out. Best time of year.' },
        { text: 'Bait shop’s got a queue. Must be biting.' },
      ],
      rain: [
        { text: 'Rain on the sea. Can’t tell where one stops.' },
      ],
    },
  },
  air: { sound: 'island', score: 'lowkey', snowShare: 0, mist: 'sea', steam: true, afar: 'beach' },
  afterHours: {
    label: 'Low Key',
    legend: 'Island',
    hour: 18.4,
    palette: { ink: '#04262e', glow: '#094046', neon: '#46e8c5', gold: '#ffdf86', dusk: '#139aaf' },
    art: `<g fill="var(--ink)">
      <path d="M2 196Q58 152 116 193L139 193L130 196Q95 201 79 215Q69 228 14 227ZM21 214Q47 150 39 84L46 82Q61 157 43 214Z"/>
      <path id="key-palm" d="M43 92Q24 80 2 112Q0 85 30 79Q10 68 1 73Q13 50 40 70Q28 46 14 44Q43 37 49 71Q63 38 92 59Q73 57 57 77Q91 59 113 94Q78 76 58 87Q82 97 70 127Q62 104 43 92Z"/>
      <use href="#key-palm" transform="translate(105 64) scale(-.52 .52)"/>
      <path d="M72 181Q73 142 80 106L85 108Q79 142 82 181ZM179 169L196 123L211 169ZM199 126L227 163H213Z"/>
      <path d="M174 171H232L222 180H182Z"/></g>
      <path stroke="var(--neon)" stroke-width="3" d="M6 209L49 199H103M97 217H175M110 229H164M136 204H234M183 194H222M19 233H75"/>
      <path stroke="var(--gold)" stroke-width="3" d="M121 187H163M108 196H158M102 208H139M139 237H152M175 185H195"/>`,
    routes: [
      {
        name: 'Palm Motel Shuttle',
        brief: 'Take the motel crew along Sunset Beach. Drop them on the Strip at 16 km/h or less.',
        limit: 90,
        gold: 43,
        pay: 600,
        maxSpeed: 16,
        start: [-389.89, 21.54],
        gates: [
          [-369.23, 85.71],
          [-254.41, 61.81],
          [-153.84, 43.44],
          [-34.17, 54.56],
          [-24.25, -13.48],
        ],
      },
      {
        name: 'Strip Sprint',
        brief: 'Catch the last launch at the marina. Cross four pink gates at 58 km/h or faster.',
        limit: 105,
        gold: 45,
        pay: 1000,
        minSpeed: 58,
        start: [-389.89, 21.54],
        gates: [
          [-268.67, -9.35],
          [-156.47, -24.81],
          [-24.25, -13.48],
          [94.62, 9.11],
          [199.92, 14.91],
          [236.04, 11.87],
          [343.71, -14.23],
          [316.79, -86.56],
        ],
      },
      {
        name: 'Glass Floats',
        brief: 'Carry glass floats around Lighthouse Point. Keep 70% of the seal and deliver at 12 km/h or less.',
        limit: 155,
        gold: 77,
        pay: 1750,
        seal: 0.7,
        maxSpeed: 12,
        start: [195.91, -57.84],
        gates: [
          [316.79, -86.56],
          [433.18, -46.13],
          [373.33, 50.13],
          [244.94, 88.17],
          [80.63, 82.65],
          [-34.17, 54.56],
          [-153.84, 43.44],
          [-254.41, 61.81],
          [-268.67, -9.35],
          [-283.38, -82.79],
        ],
      },
    ],
  },
  districts: {
    kit: { arch: 'Key', plant: 'Yucca', halfSpan: 12.74 },
    sites: [{ x: -6.44, z: -10.95, heading: 1.428, label: 'LOW KEY', accent: '#ff819f', base: '#0d4a5b' }],
    beds: medianBeds((x) => -13.48 + (x + 24.25) * (x < -24 ? 0.115 : x < 5 ? 0.144 : 0.178)),
    planting: planting.lowkey,
  },
  foliage: {
    season: 'summer',
    standIns: {
      palm: { mix: [['palm', 4], ['palmTall', 3], ['fanPalm', 2]], tall: [7.2, 9.6] },
      tree_round: { mix: [['oakBroad', 3], ['oak', 2], ['fanPalm', 1]], tall: [4.8, 6.4] },
      tree_tall: { mix: [['cypress', 2], ['pine', 1]], tall: [6, 8] },
      flame_tree: { mix: [['flameTree', 1]], tall: [4.8, 6] },
      shrub: { mix: [['shrub', 1], ['tropical', 1]], tall: [0.8, 1.2] },
      shrub_flower: { mix: [['flowerShrub', 1]], tall: [0.8, 1.1] },
      hedge: { mix: [['hedge', 1]], tall: [0.95, 1.05], run: [2.8, 0.85] },
    },
    gardens: [
      { lots: ['house', 'motel', 'trailer'], every: 1.9, share: 0.5, mix: [['tropical', 4], ['flowerShrub', 4], ['shrub', 2], ['agave', 2]] },
    ],
    cover: [
      { where: { on: ['land'] }, density: 0.3, patches: 0.55, mix: [['grass', 10], ['flowers', 1], ['groundcover', 1]] },
      // Sea oats where the sand meets the lawns.
      { where: { on: ['sand'] }, density: 0.05, patches: 1, mix: [['tallGrass', 5], ['agave', 1]] },
    ],
  },
  board: { ground: '#155366', roof: 0xf1a47c },
  spawns: {
    safeHouse: { x: -51.06, z: -10.26, heading: 1.4325 },
    policeSteps: { x: 41.78, z: -17.13, heading: -0.2069 },
    hospitalSteps: { x: 257.66, z: -5.74, heading: 0.1489 },
  },
  flameTrees: true,
  kit: () => import('../lowKeyBuilder').then((m) => ({ parent, map }) => {
    const built = m.buildLowKeyFidelity(map);
    parent.add(built.group);
    return built;
  }),
};
