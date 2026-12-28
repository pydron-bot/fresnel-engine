# I-44 westbound signs

The first run covers Exit 247 through St. Clair. The data includes 79 boards all the way to Springfield. Exit 84 (MO 744) is the fictional travel center turnoff. The sixteen firefly boards count down from 200 miles. Each distance is measured from the mapped exit station along the carriageway. The pole, poster and barn signs use 48 × 14, 24 × 12 and 24 × 8 feet respectively. The eight bundled typefaces keep their original OFL notices.

## Connect the road

Use the same route service and floating origin as the highway signs. Initialize while the loading screen is still up.

```ts
import { signPainter, roadAds } from './ads/index';

const painter = signPainter(phone);
const boards = roadAds(service, painter);
scene.add(boards.group);
boards.update(player.s, initialFrame.position);
await boards.ready();

// Each frame, after updating the floating origin
boards.update(player.s, origin, highBeam);

// At shutdown, after releasing exit signs
boards.dispose();
painter.dispose();
```

The worker loads fonts once and posts ImageBitmaps. Only boards within 1,250 m ahead and 35 m behind retain textures, and only those within 525 m ahead draw. Two draws per visible board. A phone bulletin uses 768 × 224 pixels. Unlit paint responds to beam setting and distance using an approximation, without ray-tested occlusion. Lighting on printed faces is baked. The shared road owner still needs to keep trees clear around these placements.

## Check

Run `node examples/night-drive/ads/proof.mjs` at repository root. The preview mounts the adapter in memory on the real night road. It checks all distances and spacing, draws the entire [phone contact sheet](faces.jpg) in the worker, then captures the phone tier through the sedan windshield, using software WebGL 2 at 1280 × 720. These are component checks, without any changes to the shared entry point.

![Glimmerjack's, 160 miles](bug-84-160.jpg)
![All night breakfast](dot-242-2.jpg)
![Motel](inn-240-6.jpg)

Road data © OpenStreetMap contributors, Overture Maps Foundation. The fictional business names were checked with exact phrase searches as a creative screen. Check again before release.

### More on the ten-mile stretch

Unlit boards seen on high beams

![Barn](steak-240-4.jpg)
![Fireworks](fire-225-17.jpg)
![Gas ahead](fuel-240-1.4.jpg)

Floodlights on low beams

![Fuel three miles](fuel-242-3.jpg)
![Fuel under a mile](fuel-242-0.9.jpg)
![Diner turn](dot-242-0.45.jpg)
![Rooms in two miles](inn-240-2.jpg)
![Steakhouse turn](steak-240-0.7.jpg)
