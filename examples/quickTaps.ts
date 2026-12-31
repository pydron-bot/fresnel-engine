/** On every page of the examples (`vite.config.ts` adds it): tapping fast doesn't zoom the page on a phone. */
import { stopQuickTapZoom } from '../src/input/gestures';

stopQuickTapZoom();
