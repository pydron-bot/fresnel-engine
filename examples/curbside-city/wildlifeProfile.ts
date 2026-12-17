/**
 * Curbside map wildlife data: the 8 Northridge species (`deer, buck, elk, moose, bear, raccoon, rabbit,
 * owl`) with herd sizes, coats, physique, eye-shine placement, behaviour flags and their `forest.glb`
 * pose node names, plus the Low Key offshore shark (`island.glb` node `shark`). Fed into the engine's
 * generic `WildlifeHerdSystem` / `OffshorePredatorSystem`.
 */
import type { WildlifeSpeciesDef } from '../../src/kits/urban/index';

/** Northridge's 8 species in herd order (one herd per species, 22 animals in total). */
export const NORTHRIDGE_SPECIES: readonly WildlifeSpeciesDef[] = [
  {
    id: 'deer', herdSize: 5, coat: 0x966e46, fallbackScale: 1.9, modelScale: 1.22, mass: 0.14,
    eyes: [0.68, 1.15, 0.09], fleeSpeed: 9.5, freezesInHeadlights: true,
    poses: { stride: 'deer_stride', graze: 'deer_graze' },
  },
  {
    id: 'buck', herdSize: 2, coat: 0x8a6440, fallbackScale: 2.05, modelScale: 1.22, mass: 0.18,
    eyes: [0.72, 1.22, 0.09], fleeSpeed: 9.5, freezesInHeadlights: true,
    poses: { stride: 'buck_stride', graze: 'buck_graze' },
  },
  {
    id: 'elk', herdSize: 4, coat: 0x966e46, fallbackScale: 2.5, modelScale: 1.22, mass: 0.28,
    eyes: [0.95, 1.65, 0.11], fleeSpeed: 9.5, freezesInHeadlights: true,
    poses: { stride: 'elk_stride', graze: 'elk_graze' },
  },
  {
    id: 'moose', herdSize: 2, coat: 0x32241c, fallbackScale: 3.0, modelScale: 1.22, mass: 0.45,
    eyes: [1.18, 1.75, 0.12], fleeSpeed: 8.0, freezesInHeadlights: true,
    poses: { stride: 'moose_stride' },
  },
  {
    id: 'bear', herdSize: 2, coat: 0x241e1b, fallbackScale: 2.1, modelScale: 1.22, mass: 0.34,
    eyes: [0.78, 0.78, 0.08], fleeSpeed: 7.5, rears: true,
    poses: { stride: 'bear_stride', rear: 'bear_up' },
  },
  {
    id: 'raccoon', herdSize: 3, coat: 0x82807c, fallbackScale: 0.9, modelScale: 1.55, mass: 0.04,
    eyes: [0.32, 0.26, 0.05], fleeSpeed: 9.5,
    poses: { stride: 'raccoon_stride' },
  },
  {
    id: 'rabbit', herdSize: 2, coat: 0x82705c, fallbackScale: 0.55, modelScale: 1.55, mass: 0.02,
    eyes: [0.18, 0.22, 0.04], fleeSpeed: 9.5, freezesInHeadlights: true, hopHeight: 0.14,
    poses: { stride: 'rabbit_hop' },
  },
  {
    id: 'owl', herdSize: 2, coat: 0x785a3c, fallbackScale: 0.65, modelScale: 1.55, mass: 0.02,
    eyes: [0.08, 0.44, 0.05], fleeSpeed: 9.5, flier: true,
    poses: { fly: 'owl_fly' },
  },
];

/** `forest.glb` (Northridge wildlife poses) and `island.glb` (Low Key shark) asset names. */
export const WILDLIFE_GLB = 'forest.glb';
export const SHARK_GLB = 'island.glb';
export const SHARK_NODE = 'shark';
/** Swimmers further than this offshore attract the Low Key shark. */
export const SHARK_WATERS = 45;
