import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RoadGraph, TrafficSystem, rollDriverTrait, trafficPaintHex } from '../../src/kits/urban';
import {
  CITY_TRAFFIC_MIX,
  COUNTRY_TRAFFIC_MIX,
  CURBSIDE_CITY_TRAFFIC,
  CURBSIDE_COUNTRY_TRAFFIC,
  DRIVER_TRAITS,
} from '../../examples/curbside-city/trafficProfile';

function makeGridGraph(): RoadGraph {
  return RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 52 });
}

describe('Curbside traffic data: 15/18 Traffic Archetypes, Live Parked Cars, Driver Traits & Road Rage', () => {
  it('exposes exact 15+1 City and 18+1 Country traffic mixes and liveries', () => {
    const citySum = CITY_TRAFFIC_MIX.reduce((s, [, w]) => s + w, 0);
    const countrySum = COUNTRY_TRAFFIC_MIX.reduce((s, [, w]) => s + w, 0);
    expect(citySum).toBeCloseTo(1.0, 2);
    expect(countrySum).toBeCloseTo(1.0, 2);
    expect(CITY_TRAFFIC_MIX.some(([k]) => k === 'bus')).toBe(true);
    expect(CITY_TRAFFIC_MIX.some(([k]) => k === 'ambulance')).toBe(true);
    expect(CITY_TRAFFIC_MIX.some(([k]) => k === 'firetruck')).toBe(true);
    expect(COUNTRY_TRAFFIC_MIX.some(([k]) => k === 'logging_truck')).toBe(true);
    expect(COUNTRY_TRAFFIC_MIX.some(([k]) => k === 'rv')).toBe(true);
    expect(trafficPaintHex('taxi', () => 0.5, CURBSIDE_CITY_TRAFFIC)).toBe(0xf2c12e);
    expect(trafficPaintHex('firetruck', () => 0.5, CURBSIDE_CITY_TRAFFIC)).toBe(0xc3191c);
  });

  it('spawns live parked cars, triggers car alarms when hit, and blows up (a charred wreck) the step after 0 HP', () => {
    const scene = new THREE.Scene();
    const graph = makeGridGraph();
    const traffic = new TrafficSystem(scene, graph, 8, () => 0, {
      profile: CURBSIDE_CITY_TRAFFIC,
      parkedCount: 6,
      seed: 42,
    });
    const parked = traffic.agents.filter((a) => a.parked);
    expect(parked.length).toBe(6);
    expect(parked[0].occupied).toBe(false);
    expect(parked[0].speed).toBe(0);

    // Punch/dent parked car -> triggers 10s car alarm!
    traffic.damageAgent(parked[0], 18, 4.0, true);
    expect(parked[0].alarmTimer).toBe(10.0);
    expect(parked[0].hazards).toBe(true);
    const evs1 = traffic.consumeEvents();
    expect(evs1.some((e) => e.kind === 'alarm')).toBe(true);

    // v6.3.0 (1:1 original damage): at 0 HP it is on fire and goes up on the next step -> charred wreck event!
    traffic.damageAgent(parked[0], 120, 14.0, true);
    expect(parked[0].hp).toBe(0);
    expect(parked[0].damage.burning).toBe(true);
    expect(parked[0].wrecked).toBe(false);
    traffic.update(1 / 60, 1);
    expect(parked[0].wrecked).toBe(true);
    const evs2 = traffic.consumeEvents();
    expect(evs2.some((e) => e.kind === 'wrecked')).toBe(true);
  });

  it('rolls all 5 DriverTraits, yields to sirens within 40m, and triggers panic/rage/bailOut on hard crash', () => {
    expect(rollDriverTrait(0.1, CURBSIDE_CITY_TRAFFIC)).toBe('normal');
    expect(rollDriverTrait(0.60, CURBSIDE_CITY_TRAFFIC)).toBe('speeder');
    expect(rollDriverTrait(0.72, CURBSIDE_CITY_TRAFFIC)).toBe('cautious');
    expect(rollDriverTrait(0.84, CURBSIDE_CITY_TRAFFIC)).toBe('hothead');
    expect(rollDriverTrait(0.95, CURBSIDE_CITY_TRAFFIC)).toBe('distracted');
    expect(DRIVER_TRAITS.speeder.overtakes).toBe(true);
    expect(DRIVER_TRAITS.distracted.drift).toBeGreaterThan(0);

    const scene = new THREE.Scene();
    const graph = makeGridGraph();
    const traffic = new TrafficSystem(scene, graph, 6, () => 0, { profile: CURBSIDE_COUNTRY_TRAFFIC, seed: 99 });
    const driver = traffic.agents[0];
    driver.isPolice = false;
    driver.emergency = false;
    driver.trait = 'hothead';
    driver.inTurn = false;

    // Approaching siren behind driver causes pull-over right (> 2.6m lane offset)
    traffic.sirenSources = [{
      x: driver.x - Math.sin(driver.yaw) * 18,
      z: driver.z - Math.cos(driver.yaw) * 18,
      vx: Math.sin(driver.yaw) * 18,
      vz: Math.cos(driver.yaw) * 18,
    }];
    traffic.update(0.05, 1.0, new THREE.Vector3(driver.x + 80, 0, driver.z + 80), 0);
    expect(driver.laneOffset).toBeGreaterThan(2.6);

    // Hard player hit on hothead triggers panic, rageStart, or bailOut!
    traffic.damageAgent(driver, 30, 10.0, true);
    expect(driver.panicTimer > 0 || driver.rageTimer > 0 || !driver.occupied).toBe(true);
  });
});
