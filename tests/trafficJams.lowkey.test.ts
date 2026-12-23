import { it } from 'vitest';
import { expectTrafficToMove } from './helpers/trafficJams';

it('traffic keeps moving: lowkey', () => expectTrafficToMove('lowkey', 96, 50), 120000);
