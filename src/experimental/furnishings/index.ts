/**
 * Public entry point for ALL 30 rule-based interior furnishings (`src/experimental/furnishings/`).
 * Zero Three.js / DOM imports — safe in Node tests, workers, Studio, and runtime rooms.
 */
import {
  buildBarStool, buildChair, buildCoffeeMachine, buildDinerBooth,
  buildDinerCounter, buildMenuBoard, buildPieCase, buildTable,
} from './diner';
import {
  buildBath, buildBed, buildCurtain, buildLamp, buildNightTable, buildRug, buildTelevision,
} from './motel';
import { buildRefrigerator, buildSink, buildStove, buildToilet } from './fixtures';
import {
  buildBottles, buildBoxes, buildCupboard, buildDesk, buildPictures,
  buildPlants, buildPlatesAndCups, buildShelves, buildSofa, buildTill, buildWardrobe,
} from './roomsExtra';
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
    case 'sink': return buildSink(spec);
    case 'toilet': return buildToilet(spec);
    case 'stove': return buildStove(spec);
    case 'refrigerator': return buildRefrigerator(spec);
    case 'shelves': return buildShelves(spec);
    case 'cupboard': return buildCupboard(spec);
    case 'till': return buildTill(spec);
    case 'desk': return buildDesk(spec);
    case 'sofa': return buildSofa(spec);
    case 'wardrobe': return buildWardrobe(spec);
    case 'plates_and_cups': return buildPlatesAndCups(spec);
    case 'bottles': return buildBottles(spec);
    case 'boxes': return buildBoxes(spec);
    case 'plants': return buildPlants(spec);
    case 'pictures': return buildPictures(spec);
  }
}
