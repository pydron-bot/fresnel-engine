/**
 * Sign Off: Channel 0 cast voices for the engine's `FormantVoice` synthesizer (fighters, hosts & crew).
 */
import type { VoiceProfile } from '../../src/kits/stylized/index';

export const VOICE_PROFILES: Readonly<Record<string, VoiceProfile>> = {
  dale: { pitch: 118, tract: 1.0, breath: 0.25, grit: 0.15 },
  rox: { pitch: 225, tract: 1.17, breath: 0.45, grit: 0.05 },
  hollis: { pitch: 86, tract: 0.9, breath: 0.2, grit: 0.45 },
  mumbles: { pitch: 290, tract: 1.35, breath: 0.1, grit: 0.25, clack: true },
  margaret: { pitch: 195, tract: 1.12, breath: 0.2, grit: 0 },
  gus: { pitch: 102, tract: 0.95, breath: 0.3, grit: 0.35 },
  gideon: { pitch: 128, tract: 1.0, breath: 0.2, grit: 0.15, vibrato: [0.6, 6] },
};
