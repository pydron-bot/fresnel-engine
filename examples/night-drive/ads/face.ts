import type { AdDrawCommand as Ink, AdSpec } from '../contract';
import type { Look } from './boards';

// Lettering, ink, paper and accent. Do not rely on host display fonts.
export const brands = {
  bug: ["Glimmerjack's", 'lobster', '#112441', '#ffdc63', '#76f6cf'],
  cave: ['Bellowbell Caverns', 'rye', '#172733', '#f4d8a8', '#8ddbe1'],
  fire: ['Fizzlewick Fireworks', 'bangers', '#771934', '#fff2d9', '#ffca4a'],
  steak: ['Tumbledown Steakhouse', 'alfa-slab-one', '#471e16', '#ffe1a6', '#f39366'],
  dot: ["Dot & Merle's", 'yellowtail', '#71d5c9', '#452135', '#fff6c6'],
  biscuits: ['Biscuit Parliament', 'alfa-slab-one', '#f9e0a1', '#552d1b', '#b33925'],
  pancakes: ['Flapjack Courthouse', 'rye', '#522325', '#fff6cf', '#ffc150'],
  fish: ['Catfish Caboose', 'bungee', '#803a25', '#ffeaba', '#b1f0eb'],
  bowl: ['Knothole Walnut Bowls', 'rye', '#342218', '#f9e7cb', '#eeb363'],
  mall: ['Thistledown Outlets', 'playfair-display', '#fee4d3', '#33204e', '#883567'],
  inn: ['Sleepy Possum Inn', 'lobster', '#1d2444', '#f7d3ca', '#75cfed'],
  golf: ['Mount Putt-Suvius', 'bangers', '#1b564e', '#fffcb1', '#ff8d71'],
  law: ['Quillbarrow Law', 'playfair-display', '#182133', '#fff9e7', '#d4be87'],
  boots: ['Flintbutton Boots', 'rye', '#77372a', '#ffeec1', '#f5b478'],
  dino: ['Dottie Longjaw', 'bangers', '#fbce59', '#193933', '#9f321c'],
  skillet: ["World's Second-Largest Skillet", 'alfa-slab-one', '#efbe70', '#211e2b', '#802917'],
  tractor: ['Knucklegrass Tractors', 'bungee', '#232616', '#ffca51', '#fdf2c6'],
  chapel: ['Pineshade Mile Chapel', 'playfair-display', '#17382e', '#fff6dc', '#d3a975'],
  fuel: ['Embermile Fuel', 'bungee', '#351d42', '#fffde6', '#ff905e'],
} as const;
export type Brand = keyof typeof brands;
type Art = Pick<AdSpec, 'commands' | 'size' | 'resolution' | 'background' | 'lit' | 'luminance'>;
export function face(
  brand: Brand,
  slogan: string,
  exit: string,
  miles: number,
  look: Look | 'shop',
  lit: boolean,
): Art {
  const [name, font, background, ink, accent] = brands[brand];
  const commands: Ink[] = [];
  const shop = look === 'shop',
    barn = look === 'barn',
    big = look === 'bulletin';
  const ft = big ? [48, 14] : barn ? [24, 8] : shop ? [32, 8] : [24, 12];
  const h = 336,
    w = (h * ft[0]) / ft[1];
  function rect(x: number, y: number, w: number, h: number, fill: string, radius = 0) {
    commands.push({ op: 'rect', x, y, w, h, fill, radius });
  }
  function title(text: string, x: number, y: number, size: number, color: string, font = 'oswald') {
    commands.push({ op: 'text', text, x, y, size, font, color, align: 'center' });
  }
  const badge = brand === 'bug' || brand === 'dot' || brand === 'inn' || brand === 'fuel' || brand === 'chapel';
  const side = badge ? (shop ? 325 : w * 0.235) : 0;
  const cx = (w + side) / 2;
  if (barn) {
    for (let i = 0; i < w; i += 42) {
      rect(i, 0, 2, h, '#110b0a');
      rect(i + 2, 0, 1, h, '#957757');
    }
  }
  if (brand === 'fire' || brand === 'golf') {
    for (const x of [70, w - 70])
      for (let i = 0; i < 16; i++) {
        const a = i * 0.393,
          r = i % 2 ? 50 : 32;
        commands.push({
          op: 'line',
          x0: x + Math.cos(a) * 14,
          y0: 73 + Math.sin(a) * 14,
          x1: x + Math.cos(a) * r,
          y1: 73 + Math.sin(a) * r,
          width: 4,
          stroke: accent,
        });
      }
  }
  if (badge)
    commands.push({
      op: 'motif',
      kind:
        brand === 'bug'
          ? 'firefly'
          : brand === 'dot'
            ? 'coffee'
            : brand === 'inn'
              ? 'bed'
              : brand === 'fuel'
                ? 'fuel'
                : 'pine',
      x: side / 2 + 7,
      y: shop ? 166 : 129,
      size: Math.min(side * 0.82, shop ? 290 : 211),
      color: ink,
      accent,
    });
  const short = brand === 'dot' || brand === 'bug' || brand === 'dino';
  const headline = Math.min(
    shop ? 244 : short ? 149 : 120,
    (w - side - 62) / (name.length * (font === 'yellowtail' ? 0.49 : 0.72)),
  );
  if (shop) {
    title(name, cx, 160, headline, ink, font);
    rect(34, 302, w - 68, 8, accent);
  } else {
    const top = brand === 'law' || brand === 'tractor' || brand === 'skillet' || brand === 'mall';
    title(name, cx, top ? 184 : 95, headline, ink, font);
    title(slogan, cx, top ? 62 : 201, Math.min(69, (w - side - 54) / (slogan.length * 0.51)), accent);
    const distance = miles < 0.5 ? 'NEXT RIGHT' : miles + ' MI';
    if (brand === 'bug') {
      rect(0, 256, w, 80, accent);
      title('EXIT ' + exit + '     /     ' + distance, w / 2, 296, 60, background, 'bungee');
    } else {
      rect(w * 0.21, 259, w * 0.58, 72, ink, barn ? 0 : 14);
      title('EXIT ' + exit + '   •   ' + distance, w / 2, 294, Math.min(54, w * 0.052), background);
      for (const x of [w * 0.04, w * 0.82]) rect(x, 292, w * 0.14, 5, accent);
    }
  }
  return {
    size: [ft[0] * 0.3048, ft[1] * 0.3048],
    resolution: [w, h],
    commands,
    background,
    lit,
    luminance: lit ? (shop ? 105 : big ? 60 : 42) : 0,
  };
}
