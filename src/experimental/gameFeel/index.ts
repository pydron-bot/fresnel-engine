/**
 * Game feel: the quiet help that makes a game fair, quick to answer and easy to read. Each piece is a few numbers and no
 * graphics, works in fixed steps or in frames of any length, and gives the same answer for the same input, so it may run
 * in a simulation that is recorded, replayed or shared between players.
 */
export { JumpHelp, type JumpHelpOptions } from './jumpHelp';
export { KeptPress, type KeptPressOptions } from './keptPress';
export { HitPause, type HitPauseOptions } from './hitPause';
export { Telegraph, type TelegraphOptions, type TelegraphPhase } from './telegraph';
export { FairChance, fairStep, type FairChanceOptions } from './fairChance';
export { LostHelp, FirstLessons, type LostHelpOptions, type Lesson } from './lostHelp';
export { contrastRatio, gaugeLights, type GaugeLights } from './readable';
