import { it } from 'vitest';
import { expectTrafficToMove } from './helpers/trafficJams';

it('traffic keeps moving: palmera', () => expectTrafficToMove('palmera', 48, 44), 120000);
