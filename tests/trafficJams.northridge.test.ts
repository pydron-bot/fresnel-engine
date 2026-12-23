import { it } from 'vitest';
import { expectTrafficToMove } from './helpers/trafficJams';

it('traffic keeps moving: northridge', () => expectTrafficToMove('northridge', 96, 50), 120000);
