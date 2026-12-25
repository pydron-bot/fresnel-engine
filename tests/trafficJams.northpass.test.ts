import { it } from 'vitest';
import { expectTrafficToMove } from './helpers/trafficJams';

it('traffic keeps moving: northpass', () => expectTrafficToMove('northpass', 48, 95), 120000);
