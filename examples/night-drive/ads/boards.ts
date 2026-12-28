import type { AdSpec, RouteService } from '../contract';
import { face, type Brand } from './face';

export const terminus = '84';
export type Look = 'bulletin' | 'poster' | 'barn';
export interface Board extends AdSpec {
  brand: Brand;
  slogan: string;
  look: Look;
  miles: number;
  exit: string;
  placement: Extract<AdSpec['placement'], { kind: 'road' }>;
}

// Each line is a campaign. Distances are surveyed back from the same westbound
// exit that supplies the highway signs, including the non-integer mileposts.
type Campaign = [Brand, number, ...[number, string, Look?, boolean?][]];
const campaigns: Campaign[] = [
  [
    'bug',
    84,
    [200, 'Start looking for the light'],
    [180, 'Our coffee starts before you do'],
    [160, 'Leave room for the pie'],
    [140, 'One bug. A hundred pumps.'],
    [120, 'Your dog needs a walk'],
    [100, 'Halfway to the honey buns'],
    [80, 'Night shift has the oven on'],
    [60, 'Watch for the wings'],
    [40, 'We saved you a parking spot'],
    [25, 'Cold drinks. Warm biscuits.'],
    [15, 'Give the tires a rest'],
    [8, 'Can you smell the cinnamon?'],
    [4, 'Look for my light'],
    [2, 'Right lane for a midnight snack'],
    [1, 'Almost under the wings'],
    [0.35, 'Welcome, night owls'],
  ],
  [
    'cave',
    230,
    [39, 'Hear the stone bells sing'],
    [18, 'Bring a sweater', 'barn'],
    [7, 'A whole lake under your feet'],
    [2, 'The last tour leaves at nine', 'poster'],
    [0.6, 'Downstairs is open'],
  ],
  [
    'fire',
    225,
    [28, 'Grand finale by the case'],
    [17, 'Small fuses. Big feelings.', 'poster', false],
    [6, 'A sky full of summer', 'barn'],
    [1, 'Sparklers by the bucket'],
  ],
  [
    'steak',
    240,
    [21, 'Cut thick since 1964', 'barn'],
    [12, 'Steak after midnight'],
    [4, 'Oak smoke & onion rings', 'barn'],
    [0.7, 'The grill is still on'],
  ],
  [
    'dot',
    242,
    [16, 'Pie before dinner? Sure.'],
    [6, 'Two forks with every slice', 'poster'],
    [2, 'All night breakfast'],
    [0.45, 'Coffee on the right', 'poster'],
  ],
  [
    'biscuits',
    272,
    [11, 'The ayes have gravy'],
    [4, 'Order in the kitchen', 'poster'],
    [0.8, 'Biscuits by the dozen'],
  ],
  [
    'pancakes',
    208,
    [25, 'Jury still out on waffles?'],
    [9, 'Butter in session', 'barn'],
    [2, 'Pancakes served all day'],
  ],
  [
    'fish',
    218,
    [12, 'Fresh hush puppies', 'poster'],
    [4, 'Dine in the old rail car', 'barn'],
    [0.8, 'Catfish by the pound'],
  ],
  [
    'bowl',
    195,
    [26, 'Turned by hand', 'barn'],
    [11, 'See the lathe run', 'poster', false],
    [5, 'Every ring is a summer', 'barn'],
    [1, 'Walnut from our woods'],
  ],
  [
    'mall',
    185,
    [23, 'Forty shops under one roof'],
    [10, 'Your trunk has room'],
    [3, 'Factory prices daily', 'poster'],
    [0.7, 'Second right after the ramp'],
  ],
  [
    'inn',
    240,
    [34, 'Hang up your keys'],
    [15, 'Pillows piled high', 'poster'],
    [6, 'Rooms by the pool'],
    [2, 'Truck parking out back'],
  ],
  [
    'golf',
    163,
    [20, 'Putt past the lava'],
    [8, 'Eruptions on the hour', 'poster'],
    [0.6, 'Eighteen smoking holes'],
  ],
  [
    'law',
    189,
    [61, 'Fine print needs big glasses'],
    [36, 'Business law close to home', 'poster'],
    [10, 'Bring us the paperwork'],
  ],
  [
    'boots',
    156,
    [21, 'Heels built for hills', 'barn'],
    [7, 'Try a wider toe'],
    [1, 'Boots for muddy days', 'poster'],
  ],
  [
    'dino',
    130,
    [30, 'Come meet our dinosaur'],
    [12, 'She can see over the barn', 'barn'],
    [5, 'Three stories of teeth'],
    [1, 'Feed her a quarter'],
  ],
  [
    'skillet',
    113,
    [23, 'Cast iron. Real big.', 'barn'],
    [8, 'Breakfast for a whole county'],
    [1, 'Free photos with the pan', 'poster'],
  ],
  [
    'tractor',
    100,
    [25, 'Trade in the old red one', 'barn'],
    [11, 'Strong on hills', 'poster', false],
    [1, 'Parts out back'],
  ],
  ['chapel', 140, [9, 'A little quiet on a long road', 'barn'], [3, 'Sunday at ten', 'poster', false]],
  ['fuel', 242, [10, 'Diesel and hot rolls'], [3, 'Pull through lanes'], [0.9, 'Fuel all night']],
  ['fuel', 240, [1.4, 'Fill up at the next right', 'poster', false]],
];

export function billboards(route: Pick<RouteService, 'getExit'>): Board[] {
  const out: Board[] = [];
  for (const [brand, number, ...spots] of campaigns) {
    const exit = String(number),
      junction = route.getExit(exit + '-wb');
    if (!junction) continue;
    for (const [miles, slogan, look = 'bulletin', lit = look !== 'barn'] of spots) {
      const s = junction.s - miles * 1609.344;
      if (s < 0) continue;
      const barn = look === 'barn',
        big = look === 'bulletin';
      const spec = face(brand, slogan, exit, miles, look, lit);
      out.push({
        ...spec,
        brand,
        slogan,
        exit,
        miles,
        look,
        id: brand + '-' + exit + '-' + miles,
        placement: {
          kind: 'road',
          place: { way: 'wb', s, offset: barn ? 32 : big && !(brand === 'fuel' && miles === 3) ? 20 : 16 },
          heightY: barn ? 4.2 : big ? 4.55 : 3.95,
          yawOffset: 0.32,
          mount: barn ? 'wall' : big ? 'monopole' : 'post',
        },
      });
    }
  }
  return out.sort((a, b) => a.placement.place.s - b.placement.place.s);
}
