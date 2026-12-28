# Which vehicle to use

Try the same turn at low and high speed in Night Round. The controls, the model you see and the body that collides are three separate choices.

## Start with the motion you need

| Use | Choice | What to supply |
| --- | --- | --- |
| A fast arcade chase | `stepVehicle` | A planar state, throttle, steering and an arcade specification |
| A car crossing uneven ground | `RoadVehicle` | Wheel and suspension settings and a ground query |
| A visible car in a small scene | `VehicleActor` | Scene, ground height and control state |
| Background road users | `TrafficSystem` | A connected road graph and the current player position |

## Check one input

This advances a sedan for one simulated second. The nose follows positive Z at heading zero. Heading is in radians and distances are metres.

```ts
import {
  ARCADE_SEDAN, createVehicleState, stepVehicle,
} from 'fresnel-engine/vehicles';

const car = createVehicleState(0, 0, 0);
const input = { throttle: 1, steer: 0, handbrake: false };
for (let i = 0; i < 60; i++) {
  stepVehicle(car, input, ARCADE_SEDAN, 1 / 60);
}
console.log(car.x, car.z);
```

Arcade steering is limited by sideways grip. Measure the radius at a known speed before changing steering response. A longer body needs a longer contact shape. Use the rear extent for following distance. Derive wheel rotation from signed distance divided by tire radius for each visible car.

## What costs time

A wheel model needs repeated ground samples. Give that work to the player and nearby vehicles first. A collision sweep catches fast crossings that one overlap test can miss. Hand over position, velocity and heading when a traffic car becomes a driven one. See [Traffic and crowds](traffic.md).
