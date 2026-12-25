# Curbside's wakes, `high` tier and headlights, on a Quadro P1000

[Documentation](../README.md) · [The machine, measured before](HARDWARE_REPORT_QUADRO_P1000.md)

GPU milliseconds from timestamp queries, WebGPU, 1280×720 on `high`, 844×390 on `phone`. The machine was busy with other work (load 4 to 13 on 6 cores), so only the GPU's own time is given. Repeated runs agreed within 0.04 ms.

## `high`, before and after the pass over it

| View | Before | After |
|---|---:|---:|
| City, night, rain | 15.04 | 13.21 |
| City, day | 14.14 | 12.47 |
| Northpass, day | 13.85 | 10.83 |
| Low Key, day | 11.38 | 9.88 |
| Palmera, day | 11.18 | 9.34 |

Nothing was switched off. What it was:

- The normals pre-pass no longer works out street lamps, fog and paving noise it throws away (`installPrePassSlim`).
- The ground and the paving are drawn after what stands on them, top layer first, so what is hidden is not shaded.
- Northpass's far woods are culled in a grid of 16: 340,000 triangles fewer.
- Puddles cost nothing where it is dry.

## Headlights

City, night, rain:

| | GPU ms |
|---|---:|
| `high` without headlights | 13.18 |
| Six cars' in every material | 18.68 |
| Six cars' once for the whole picture, at half size (`deferred`) | 13.68 |
| the same, and shadows in the player's beams | 14.70 |
| `phone` without | 2.92 |
| `phone`, three cars' in every material (`surface`) | 2.93 |

These were taken before the code was landed. Since then the player's beam shadows moved from a light in the scene to `HeadlightShadow`, the beams take their colour differently, and Northpass and Northridge paint their roads layer by layer again, because some lie over one another. None of it has been measured again, so `high` in Northpass may cost more than the table says.

The City with its power out, on `high`:

![A dark street lit by the headlights of a few cars, from behind the car and from above](curbside-night/lights-out-high.webp)

These two pictures and the wake's below are software-rendered, from the landed code.

## The wake

A car in shallow water leaves broken foam and spray instead of a smooth wave. It is part of the ground's shader and the shared particles, and adds one draw while something is spraying. Low Key's beach at 60 km/h on `phone`, by day and at night:

![A car driving along the beach by day and at night, broken foam behind it](curbside-night/wake-phone.webp)
