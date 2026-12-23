import { it } from 'vitest';
import { expectTrafficToMove } from './helpers/trafficJams';

it('traffic keeps moving: city', () => expectTrafficToMove('city', 48, 0), 120000);
