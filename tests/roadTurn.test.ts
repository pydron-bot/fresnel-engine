import { describe, expect, it } from 'vitest';
import { onRoadTurn, planRoadTurn, toNextGear, type TurnSpot } from '../src/ai/roadTurn';
import { REAR_AXLES, VEHICLE_BODIES } from '../examples/curbside-city/vehicles';

const LANE = 2.6;
const vehicles = Object.entries(VEHICLE_BODIES).map(([kind, body]) => ({
  kind,
  reach: body.reach,
  halfWidth: body.halfWidth,
  axle: (REAR_AXLES as Record<string, number | undefined>)[kind] ?? body.reach * 0.55,
}));

/** The furthest any corner of the vehicle gets off the middle of the road, m. */
const outside = (s: TurnSpot, reach: number, halfWidth: number): number =>
  Math.abs(s.x) + reach * Math.abs(Math.sin(s.turn)) + halfWidth * Math.abs(Math.cos(s.turn));

describe('turning round in the road', () => {
  for (const roadWidth of [6.5, 8.5, 11, 14, 18]) {
    it(`brings every vehicle back in the other lane, on its wheels all the way (road ${roadWidth} m)`, () => {
      for (const { kind, ...body } of vehicles) {
        const plan = planRoadTurn({ roadWidth, ...body });
        const end = plan.spots[plan.spots.length - 1];
        expect(Math.abs(end.x + LANE), kind).toBeLessThan(0.15);
        expect(Math.abs(end.turn - Math.PI), kind).toBeLessThan(0.05);
        for (let i = 1; i < plan.spots.length; i++) {
          const a = plan.spots[i - 1], b = plan.spots[i];
          // The rear axle only ever goes where it points: no sideways slide, no spin on the spot.
          const mid = (a.turn + b.turn) / 2;
          const ax = b.x + body.axle * Math.sin(b.turn) - a.x - body.axle * Math.sin(a.turn);
          const az = b.z - body.axle * Math.cos(b.turn) - a.z + body.axle * Math.cos(a.turn);
          expect(Math.abs(ax * Math.cos(mid) + az * Math.sin(mid)), kind).toBeLessThan(1e-6);
          expect(Math.hypot(ax, az), kind).toBeCloseTo(b.at - a.at, 6);
          expect(Math.abs(b.turn - a.turn) / (b.at - a.at), kind).toBeLessThan(1 / 3 + 1e-9);
        }
        // Those that turn into a road that ends by choice stay on it, but for a metre of verge beside a farm track.
        if (body.reach > 3.4) continue;
        const room = 0.15 + (roadWidth >= 11 ? roadWidth / 2 : Math.max(roadWidth / 2, body.reach + 1.9));
        expect(Math.max(...plan.spots.map((s) => outside(s, body.reach, body.halfWidth))), kind).toBeLessThan(room);
        expect(plan.shunts, kind).toBeLessThanOrEqual(roadWidth >= 11 ? 2 : 6);
      }
    });
  }

  it('takes a car round a wide road in one go and a narrow one in several', () => {
    const car = vehicles.find((v) => v.kind === 'sedan')!;
    expect(planRoadTurn({ roadWidth: 18, ...car }).shunts).toBe(0);
    expect(planRoadTurn({ roadWidth: 6.5, ...car }).shunts).toBeGreaterThan(0);
  });

  it('starts from where the vehicle is, backing up first when told to', () => {
    const car = vehicles.find((v) => v.kind === 'van')!;
    const plan = planRoadTurn({ roadWidth: 14, ...car, from: 1.4, turned: 0.2, backUp: 6 });
    expect(plan.spots[0]).toMatchObject({ at: 0 });
    expect(plan.spots[0].x).toBeCloseTo(1.4);
    expect(plan.spots[0].turn).toBeCloseTo(0.2);
    expect(plan.behind).toBeLessThan(-6 - car.reach + 0.4);
    // Straightening up as it goes, not swinging wider.
    expect(Math.abs(plan.spots[30].turn)).toBeLessThan(0.1);
    expect(plan.ahead).toBeLessThan(planRoadTurn({ roadWidth: 14, ...car, from: 1.4, turned: 0.2 }).ahead - 4);
  });

  it('is read back evenly between its spots, to the next change of gear and past its end', () => {
    const plan = planRoadTurn({ roadWidth: 8.5, ...vehicles.find((v) => v.kind === 'sedan')! });
    const spot = {} as TurnSpot;
    let was = { ...onRoadTurn(plan, 0, spot) };
    for (let s = 0.05; s < plan.length; s += 0.05) {
      onRoadTurn(plan, s, spot);
      expect(Math.hypot(spot.x - was.x, spot.z - was.z)).toBeLessThan(0.12);
      was = { ...spot };
    }
    let s = 0, gears = 0;
    while (s < plan.length - 1e-6 && gears < 50) {
      s += toNextGear(plan, s) + 1e-7;
      gears++;
    }
    expect(gears - 1).toBe(plan.shunts);
    const out = { ...onRoadTurn(plan, plan.length + 5, spot) };
    expect(out.z).toBeCloseTo(plan.spots[plan.spots.length - 1].z - 5, 5);
    expect(out.turn).toBeCloseTo(Math.PI);
  });
});
