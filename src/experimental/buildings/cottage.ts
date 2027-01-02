import { ageing, details } from './history';
import { allAtOnce, type Steps } from '../../core/steps';
import { cottageRecipe, frame, timberPlan, type CottageRecipe, type HouseLayout } from './layout';
import { buildingBudgets, Surfaces, type BuildingStyle, type Distance, type HouseMesh } from './surface';
import { thatch, xyz } from './roof';
import { elevations } from './joinery';

function* timber(r: CottageRecipe, p: HouseLayout, level: Distance): Steps<HouseMesh> {
  const m = new Surfaces();
  if (level === 3) {
    const size = p.width + p.depth + 2 * r.overhang;
    m.plane(xyz, 'portrait', -size / 2, 0, size / 2, p.height + r.rise + 1, 0);
  } else {
    const { width: w, depth: d } = p;
    m.box(xyz, 'floor', -w / 2, -0.22, w / 2, 0, -d / 2, d / 2, 0.69, true);
    if (level < 2) yield* elevations(m, r, p, level === 0);
    else
      for (const side of p.sides) {
        const f = frame(w, d, side.side);
        m.plane(f, 'facade', -side.length / 2, 0, side.length / 2, p.height, 0, 1, side.side);
      }
    yield 'floor and walls';
    thatch(m, r, level);
    if (r.history) {
      const { shade } = ageing(r.history);
      for (const f of m.data.panels) f.tone *= shade;
      details(r.history,r.seed,level,buildingBudgets[level]-m.data.triangles,m.data.panels.map(f=>f.corners),
        (points,paint,k)=>m.face(paint,points,k),m.data.panels.map(f=>f.paint));
    }
    yield 'roof';
  }
  if (m.data.triangles > buildingBudgets[level]) throw Error('House exceeds distance budget ' + level);
  return m.data;
}
export const timberCottage: BuildingStyle<CottageRecipe> = {
  generation: 1,
  recipe: cottageRecipe,
  plan: timberPlan,
  mesh: timber,
};
export interface BuiltHouse<R> {
  recipe: R;
  generation: number;
  plan: HouseLayout;
  levels: [HouseMesh, HouseMesh, HouseMesh, HouseMesh];
}
export function* houseSteps<R>(style: BuildingStyle<R>, input?: Partial<R>): Steps<BuiltHouse<R>> {
  const r = style.recipe(input);
  const plan = yield* style.plan(r);
  const levels: HouseMesh[] = [];
  for (const level of [0, 1, 2, 3] as const) levels.push(yield* style.mesh(r, plan, level));
  return { recipe: r, generation: style.generation, plan, levels: levels as BuiltHouse<R>['levels'] };
}
export function buildCottage(input?: Partial<CottageRecipe>) {
  return allAtOnce(houseSteps(timberCottage, input));
}
