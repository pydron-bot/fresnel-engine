# Traffic and crowds

Watch a junction in Curbside. Check where a vehicle stops when someone walks across the lane. A red signal and a busy crossing are separate reasons to stop.

## Prove the roads join

This block uses your `scene` and `heightAt` function. It starts with a repeatable grid. Use `RoadGraph.fromNetwork` when you have your own node and edge data.

```ts with=scene
import { SeededRandom } from 'fresnel-engine';
import {
  RoadGraph, TrafficSystem, SidewalkCrowdSim,
} from 'fresnel-engine/urban';

const roads = RoadGraph.createGrid({ cols: 6, rows: 6, spacing: 48 });
console.log(roads.findPath(0, roads.nodes.length - 1));
const random = new SeededRandom(42);
const traffic = new TrafficSystem(scene, roads, 24, heightAt, {
  parkedCount: 6, rng: () => random.next(),
});
const crowd = new SidewalkCrowdSim(roads, 60, { seed: 7 });
traffic.crossingBusyPredicate = edge => crowd.isEdgeCrossingBusy(edge);
```

## Advance both simulations

Update pedestrians and traffic from the same fixed clock, local player state and collision world. Pass the hour to the crowd and night amount to traffic. Read `traffic.consumeEvents()` once and share the result. Give each source of randomness its own stream if adding pedestrians must leave the sequence of cars unchanged.

For a route line use `findRoutePoints`. For nearby roads use `edgesNear`. Test an isolated node, a dead end and a blocked crossing. Two road meshes can meet visually without a graph edge between them.

## Bound the work

Cache routes until the destination or connectivity changes. Avoid finding a path per person per frame. A road graph only knows lanes and junctions. For walking across an open plaza, use [navigation](../roadmap/navigation.md).
