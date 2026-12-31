/**
 * Authentic 1:1 Curbside Citizens (~3,000 Persistent Roster), 34-Cue Overhead Speech Bubbles,
 * TownNews Gossip, Relationship Memory, 7-Choice Talk-To & Street Gangs with Reactive Boombox
 * (`examples/curbside-city/citizensAndGangs.ts` — Phase 4 `v4.8.0`).
 */
import * as THREE from 'three/webgpu';
import type { SidewalkCrowdSim, SidewalkPed } from '../../src/kits/urban/index';
import type { BodyKind, Outfit as CharacterOutfit } from '../../src/kits/characters/index';
import type { CurbsideDistrictKind as DistrictKind } from './crowdProfile';
import type { TownSave } from './story/curbsideSave';
import { pickCrowdBody, randomCrowdOutfit } from './characterProfile';

export type CitizenRole = 'local' | 'tourist';
export type CitizenTemper = 'friendly' | 'grumpy' | 'nervous' | 'laidback' | 'chatty';
export const CITIZEN_TEMPERS: readonly CitizenTemper[] = ['friendly', 'grumpy', 'nervous', 'laidback', 'chatty'];

export interface CitizenPlace {
  x: number;
  z: number;
  spot: string | null;
  district: string;
  /** What is there, when it is open to somebody: from the first shift to the end of the last (past 24: into the night). */
  sort?: PlaceSort;
  opens?: number;
  closes?: number;
}
export type PlaceSort = 'shop' | 'late' | 'office' | 'yard' | 'hotel' | 'civic';

export interface CitizenRecord {
  id: number;
  first: string;
  last: string;
  role: CitizenRole;
  home: number;
  job: number;
  title: string;
  shiftStart: number;
  shiftEnd: number;
  sleep: number;
  wake: number;
  outShare: number;
  temper: CitizenTemper;
  body: BodyKind;
  outfit: CharacterOutfit;
  uniformHex: number | null;
  district: string;
}

export const CITY_HOUSEHOLDS = 1240;
export const CITY_GUESTS = 350;

const FIRST_NAMES = [
  'Aaron', 'Abi', 'Adele', 'Ade', 'Aisha', 'Alfie', 'Amara', 'Amir', 'Anil', 'Annie', 'Archie', 'Arlo', 'Asha', 'Bea', 'Ben', 'Bernie',
  'Bev', 'Bilal', 'Bonnie', 'Brendan', 'Bridget', 'Callum', 'Carmen', 'Chloe', 'Ciaran', 'Colin', 'Connie', 'Craig', 'Dafydd', 'Dawn', 'Deb', 'Declan',
  'Dee', 'Del', 'Desmond', 'Dev', 'Dilys', 'Dot', 'Duncan', 'Eddie', 'Effie', 'Elsie', 'Emeka', 'Enid', 'Erin', 'Fatima', 'Fergus', 'Fern',
  'Fin', 'Fiona', 'Frank', 'Freya', 'Gareth', 'Gemma', 'Geoff', 'Gina', 'Grace', 'Hamid', 'Hannah', 'Harpreet', 'Harry', 'Hazel', 'Hugh', 'Ike',
  'Imogen', 'Isla', 'Ivy', 'Jack', 'Jas', 'Jen', 'Jim', 'Joan', 'Jude', 'Kamal', 'Karen', 'Kev', 'Kezia', 'Kofi', 'Leon', 'Lily',
  'Linh', 'Lorna', 'Lucy', 'Malcolm', 'Marge', 'Maya', 'Mehmet', 'Mick', 'Moira', 'Mo', 'Nadia', 'Naz', 'Ned', 'Niamh', 'Nigel', 'Nisha',
  'Ola', 'Olly', 'Omar', 'Pat', 'Patrice', 'Pauline', 'Pete', 'Phil', 'Precious', 'Priya', 'Raj', 'Reenie', 'Rhys', 'Rob', 'Ron', 'Ruth',
  'Sade', 'Sally', 'Sam', 'Sanjay', 'Seamus', 'Shona', 'Sid', 'Siobhan', 'Stan', 'Sue', 'Tariq', 'Terry', 'Tom', 'Tomasz', 'Tony', 'Trish',
  'Una', 'Val', 'Vik', 'Viv', 'Wanda', 'Wes', 'Winston', 'Yasmin', 'Yusuf', 'Zainab', 'Zara', 'Zoe',
];

const LAST_NAMES = [
  'Abbott', 'Achebe', 'Ahmed', 'Ashworth', 'Bailey', 'Banerjee', 'Barker', 'Begum', 'Bell', 'Booth', 'Bradley', 'Brennan', 'Briggs', 'Byrne', 'Campbell', 'Carter',
  'Chaudhry', 'Chen', 'Clarke', 'Collins', 'Cooper', 'Cox', 'Croft', 'Daly', 'Davies', 'Dawson', 'Doyle', 'Duffy', 'Dunn', 'Edwards', 'Ellis', 'Evans',
  'Farrell', 'Fenwick', 'Fisher', 'Fletcher', 'Flynn', 'Foster', 'Gallagher', 'Gill', 'Gordon', 'Grant', 'Griffiths', 'Hall', 'Harding', 'Hargreaves', 'Hassan', 'Hayes',
  'Hughes', 'Hussain', 'Iqbal', 'Jackson', 'James', 'Jenkins', 'Johal', 'Jones', 'Kaur', 'Kelly', 'Khan', 'Kowalski', 'Lam', 'Lawson', 'Lee', 'Lloyd',
  'Lowe', 'Lynch', 'MacLeod', 'Malik', 'Marsh', 'Mason', 'McCarthy', 'McKenzie', 'Mensah', 'Mills', 'Mitchell', 'Moore', 'Morgan', 'Morris', 'Murphy', 'Nguyen',
  'Nowak', 'Nwosu', 'Okafor', "O'Brien", 'Osei', 'Owen', 'Parker', 'Parry', 'Patel', 'Pearce', 'Perkins', 'Phillips', 'Price', 'Quinn', 'Rahman', 'Reid',
  'Riley', 'Roberts', 'Rossi', 'Russell', 'Ryan', 'Scott', 'Shah', 'Sharma', 'Shaw', 'Singh', 'Slater', 'Smith', 'Stewart', 'Sullivan', 'Taylor', 'Thomas',
  'Tran', 'Turner', 'Varga', 'Walsh', 'Ward', 'Watts', 'Webb', 'Whitaker', 'Wilson', 'Wong', 'Wright', 'Yilmaz', 'Young', 'Zielinski',
];

interface ShopTradeDef {
  word: string;
  noun: string;
  titles: readonly string[];
  shifts: ReadonlyArray<readonly [number, number]>;
  names: readonly string[];
}

const DAY_SHIFTS: ReadonlyArray<readonly [number, number]> = [[9, 17], [12, 20]];
const EARLY_SHIFTS: ReadonlyArray<readonly [number, number]> = [[6, 14], [10, 18]];
const FOOD_SHIFTS: ReadonlyArray<readonly [number, number]> = [[11, 19], [16, 24]];
const LATE_SHIFTS: ReadonlyArray<readonly [number, number]> = [[16, 26], [12, 20]];

/** All 39 Curbside shopfront awning trades (`game/citizens.ts`). */
export const SHOP_TRADES: readonly ShopTradeDef[] = [
  { word: 'CAFE', noun: 'Cafe', titles: ['Owner', 'Barista', 'Waiter'], shifts: EARLY_SHIFTS, names: ['the Copper Kettle', 'the Daily Grind', 'Bean There', 'the Teapot'] },
  { word: 'PIZZA', noun: 'Pizza', titles: ['Owner', 'Pizza chef', 'Delivery rider', 'Server'], shifts: FOOD_SHIFTS, names: ["Mama Rosa's", 'Slice of Life', 'Dough Bros', 'Pizza Palace'] },
  { word: 'BAR', noun: 'Bar', titles: ['Landlord', 'Bartender', 'Bouncer', 'Glass collector'], shifts: LATE_SHIFTS, names: ['the Rusty Nail', 'the Last Orders', 'the Crooked Spoke', 'the Fox and Fiddle', 'the Velvet Room', 'the Anchor'] },
  { word: 'PAWN', noun: 'Pawn', titles: ['Owner', 'Clerk'], shifts: [[10, 18]], names: ['Lucky Pawn', 'Cash for Anything', 'Second Chance Pawn'] },
  { word: 'DELI', noun: 'Deli', titles: ['Owner', 'Counter hand'], shifts: [[7, 15], [11, 19]], names: ['the Corner Deli', "Big Sal's Deli", 'Pickle & Rye'] },
  { word: 'BOOKS', noun: 'Books', titles: ['Owner', 'Bookseller'], shifts: DAY_SHIFTS, names: ['Dog-Eared Books', 'the Last Chapter', 'Spine & Page'] },
  { word: 'NAILS', noun: 'Nails', titles: ['Owner', 'Nail tech'], shifts: [[10, 18], [12, 20]], names: ['Polished', 'Nail Envy', 'Glamour Nails'] },
  { word: 'LIQUOR', noun: 'Off-Licence', titles: ['Owner', 'Clerk'], shifts: [[10, 18], [16, 24]], names: ['the Bottle Shop', "Thirsty's", 'Night Owl Wines'] },
  { word: 'DINER', noun: 'Diner', titles: ['Owner', 'Short-order cook', 'Waitress', 'Waiter'], shifts: [[6, 14], [14, 22]], names: ['the Greasy Spoon', "Dot's Diner", 'the Bluebird Diner'] },
  { word: 'TACOS', noun: 'Tacos', titles: ['Owner', 'Cook', 'Server'], shifts: FOOD_SHIFTS, names: ['Taco Loco', 'Tacos Tres', 'the Taco Shack'] },
  { word: 'NOODLES', noun: 'Noodles', titles: ['Owner', 'Chef', 'Server'], shifts: FOOD_SHIFTS, names: ['Golden Noodle', 'Noodle Bar 88', 'Slurp'] },
  { word: 'GYM', noun: 'Gym', titles: ['Owner', 'Personal trainer', 'Receptionist'], shifts: [[6, 14], [14, 22]], names: ['Iron Works Gym', 'Pump Street Gym', 'Flex'] },
  { word: 'BARBER', noun: 'Barbers', titles: ['Owner', 'Barber'], shifts: DAY_SHIFTS, names: ["Sharp's", 'the Clipper Room', 'Fade Away'] },
  { word: 'FLOWERS', noun: 'Flowers', titles: ['Owner', 'Florist'], shifts: [[7, 15]], names: ['Petal & Stem', 'the Bloom Room', "Rosy's"] },
  { word: 'BAKERY', noun: 'Bakery', titles: ['Baker', 'Counter hand'], shifts: [[4, 12], [8, 16]], names: ['the Daily Loaf', 'Crumbs', 'Rise & Shine Bakery'] },
  { word: 'LAUNDRY', noun: 'Laundrette', titles: ['Owner', 'Attendant'], shifts: [[7, 15], [13, 21]], names: ['Spin City', 'Suds', 'the Wash House'] },
  { word: 'VIDEO', noun: 'Video', titles: ['Owner', 'Clerk'], shifts: [[11, 21]], names: ['Rewind Video', 'VHS Heaven', 'Late Fees'] },
  { word: 'SUSHI', noun: 'Sushi', titles: ['Owner', 'Sushi chef', 'Server'], shifts: FOOD_SHIFTS, names: ['Sushi Wave', 'Maki Moto', 'Ocean Roll'] },
  { word: 'GROCERY', noun: 'Grocers', titles: ['Owner', 'Shelf stacker', 'Cashier'], shifts: [[7, 15], [14, 22]], names: ['the Corner Shop', 'Fresh & Fast', 'Open All Hours'] },
  { word: 'RECORDS', noun: 'Records', titles: ['Owner', 'Clerk'], shifts: [[11, 19]], names: ['Spin Cycle Records', 'B-Side', 'the Wax Museum'] },
  { word: 'TATTOO', noun: 'Tattoo', titles: ['Owner', 'Tattoo artist'], shifts: [[12, 22]], names: ['the Ink Well', 'Needle & Thread', 'Skin Deep'] },
  { word: 'DONUTS', noun: 'Donuts', titles: ['Owner', 'Baker', 'Counter hand'], shifts: [[5, 13], [10, 18]], names: ['Hole Lotta Donuts', 'Glazed', 'Sprinkles'] },
  { word: 'PHONES', noun: 'Phones', titles: ['Manager', 'Sales clerk', 'Repair tech'], shifts: DAY_SHIFTS, names: ['Phone Doctor', 'Cracked Screens', 'Mobile Zone'] },
  { word: 'CASH', noun: 'Cash', titles: ['Manager', 'Clerk'], shifts: DAY_SHIFTS, names: ['Quick Cash', 'Cash Point Plus', 'the Money Tree'] },
  { word: 'SHOES', noun: 'Shoes', titles: ['Manager', 'Sales assistant'], shifts: DAY_SHIFTS, names: ['Sole Mates', 'Heel & Toe', 'Kick Box'] },
  { word: 'PETS', noun: 'Pets', titles: ['Owner', 'Clerk', 'Groomer'], shifts: [[9, 17]], names: ['Paws & Claws', 'the Pet Corner', 'Fur Real'] },
  { word: 'TOOLS', noun: 'Hardware', titles: ['Owner', 'Clerk'], shifts: [[7, 15], [9, 17]], names: ['Hammer Time', 'Nuts & Bolts', 'the Tool Shed'] },
  { word: 'TIRES', noun: 'Tyres', titles: ['Owner', 'Fitter'], shifts: [[8, 17]], names: ['Tyre Kingdom', 'Rubber Duck Tyres', 'Fast Fit'] },
  { word: 'ARCADE', noun: 'Arcade', titles: ['Manager', 'Attendant'], shifts: [[12, 22], [16, 26]], names: ['Pixel Palace', 'Insert Coin', 'High Score'] },
  { word: 'COFFEE', noun: 'Coffee', titles: ['Owner', 'Barista'], shifts: EARLY_SHIFTS, names: ['Bean Machine', 'Roast', 'Flat White'] },
  { word: 'BURGERS', noun: 'Burgers', titles: ['Manager', 'Cook', 'Cashier'], shifts: FOOD_SHIFTS, names: ['Big Bun', 'Patty Wagon', 'the Burger Joint'] },
  { word: 'THRIFT', noun: 'Thrift', titles: ['Manager', 'Volunteer'], shifts: [[10, 17]], names: ['Second Hand Rose', 'Hand Me Down', "Thrifty's"] },
  { word: 'GALLERY', noun: 'Gallery', titles: ['Curator', 'Gallery assistant'], shifts: [[10, 18]], names: ['Blank Canvas', 'the Loft Gallery', 'Frame Work'] },
  { word: 'WINE', noun: 'Wine Bar', titles: ['Owner', 'Sommelier', 'Server'], shifts: [[16, 24], [12, 20]], names: ['the Cork & Cask', 'Uncorked', 'Vine & Dine'] },
  { word: 'BAGELS', noun: 'Bagels', titles: ['Owner', 'Baker', 'Counter hand'], shifts: [[5, 13], [9, 17]], names: ['Bagel Brothers', 'Hole in One', 'the Bagel Shop'] },
  { word: 'PHARMACY', noun: 'Chemist', titles: ['Pharmacist', 'Pharmacy assistant'], shifts: [[8, 18], [12, 20]], names: ['Kerbside Chemist', 'Remedy', 'the Pill Box'] },
  { word: 'DRY CLEAN', noun: 'Dry Cleaners', titles: ['Owner', 'Presser'], shifts: [[7, 15], [11, 19]], names: ['Press Here', 'Spotless', 'Starch & Co'] },
  { word: 'LOANS', noun: 'Loans', titles: ['Manager', 'Loan officer'], shifts: [[9, 17]], names: ['Payday Pals', 'Easy Money Loans', 'Fast Cash Loans'] },
  { word: 'PARTS', noun: 'Motor Parts', titles: ['Owner', 'Counter hand', 'Mechanic'], shifts: [[8, 17]], names: ['Spare Parts', "Rusty's Motor Parts", 'Bolt Bros'] },
];

const HOTEL_NAMES = ['the Grand Hotel', 'the Regency', 'the Belvedere', 'the Crown Hotel', 'Hotel Meridian', 'the Station Hotel', 'the Excelsior', 'the Albany'];
const OFFICE_NAMES = ['Meridian Insurance', 'Halberd & Finch', 'Glasswing Media', 'Northgate Capital', 'Apex Logistics', 'Pellucid Software', 'Barlow Shaw Legal', 'Quill Accountants', 'Crane Architects', 'Brightwater Bank'];
const YARD_NAMES = ['Rustwater Freight', 'Dockside Storage', 'Harbour Scrap', 'Pier 9 Haulage', 'Saltmarsh Timber', 'Ironside Fabrication', 'Tidewater Containers', 'Gantry Logistics'];
const IDLE_TITLES = ['Retired', 'Retired', 'Between jobs', 'Works from home', 'Student', 'Student', 'Stay-at-home parent'];

export const SCRUBS_HEX = 0x5fb8b0;
export const HI_VIS_HEX = 0xf08c2e;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function withinHours(hour: number, from: number, to: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  if (to <= 24) return h >= from && h < to;
  return h >= from || h < to - 24;
}

function weightedIndex(weights: readonly number[], rand: () => number): number {
  let r = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return i;
  }
  return weights.length - 1;
}

export interface MapLotInput {
  x: number;
  z: number;
  w?: number;
  d?: number;
  h?: number;
  style?: string;
  kind?: string;
}

/**
 * Deterministic ~3,000-Citizen Roster Builder (`buildCitizenRoster`), tying every person to a real
 * map building/lot home and workplace across all 39 shop trades, hotels, offices, yards & civic stations!
 */
export class CitizenRoster {
  readonly people: CitizenRecord[] = [];
  readonly places: CitizenPlace[] = [];
  readonly dischargeAt: Float64Array;
  day = 0;
  /** Bars, diners and takeaways, where evenings are spent. */
  private readonly late: number[] = [];

  constructor(
    seed: number,
    lots: readonly MapLotInput[],
    civicPlaces: {
      police?: { x: number; z: number };
      fire?: { x: number; z: number };
      hospital?: { x: number; z: number };
      sprays?: readonly { x: number; z: number }[];
    },
    districtAt: (x: number, z: number) => string,
    isTropical = false,
  ) {
    const rand = mulberry32((seed ^ 0x3c17e5) >>> 0);
    const addPlace = (x: number, z: number, spot: string | null): number => {
      this.places.push({ x, z, spot, district: districtAt(x, z) });
      return this.places.length - 1;
    };

    const usedNames = new Set<string>();
    const pickUniqueSpot = (pool: readonly string[], noun: string): string => {
      for (let k = 0; k < 5; k++) {
        const s = pool[Math.floor(rand() * pool.length)];
        if (!usedNames.has(s)) { usedNames.add(s); return s; }
      }
      const s = `${LAST_NAMES[Math.floor(rand() * LAST_NAMES.length)]}'s ${noun}`;
      usedNames.add(s);
      return s;
    };

    interface JobOpening {
      placeIdx: number;
      title: string;
      shiftStart: number;
      shiftEnd: number;
      uniformHex: number | null;
    }
    const jobOpenings: JobOpening[] = [];
    const pushJobs = (
      placeIdx: number,
      spotName: string,
      count: number,
      titles: readonly string[],
      shifts: ReadonlyArray<readonly [number, number]>,
      uniformHex: number | null = null,
      sort: PlaceSort = 'civic',
    ) => {
      const at = this.places[placeIdx];
      at.sort = sort;
      at.opens = Math.min(...shifts.map((s) => s[0]));
      at.closes = Math.max(...shifts.map((s) => s[1]));
      for (let i = 0; i < count; i++) {
        const t = i === 0 ? titles[0] : titles[1 + Math.floor(rand() * Math.max(1, titles.length - 1))] ?? titles[0];
        const sh = shifts[i % shifts.length];
        jobOpenings.push({
          placeIdx,
          title: `${t} at ${spotName}`,
          shiftStart: sh[0],
          shiftEnd: sh[1],
          uniformHex,
        });
      }
    };

    // Civic stations
    if (civicPlaces.police) {
      const pi = addPlace(civicPlaces.police.x, civicPlaces.police.z, 'the police station');
      pushJobs(pi, 'the police station', 12, ['Chief', 'Sergeant', 'Officer', 'Dispatcher'], [[7, 19], [19, 31]]);
    }
    if (civicPlaces.fire) {
      const fi = addPlace(civicPlaces.fire.x, civicPlaces.fire.z, 'the fire station');
      pushJobs(fi, 'the fire station', 10, ['Captain', 'Firefighter', 'Engineer'], [[7, 31]]);
    }
    if (civicPlaces.hospital) {
      const hi = addPlace(civicPlaces.hospital.x, civicPlaces.hospital.z, 'the hospital');
      pushJobs(hi, 'the hospital', 18, ['Chief of medicine', 'Doctor', 'Nurse', 'Paramedic', 'Porter'], [[7, 19], [19, 31]], SCRUBS_HEX);
    }
    for (const sp of civicPlaces.sprays ?? []) {
      const si = addPlace(sp.x, sp.z, "Pay 'n' Spray");
      pushJobs(si, "Pay 'n' Spray", 3, ['Manager', 'Painter'], [[8, 18]]);
    }

    // Classify lots into homes, hotels, shops, offices, and industrial yards
    const safeLots: readonly MapLotInput[] = lots.length > 0 ? lots : [{ x: 0, z: 0, w: 18, d: 18, h: 12, style: 'oldtown' }];
    const homeLotIndices: number[] = [];
    const homeWeights: number[] = [];
    const hotelPlaces: number[] = [];

    for (let li = 0; li < safeLots.length; li++) {
      const l = safeLots[li];
      const style = (l.style ?? l.kind ?? 'oldtown').toLowerCase();
      const floors = Math.max(1, Math.round((l.h ?? 8) / 3.2));
      const area = (l.w ?? 14) * (l.d ?? 14);

      if (style.includes('downtown') && floors >= 5 && rand() < 0.22) {
        const spot = pickUniqueSpot(OFFICE_NAMES, 'Associates');
        const pi = addPlace(l.x, l.z, spot);
        pushJobs(pi, spot, 6 + Math.floor(rand() * 7), ['Director', 'Manager', 'Analyst', 'Receptionist', 'Accountant', 'IT support'], [[8, 17], [9, 18]], null, 'office');
      } else if (style.includes('industrial') && rand() < 0.35) {
        const spot = pickUniqueSpot(YARD_NAMES, 'Haulage');
        const pi = addPlace(l.x, l.z, spot);
        pushJobs(pi, spot, 4 + Math.floor(rand() * 5), ['Foreman', 'Docker', 'Forklift driver', 'Warehouse hand', 'Crane operator'], [[6, 14], [14, 22], [22, 30]], HI_VIS_HEX, 'yard');
      } else if ((style.includes('arts') || style.includes('downtown') || style.includes('motel')) && hotelPlaces.length < 12 && rand() < 0.08) {
        const spot = pickUniqueSpot(HOTEL_NAMES, 'Hotel');
        const pi = addPlace(l.x, l.z, spot);
        hotelPlaces.push(pi);
        pushJobs(pi, spot, 4 + Math.floor(rand() * 4), ['Manager', 'Receptionist', 'Housekeeper', 'Porter', 'Night porter'], [[7, 15], [15, 23], [23, 31]], null, 'hotel');
      } else if (rand() < 0.42) {
        const trade = SHOP_TRADES[Math.floor(rand() * SHOP_TRADES.length)];
        const spot = pickUniqueSpot(trade.names, trade.noun);
        const pi = addPlace(l.x, l.z, spot);
        pushJobs(pi, spot, 2 + Math.floor(rand() * 3), trade.titles, trade.shifts, null, trade.shifts.some((h) => h[1] >= 22) ? 'late' : 'shop');
        if (this.places[pi].sort === 'late') this.late.push(pi);
      }

      const liveShare = style.includes('residential') || style.includes('house') || style.includes('trailer')
        ? 1.0
        : style.includes('oldtown')
          ? 0.72
          : style.includes('arts')
            ? 0.60
            : style.includes('downtown')
              ? 0.25
              : 0.08;
      homeLotIndices.push(li);
      homeWeights.push(Math.max(1, area * floors * liveShare));
    }

    if (hotelPlaces.length === 0) {
      const l0 = safeLots[0];
      hotelPlaces.push(addPlace(l0.x, l0.z, 'the Grand Hotel'));
    }

    // Shuffle job openings
    for (let i = jobOpenings.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = jobOpenings[i];
      jobOpenings[i] = jobOpenings[j];
      jobOpenings[j] = tmp;
    }
    let jobCursor = 0;

    // 1. Build ~1,240 local households (~2,650 locals)
    const flatSizes = [0.36, 0.34, 0.15, 0.11, 0.04];
    for (let hh = 0; hh < CITY_HOUSEHOLDS; hh++) {
      const pickLot = safeLots[homeLotIndices[weightedIndex(homeWeights, rand)]];
      const homePlace = addPlace(pickLot.x, pickLot.z, null);
      const surname = LAST_NAMES[Math.floor(rand() * LAST_NAMES.length)];
      const members = 1 + weightedIndex(flatSizes, rand);
      for (let m = 0; m < members; m++) {
        const first = FIRST_NAMES[Math.floor(rand() * FIRST_NAMES.length)];
        const works = rand() < 0.62 && jobCursor < jobOpenings.length;
        const job = works ? jobOpenings[jobCursor++] : null;
        const temper = CITIZEN_TEMPERS[Math.floor(rand() * CITIZEN_TEMPERS.length)];
        const body = pickCrowdBody(rand);
        const outfit = randomCrowdOutfit(body, rand, isTropical);
        const wake = 6 + Math.floor(rand() * 4);
        const sleep = 22 + Math.floor(rand() * 4);
        this.people.push({
          id: this.people.length,
          first,
          last: surname,
          role: 'local',
          home: homePlace,
          job: job ? job.placeIdx : -1,
          title: job ? job.title : IDLE_TITLES[Math.floor(rand() * IDLE_TITLES.length)],
          shiftStart: job ? job.shiftStart : 0,
          shiftEnd: job ? job.shiftEnd : 0,
          sleep,
          wake,
          outShare: 0.35 + rand() * 0.45,
          temper,
          body,
          outfit,
          uniformHex: job ? job.uniformHex : null,
          district: this.places[homePlace].district,
        });
      }
    }

    // 2. Build ~350 hotel guests / tourists (~3,000 total roster!)
    let guestsAdded = 0;
    const roomWeights = [0.3, 0.6, 0.1];
    while (guestsAdded < CITY_GUESTS) {
      const hotelPlace = hotelPlaces[Math.floor(rand() * hotelPlaces.length)];
      const surname = LAST_NAMES[Math.floor(rand() * LAST_NAMES.length)];
      const party = 1 + weightedIndex(roomWeights, rand);
      for (let m = 0; m < party && guestsAdded < CITY_GUESTS; m++) {
        guestsAdded++;
        const first = FIRST_NAMES[Math.floor(rand() * FIRST_NAMES.length)];
        const temper = CITIZEN_TEMPERS[Math.floor(rand() * CITIZEN_TEMPERS.length)];
        const body = pickCrowdBody(rand);
        const outfit = randomCrowdOutfit(body, rand, true); // Tourists wear louder/floral holiday shirts!
        this.people.push({
          id: this.people.length,
          first,
          last: surname,
          role: 'tourist',
          home: hotelPlace,
          job: -1,
          title: `Staying at ${this.places[hotelPlace].spot ?? 'the hotel'}`,
          shiftStart: 0,
          shiftEnd: 0,
          sleep: 23 + Math.floor(rand() * 3),
          wake: 8 + Math.floor(rand() * 3),
          outShare: 0.65 + rand() * 0.3,
          temper,
          body,
          outfit,
          uniformHex: null,
          district: this.places[hotelPlace].district,
        });
      }
    }

    this.dischargeAt = new Float64Array(this.people.length);
  }

  /** Monday is 0. A new game begins on a Tuesday. */
  get weekday(): number {
    return (this.day + 1) % 7;
  }

  get weekend(): boolean {
    return this.weekday > 4;
  }

  /** Offices and yards are shut at the weekend; shops, hotels and the services aren't. */
  private worksToday(c: CitizenRecord): boolean {
    const sort = c.job >= 0 ? this.places[c.job].sort : undefined;
    return c.job >= 0 && !(this.weekend && (sort === 'office' || sort === 'yard'));
  }

  isOnShift(c: CitizenRecord, hour: number): boolean {
    return this.worksToday(c) && withinHours(hour, c.shiftStart, c.shiftEnd);
  }

  /**
   * Where somebody's day has them: at work from an hour before their shift to an hour after it (their way there, their
   * lunch, their way back), out somewhere open late in the evening if they are the sort, and near home otherwise.
   */
  whereabouts(c: CitizenRecord, hour: number): CitizenPlace {
    const h = ((hour % 24) + 24) % 24;
    if (this.worksToday(c) && withinHours(h, Math.max(0, c.shiftStart - 1), c.shiftEnd + 1)) return this.places[c.job];
    const out = c.outShare + (this.weekday === 4 || this.weekday === 5 ? 0.15 : 0);
    if (this.late.length > 0 && out > 0.62 && withinHours(h, 19, c.sleep)) return this.places[this.late[(c.id * 7 + this.day) % this.late.length]];
    return this.places[c.home];
  }

  outfitAt(c: CitizenRecord, hour: number): CharacterOutfit {
    if (c.uniformHex !== null && this.isOnShift(c, hour)) {
      const look = c.outfit.look ?? { hair: 0, hat: 0, back: 0, pattern: 0 };
      return { ...c.outfit, shirt: c.uniformHex, look: { ...look, pattern: c.uniformHex === HI_VIS_HEX ? 4 : 0 } };
    }
    return c.outfit;
  }

  /** Pick an available citizen near `(x, z)` who is awake at `hour` and not currently on the street. */
  pickCitizenNear(x: number, z: number, hour: number, activeIds: ReadonlySet<number>, rand: () => number): CitizenRecord {
    let best = this.people[Math.floor(rand() * this.people.length)];
    let bestScore = Infinity;
    for (let k = 0; k < 24; k++) {
      const idx = Math.floor(rand() * this.people.length);
      if (activeIds.has(idx)) continue;
      const c = this.people[idx];
      if (this.dischargeAt[idx] > this.day * 24 + hour) continue;
      const awake = withinHours(hour, c.wake, c.sleep);
      const anchor = this.whereabouts(c, hour);
      const d2 = (anchor.x - x) ** 2 + (anchor.z - z) ** 2;
      const score = d2 + (awake ? 0 : 250000);
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }
}

// ============================================================================
// Persistent Citizen Relationship Memory (`IslanderMemory` parity)
// ============================================================================
export const F_TALKED = 1;
export const F_TIPPED = 2;
export const F_ROBBED = 4;
export const F_THREATENED = 8;
export const F_HURT = 16;
export const F_HOSPITAL = 32;
export const F_WITNESS = 64;
export const F_HEARD = 128;

export const MEMORY_DELTA = {
  talk: 5,
  talkAgain: 2,
  tip: 15,
  robbed: -45,
  threatened: -30,
  hurt: -35,
  hospital: -25,
  witness: -6,
  closeCall: -12,
  shotAt: -40,
  punched: -20,
} as const;

export type CitizenMood = 'hostile' | 'cold' | 'neutral' | 'warm' | 'fan';

export function moodOfAttitude(a: number): CitizenMood {
  return a <= -50 ? 'hostile' : a <= -15 ? 'cold' : a >= 50 ? 'fan' : a >= 15 ? 'warm' : 'neutral';
}

export class CitizenMemory {
  readonly attitude: Float32Array;
  readonly flags: Uint8Array;
  private readonly changedAt: Float64Array;
  private readonly circle: number[][];

  constructor(readonly roster: CitizenRoster) {
    const n = roster.people.length;
    this.attitude = new Float32Array(n);
    this.flags = new Uint8Array(n);
    this.changedAt = new Float64Array(n);
    this.circle = Array.from({ length: n }, () => []);

    // Build social circle O(N) via home & workplace buckets!
    const byHome = new Map<number, number[]>();
    const byJob = new Map<number, number[]>();
    for (const p of roster.people) {
      let hl = byHome.get(p.home);
      if (!hl) { hl = []; byHome.set(p.home, hl); }
      hl.push(p.id);
      if (p.job >= 0) {
        let jl = byJob.get(p.job);
        if (!jl) { jl = []; byJob.set(p.job, jl); }
        jl.push(p.id);
      }
    }
    for (const p of roster.people) {
      const set = new Set<number>();
      for (const hid of byHome.get(p.home) ?? []) {
        if (hid !== p.id && roster.people[hid].last === p.last) set.add(hid);
      }
      if (p.job >= 0) {
        for (const jid of byJob.get(p.job) ?? []) {
          if (jid !== p.id) set.add(jid);
        }
      }
      this.circle[p.id] = [...set];
    }
  }

  private nowHours(hour: number): number {
    return this.roster.day * 24 + hour;
  }

  attitudeOf(id: number, hour: number): number {
    if (id < 0 || id >= this.attitude.length) return 0;
    const a = this.attitude[id];
    if (a === 0) return 0;
    const ease = Math.max(0, ((this.nowHours(hour) - this.changedAt[id]) / 24) * 10);
    return a > 0 ? Math.max(0, a - ease) : Math.min(0, a + ease);
  }

  moodOf(id: number, hour: number): CitizenMood {
    return moodOfAttitude(this.attitudeOf(id, hour));
  }

  hasFlag(id: number, flag: number): boolean {
    return id >= 0 && id < this.flags.length && (this.flags[id] & flag) !== 0;
  }

  /** What a save keeps: everybody who feels something about the player still, and until when anybody is in hospital. */
  save(hour: number): TownSave {
    const people: TownSave['people'] = {};
    for (let id = 0; id < this.attitude.length; id++) {
      const a = this.attitudeOf(id, hour), out = this.roster.dischargeAt[id];
      if (a === 0 && out <= this.nowHours(hour)) continue;
      people[id] = [Math.round(this.attitude[id] * 10) / 10, this.flags[id], Math.round(this.changedAt[id] * 100) / 100, Math.round(out * 100) / 100];
    }
    return { sig: this.signature, day: this.roster.day, people };
  }

  /** Take up where a save left off, if it is of these same people. */
  restore(town: TownSave | undefined): void {
    if (!town || town.sig !== this.signature) return;
    this.roster.day = Math.max(this.roster.day, town.day);
    for (const [k, [attitude, flags, changedAt, out]] of Object.entries(town.people)) {
      const id = Number(k);
      if (id >= this.attitude.length) continue;
      this.attitude[id] = attitude;
      this.flags[id] = flags;
      this.changedAt[id] = changedAt;
      this.roster.dischargeAt[id] = out;
    }
  }

  /** Whose town this is: another map, or one with its people changed, has another. */
  private get signature(): string {
    let h = this.roster.people.length;
    for (const p of this.roster.people) h = (Math.imul(h, 31) + p.home * 7 + p.job) >>> 0;
    return `${this.roster.people.length}-${h.toString(36)}`;
  }

  note(id: number, delta: number, flag: number, hour: number, spread = false): void {
    if (id < 0 || id >= this.attitude.length) return;
    this.shift(id, delta, flag, hour);
    if (spread) {
      for (const cid of this.circle[id]) {
        this.shift(cid, delta * 0.35, F_HEARD, hour);
      }
    }
  }

  private shift(id: number, delta: number, flag: number, hour: number): void {
    const cur = this.attitudeOf(id, hour);
    this.attitude[id] = Math.max(-100, Math.min(100, cur + delta));
    this.changedAt[id] = this.nowHours(hour);
    this.flags[id] |= flag;
  }
}

// ============================================================================
// LineMemory, TownNews & 34-Cue Overhead Speech Bubble Barks
// ============================================================================
export class LineMemory {
  private readonly seen = new Map<string, number>();
  private tick = 0;

  heard(group: number, lineIdx: number): void {
    this.tick++;
    this.seen.set(`${group}:${lineIdx}`, this.tick);
  }

  freshness(group: number, lineIdx: number, poolSize: number): number {
    const at = this.seen.get(`${group}:${lineIdx}`);
    if (at === undefined) return 1.0;
    const ago = this.tick - at;
    const span = Math.max(2, poolSize);
    return ago >= span ? 1.0 : Math.max(0.08, ago / span);
  }
}

export type NewsKind = 'blast' | 'shooting' | 'carjack' | 'mugging' | 'shark' | 'busted' | 'chase' | 'stunt' | 'splash' | 'pickpocket' | 'hitAndRun' | 'event';

export interface NewsItem {
  kind: NewsKind;
  area: string;
  at: number;
  told: number;
  /** Its own words, for what the templates don't cover. */
  lines?: readonly string[];
}

const NEWS_TEMPLATES: Readonly<Record<Exclude<NewsKind, 'event'>, readonly string[]>> = {
  blast: [
    'Did you hear that bang {when}? Something blew up by {area}.',
    'A car went up like a firework by {area} {when}.',
    'Big bang by {area} {when}. Set off every car alarm on the street.',
  ],
  shooting: [
    'Shots fired by {area} {when}. Sounded like popcorn.',
    'Gunfire by {area} {when}. I’m walking the long way round.',
    'Someone emptied a whole clip by {area} {when}, they say.',
  ],
  carjack: [
    'Somebody got yanked right out of their car by {area} {when}.',
    'A carjacking by {area} {when}. Lock your doors!',
    'Someone stole a car right at the lights by {area} {when}.',
  ],
  mugging: [
    'Someone got shaken down for cash by {area} {when}.',
    'A mugging by {area} {when}. Keep your wallet in your front pocket.',
  ],
  shark: [
    'A shark went for someone by {area} {when}! Staying on dry land.',
    'Shark fin spotted offshore by {area} {when}.',
  ],
  busted: [
    'The cops nabbed somebody by {area} {when}. Three cruisers, lights going.',
    'Police made an arrest by {area} {when}.',
  ],
  chase: [
    'Sirens screaming through {area} {when} — full police pursuit!',
    'High-speed police chase tore right through {area} {when}.',
  ],
  stunt: [
    'Did you see that car fly over {area} {when}? Clear off a ramp!',
    'Some maniac launched a car airborne by {area} {when}!',
  ],
  splash: [
    'Someone drove a car straight into the water by {area} {when}!',
  ],
  pickpocket: [
    'Watch your pockets by {area} — thief working the crowd {when}.',
  ],
  hitAndRun: [
    'A driver bowled someone over by {area} {when} and didn’t even brake.',
    'Hit-and-run by {area} {when}. Ambulance had to come out.',
  ],
};

/** An area's name as people say it: "the Docks", not "THE DOCKS". */
export function areaTitle(raw: string): string {
  const words = raw.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'town';
  return words.map((w, i) => (i === 0 && w === 'the' ? w : w[0].toUpperCase() + w.slice(1))).join(' ');
}

export class TownNews {
  readonly items: NewsItem[] = [];
  time = 0;

  constructor(private readonly areaAt: (x: number, z: number) => string) {}

  step(dt: number): void {
    this.time += dt;
  }

  /** Something out of the ordinary, with what people say about it ({area} and {when} are filled in). */
  report(lines: readonly string[], x: number, z: number): void {
    if (this.items.length >= 8) this.items.shift();
    this.items.push({ kind: 'event', area: areaTitle(this.areaAt(x, z)), at: this.time, told: 0, lines });
  }

  note(kind: Exclude<NewsKind, 'event'>, x: number, z: number): void {
    const area = areaTitle(this.areaAt(x, z));
    for (const it of this.items) {
      if (it.kind === kind && it.area === area && this.time - it.at < 180) {
        it.at = this.time;
        return;
      }
    }
    if (this.items.length >= 8) this.items.shift();
    this.items.push({ kind, area, at: this.time, told: 0 });
  }

  tell(rand: () => number, maxLen = 82): string | null {
    const fresh = this.items.filter((it) => this.time - it.at < 1200 && it.told < 2);
    if (fresh.length === 0) return null;
    const it = fresh[Math.floor(rand() * fresh.length)];
    const ago = this.time - it.at;
    const when = ago < 60 ? 'just now' : ago < 300 ? 'a few minutes ago' : 'earlier';
    const lines = it.lines ?? NEWS_TEMPLATES[it.kind as Exclude<NewsKind, 'event'>];
    const text = lines[Math.floor(rand() * lines.length)]
      .replace(/\{area\}/g, it.area)
      .replace(/\{when\}/g, when);
    if (text.length > maxLen) return null;
    it.told++;
    return text;
  }
}

export type BarkCue =
  | 'hello' | 'smalltalk' | 'speeding' | 'nearMiss' | 'bumped' | 'wanted' | 'gunfire' | 'carjack'
  | 'hurt' | 'fleeing' | 'rain' | 'admire' | 'grudge' | 'fond' | 'robbedBy' | 'hospitalBy'
  | 'dragOut' | 'joinFight' | 'helpUp' | 'warnCops' | 'snitch' | 'vandal' | 'pickpocketed'
  | 'wave' | 'cheer' | 'tut' | 'gift' | 'towCall' | 'payback' | 'liftAsk' | 'liftThanks'
  | 'pointOut' | 'wrongWay' | 'discharged' | 'crashed' | 'roadRage' | 'row';

export const BARK_CUES: readonly BarkCue[] = [
  'hello', 'smalltalk', 'speeding', 'nearMiss', 'bumped', 'wanted', 'gunfire', 'carjack',
  'hurt', 'fleeing', 'rain', 'admire', 'grudge', 'fond', 'robbedBy', 'hospitalBy',
  'dragOut', 'joinFight', 'helpUp', 'warnCops', 'snitch', 'vandal', 'pickpocketed',
  'wave', 'cheer', 'tut', 'gift', 'towCall', 'payback', 'liftAsk', 'liftThanks',
  'pointOut', 'wrongWay', 'discharged', 'crashed', 'roadRage', 'row',
];

export interface BarkLine {
  text: string;
  temper?: CitizenTemper;
  role?: CitizenRole;
  worker?: boolean;
}
/** What people say, by what brings it on. A place has its own beside {@link CITY_BARK_BANK}'s (`places/`). */
export type BarkBank = Partial<Readonly<Record<BarkCue, readonly BarkLine[]>>>;

/** Passing remarks: silent bubbles, seldom, and none twice in a while. */
const REMARKS: ReadonlySet<BarkCue> = new Set(['hello', 'smalltalk', 'rain', 'admire', 'grudge', 'fond', 'wave', 'tut']);
/** What people say aloud (`citySounds.ts`; `curbside-sound-list.mjs` records these): something just happened to them. */
export const ALOUD: ReadonlySet<BarkCue> = new Set([
  'nearMiss', 'gunfire', 'fleeing', 'carjack', 'hurt', 'dragOut', 'joinFight', 'snitch', 'payback', 'pointOut',
]);

export const CITY_BARK_BANK: Readonly<Record<BarkCue, readonly BarkLine[]>> = {
  hello: [
    { text: 'Good {time}! I’m {first}.' },
    { text: 'Alright, neighbour? Lovely {time} for a walk.', role: 'local' },
    { text: 'Hey there.' },
    { text: 'Nice {time} for it.' },
    { text: 'Mind how you go.' },
    { text: 'Yes? Make it snappy.', temper: 'grumpy' },
    { text: 'Oh! Hello. Sorry, you made me jump.', temper: 'nervous' },
    { text: 'Alright, mate. No rush.', temper: 'laidback' },
  ],
  smalltalk: [
    { text: 'On my break from {place}. Don’t grass me up.', worker: true, temper: 'laidback' },
    { text: 'Shift at {place} starts soon. Life of a {job}!', worker: true },
    { text: 'A car alarm sang to me all night. I know every note.' },
    { text: 'Shoes two sizes too small. Never buy in a sale.' },
    { text: 'I’ve told that dog a hundred times.' },
    { text: 'Lost my keys. Found my other keys.' },
    { text: 'My sister says she’s five minutes away. That was an hour ago.' },
    { text: 'Is it Tuesday? It feels like a Tuesday.' },
    { text: 'I could murder a sandwich.' },
    { text: 'Quit coffee this morning. Worst {time} of my life.' },
    { text: 'New haircut. You can say it.' },
  ],
  speeding: [
    { text: 'Slow down, lunatic! It’s a thirty!' },
    { text: 'Oi! This isn’t a racetrack!', temper: 'grumpy' },
    { text: 'Did you feel the wind off that car?!', temper: 'nervous' },
  ],
  nearMiss: [
    { text: 'Whoa! Nearly took my toes off!' },
    { text: 'Watch where you’re driving, maniac!' },
    { text: 'My life just flashed before my eyes!', temper: 'nervous' },
  ],
  bumped: [
    { text: 'Oi, watch your shoulders!' },
    { text: 'Excuse you! Plenty of pavement!', temper: 'grumpy' },
    { text: 'Oops — sorry, mate!', temper: 'friendly' },
  ],
  wanted: [
    { text: 'Sirens! Keep me out of whatever you’ve done!' },
    { text: 'The whole station’s after this one!' },
  ],
  gunfire: [
    { text: 'Shots! Get down!' },
    { text: 'Somebody’s shooting! Run!' },
    { text: 'Keep your head down!' },
  ],
  carjack: [
    { text: 'They just yanked that driver right onto the tarmac!' },
    { text: 'Broad-daylight carjacking! Lock your doors!' },
  ],
  hurt: [
    { text: 'Ow... my back. What’s wrong with you?!' },
    { text: 'I’ll remember your face for that!' },
  ],
  fleeing: [
    { text: 'Out of the way! Run!' },
    { text: 'I’m not sticking round for this!' },
  ],
  rain: [
    { text: 'Packed sunglasses. Should’ve packed a brolly.', role: 'tourist' },
    { text: 'Forecast says showers. Forecast always says showers.', temper: 'grumpy' },
    { text: 'Bit of drizzle never hurt anyone.' },
    { text: 'There goes the washing.' },
    { text: 'It’s only wet if you stop.' },
  ],
  admire: [
    { text: 'Sweet ride! Listen to that engine!' },
    { text: 'Now THAT is a proper motor.' },
    { text: 'Hold still — getting a photo of those wheels!', temper: 'chatty' },
  ],
  grudge: [
    { text: 'Stay clear of me. I haven’t forgotten.' },
    { text: 'Oh look, trouble’s back on our street.' },
  ],
  fond: [
    { text: 'Hey! Good to see a friendly face!' },
    { text: 'There’s my favourite troublemaker!' },
  ],
  robbedBy: [
    { text: 'That’s the mugger who took my wallet!' },
    { text: 'Keep your hands off my pockets this time!' },
  ],
  hospitalBy: [
    { text: 'You put me in A&E! Doctors just signed me out!' },
    { text: 'Still got stitches thanks to you!' },
  ],
  dragOut: [
    { text: 'Out of the car! Right now!' },
  ],
  joinFight: [
    { text: 'Hey! Nobody lays a hand on my mate!' },
  ],
  helpUp: [
    { text: 'Easy there — up on your feet, friend.' },
  ],
  warnCops: [
    { text: 'Psst — patrol cruiser just round the corner! Lay low!' },
    { text: 'Heads up, mate — cops are combing the next block!' },
  ],
  snitch: [
    { text: 'Hello, Police? Yeah, the suspect’s right here on my street!' },
    { text: 'Calling 911 right now — let’s see you run!' },
  ],
  vandal: [
    { text: 'Let’s see how you like a dent in YOUR door!' },
  ],
  pickpocketed: [
    { text: 'Oi! Check your wallet — someone just dipped your pocket!' },
  ],
  wave: [
    { text: 'Hiya, {first}’s favourite neighbour!' },
    { text: 'Over here! Hope your day’s going grand!' },
  ],
  cheer: [
    { text: 'WHOA! Ten out of ten on that landing!' },
    { text: 'Did you see that air?! Brilliant!' },
  ],
  tut: [
    { text: 'Show-off. Ruining the suspension AND the peace.' },
  ],
  gift: [
    { text: 'Here — take a twenty on me, you brighten the street!' },
    { text: 'Have a drink on me, legend!' },
  ],
  towCall: [
    { text: 'Hello, Tow Yard? Someone dumped their motor across the kerb.' },
  ],
  payback: [
    { text: 'Out of hospital and coming to settle the tab!' },
  ],
  liftAsk: [
    { text: 'Going my way? I’ll pay cab fare!' },
  ],
  liftThanks: [
    { text: 'Cheers for the lift! Keep the change!' },
  ],
  pointOut: [
    { text: 'OFFICER! OVER HERE! THAT’S WHO YOU’RE LOOKING FOR!' },
  ],
  wrongWay: [
    { text: 'Officer! They went two blocks THAT way — hurry!' },
  ],
  discharged: [
    { text: 'Fresh out of hospital. Taking the pavement very carefully today.' },
  ],
  crashed: [
    { text: 'Look at my bumper! Look at it!' },
    { text: 'What were you looking at? Not the road!' },
    { text: 'That was a red light. Red!' },
    { text: 'I’ve had this car nine days.' },
    { text: 'You’ll be hearing from my insurance.' },
    { text: 'It was fine until you got here.' },
    { text: 'Don’t tell me it’ll buff out.' },
    { text: 'My brother’s a panel beater. Even he’d cry.' },
  ],
  roadRage: [
    { text: 'Get off my bumper, then!' },
    { text: 'You braked for nothing! Nothing!' },
    { text: 'Learn to drive!' },
    { text: 'Who taught you? A goat?' },
    { text: 'Go on, honk again. I dare you.' },
    { text: 'There’s a pedal on the right. Use it!' },
  ],
  row: [
    { text: 'Say that again!' },
    { text: 'You owe me twenty. Since March.' },
    { text: 'Mind who you’re shoving!' },
    { text: 'That was my seat and you know it.' },
    { text: 'I’m not the one shouting!' },
    { text: 'Tell your cousin I want my ladder back.' },
  ],
};

export const MAX_BUBBLES = 3;
const BARK_GAP = 0.7;
const PERSON_GAP = 12.0;
/** Least time between two passing remarks on the street, s, and before anyone makes the same one again. */
export const REMARK_GAP = 10;
export const REMARK_REST = 300;
/** Least time before the same line is heard aloud again, s: until then its bubble is silent. */
export const ALOUD_REST = 60;
/** Things that keep happening while you drive or run: least time between two people saying so, s. */
const CUE_GAP: Readonly<Partial<Record<BarkCue, number>>> = { speeding: 12, nearMiss: 5, wanted: 12, fleeing: 5, bumped: 6 };

export interface ActiveSpeechBubble {
  citizenId: number;
  pedId: number;
  speakerFirst: string;
  cue: BarkCue;
  text: string;
  /** Spoken, not only shown. */
  aloud: boolean;
  age: number;
  life: number;
}

function splitJobTitle(title: string): [string, string] {
  const idx = title.indexOf(' at ');
  return idx < 0 ? [title, 'work'] : [title.slice(0, idx), title.slice(idx + 4)];
}

function partOfDay(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  return h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 21 ? 'evening' : 'night';
}

export function fillCitizenLine(text: string, c: CitizenRecord, hour: number): string {
  const [job, place] = splitJobTitle(c.title);
  return text
    .replace(/\{first\}/g, c.first)
    .replace(/\{job\}/g, job)
    .replace(/\{place\}/g, place)
    .replace(/\{time\}/g, partOfDay(hour));
}

export class BarkSystem {
  readonly bubbles: ActiveSpeechBubble[] = [];
  /** Someone has just spoken. */
  onSay: ((bubble: ActiveSpeechBubble) => void) | null = null;
  private readonly lastSpokeAt: Float64Array;
  private time = 0;
  private lastAnyAt = -999;
  private lastRemarkAt = -999;
  private readonly cueAt = new Map<BarkCue, number>();
  /** When each line was last said, by its words, and last heard aloud. */
  private readonly saidAt = new Map<string, number>();
  private readonly heardAt = new Map<string, number>();
  readonly lineMemory = new LineMemory();
  saidCount = 0;

  constructor(
    private readonly roster: CitizenRoster,
    private readonly news: TownNews,
    /** What is said only here. */
    private readonly local: BarkBank = {},
  ) {
    this.lastSpokeAt = new Float64Array(roster.people.length).fill(-999);
  }

  step(dt: number, peds?: readonly SidewalkPed[], px?: number, pz?: number, maxDist = 36): void {
    this.time += dt;
    const maxD2 = maxDist * maxDist;
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.age += dt;
      if (b.age >= b.life) {
        this.bubbles.splice(i, 1);
        continue;
      }
      if (peds && px !== undefined && pz !== undefined) {
        const p = peds[b.pedId];
        if (!p || (p.x - px) ** 2 + (p.z - pz) ** 2 > maxD2) {
          this.bubbles.splice(i, 1);
        }
      }
    }
  }

  hushPed(pedId: number): void {
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      if (this.bubbles[i].pedId === pedId) this.bubbles.splice(i, 1);
    }
  }

  say(pedId: number, citizenId: number, cue: BarkCue, hour: number, rand: () => number, urgent = false): ActiveSpeechBubble | null {
    if (citizenId < 0 || citizenId >= this.roster.people.length) return null;
    if (this.bubbles.length >= MAX_BUBBLES) return null;
    if (!urgent && this.time - this.lastAnyAt < BARK_GAP) return null;
    if (this.time - this.lastSpokeAt[citizenId] < PERSON_GAP) return null;
    for (const b of this.bubbles) {
      if (b.citizenId === citizenId || b.pedId === pedId) return null;
    }

    const remark = REMARKS.has(cue);
    if (!urgent && remark && this.time - this.lastRemarkAt < REMARK_GAP) return null;
    if (this.time - (this.cueAt.get(cue) ?? -999) < (CUE_GAP[cue] ?? 0)) return null;

    const c = this.roster.people[citizenId];
    if (cue === 'smalltalk' && rand() < 0.45) {
      const gossip = this.news.tell(rand, 80);
      if (gossip) return this.pushBubble(pedId, c, cue, gossip);
    }

    const own = this.local[cue];
    const lines = own ? [...CITY_BARK_BANK[cue], ...own] : CITY_BARK_BANK[cue];
    const cueIdx = BARK_CUES.indexOf(cue);
    const candidates: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      // A remark made lately goes unsaid, unless they were spoken to.
      if (remark && !urgent && this.time - (this.saidAt.get(l.text) ?? -999) < REMARK_REST) continue;
      if (l.role && l.role !== c.role) continue;
      if (l.worker && c.job < 0) continue;
      if (l.temper && l.temper !== c.temper) continue;
      candidates.push(i);
    }
    if (candidates.length === 0) return null;

    let chosen = candidates[0];
    let totalW = 0;
    for (const idx of candidates) {
      const l = lines[idx];
      const w = (l.temper ? 3 : 1) * this.lineMemory.freshness(cueIdx, idx, candidates.length);
      totalW += w;
      if (rand() * totalW < w) chosen = idx;
    }
    this.lineMemory.heard(cueIdx, chosen);
    this.saidAt.set(lines[chosen].text, this.time);
    return this.pushBubble(pedId, c, cue, fillCitizenLine(lines[chosen].text, c, hour));
  }

  private pushBubble(pedId: number, c: CitizenRecord, cue: BarkCue, text: string): ActiveSpeechBubble {
    const aloud = ALOUD.has(cue) && this.time - (this.heardAt.get(text) ?? -999) >= ALOUD_REST;
    if (aloud) this.heardAt.set(text, this.time);
    if (REMARKS.has(cue)) this.lastRemarkAt = this.time;
    this.cueAt.set(cue, this.time);
    const b: ActiveSpeechBubble = {
      citizenId: c.id,
      pedId,
      speakerFirst: c.first,
      cue,
      text,
      aloud,
      age: 0,
      life: 2.2 + text.length * 0.045,
    };
    this.bubbles.push(b);
    this.onSay?.(b);
    this.lastSpokeAt[c.id] = this.time;
    this.lastAnyAt = this.time;
    this.saidCount++;
    return b;
  }
}

interface ScreenBox {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * Where the foot of a speech bubble goes, px down the screen, for one that points at (`x`, `y`): below the HUD's boxes
 * at the top. Null where it can't be read: far below its speaker, or under a thumb's button. Pure.
 */
export function bubbleBottom(x: number, y: number, halfW: number, tall: number, hud: readonly ScreenBox[], buttons: readonly ScreenBox[]): number | null {
  const across = (b: ScreenBox): boolean => b.right > x - halfW - 6 && b.left < x + halfW + 6;
  let top = 6;
  for (const b of hud) if (across(b)) top = Math.max(top, b.bottom + 6);
  if (top + tall - y > 70) return null;
  const foot = Math.max(y, top + tall);
  return buttons.some((b) => across(b) && b.top < foot && b.bottom > foot - tall) ? null : foot;
}

/**
 * Zero-GC World-Projected Overhead Speech Bubble HUD (`SpeechBubbleOverlay`, `MAX_BUBBLES = 3`):
 * Projects `<b>{first}</b><span>{text}</span>` above the speaking `SidewalkPed`'s head and stacks overlapping bubbles!
 */
export class SpeechBubbleOverlay {
  private readonly layer: HTMLDivElement;
  private readonly slots: {
    el: HTMLDivElement;
    box: HTMLElement;
    nameEl: HTMLElement;
    textEl: HTMLSpanElement;
    bound: ActiveSpeechBubble | null;
    x: number;
    y: number;
    halfW: number;
    tall: number;
    shown: boolean;
  }[] = [];
  private readonly proj = new THREE.Vector3();
  /** The HUD's boxes, which a bubble keeps below, and the thumbs' buttons, which it is never under. Measured now and
   * then: they move seldom. */
  hud: () => readonly (Element | null | undefined)[] = () => [];
  thumbs: () => Iterable<Element> = () => [];
  private boxes: ScreenBox[] = [];
  private buttons: ScreenBox[] = [];
  private measureIn = 0;

  constructor(parent: HTMLElement = document.body) {
    this.layer = document.createElement('div');
    this.layer.id = 'fe-speech-layer';
    for (let i = 0; i < MAX_BUBBLES; i++) {
      const el = document.createElement('div');
      el.className = 'fe-say';
      el.style.display = 'none';
      const box = document.createElement('div');
      box.className = 'fe-say-box';
      const nameEl = document.createElement('b');
      const textEl = document.createElement('span');
      box.append(nameEl, textEl);
      el.appendChild(box);
      this.layer.appendChild(el);
      this.slots.push({ el, box, nameEl, textEl, bound: null, x: 0, y: 0, halfW: 60, tall: 38, shown: false });
    }
    parent.appendChild(this.layer);
  }

  update(
    camera: THREE.Camera,
    barks: BarkSystem,
    peds: readonly SidewalkPed[],
    surfaceY: (x: number, z: number) => number,
    active = true,
  ): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (active && barks.bubbles.length > 0 && --this.measureIn <= 0) {
      this.measureIn = 20;
      this.boxes = this.hud().flatMap((el) => {
        const r = el?.getBoundingClientRect();
        return r && r.height > 0 && r.top < h * 0.5 ? [r] : [];
      });
      this.buttons = [...this.thumbs()].map((el) => el.getBoundingClientRect()).filter((r) => r.height > 0);
    }
    for (let i = 0; i < MAX_BUBBLES; i++) {
      const s = this.slots[i];
      const b = active && i < barks.bubbles.length ? barks.bubbles[i] : null;
      if (!b) {
        if (s.shown) {
          s.el.style.display = 'none';
          s.shown = false;
        }
        s.bound = null;
        continue;
      }
      if (s.bound !== b) {
        s.bound = b;
        s.nameEl.textContent = b.speakerFirst;
        s.textEl.textContent = b.text;
        // Its real size, whatever the text size is set to: read once, as the words change.
        s.el.style.display = 'block';
        s.halfW = s.box.offsetWidth * 0.5;
        s.tall = s.box.offsetHeight;
        s.el.style.display = s.shown ? 'block' : 'none';
      }
      const ped = peds[b.pedId];
      if (!ped || ped.mode === 'down') {
        s.el.style.display = 'none';
        s.shown = false;
        continue;
      }
      this.proj.set(ped.x, surfaceY(ped.x, ped.z) + 2.32, ped.z).project(camera);
      let sx = Math.round((this.proj.x + 1) * 0.5 * w);
      let sy = Math.round((1 - this.proj.y) * 0.5 * h);
      if (this.proj.z >= 1 || sx < -50 || sx > w + 50 || sy < -30 || sy > h + 50) {
        s.el.style.display = 'none';
        s.shown = false;
        continue;
      }
      sx = Math.max(s.halfW + 6, Math.min(w - s.halfW - 6, sx));
      for (let j = 0; j < i; j++) {
        const o = this.slots[j];
        if (o.shown && Math.abs(sx - o.x) < s.halfW + o.halfW && Math.abs(sy - o.y) < s.tall) {
          sy = o.y - o.tall - 10;
        }
      }
      // Under the score, the stars and the radio's line, never across them; one that would hang far below its speaker
      // is left out.
      const y = bubbleBottom(sx, sy, s.halfW, s.tall, this.boxes, this.buttons);
      if (y === null) {
        s.el.style.display = 'none';
        s.shown = false;
        continue;
      }
      sy = y;
      s.x = sx;
      s.y = sy;
      const fadeIn = Math.min(1, b.age / 0.16);
      const fadeOut = Math.min(1, (b.life - b.age) / 0.22);
      s.el.style.display = 'block';
      s.el.style.opacity = Math.max(0, Math.min(fadeIn, fadeOut)).toFixed(2);
      s.el.style.transform = `translate3d(${sx}px, ${sy}px, 0)`;
      s.shown = true;
    }
  }
}

// ============================================================================
// 7-Choice Interactive Talk-To Conversation (`game/talk.ts` parity)
// ============================================================================
export type TalkChoiceId = 'chat' | 'island' | 'about' | 'work' | 'tip' | 'threaten' | 'bye';

export const CURBSIDE_TALK_CHOICES: ReadonlyArray<{ id: TalkChoiceId; label: string }> = [
  { id: 'chat', label: 'How’s it going?' },
  { id: 'island', label: 'What’s good here?' },
  { id: 'about', label: 'Who do you know?' },
  { id: 'work', label: 'What do you do?' },
  { id: 'tip', label: 'Here, have $20' },
  { id: 'threaten', label: 'Hand over your cash' },
  { id: 'bye', label: 'See you' },
];

export interface TalkReplyResult {
  reply: string;
  cashDelta: number;
  heatDelta: number;
  provokeFight: boolean;
  flee: boolean;
  closePanel: boolean;
}

export function findCitizenAcquaintance(
  roster: CitizenRoster,
  c: CitizenRecord,
  rand: () => number,
): { other: CitizenRecord; rel: 'family' | 'coworker' | 'neighbor' } | null {
  const family: CitizenRecord[] = [];
  const coworkers: CitizenRecord[] = [];
  for (let i = 0; i < roster.people.length; i++) {
    const q = roster.people[i];
    if (q.id === c.id) continue;
    if (q.home === c.home && q.last === c.last) family.push(q);
    if (c.job >= 0 && q.job === c.job) coworkers.push(q);
  }
  const pools: Array<[CitizenRecord[], 'family' | 'coworker' | 'neighbor']> = [];
  if (family.length > 0) pools.push([family, 'family']);
  if (coworkers.length > 0) pools.push([coworkers, 'coworker']);

  const homePos = roster.places[c.home];
  let bestNeighbor: CitizenRecord | null = null;
  let bestD2 = Infinity;
  const step = Math.max(1, Math.floor(roster.people.length / 220));
  for (let i = 0; i < roster.people.length; i += step) {
    const q = roster.people[i];
    if (q.home === c.home) continue;
    const p = roster.places[q.home];
    const d2 = (p.x - homePos.x) ** 2 + (p.z - homePos.z) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestNeighbor = q;
    }
  }
  if (bestNeighbor) pools.push([[bestNeighbor], 'neighbor']);
  if (pools.length === 0) return null;
  const [list, rel] = pools[Math.floor(rand() * pools.length)];
  return { other: list[Math.floor(rand() * list.length)], rel };
}

export function evaluateTalkChoice(
  choice: TalkChoiceId,
  c: CitizenRecord,
  roster: CitizenRoster,
  memory: CitizenMemory,
  news: TownNews,
  hour: number,
  playerCash: number,
  rand: () => number,
): TalkReplyResult {
  const mood = memory.moodOf(c.id, hour);
  if (choice === 'bye') {
    const bye = mood === 'hostile' || mood === 'cold'
      ? 'Yeah, keep walking.'
      : `Take care out there!`;
    return { reply: bye, cashDelta: 0, heatDelta: 0, provokeFight: false, flee: false, closePanel: true };
  }

  if (mood === 'hostile' && choice !== 'tip' && choice !== 'threaten') {
    return {
      reply: 'I’ve got nothing to say to you after what you pulled. Beat it!',
      cashDelta: 0,
      heatDelta: 0,
      provokeFight: false,
      flee: false,
      closePanel: true,
    };
  }

  memory.note(c.id, memory.hasFlag(c.id, F_TALKED) ? 1 : MEMORY_DELTA.talk, F_TALKED, hour, false);

  if (choice === 'chat') {
    if (rand() < 0.42) {
      const gossip = news.tell(rand, 140);
      if (gossip) return { reply: gossip, cashDelta: 0, heatDelta: 0, provokeFight: false, flee: false, closePanel: false };
    }
    const lines: Record<CitizenTemper, string> = {
      friendly: `Grand, thanks for asking! Nobody ever stops to chat in ${c.district} anymore.`,
      grumpy: `My feet hurt, my tea’s cold, and a bus splashed me twice. Same bus.`,
      nervous: `Bit jumpy — car alarms went off at half three and I hid behind a wheelie bin.`,
      laidback: `Easy, mate. Just people-watching and taking the ${partOfDay(hour)} as it comes.`,
      chatty: `Oh, since you ask! Busy ${partOfDay(hour)}, noisy streets, and my cousin’s got news too!`,
    };
    return { reply: lines[c.temper], cashDelta: 0, heatDelta: 0, provokeFight: false, flee: false, closePanel: false };
  }

  if (choice === 'island') {
    if (rand() < 0.35) {
      const gossip = news.tell(rand, 140);
      if (gossip) return { reply: gossip, cashDelta: 0, heatDelta: 0, provokeFight: false, flee: false, closePanel: false };
    }
    const namedSpots = roster.places.filter((p) => p.spot !== null);
    const spot = namedSpots.length > 0 ? namedSpots[Math.floor(rand() * namedSpots.length)].spot! : "Pay 'n' Spray";
    return {
      reply: `Try ${spot} if you’re round that way — and remember Pay 'n' Spray gets the police off your tail.`,
      cashDelta: 0,
      heatDelta: 0,
      provokeFight: false,
      flee: false,
      closePanel: false,
    };
  }

  if (choice === 'about') {
    const acq = findCitizenAcquaintance(roster, c, rand);
    if (!acq) {
      return { reply: `Only just arrived, so I mostly know the hotel receptionist.`, cashDelta: 0, heatDelta: 0, provokeFight: false, flee: false, closePanel: false };
    }
    const { other, rel } = acq;
    const relWord = rel === 'family'
      ? `My relative ${other.first} ${other.last} lives with me`
      : rel === 'coworker'
        ? `I work alongside ${other.first} ${other.last}`
        : `My neighbour ${other.first} ${other.last} lives right nearby`;
    return {
      reply: `${relWord} — ${other.title.toLowerCase()}, proper ${other.temper} sort.`,
      cashDelta: 0,
      heatDelta: 0,
      provokeFight: false,
      flee: false,
      closePanel: false,
    };
  }

  if (choice === 'work') {
    if (c.job < 0) {
      return {
        reply: c.role === 'tourist'
          ? `${c.title}. Here for a break and trying not to get run over!`
          : `${c.title} these days — gives me plenty of time to walk ${c.district}.`,
        cashDelta: 0,
        heatDelta: 0,
        provokeFight: false,
        flee: false,
        closePanel: false,
      };
    }
    const endDisp = c.shiftEnd > 24 ? c.shiftEnd - 24 : c.shiftEnd;
    const onNow = roster.isOnShift(c, hour) ? 'I’m on shift right now' : `My shift runs ${c.shiftStart}:00 to ${endDisp}:00`;
    return {
      reply: `${c.title}. ${onNow}.`,
      cashDelta: 0,
      heatDelta: 0,
      provokeFight: false,
      flee: false,
      closePanel: false,
    };
  }

  if (choice === 'tip') {
    if (playerCash < 20) {
      return { reply: 'Looks like your wallet’s lighter than mine, mate!', cashDelta: 0, heatDelta: 0, provokeFight: false, flee: false, closePanel: false };
    }
    memory.note(c.id, MEMORY_DELTA.tip, F_TIPPED, hour, true);
    return {
      reply: `Twenty dollars?! Cheers, legend — ${c.first} won’t forget that!`,
      cashDelta: -20,
      heatDelta: 0,
      provokeFight: false,
      flee: false,
      closePanel: false,
    };
  }

  // Threaten ('Hand over your cash')
  const threatTable: Record<CitizenTemper, readonly [number, number]> = {
    nervous: [0.75, 0.0],
    friendly: [0.40, 0.05],
    laidback: [0.50, 0.15],
    chatty: [0.45, 0.10],
    grumpy: [0.20, 0.60],
  };
  const robbedBefore = memory.hasFlag(c.id, F_ROBBED);
  const [baseComply, refuse] = threatTable[c.temper];
  const comply = robbedBefore ? baseComply * 0.45 : baseComply;
  const r = rand();
  if (r < comply) {
    const [lo, hi] = c.role === 'tourist' ? [25, 90] : [8, 45];
    const wallet = Math.round(lo + rand() * (hi - lo));
    memory.note(c.id, MEMORY_DELTA.robbed, F_ROBBED, hour, true);
    return {
      reply: `Alright, alright! Take the $${wallet} — just don’t hurt me!`,
      cashDelta: wallet,
      heatDelta: 0.35,
      provokeFight: false,
      flee: true,
      closePanel: true,
    };
  }
  memory.note(c.id, MEMORY_DELTA.threatened, F_THREATENED, hour, true);
  if (r < comply + refuse) {
    return {
      reply: `You picked the wrong ${c.district} local to shake down! Put ’em up!`,
      cashDelta: 0,
      heatDelta: 0.25,
      provokeFight: true,
      flee: false,
      closePanel: true,
    };
  }
  return {
    reply: `HELP! MUGGER! You’re not getting a penny!`,
    cashDelta: 0,
    heatDelta: 0.25,
    provokeFight: false,
    flee: true,
    closePanel: true,
  };
}

// ============================================================================
// Street Gangs (`gangs.ts` + `gangMode.ts` — Neon Mile VIPERS & Reactive Boombox!)
// ============================================================================
export interface MapGangJson {
  id: string;
  name: string;
  turf: DistrictKind;
  shirt: string;
  pants: string;
  bodies: readonly BodyKind[];
  hangouts: ReadonlyArray<{
    x: number;
    z: number;
    crew: ReadonlyArray<readonly [number, number] | { x: number; z: number }>;
  }>;
}

export const RESPECT_MIN = -100;
export const RESPECT_MAX = 100;
export const HOSTILE_BELOW = -25;
export const FRIENDLY_FROM = 50;
export const BOOMBOX_SETTLE = 12;

export type GangStanding = 'hostile' | 'neutral' | 'friendly';

export function gangStandingOf(respect: number): GangStanding {
  return respect < HOSTILE_BELOW ? 'hostile' : respect >= FRIENDLY_FROM ? 'friendly' : 'neutral';
}

export interface GangHangoutRuntime {
  id: string;
  gang: MapGangJson;
  shirtHex: number;
  pantsHex: number;
  x: number;
  z: number;
  spots: { x: number; z: number; pedId: number; armed: boolean; body: BodyKind }[];
  boomboxOn: boolean;
  calmTimer: number;
  boomboxMesh: THREE.Group;
  speakerLed: THREE.MeshStandardNodeMaterial;
}

export class GangDirector {
  readonly hangouts: GangHangoutRuntime[] = [];
  readonly respect = new Map<string, number>();
  private readonly forgiveCarry = new Map<string, number>();
  private beatAccum = 0;

  constructor(
    scene: THREE.Scene,
    readonly gangs: readonly MapGangJson[],
    savedRespect: Record<string, number> | undefined,
    surfaceY: (x: number, z: number) => number,
  ) {
    const boxGeo = new THREE.BoxGeometry(0.68, 0.34, 0.24);
    const spkGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.26, 10);
    spkGeo.rotateX(Math.PI * 0.5);

    this.restoreRespect(savedRespect);
    for (const g of gangs) {
      this.forgiveCarry.set(g.id, 0);
      const shirtHex = parseInt(g.shirt.replace('#', ''), 16) || 0x8dff2e;
      const pantsHex = parseInt(g.pants.replace('#', ''), 16) || 0x16161c;

      g.hangouts.forEach((h, hi) => {
        const grp = new THREE.Group();
        const bodyMat = new THREE.MeshStandardNodeMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.6 });
        const speakerLed = new THREE.MeshStandardNodeMaterial({
          color: shirtHex,
          emissive: shirtHex,
          emissiveIntensity: 2.2,
          roughness: 0.3,
        });
        const box = new THREE.Mesh(boxGeo, bodyMat);
        box.position.y = 0.17;
        const spL = new THREE.Mesh(spkGeo, speakerLed);
        spL.position.set(-0.18, 0.17, 0);
        const spR = new THREE.Mesh(spkGeo, speakerLed);
        spR.position.set(0.18, 0.17, 0);
        grp.add(box, spL, spR);
        grp.position.set(h.x, surfaceY(h.x, h.z), h.z + 0.65);
        grp.visible = false;
        scene.add(grp);

        const spots = h.crew.map((pt, ci) => {
          const cx = Array.isArray(pt) ? pt[0] : (pt as { x: number; z: number }).x;
          const cz = Array.isArray(pt) ? pt[1] : (pt as { x: number; z: number }).z;
          return {
            x: cx,
            z: cz,
            pedId: -1,
            armed: ci === 0,
            body: g.bodies[ci % g.bodies.length] ?? 'ped_coat',
          };
        });

        this.hangouts.push({
          id: `${g.id}-${hi}`,
          gang: g,
          shirtHex,
          pantsHex,
          x: h.x,
          z: h.z,
          spots,
          boomboxOn: false,
          calmTimer: BOOMBOX_SETTLE,
          boomboxMesh: grp,
          speakerLed,
        });
      });
    }
  }

  getRespect(gangId: string): number {
    return this.respect.get(gangId) ?? 0;
  }

  getStanding(gangId: string): GangStanding {
    return gangStandingOf(this.getRespect(gangId));
  }

  /** As it was saved ({@link exportRespect}), for this map's gangs. */
  restoreRespect(saved: Record<string, number> | undefined): void {
    for (const g of this.gangs) this.respect.set(g.id, Math.max(-100, Math.min(100, saved?.[g.id] ?? 0)));
  }

  exportRespect(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [k, v] of this.respect) out[k] = Math.round(v);
    return out;
  }

  onMemberHurtByPlayer(
    gangId: string,
    x: number,
    z: number,
    ko: boolean,
    crowd: SidewalkCrowdSim,
    playerX: number,
    playerZ: number,
  ): { respect: number; standing: GangStanding } {
    const cur = this.getRespect(gangId);
    const next = Math.max(RESPECT_MIN, cur - (ko ? 10 : 6));
    this.respect.set(gangId, next);
    const st = gangStandingOf(next);
    // Rally nearby hangout crew within 30m unless gang is friendly!
    if (st !== 'friendly') {
      for (const p of crowd.pedestrians) {
        if (p.gangId === gangId && p.mode !== 'down' && Math.hypot(p.x - x, p.z - z) < 30) {
          crowd.provoke(p, playerX, playerZ);
        }
      }
    }
    return { respect: next, standing: st };
  }

  onCopHurtOnTurf(district: DistrictKind, gain: number): { gangName: string; respect: number } | null {
    const g = this.gangs.find((x) => x.turf === district);
    if (!g) return null;
    const cur = this.getRespect(g.id);
    if (cur >= 40) return null;
    const next = Math.min(40, cur + gain);
    this.respect.set(g.id, next);
    return { gangName: g.name, respect: next };
  }

  step(
    dt: number,
    simTime: number,
    playerX: number,
    playerZ: number,
    gunfireNear: boolean,
    crowd: SidewalkCrowdSim,
    applyGangLook: (ped: SidewalkPed, body: BodyKind, shirtHex: number, pantsHex: number) => void,
    releaseGangLook: (ped: SidewalkPed) => void,
    onBoomboxBeat?: (dist: number) => void,
  ): { cutHangout?: GangHangoutRuntime } {
    // 1. Forgive negative grudges by +1 every 20s
    for (const g of this.gangs) {
      const r = this.getRespect(g.id);
      if (r < 0) {
        let c = (this.forgiveCarry.get(g.id) ?? 0) + dt;
        let nr = r;
        while (c >= 20 && nr < 0) {
          c -= 20;
          nr++;
        }
        this.respect.set(g.id, nr);
        this.forgiveCarry.set(g.id, nr >= 0 ? 0 : c);
      }
    }

    let cutHangout: GangHangoutRuntime | undefined;
    let nearestPlayingDist = Infinity;

    for (const h of this.hangouts) {
      const dist = Math.hypot(playerX - h.x, playerZ - h.z);
      if (dist > 82) {
        // Dematerialise far hangout slots back into normal sidewalk pedestrians
        for (const sp of h.spots) {
          if (sp.pedId >= 0) {
            const p = crowd.pedestrians[sp.pedId];
            if (p && p.gangId === h.gang.id) {
              p.gangId = null;
              p.sceneLocked = false;
              releaseGangLook(p);
            }
            sp.pedId = -1;
          }
        }
        h.boomboxOn = false;
        h.calmTimer = BOOMBOX_SETTLE;
        h.boomboxMesh.visible = false;
        continue;
      }

      h.boomboxMesh.visible = dist < 72;
      let present = false;
      let trouble = gunfireNear && dist < 38;
      const standing = this.getStanding(h.gang.id);

      if (dist < 70) {
        for (const sp of h.spots) {
          let ped = sp.pedId >= 0 ? crowd.pedestrians[sp.pedId] : null;
          if (!ped || ped.gangId !== h.gang.id) {
            // Borrow farthest non-locked pedestrian slot
            let best: SidewalkPed | null = null;
            let bestD2 = -1;
            for (const cand of crowd.pedestrians) {
              if (cand.sceneLocked || cand.gangId !== null) continue;
              const d2 = (cand.x - playerX) ** 2 + (cand.z - playerZ) ** 2;
              if (d2 > bestD2) {
                bestD2 = d2;
                best = cand;
              }
            }
            if (best) {
              sp.pedId = best.id;
              best.gangId = h.gang.id;
              best.sceneLocked = true;
              best.x = sp.x;
              best.z = sp.z;
              best.yaw = Math.atan2(playerX - sp.x, playerZ - sp.z);
              best.speed = 0;
              best.mode = 'walk';
              best.hp = 100;
              best.temper = sp.armed ? 'armed' : 'fighter';
              applyGangLook(best, sp.body, h.shirtHex, h.pantsHex);
              ped = best;
            }
          }

          if (ped) {
            present = true;
            if (ped.mode === 'fight' || ped.mode === 'shoot' || ped.mode === 'flee' || ped.mode === 'down') {
              trouble = true;
              // Temporarily let CrowdSim step combat/down physics by unlocking only while active, or keep gangId!
              ped.sceneLocked = false;
            } else {
              ped.sceneLocked = true;
              const hdx = sp.x - ped.x;
              const hdz = sp.z - ped.z;
              const hd = Math.hypot(hdx, hdz);
              if (hd > 0.45) {
                ped.speed = 1.45;
                ped.yaw = Math.atan2(hdx, hdz);
                ped.x += (hdx / hd) * ped.speed * dt;
                ped.z += (hdz / hd) * ped.speed * dt;
              } else {
                ped.speed = 0;
                // Subtle idle head/body turn toward the street
                ped.yaw = Math.sin(simTime * 0.6 + ped.id) * 0.35;
              }
              if (standing === 'hostile' && Math.hypot(playerX - ped.x, playerZ - ped.z) < 18) {
                ped.sceneLocked = false;
                crowd.provoke(ped, playerX, playerZ);
                trouble = true;
              }
            }
          }
        }
      }

      // Step hangout Boombox (`stepBoombox` parity: cuts on trouble, settles after 12s!)
      if (!present) {
        h.boomboxOn = false;
        h.calmTimer = BOOMBOX_SETTLE;
      } else if (trouble) {
        if (h.boomboxOn) cutHangout = h;
        h.boomboxOn = false;
        h.calmTimer = 0;
      } else {
        h.calmTimer += dt;
        if (!h.boomboxOn && h.calmTimer >= BOOMBOX_SETTLE) {
          h.boomboxOn = true;
        }
      }

      if (h.boomboxOn) {
        const pulse = 1 + Math.max(0, Math.sin(simTime * 11.5)) * 0.16;
        h.boomboxMesh.scale.set(pulse, 1 / Math.sqrt(pulse), pulse);
        h.speakerLed.emissiveIntensity = 1.6 + Math.max(0, Math.sin(simTime * 11.5)) * 2.4;
        if (dist < nearestPlayingDist) nearestPlayingDist = dist;
      } else {
        h.boomboxMesh.scale.set(1, 1, 1);
        h.speakerLed.emissiveIntensity = 0.25;
      }
    }

    if (nearestPlayingDist < 28 && onBoomboxBeat) {
      this.beatAccum += dt;
      if (this.beatAccum >= 0.52) {
        this.beatAccum = 0;
        onBoomboxBeat(nearestPlayingDist);
      }
    } else {
      this.beatAccum = 0;
    }

    return { cutHangout };
  }
}
