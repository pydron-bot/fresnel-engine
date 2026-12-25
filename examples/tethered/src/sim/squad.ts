// Squads, contextual pings, spawn beacons, quick-chat callouts and the light
// Scrap economy (Phase 4). Pure data + helpers, no three.js, no DOM.

import type { V3 } from './math.ts';
import type { VehicleKind } from './vehicles.ts';

export type PingKind = 'enemy' | 'vehicle' | 'rally' | 'repair' | 'attack' | 'defend';

export interface TacticalPing {
  id: number;
  team: number;
  by: number;
  kind: PingKind;
  pos: V3;
  label: string;
  /** Optional spotted entity id (player id or vehicle id), or -1. */
  targetId: number;
  born: number;
  until: number;
}

export interface SpawnBeacon {
  id: number;
  team: number;
  owner: number;
  squad: number;
  pos: V3;
  health: number;
  maxHealth: number;
  born: number;
  dead: boolean;
}

export const SQUAD_NAMES = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA'] as const;

export function squadIndexOf(p: { id: number }): number {
  return Math.floor(p.id / 2) % SQUAD_NAMES.length;
}

export function squadNameOf(p: { id: number }): string {
  return SQUAD_NAMES[squadIndexOf(p)];
}

export const BEACON_HALF = 0.45;
export const BEACON_HEIGHT = 1.6;

export interface QuickChatDef {
  id: string;
  key: string;
  label: string;
  radio: [string, string];
  ping: PingKind;
}

/** PlanetSide-inspired V-menu quick-chat callouts (keys 1..6 after V). */
export const QUICK_CHAT: readonly QuickChatDef[] = [
  {
    id: 'repair',
    key: '1',
    label: 'Need repairs',
    radio: ['Need a wrench on this rig!', 'Requesting field maintenance.'],
    ping: 'repair',
  },
  {
    id: 'ammo',
    key: '2',
    label: 'Need ammo',
    radio: ['Running dry — pass the cells!', 'Resupply required at my coordinates.'],
    ping: 'rally',
  },
  {
    id: 'enemy',
    key: '3',
    label: 'Enemy spotted',
    radio: ['Company contact on my mark!', 'Hostile asset tagged on ping.'],
    ping: 'enemy',
  },
  {
    id: 'attack',
    key: '4',
    label: 'Take the point',
    radio: ['Push the relay, Local 9!', 'Advance and secure the objective.'],
    ping: 'attack',
  },
  {
    id: 'defend',
    key: '5',
    label: 'Defend here',
    radio: ['Hold this line!', 'Establish defensive perimeter here.'],
    ping: 'defend',
  },
  {
    id: 'rally',
    key: '6',
    label: 'Rally on me',
    radio: ['Stack up on my beacon!', 'Squad rally point marked.'],
    ping: 'rally',
  },
];

/** Scrap cost to requisition a vehicle from any open friendly terminal/base lane. */
export const SCRAP_COSTS: Record<VehicleKind, number> = {
  bike: 40,
  hammer: 80,
  apc: 120,
  kestrel: 160,
  tank: 180,
};

/** Scrap economy, repair tool, spawn beacon, ping and drop-pod tuning. */
export const SCRAP_RULES = {
  start: 120,
  max: 300,
  passivePerSec: 2,
  kill: 25,
  repairPer100: 8,
  capture: 35,
  spot: 15,
  spotCooldown: 4,
  beaconCooldown: 45,
  beaconHp: 90,
  repairRange: 6.5,
  repairVehicleRate: 65,
  repairSentryRate: 40,
  repairGenRate: 35,
  dropPodHeight: 38,
  dropPodSpeed: 34,
  dropPodRadius: 5.5,
  pingLife: 12,
  maxTeamPings: 6,
};

export type SpawnTarget = 'auto' | 'base' | 'apc' | 'beacon' | 'drop';
