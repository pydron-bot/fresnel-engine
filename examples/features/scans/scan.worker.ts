/** Reads, thins, straightens and packs scans, away from the picture. */
import { serveScans, type WorkerScope } from '../../../src/experimental/splats/scan';

serveScans(self as unknown as WorkerScope);
