import {
  modelCost,
  modelSize,
  type ModelPlacement,
  type ModelTown,
} from "./townModels";
import { pointInPolygon } from "../../src/world/cityMap";
import { centreLine, closest, xy, type Point } from "./curbsideMaker";
import { destinations, timingIssues, tooShort } from "./jobFields";
import { gateName, stepPoint, type Group } from "./curbsideTasks";

export interface MapWarning {
  text: string;
  point: Point;
  road?: string;
  activity?: { group: Group; index: number; gate: number };
}
/** What an edit brought: warnings the map had before it, as it ships, are nobody's to mend. */
export function newWarnings(m: ModelTown, before?: ModelTown): MapWarning[] {
  const id = (w: MapWarning) => [w.text, w.point.x, w.point.z].join();
  const known = new Set(before && checkTown(before).map(id));
  return checkTown(m).filter((w) => !known.has(id(w)));
}
/** Ground a car can drive on beside the roads. */
const DRIVABLE = new Set(["carpark", "gravel", "dirt"]);
/** How far off the carriageway a race gate may stand and still be driven through from it (the game counts 6.4 m), m. */
const GATE_REACH = 3;

/** Advice about the actual directed graph. A dead end with room to turn back is legal. */
export function checkTown(m: ModelTown): MapWarning[] {
  const warnings: MapWarning[] = [];
  const spawn = m.places.spawn;
  const models = modelCost(m);
  // Allow for the rest of the scene. This is a conservative estimate with every placement visible.
  if (models.draws > 60 || models.triangles > 150000)
    warnings.push({
      text:
        "Heavy for a phone · models alone add " +
        models.draws +
        " draws and " +
        models.triangles.toLocaleString() +
        " triangles. Use fewer copies or simpler models.",
      point: m.townModels![0],
    });
  if (models.pictures > 96e6)
    warnings.push({
      text:
        "Heavy for a phone · the pictures in the models need " +
        Math.round(models.pictures / 1e6) +
        " MB of memory. Use smaller ones.",
      point: m.townModels![0],
    });
  for (const source of m.modelSources ?? [])
    if (!source.credit?.trim())
      warnings.push({
        text: source.name + " · say who made it, and under which license",
        point: m.townModels!.find((p) => p.id === source.id) ?? spawn,
      });
  /** Whether the point is inside the solid box the game puts around a model. */
  const solid = (m.townModels ?? [])
    .filter((p) => p.solid)
    .map((p) => ({ p, source: m.modelSources!.find((a) => a.id === p.id)! }))
    .map(({ p, source }) => ({
      p,
      name: source.name,
      size: modelSize(source),
    }));
  const inModel = (
    q: Point,
    { p, size }: { p: ModelPlacement; size: { w: number; d: number } },
  ) => {
    const dx = q.x - p.x,
      dz = q.z - p.z,
      c = Math.cos(p.heading),
      s = Math.sin(p.heading);
    return (
      Math.abs(dx * c - dz * s) < (size.w * p.scale) / 2 &&
      Math.abs(dx * s + dz * c) < (size.d * p.scale) / 2
    );
  };
  const roads = m.roads.edges
    .filter((e) => !e.access || String(e.access) === "open")
    .map((e) => ({ e, line: centreLine(m, e) }));
  const nearest = (p: Point) => {
    let road: (typeof roads)[number] | undefined,
      distance = Infinity;
    for (const r of roads) {
      const d = closest(r.line, p).dist - r.e.width / 2;
      if (d < distance) {
        road = r;
        distance = d;
      }
    }
    return { road, distance };
  };
  const start = nearest(spawn);
  const reached = new Set<string>();
  if (start.road) {
    const { a, b, lanes } = start.road.e;
    if (lanes[0]) reached.add(b);
    if (lanes[1]) reached.add(a);
  }
  let before = -1;
  while (before !== reached.size) {
    before = reached.size;
    for (const {
      e: { a, b, lanes },
    } of roads) {
      if (lanes[0] && reached.has(a)) reached.add(b);
      if (lanes[1] && reached.has(b)) reached.add(a);
    }
  }
  const reachable = (r: (typeof roads)[number]) =>
    r === start.road ||
    !!(
      (r.e.lanes[0] && reached.has(r.e.a)) ||
      (r.e.lanes[1] && reached.has(r.e.b))
    );
  const inBuilding = (p: Point) =>
    m.lots.some((l) => {
      const dx = p.x - l.x,
        dz = p.z - l.z,
        c = Math.cos(l.rot),
        s = Math.sin(l.rot);
      return (
        Math.abs(dx * c - dz * s) < l.w / 2 &&
        Math.abs(dx * s + dz * c) < l.d / 2
      );
    });
  /** The ground there: of two that overlap, the later one lies on top. */
  const ground = (p: Point) =>
    m.surfaces.filter((s) => pointInPolygon(s.poly, p.x, p.z)).at(-1)?.kind;
  function blocked(p: Point) {
    if (inBuilding(p)) return "inside a building";
    if (solid.some((box) => inModel(p, box))) return "inside a solid model";
    const { road, distance } = nearest(p);
    if (!road) return "no open road";
    if (!(road.e.deck && distance <= 0)) {
      const kind = ground(p);
      if (!kind || kind === "water" || kind === "mountain") return "off land";
    }
    if (!reachable(road)) return "no route from the start";
    if (distance > 24) return "far from a drivable road";
  }
  /** Why no car gets through a race gate. A marker for a job may stand in a park, a gate has to be driven through. */
  function shut(p: Point) {
    if (inBuilding(p)) return "inside a building, where no car can drive";
    if (solid.some((box) => inModel(p, box)))
      return "inside a solid model, where no car can drive";
    const near = roads.filter(
      (r) => closest(r.line, p).dist - r.e.width / 2 <= GATE_REACH,
    );
    if (near.some(reachable)) return;
    if (near.length) return "on a road that is not joined to the start";
    const kind = ground(p);
    if (kind === "water") return "in the water, where no car can drive";
    if (kind === "mountain") return "on a mountain, where no car can drive";
    if (!kind) return "off the land, where no car can drive";
    if (!DRIVABLE.has(kind)) return "off the road, where no car can drive";
    return blocked(p);
  }
  const first = blocked(spawn);
  if (first) warnings.push({ text: "Start · " + first, point: spawn });
  for (const box of solid) {
    const road = roads.find(({ line }) =>
      line.some((b, i) => {
        const a = line[i - 1] ?? b,
          n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3);
        for (let k = 0; k <= n; k++) {
          const t = n && k / n;
          if (
            inModel({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }, box)
          )
            return true;
        }
        return false;
      }),
    );
    if (road)
      warnings.push({
        text: box.name + " · solid, and blocks " + road.e.id,
        point: box.p,
      });
  }
  const c = m.content;
  function target(
    group: Group,
    index: number,
    gate: number,
    name: string,
    p: Point,
    why = blocked(p),
  ) {
    if (why)
      warnings.push({
        text: name + " · " + why,
        point: p,
        activity: { group, index, gate },
      });
  }
  c?.jobs?.forEach((j, i) =>
    j.steps.forEach((s, k) => {
      const p = stepPoint(c, s);
      for (const issue of [
        ...timingIssues(j, k),
        ...tooShort(c, j, k, [spawn.x, spawn.z]),
      ])
        warnings.push({
          text: j.title + " step " + (k + 1) + " · " + issue,
          point: p ? xy(p) : spawn,
          activity: { group: "jobs", index: i, gate: k },
        });
      for (const pt of destinations(c, j, k))
        target(
          "jobs",
          i,
          k,
          j.title + " step " + (k + 1),
          xy(pt),
          s.kind === "race" ? shut(xy(pt)) : blocked(xy(pt)),
        );
    }),
  );
  c?.races?.forEach((r, i) =>
    r.points.forEach((p, k) =>
      target(
        "races",
        i,
        k,
        r.name + " " + gateName(k, r.points.length).toLowerCase(),
        xy(p),
        shut(xy(p)),
      ),
    ),
  );
  for (const group of ["payphones", "frenzies"] as const)
    c?.[group]?.forEach((p, i) => target(group, i, 0, p.id, p));
  for (const r of roads) {
    if (!reachable(r))
      warnings.push({
        text: r.e.id + " · disconnected road",
        road: r.e.id,
        point: r.line[0],
      });
    else if (!r.e.lanes[0] || !r.e.lanes[1]) {
      const end = r.e.lanes[0] ? r.e.b : r.e.a;
      if (
        !roads.some(
          ({ e }) => (e.a === end && e.lanes[0]) || (e.b === end && e.lanes[1]),
        )
      )
        warnings.push({
          text: r.e.id + " · no way out",
          road: r.e.id,
          point: r.e.lanes[0] ? r.line[r.line.length - 1] : r.line[0],
        });
    }
  }
  // A local density flag, not a prediction of frame time or geometry after batching.
  const cells = new Map<string, number>();
  for (const p of [...m.props, ...m.lots]) {
    const key = Math.floor(p.x / 80) + "," + Math.floor(p.z / 80);
    const count = (cells.get(key) ?? 0) + 1;
    cells.set(key, count);
    if (count === 151)
      warnings.push({
        text: "Over 150 objects in one block · check phone speed",
        point: p,
      });
  }
  return warnings;
}
