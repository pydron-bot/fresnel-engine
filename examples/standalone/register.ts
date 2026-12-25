// This module is injected only into the dedicated production build.
import { drawLaunchImages, fillHomeScreen, installOffline } from '../../src/offline';

fillHomeScreen();
void drawLaunchImages();
void installOffline();
