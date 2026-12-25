# Curbside's sea, boats and bridges, on a Quadro P1000

[Documentation](../README.md) · [Curbside's places](../curbside-places.md) · [The machine, measured before](HARDWARE_REPORT_QUADRO_P1000.md)

WebGPU. GPU milliseconds are medians from timestamp queries. All of it was measured **before the bridges were rebuilt** for 0.102.0, on a machine busy with other work (load 7 to 12 on 6 cores), so read it as a size, not as a promise. Nothing here was measured on a phone.

## The sea alone

The same view with the sea on and off in alternate frames, whole frame in milliseconds.

| View | With | Without | Difference between pairs |
|---|---:|---:|---:|
| Low Key, `high`, day | 16.0 | 15.9 | +0.8 |
| Low Key pier, `high`, storm | 17.6 | 18.4 | −0.8 |
| City harbour, `high`, day | 23.6 | 25.1 | +0.1 |
| Palmera, `high`, day | 14.8 | 16.7 | −0.8 |
| Low Key, `phone`, day | 10.4 | 9.5 | +0.6 |
| Low Key, `phone`, storm | 9.5 | 10.0 | +0.6 |
| Palmera, `phone`, day | 9.8 | 10.2 | −1.3 |

The sea costs less than the noise of the measurement.

## Whole towns on `high`, with boats, against 0.100.0

| Place | 0.100.0, GPU ms | With sea and boats, GPU ms |
|---|---:|---:|
| City | 14.42 | 13.68 |
| Low Key | 11.43 | 11.41 |
| Port Sterling | 10.53 | 10.47 |
| Test Lake | 11.35 | 10.98 |
| Palmera | 11.25 | 12.38 |
| Northridge (no sea) | 11.73 | 11.70 |
| Northpass (no sea) | 12.92 | 12.75 |

The lower numbers are the savings of [the `high` tier's pass](CURBSIDE_NIGHT_REPORT.md), which came in between: the sea did not make anything faster.

## Driving over the water while the next town is built

City to Low Key, 1280×720 on `high`: 9.62 ms on the GPU, 13.34 at the 95th percentile. 844×390 on `phone`: 2.07 ms, 3.26 at the 95th percentile. No pipelines compiled in play.
