# St. Clair after dark

![Canopy at 242](views/fuel.jpg)
![Diner](views/breakfast.jpg)
![Chapel](views/chapel.jpg)
![Pumps at 240](views/island.jpg)
![Motel](views/motel.jpg)
![Truck parking](views/parking.jpg)
![Steakhouse](views/steak.jpg)

## Road connection

```ts
import { createPlaceBuilder, canDrive, refuel } from './exits';
import { placeView } from './exits/view';
import { signPainter } from './ads';

const builder = createPlaceBuilder(service);
const painter = signPainter(phone); // can share with roadAds
const place = await builder.build('242-wb', phone ? 'phone' : 'high');
const view = await placeView(place, painter);
scene.add(view.group);
view.update(origin); // each floating origin change

// Test collision discs along the chassis before moving. Positions are absolute metres.
if (canDrive(place, nextPosition, 1)) carPosition = nextPosition;
if (holdingFill) fuel = refuel(place, carPosition, speed, fuel, capacity, dt);

// When this exit leaves the streaming window
view.dispose();
place.dispose();

// At shutdown
builder.dispose();
painter.dispose();
```

The worker builds meshes with Studio's Parts and transfers typed buffers. Positions, sign yaw and lamp locations already include rotation. The adapter applies only the origin shift. It uses batched, baked vertex lighting, procedural metre-scaled surfaces and depth-tested scatter. The returned light and window records also allow a host light pass. Avoid applying the same stationary contributions twice.

The local lot origin is the end of the off-ramp. Negative Z leads into the lot. The two front gaps sit at X = 0 and −60 m. Blockers, pump service areas and boundaries are local axis-aligned rectangles. Use `lotPoint` to transform a world point. Tests cover circling both diners and filling at 0.7 L/s below 0.2 m/s. The road owner handles the change from ramp driving to lot driving, back to the on-ramp and the fuel control. For exits without mapped ramps, the kit uses a nominal anchor 360 m along and 40 m outside the highway. The service buildings are invented and the ground is level. Terrain grading and tree clearance belong to the host road.

## Verification

Run from the repository root.

```sh
node examples/night-drive/exits/check.mjs
node examples/night-drive/exits/proof.mjs
node examples/night-drive/exits/proof.mjs /tmp/exitgpu --webgpu
```

The first command checks both directions of the supplied route. The browser test uses the sedan eye and the actual worker, signs, collision data and phone geometry in an isolated lot. It measures draw calls without the car. The full unculled 242 lot has 18 draws and 22,890 triangles. The 240 lot has 20 draws and 25,422 triangles. Both include the sign faces and scatter. Screenshots are software renders at 1190 × 670. They do not establish hardware performance or a continuous highway-to-pump drive.

Road data © OpenStreetMap contributors, Overture Maps Foundation.
