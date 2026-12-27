import { checkTownRoads, emptyTown, planTown, type TownDocument, type TownSettings } from '../../src/experimental/town';
import { roadStyles, type RoadAlignment, type RoadDesign } from '../../src/experimental/worldRoads';
import type { StudioTile } from '../../src/experimental/worldTiles';

export function valleyRoads(): RoadDesign[] {
  const road = (id: string, style: string, xyz: number[][]) => ({
    id,
    style: { ...roadStyles[style] },
    points: xyz.map(([x, y, z]) => ({ x, y, z })),
  });
  return [
    road('R1', 'Street', [
      [-54, 0, 8],
      [-32, 0, 1],
      [-11, 0, 0],
      [6, 0, 0],
      [30, 5, 5],
      [52, 0, 14],
    ]),
    road('R2', 'Lane', [
      [-8, 0, -54],
      [-4, 0, -22],
      [-4, 0, 15],
      [5, 0, 52],
    ]),
    road('R3', 'Ridge', [
      [-51, 0, -32],
      [-26, -6, -29],
      [1, -6, -32],
      [27, 0, -34],
      [52, 0, -24],
    ]),
  ];
}

/** One transaction per gesture. Only source paths are stored, never graded tiles. */
export class RoadProject {
  private past: TownDocument[] = [];
  private future: TownDocument[] = [];
  private next = 1;
  document: TownDocument;
  plan: ReturnType<typeof planTown>;
  get designs() {
    return this.document.roads;
  }
  get layout() {
    return this.plan.layout;
  }
  get town() {
    return this.document.town;
  }
  constructor(
    readonly source: StudioTile[],
    initial = valleyRoads(),
    town = emptyTown(),
  ) {
    this.document = structuredClone({ roads: initial, town });
    this.plan = planTown(this.source, this.document);
  }
  newId() {
    while (this.designs.some((d) => d.id === 'R' + this.next)) this.next++;
    return 'R' + this.next++;
  }
  private apply(doc: TownDocument) {
    this.plan = planTown(this.source, doc);
    this.document = doc;
  }
  edit(change: (copy: RoadDesign[], town: TownSettings) => void) {
    const before = this.document,
      copy = structuredClone(before);
    change(copy.roads, copy.town);
    copy.town.fronts = copy.town.fronts.filter((f) => copy.roads.some((r) => r.id === f.road));
    if (JSON.stringify(before) === JSON.stringify(copy)) return;
    checkTownRoads(copy.roads, before.roads);
    this.apply(copy);
    this.past.push(before);
    if (this.past.length > 80) this.past.shift();
    this.future.length = 0;
  }
  get canUndo() {
    return !!this.past.length;
  }
  get canRedo() {
    return !!this.future.length;
  }
  undo() {
    if (this.canUndo) {
      this.future.push(this.document);
      this.apply(this.past.pop()!);
    }
  }
  redo() {
    if (this.canRedo) {
      this.past.push(this.document);
      this.apply(this.future.pop()!);
    }
  }
}

/** Only steep faces whose centroid is within a bore can form a curtain. */
export function tunnelOpening(roads: RoadAlignment[], x: number, z: number) {
  return roads.some(({ style, line }) => {
    const limit = style.width / 2 + style.sidewalk + 0.6;
    return line.some((p) => p.section === 'tunnel' && (p.x - x) ** 2 + (p.z - z) ** 2 <= limit ** 2);
  });
}
