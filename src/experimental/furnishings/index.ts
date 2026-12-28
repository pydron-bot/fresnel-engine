/**
 * Public entry point for rule-based interior furnishings (`src/experimental/furnishings/`).
 * Zero Three.js / DOM imports — safe in Node tests, workers, Studio, and runtime rooms.
 */
import {
  buildBarStool, buildChair, buildCoffeeMachine, buildDinerBooth,
  buildDinerCounter, buildMenuBoard, buildPieCase, buildTable,
} from './diner';
import {
  buildBath, buildBed, buildCurtain, buildLamp, buildNightTable, buildRug, buildTelevision,
} from './motel';
import type { FurnishingSpec, GeneratedFurnishing } from './types';

export * from './types';

export function buildFurnishing(spec: FurnishingSpec): GeneratedFurnishing {
  switch (spec.kind) {
    case 'booth': return buildDinerBooth(spec);
    case 'counter': return buildDinerCounter(spec);
    case 'stool': return buildBarStool(spec);
    case 'table': return buildTable(spec);
    case 'chair': return buildChair(spec);
    case 'coffee_machine': return buildCoffeeMachine(spec);
    case 'pie_case': return buildPieCase(spec);
    case 'menu_board': return buildMenuBoard(spec);
    case 'bed': return buildBed(spec);
    case 'night_table': return buildNightTable(spec);
    case 'lamp': return buildLamp(spec);
    case 'television': return buildTelevision(spec);
    case 'curtain': return buildCurtain(spec);
    case 'rug': return buildRug(spec);
    case 'bath': return buildBath(spec);
  }
}
