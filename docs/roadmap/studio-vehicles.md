# Make a vehicle in Studio

In a project, choose **Edit in Studio**, **New**, then **Vehicle designer**. Try **Dune** for a pickup. Choose a different kind for a bus, a tanker or a motorcycle. The six pictures are starting points. The list has all 18 kinds.

## Fit the body

Drag the arrow on the nose sideways for length, the roof arrow vertically for height and **R** vertically for tire radius. Drag the background to turn the view. Use **Hide dots** for a clean view and **Reset view** to face the front corner again.

**Undo** takes back one whole drag. Try the sliders for smaller changes. Length can limit axle spacing. Height can limit tire radius. Check a setting before **Roll dice** to keep it. Choose **Realistic** or **Curbside**, then adjust the paint, accent and trim. Some bodies have no accent panel.

**Near** is the working view. **Far** shows the model used at a distance. **Close** is available for the sedan, coupe, crossover, SUV, pickup, delivery van and day cab. Compact, police and minivan also have Close detail. While dragging, Studio uses Near. Release the handle to see the selected detail again.

## Try the slalom

Choose **Test drive**. Use the arrows or W, A, S and D. On a phone hold **Gas** and steer with a second finger. **Brake** reverses once you stop. Weave past the orange cones. **End drive** keeps your changes.

Studio uses the engine's arcade vehicle controls on a flat test ground. Mass changes acceleration and axle spacing changes steering. The cones are markers. This is a single rigid body, including for a truck and trailer. There is no articulated trailer joint.

Choose **Side view** on the slalom to watch the wheels. Try a van, a pickup and a long truck. Roll forward and reverse. At rest, steer left and right. The front wheels turn while the rear axles stay aligned. Choose **Chase view** to return. Drive uses Near to bound the number of vertices updated on phones. Leaving the slalom restores your selected detail. GLB export remains a still model.

## Keep the result

Give the vehicle a name and choose **Save vehicle**. Select it in **Assets** to **Edit vehicle** again or **Place in scene**. Placing it adds a model. It does not make it the scene's driving character.

**Export GLB** writes the model to a file. **Open GLB** reads the design from one of these files. Use Studio's regular import for other models. Opening a design inside an existing vehicle edit changes that asset when you save. Start a new vehicle for a separate copy.

The file uses metres, with +Y up and +Z forward. Its default scene shows one mesh. The optional `MSFT_lod` extension lists the other levels, in order of decreasing detail. A reader without that extension can still display the first mesh. Each node's extras describe its collision box, axles, seats and lamps. The settings and first level's measurements are under `asset.extras.fresnelVehicle`. Reopening regenerates the meshes from those settings.

## Use the rules in code

The package exposes the generator under its experimental entry point. It returns typed arrays. Make one model when the design changes and reuse it for each frame.

```ts
import { vehicleRules } from 'fresnel-engine/experimental';

const shape = vehicleRules.rollVehicleMeasures('pickup', 841);
const truck = vehicleRules.buildVehicle('pickup', shape, {
  lod: 'near',
  look: 'realistic',
  trimHex: 0x244050,
});
console.log(truck.combined.triangleCount, truck.metadata.collisionBox);
const wheels = vehicleRules.wheelPose(truck);
wheels.set(3.2, 0.15); // Signed travel in metres from the start, steering in radians.
```

Bind `wheels.positions` and `wheels.normals` once in place of the merged position and normal arrays. Call `set` each step and mark the attributes dirty. Each axle rolls by its own radius. Brake calipers follow steering alone. The source arrays remain available for sharing.

The merged buffer is one draw with opaque glass. Use the separate body and glass buffers for translucent windows. The test drive and GLB use the merged buffer.
