/**
 * All 25 Curbside Vehicle Archetype Specs (`examples/curbside-city/vehicles.ts`) — `v3.9.0`:
 * Per-archetype top speed, acceleration, grip, mass, max HP, paint palette & service role!
 */
import type { VehicleArchetype } from './economy';

export interface VehicleArchetypeSpec {
  id: VehicleArchetype;
  label: string;
  maxSpeed: number;
  accel: number;
  turnRate: number;
  maxHp: number;
  mass: number;
  defaultHex: number;
  serviceRole?: 'taxi' | 'fire' | 'tow' | 'icecream' | 'garbage' | 'police' | 'ambulance' | 'delivery';
  twoWheeler?: boolean;
  country?: boolean;
}

export const VEHICLE_ARCHETYPE_SPECS: Readonly<Record<VehicleArchetype, VehicleArchetypeSpec>> = {
  compact:       { id: 'compact',       label: 'Compact',       maxSpeed: 28, accel: 15, turnRate: 2.8, maxHp: 85,  mass: 0.85, defaultHex: 0x3b82f6 },
  sedan:         { id: 'sedan',         label: 'Sedan',         maxSpeed: 31, accel: 16, turnRate: 2.5, maxHp: 100, mass: 1.0,  defaultHex: 0x94a3b8 },
  van:           { id: 'van',           label: 'Van',           maxSpeed: 26, accel: 12, turnRate: 2.1, maxHp: 135, mass: 1.45, defaultHex: 0xe5e7eb },
  pickup:        { id: 'pickup',        label: 'Pickup',        maxSpeed: 30, accel: 15, turnRate: 2.3, maxHp: 130, mass: 1.35, defaultHex: 0xc86a2b },
  taxi:          { id: 'taxi',          label: 'Taxi Cab',      maxSpeed: 33, accel: 17, turnRate: 2.6, maxHp: 110, mass: 1.05, defaultHex: 0xf4c430, serviceRole: 'taxi' },
  sports:        { id: 'sports',        label: 'Sports GT',     maxSpeed: 42, accel: 23, turnRate: 2.9, maxHp: 95,  mass: 0.95, defaultHex: 0xc8342b },
  muscle:        { id: 'muscle',        label: 'Muscle V8',     maxSpeed: 39, accel: 22, turnRate: 2.6, maxHp: 120, mass: 1.18, defaultHex: 0x2563eb },
  limo:          { id: 'limo',          label: 'Stretch Limo',  maxSpeed: 32, accel: 14, turnRate: 1.8, maxHp: 155, mass: 1.65, defaultHex: 0x181c26 },
  police:        { id: 'police',        label: 'Police Cruiser',maxSpeed: 38, accel: 21, turnRate: 2.7, maxHp: 130, mass: 1.15, defaultHex: 0x111827, serviceRole: 'police' },
  police_suv:    { id: 'police_suv',    label: 'Police SUV',    maxSpeed: 35, accel: 19, turnRate: 2.4, maxHp: 165, mass: 1.5,  defaultHex: 0x111827, serviceRole: 'police' },
  swat:          { id: 'swat',          label: 'SWAT Enforcer', maxSpeed: 30, accel: 14, turnRate: 1.9, maxHp: 240, mass: 2.4,  defaultHex: 0x1e293b, serviceRole: 'police' },
  ambulance:     { id: 'ambulance',     label: 'Ambulance',     maxSpeed: 32, accel: 15, turnRate: 2.1, maxHp: 145, mass: 1.6,  defaultHex: 0xf8fafc, serviceRole: 'ambulance' },
  firetruck:     { id: 'firetruck',     label: 'Fire Engine',   maxSpeed: 29, accel: 13, turnRate: 1.7, maxHp: 250, mass: 2.8,  defaultHex: 0xc81e1e, serviceRole: 'fire' },
  garbage_truck: { id: 'garbage_truck', label: 'Garbage Truck', maxSpeed: 24, accel: 10, turnRate: 1.6, maxHp: 230, mass: 2.6,  defaultHex: 0x2f7a4a, serviceRole: 'garbage' },
  tow_truck:     { id: 'tow_truck',     label: 'Tow Truck',     maxSpeed: 29, accel: 14, turnRate: 2.2, maxHp: 170, mass: 1.8,  defaultHex: 0xea580c, serviceRole: 'tow' },
  ice_cream_van: { id: 'ice_cream_van', label: 'Ice Cream Van', maxSpeed: 25, accel: 12, turnRate: 2.1, maxHp: 125, mass: 1.4,  defaultHex: 0xf472b6, serviceRole: 'icecream' },
  bus:           { id: 'bus',           label: 'City Bus',      maxSpeed: 25, accel: 10, turnRate: 1.5, maxHp: 260, mass: 3.0,  defaultHex: 0x2563eb },
  scooter:       { id: 'scooter',       label: 'Delivery Moped',maxSpeed: 28, accel: 19, turnRate: 3.4, maxHp: 55,  mass: 0.35, defaultHex: 0xf97316, serviceRole: 'delivery', twoWheeler: true },
  cop_bike:      { id: 'cop_bike',      label: 'Police Bike',   maxSpeed: 39, accel: 24, turnRate: 3.5, maxHp: 70,  mass: 0.45, defaultHex: 0x111827, serviceRole: 'police', twoWheeler: true },
  logging_truck: { id: 'logging_truck', label: 'Logging Truck', maxSpeed: 24, accel: 10, turnRate: 1.5, maxHp: 260, mass: 3.1,  defaultHex: 0x7c2d12, country: true },
  wagon:         { id: 'wagon',         label: 'Country Estate',maxSpeed: 30, accel: 15, turnRate: 2.4, maxHp: 110, mass: 1.1,  defaultHex: 0x4d7c0f, country: true },
  rv:            { id: 'rv',            label: 'Motorhome RV',  maxSpeed: 25, accel: 11, turnRate: 1.7, maxHp: 185, mass: 2.2,  defaultHex: 0xdedbd2, country: true },
  snowplough:    { id: 'snowplough',    label: 'Snowplough',    maxSpeed: 26, accel: 12, turnRate: 1.8, maxHp: 280, mass: 3.2,  defaultHex: 0xeab308, country: true },
  atv:           { id: 'atv',           label: 'Quad ATV',      maxSpeed: 32, accel: 21, turnRate: 3.3, maxHp: 75,  mass: 0.5,  defaultHex: 0xdc2626, twoWheeler: true, country: true },
  snowmobile:    { id: 'snowmobile',    label: 'Snowmobile',    maxSpeed: 35, accel: 22, turnRate: 3.1, maxHp: 75,  mass: 0.55, defaultHex: 0x0284c7, twoWheeler: true, country: true },
};

export const ALL_VEHICLE_ARCHETYPES: readonly VehicleArchetype[] = Object.keys(VEHICLE_ARCHETYPE_SPECS) as VehicleArchetype[];
