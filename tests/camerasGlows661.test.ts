/**
 * v6.6.1: the demo's first-person look and hood view, chase framing by vehicle size, and car-light glows that read
 * right from a low camera (facing lights, grazing fade, soft quad edges).
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GameCameraRig, GLOW, GlowSprites } from '../src/index';
import { drawCarLights, type CarDims, type LitCar } from '../src/kits/vehicles/index';
import {
  CAR_PITCH_DOWN,
  CAR_PITCH_UP,
  CAR_YAW,
  FOOT_PITCH,
  RECENTRE_AFTER,
  chaseFraming,
  hoodEye,
  stepLook,
  type LookState,
} from '../examples/curbside-city/firstPersonLook';

const DT = 1 / 60;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const SEDAN: CarDims = { halfWidth: 0.95, front: 2.2, rear: 2.2, height: 1.5, lampX: 0.6 };
const BUS: CarDims = { halfWidth: 1.3, front: 5.6, rear: 5.6, height: 3.3, lampX: 0.9 };
const SCOOTER: CarDims = { halfWidth: 0.4, front: 0.9, rear: 0.9, height: 1.2, lampX: 0.1 };

describe('v6.6.1 first-person look', () => {
  it('on foot: free yaw, pitch clamped either way', () => {
    const s: LookState = { yaw: 0, pitch: 0, idle: 0 };
    stepLook(s, 1.2, 0, DT, null);
    expect(s.yaw).toBeCloseTo(1.2, 6);
    for (let i = 0; i < 10; i++) stepLook(s, 2, 0.5, DT, null);
    expect(Math.abs(s.yaw)).toBeLessThanOrEqual(Math.PI);
    expect(s.pitch).toBeCloseTo(FOOT_PITCH, 6);
    stepLook(s, 0, -10, DT, null);
    expect(s.pitch).toBeCloseTo(-FOOT_PITCH, 6);
  });

  it('in a vehicle: looks round within limits of the nose, holds while looked, eases back ahead once left alone', () => {
    const heading = 0.7;
    const ahead = heading + Math.PI;
    const s: LookState = { yaw: ahead, pitch: 0, idle: 0 };
    stepLook(s, 5, 2, DT, heading);
    expect(wrap(s.yaw - ahead)).toBeCloseTo(CAR_YAW, 6);
    expect(s.pitch).toBeCloseTo(CAR_PITCH_UP, 6);
    stepLook(s, 0, -5, DT, heading);
    expect(s.pitch).toBeCloseTo(-CAR_PITCH_DOWN, 6);
    // Left alone (no input) it holds for RECENTRE_AFTER s: no snapping back between mouse moves.
    stepLook(s, -1, 0, DT, heading);
    const held = wrap(s.yaw - ahead);
    for (let t = 0; t < RECENTRE_AFTER - 0.1; t += DT) stepLook(s, 0, 0, DT, heading);
    expect(wrap(s.yaw - ahead)).toBeCloseTo(held, 6);
    for (let t = 0; t < 3; t += DT) stepLook(s, 0, 0, DT, heading);
    expect(Math.abs(wrap(s.yaw - ahead))).toBeLessThan(0.02);
    expect(Math.abs(s.pitch)).toBeLessThan(0.01);
  });

  it('the hood eye sits at the nose, up the front by the vehicle; ridden ones look over the bars', () => {
    const e = { x: 0, y: 0, z: 0 };
    hoodEye(SEDAN, null, e);
    expect(e.z).toBeGreaterThan(SEDAN.front);
    expect(e.y).toBeGreaterThan(0.8);
    expect(e.y).toBeLessThan(SEDAN.height);
    hoodEye(BUS, null, e);
    expect(e.z).toBeGreaterThan(BUS.front);
    expect(e.y).toBeGreaterThan(1.8);
    hoodEye(SCOOTER, { x: 0, y: 0.7, z: -0.1 }, e);
    expect(e.y).toBeCloseTo(0.7 + 0.82, 6);
    expect(e.z).toBeGreaterThan(-0.1);
  });
});

describe('v6.6.1 chase framing by vehicle size', () => {
  it('scales distance, look height and look-ahead with length and height', () => {
    const car = chaseFraming(SEDAN);
    const bus = chaseFraming(BUS);
    const bike = chaseFraming(SCOOTER);
    expect(car.scale).toBeCloseTo(1, 1);
    expect(bus.scale).toBeGreaterThan(1.8);
    expect(bike.scale).toBeLessThan(0.85);
    expect(bus.lookHeight).toBeGreaterThan(car.lookHeight);
    expect(bus.lookAhead).toBeGreaterThan(car.lookAhead);
  });

  it('the rig eases from one framing to another (a vehicle swap never jumps)', () => {
    const cam = new THREE.PerspectiveCamera(60, 1.6, 0.1, 500);
    const rig = new GameCameraRig(cam);
    rig.mode = 'chase';
    rig.yaw = Math.PI;
    rig.distance = 10;
    const pos = new THREE.Vector3();
    const target = { position: pos, yaw: 0, speed: 0, ...{ chaseScale: 1, lookHeight: 1.35, lookAhead: 1.3 } };
    for (let i = 0; i < 120; i++) rig.update(DT, target, 0, 0, 0);
    const near = cam.position.distanceTo(pos);
    const bus = chaseFraming(BUS);
    Object.assign(target, { chaseScale: bus.scale, lookHeight: bus.lookHeight, lookAhead: bus.lookAhead });
    let last = near;
    let maxStep = 0;
    for (let i = 0; i < 240; i++) {
      rig.update(DT, target, 0, 0, 0);
      const d = cam.position.distanceTo(pos);
      maxStep = Math.max(maxStep, Math.abs(d - last));
      last = d;
    }
    expect(last).toBeGreaterThan(near * 1.6);
    // No frame moves it more than ~0.4 m (a glide over a second or so, not a cut).
    expect(maxStep).toBeLessThan(0.4);
  });
});

describe('v6.6.1 car-light glows from any camera', () => {
  const lit = (over: Partial<LitCar> = {}): LitCar => ({ dims: SEDAN, x: 0, z: 0, sin: 0, cos: 1, heading: 0, floor: 0, beams: 1, brake: 1, speed: 15, siren: true, ...over });
  const normalOf = (g: GlowSprites, i: number) => {
    const m = new THREE.Matrix4();
    g.mesh.getMatrixAt(i, m);
    return new THREE.Vector3(m.elements[8], m.elements[9], m.elements[10]).normalize();
  };

  it('looking down (the original camera) every glow lies flat, as before', () => {
    const g = new GlowSprites(64);
    g.begin();
    g.setEye(0, 40, 6);
    drawCarLights(g, lit(), 0, 1);
    g.end();
    expect(g.drawn).toBeGreaterThan(5);
    for (let i = 0; i < g.drawn; i++) expect(normalOf(g, i).y).toBeGreaterThan(0.999);
  });

  it('from a low camera behind, the tail lights are glows at the lamps standing toward it; the road light stays flat', () => {
    const g = new GlowSprites(64);
    g.begin();
    g.setEye(0, 1.5, -12);
    drawCarLights(g, lit({ siren: false }), 0, 1);
    g.end();
    let facing = 0;
    let flat = 0;
    for (let i = 0; i < g.drawn; i++) {
      const shape = g.lookAt(i)[3];
      const n = normalOf(g, i);
      if (shape >= 8) {
        facing++;
        // Toward the camera (behind the car, -z), not up.
        expect(n.z).toBeLessThan(-0.6);
      } else {
        flat++;
        expect(n.y).toBeGreaterThan(0.999);
      }
    }
    // Two tail-light glows (the light trail, end-on from straight behind, fades out; the headlights' flares point the
    // other way, so they don't show through the car); the beam and the wet smear on the road.
    expect(facing).toBe(2);
    expect(flat).toBeGreaterThanOrEqual(2);
    // No full-width strip across the tail from down there.
    const bars = Array.from({ length: g.drawn }, (_, i) => g.lookAt(i)[3]).filter((s) => s === GLOW.bar);
    expect(bars.length).toBe(0);
  });

  it('a lamp shows from in front, from above, and not from behind', () => {
    const g = new GlowSprites(8);
    expect(g.lampFacing(0, 0.8, 2, 0, 1)).toBe(1);
    g.setEye(0, 1.5, 12);
    expect(g.lampFacing(0, 0.8, 2, 0, 1)).toBeCloseTo(1, 6);
    g.setEye(0, 1.5, -12);
    expect(g.lampFacing(0, 0.8, 2, 0, 1)).toBeCloseTo(0, 6);
    g.setEye(0, 40, 1);
    expect(g.lampFacing(0, 0.8, 2, 0, 1)).toBeCloseTo(1, 6);
  });

  it('seen from its own hood the car draws only its light on the road', () => {
    const g = new GlowSprites(64);
    g.begin();
    g.setEye(0, 0.9, 2.3);
    drawCarLights(g, lit({ siren: false, ownView: true }), 0, 1);
    g.end();
    for (let i = 0; i < g.drawn; i++) expect(g.lookAt(i)[3]).toBeLessThan(8);
    expect(g.drawn).toBe(2);
  });
});
