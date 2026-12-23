import { it } from 'vitest';
import { expectTrafficToMove } from './helpers/trafficJams';

it('traffic keeps moving: sterling', () => expectTrafficToMove('sterling', 96, 50), 120000);
